import type { IncomingHttpHeaders } from 'node:http';
import https from 'node:https';
import webpush, {
  type Headers as WebPushHeaders,
  type PushSubscription,
  type SendResult,
} from 'web-push';

const DEFAULT_TTL_SECONDS = 2_419_200; // 4 weeks (RFC 8030 / web-push default)
const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;

function normalizeResponseHeaders(raw: IncomingHttpHeaders): WebPushHeaders {
  const normalized: WebPushHeaders = {};
  for (const [key, val] of Object.entries(raw)) {
    if (typeof val === 'string') {
      normalized[key] = val;
    } else if (Array.isArray(val)) {
      normalized[key] = val.join(', ');
    }
  }
  return normalized;
}

export interface ResolvedVapidConfig {
  subject: string;
  publicKey: string;
  privateKey: string;
}

export function resolveVapidConfig(fallbackEmail = 'mailto:bd.teragroup@gmail.com'): ResolvedVapidConfig | null {
  const publicKey = (
    process.env.VAPID_PUBLIC_KEY ||
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ||
    ''
  ).trim();
  const privateKey = (process.env.VAPID_PRIVATE_KEY || '').trim();
  if (!publicKey || !privateKey) {
    return null;
  }

  const rawSubject = (process.env.VAPID_SUBJECT || fallbackEmail).trim();
  const subject =
    rawSubject.includes('@') && !rawSubject.startsWith('mailto:') && !rawSubject.startsWith('https:')
      ? `mailto:${rawSubject}`
      : rawSubject;

  return { subject, publicKey, privateKey };
}

/**
 * Sends a Web Push notification (RFC 8030 + RFC 8291 aes128gcm + RFC 8292 VAPID)
 * using the standard WHATWG `URL` API instead of `webpush.sendNotification()`,
 * eliminating `web-push`'s internal `url.parse()` calls and Node.js `[DEP0169]`
 * security/deprecation warnings on Node.js 24+.
 */
export async function sendWebPushNotificationWhatwg(
  subscription: PushSubscription,
  payload?: string | Buffer | null,
  options?: {
    ttlSeconds?: number;
    urgency?: 'very-low' | 'low' | 'normal' | 'high';
    topic?: string;
    timeoutMs?: number;
    vapid?: ResolvedVapidConfig | null;
  }
): Promise<SendResult> {
  if (!subscription || typeof subscription.endpoint !== 'string' || !subscription.endpoint.trim()) {
    throw new Error('You must pass in a subscription with a valid endpoint URL.');
  }

  let endpointUrl: URL;
  try {
    endpointUrl = new URL(subscription.endpoint.trim());
  } catch {
    throw new Error(`Invalid push subscription endpoint URL: ${subscription.endpoint}`);
  }

  if (endpointUrl.protocol !== 'https:') {
    throw new Error(`Push subscription endpoint must use https: protocol (${endpointUrl.protocol})`);
  }

  const ttl = options?.ttlSeconds ?? DEFAULT_TTL_SECONDS;
  const urgency = options?.urgency ?? 'normal';
  const timeoutMs = options?.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  const vapid = options?.vapid !== undefined ? options.vapid : resolveVapidConfig();

  const headers: Record<string, string | number> = {
    TTL: ttl,
    Urgency: urgency,
  };

  if (options?.topic) {
    headers.Topic = options.topic;
  }

  let bodyBuffer: Buffer | null = null;
  if (payload !== undefined && payload !== null) {
    if (!subscription.keys?.p256dh || !subscription.keys?.auth) {
      throw new Error("To send a message with a payload, the subscription must have 'auth' and 'p256dh' keys.");
    }
    const encrypted = webpush.encrypt(
      subscription.keys.p256dh,
      subscription.keys.auth,
      payload,
      'aes128gcm'
    );
    bodyBuffer = encrypted.cipherText;
    headers['Content-Length'] = bodyBuffer.length;
    headers['Content-Type'] = 'application/octet-stream';
    headers['Content-Encoding'] = 'aes128gcm';
  } else {
    headers['Content-Length'] = 0;
  }

  const isLegacyGcm = endpointUrl.href.startsWith('https://android.googleapis.com/gcm/send');
  if (!isLegacyGcm && vapid) {
    const vapidHeaders = webpush.getVapidHeaders(
      endpointUrl.origin,
      vapid.subject,
      vapid.publicKey,
      vapid.privateKey,
      'aes128gcm'
    );
    headers.Authorization = vapidHeaders.Authorization;
  }

  return new Promise<SendResult>((resolve, reject) => {
    const req = https.request(
      endpointUrl,
      {
        method: 'POST',
        headers,
        timeout: timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer | string) => {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        });
        res.on('end', () => {
          const responseBody = Buffer.concat(chunks).toString('utf8');
          const statusCode = res.statusCode ?? 0;
          const normalizedHeaders = normalizeResponseHeaders(res.headers);
          if (statusCode < 200 || statusCode > 299) {
            reject(
              new webpush.WebPushError(
                'Received unexpected response code',
                statusCode,
                normalizedHeaders,
                responseBody,
                endpointUrl.href
              )
            );
            return;
          }
          resolve({
            statusCode,
            body: responseBody,
            headers: normalizedHeaders,
          });
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error('Push request socket timeout'));
    });

    req.on('error', (err) => {
      reject(err);
    });

    if (bodyBuffer) {
      req.write(bodyBuffer);
    }
    req.end();
  });
}
