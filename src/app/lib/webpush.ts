import prisma from './db';
import {
  resolveVapidConfig,
  sendWebPushNotificationWhatwg,
} from './whatwgWebPush';

/**
 * Sends a push notification to all users matching the given role condition.
 * @param role The role to target (e.g. 'บัญชี')
 * @param title Title of the push notification
 * @param body Body of the push notification
 * @param url Optional URL to open when clicked
 */
export async function sendPushToRole(role: string, title: string, body: string, url: string = '/') {
  const vapid = resolveVapidConfig('mailto:test@example.com');
  if (!vapid) {
    console.warn('VAPID keys not configured, skipping push notification.');
    return;
  }

  try {
    // 1. Find all users matching the role
    const users = await prisma.user.findMany({
      where: {
        role: {
          contains: role,
          mode: 'insensitive'
        },
        isActive: true,
      },
      select: { id: true }
    });

    if (users.length === 0) return;

    const userIds = users.map(u => u.id);

    // 2. Fetch all their push subscriptions
    const subscriptions = await prisma.pushSubscription.findMany({
      where: {
        userId: { in: userIds }
      }
    });

    if (subscriptions.length === 0) return;

    // 3. Send out notifications
    const payload = JSON.stringify({
      title,
      body,
      url,
      icon: '/logo.png', // Ensure this exists in public/
    });

    const pushPromises = subscriptions.map(async (sub) => {
      try {
        const pushSubscription = {
          endpoint: sub.endpoint,
          keys: {
            p256dh: sub.p256dh,
            auth: sub.auth,
          }
        };

        await sendWebPushNotificationWhatwg(pushSubscription, payload, { vapid });
      } catch (error: any) {
        // If the subscription is invalid/expired (HTTP 410 Gone), we remove it.
        if (error.statusCode === 410 || error.statusCode === 404) {
          console.log('Subscription expired/deleted, removing from DB:', sub.endpoint);
          await prisma.pushSubscription.delete({ where: { id: sub.id } }).catch(() => null);
        } else {
          console.error('Failed to send push to endpoint:', sub.endpoint, error);
        }
      }
    });

    await Promise.all(pushPromises);
  } catch (error) {
    console.error('Error in sendPushToRole:', error);
  }
}
