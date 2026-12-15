import prisma from './db';
import {
  resolveVapidConfig,
  sendWebPushNotificationWhatwg,
} from './whatwgWebPush';

export async function sendWebPush(userIds: string[], title: string, message: string, url: string = '/jobs') {
  const vapid = resolveVapidConfig('mailto:bd.teragroup@gmail.com');
  if (!vapid) {
    console.warn('VAPID keys not configured. Skipping push notification.');
    return;
  }

  const subscriptions = await prisma.pushSubscription.findMany({
    where: {
      userId: { in: userIds },
    },
  });

  const payload = JSON.stringify({
    title,
    body: message,
    url,
  });

  const promises = subscriptions.map(async (sub) => {
    const pushSubscription = {
      endpoint: sub.endpoint,
      keys: {
        p256dh: sub.p256dh,
        auth: sub.auth,
      },
    };

    try {
      await sendWebPushNotificationWhatwg(pushSubscription, payload, { vapid });
    } catch (error: any) {
      console.error(`Error sending push notification to endpoint ${sub.endpoint}:`, error);
      if (error.statusCode === 404 || error.statusCode === 410) {
        // Subscription has expired or is no longer valid, delete it
        await prisma.pushSubscription.delete({ where: { id: sub.id } }).catch(() => null);
      }
    }
  });

  await Promise.all(promises);
}
