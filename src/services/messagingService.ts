import { getMessaging, getToken, isSupported, MessagePayload, onMessage } from 'firebase/messaging';
import { firebaseApp } from '../firebase';
import { saveAdminFcmToken } from './firestoreService';

export type AdminPushPermissionState =
  | NotificationPermission
  | 'unsupported';

export interface AdminPushSetupResult {
  permission: AdminPushPermissionState;
  fcmSupported: boolean;
  tokenSaved: boolean;
  serviceWorkerReady: boolean;
  message: string;
}

export interface AdminNotificationClickPayload {
  url: string;
  bookingId?: string;
  workerUid?: string;
  alertType?: string;
}

const FCM_SW_URL = '/firebase-messaging-sw.js';
const FCM_SW_SCOPE = '/firebase-cloud-messaging-push-scope';
const BG_NOTIFICATIONS_PREF_KEY = 'lahoretask_admin_bg_notifications';
const ADMIN_ROLE_CACHE_NAME = 'lahoretask-admin-state';
const ADMIN_ROLE_CACHE_KEY = '/admin-active-flag';

let cachedSwReg: ServiceWorkerRegistration | null = null;
let cachedMessagingUnsupported = false;
let foregroundUnsubscribe: (() => void) | null = null;
let adminPushAuthorized = false;

export function setAdminPushAuthorized(authorized: boolean): void {
  adminPushAuthorized = Boolean(authorized);

  if (typeof window !== 'undefined' && 'caches' in window) {
    void window.caches
      .open(ADMIN_ROLE_CACHE_NAME)
      .then((cache) =>
        cache.put(
          ADMIN_ROLE_CACHE_KEY,
          new Response(adminPushAuthorized ? '1' : '0', {
            headers: { 'Content-Type': 'text/plain' },
          })
        )
      )
      .catch(() => undefined);
  }

  if (!adminPushAuthorized) {
    if (foregroundUnsubscribe) {
      foregroundUnsubscribe();
      foregroundUnsubscribe = null;
    }
    if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
      void navigator.serviceWorker
        .getRegistrations()
        .then((regs) => {
          regs.forEach((reg) => {
            if (typeof reg.getNotifications === 'function') {
              void reg
                .getNotifications()
                .then((list) => list.forEach((n) => n.close()))
                .catch(() => undefined);
            }
          });
        })
        .catch(() => undefined);
    }
  }
}

export function isBackgroundNotificationsEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(BG_NOTIFICATIONS_PREF_KEY);
    return raw !== 'false';
  } catch {
    return true;
  }
}

export function setBackgroundNotificationsEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(BG_NOTIFICATIONS_PREF_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage failures
  }
}

export function getAdminNotificationPermission(): AdminPushPermissionState {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  return Notification.permission;
}

async function getPrimaryPwaServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  try {
    const rootReg = await navigator.serviceWorker.getRegistration('/');
    if (rootReg) return rootReg;
    const readyReg = await navigator.serviceWorker.ready;
    return readyReg;
  } catch {
    return null;
  }
}

async function ensureMessagingServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  if (cachedSwReg) {
    return cachedSwReg;
  }
  try {
    const existing = await navigator.serviceWorker.getRegistration(FCM_SW_SCOPE);
    if (existing) {
      cachedSwReg = existing;
      return existing;
    }
    const reg = await navigator.serviceWorker.register(FCM_SW_URL, {
      scope: FCM_SW_SCOPE,
    });
    cachedSwReg = reg;
    return reg;
  } catch {
    return getPrimaryPwaServiceWorker();
  }
}

export async function initializeAdminPushNotifications(options: {
  adminUid: string;
  requestPermission: boolean;
  onForegroundMessage?: (payload: MessagePayload) => void;
}): Promise<AdminPushSetupResult> {
  if (!adminPushAuthorized) {
    return {
      permission: getAdminNotificationPermission(),
      fcmSupported: false,
      tokenSaved: false,
      serviceWorkerReady: false,
      message: 'Notifications are restricted to verified Admin accounts only.',
    };
  }
  const currentPerm = getAdminNotificationPermission();
  if (currentPerm === 'unsupported') {
    return {
      permission: 'unsupported',
      fcmSupported: false,
      tokenSaved: false,
      serviceWorkerReady: false,
      message: 'Browser notifications are not supported on this device.',
    };
  }

  let permission: NotificationPermission = currentPerm;
  if (options.requestPermission && permission === 'default') {
    try {
      permission = await Notification.requestPermission();
    } catch {
      permission = getAdminNotificationPermission() === 'granted' ? 'granted' : 'denied';
    }
  }

  if (permission !== 'granted') {
    return {
      permission,
      fcmSupported: false,
      tokenSaved: false,
      serviceWorkerReady: false,
      message:
        permission === 'denied'
          ? 'Notifications are blocked in Chrome settings. Please allow notifications to get alerts.'
          : 'Turn ON "Enable Background Notifications" to receive WhatsApp-style alerts even when app is closed.',
    };
  }

  const [primarySwReg, fcmSwReg] = await Promise.all([
    getPrimaryPwaServiceWorker(),
    ensureMessagingServiceWorker(),
  ]);
  const swRegForFcm = fcmSwReg || primarySwReg;

  let fcmSupported = false;
  let tokenSaved = false;

  if (!cachedMessagingUnsupported) {
    try {
      fcmSupported = await isSupported();
    } catch {
      fcmSupported = false;
      cachedMessagingUnsupported = true;
    }
  }

  if (fcmSupported) {
    try {
      const messaging = getMessaging(firebaseApp);
      if (options.onForegroundMessage) {
        if (foregroundUnsubscribe) {
          foregroundUnsubscribe();
          foregroundUnsubscribe = null;
        }
        foregroundUnsubscribe = onMessage(messaging, options.onForegroundMessage);
      }

      const vapidKey = import.meta.env.VITE_FIREBASE_VAPID_KEY?.trim() || undefined;
      const token = await getToken(messaging, {
        ...(swRegForFcm ? { serviceWorkerRegistration: swRegForFcm } : {}),
        ...(vapidKey ? { vapidKey } : {}),
      });

      if (token) {
        await saveAdminFcmToken(options.adminUid, token);
        tokenSaved = true;
      }
    } catch {
      // Uses existing Firebase project config; local PWA ServiceWorkerRegistration.showNotification stays active.
    }
  }

  return {
    permission,
    fcmSupported,
    tokenSaved,
    serviceWorkerReady: Boolean(primarySwReg || fcmSwReg),
    message: tokenSaved
      ? 'Background Notifications & FCM Push are active on this device.'
      : 'Background PWA Notifications are active (tap alerts open the order directly).',
  };
}

export async function showAdminPushNotification(params: {
  title: string;
  body: string;
  tag: string;
  url?: string;
  bookingId?: string;
  workerUid?: string;
  type?: 'new_order' | 'new_worker' | 'test';
  force?: boolean;
}): Promise<boolean> {
  if (!adminPushAuthorized) {
    return false;
  }
  if (!params.force && !isBackgroundNotificationsEnabled()) {
    return false;
  }
  if (getAdminNotificationPermission() !== 'granted') {
    return false;
  }

  const targetUrl =
    params.url ||
    (params.bookingId
      ? `/#admin?orderId=${encodeURIComponent(params.bookingId)}`
      : params.workerUid
      ? `/#admin?tab=workers&workerUid=${encodeURIComponent(params.workerUid)}`
      : '/#admin');

  const notificationOptions: NotificationOptions & {
    vibrate?: number[];
    renotify?: boolean;
  } = {
    body: params.body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: params.tag,
    renotify: true,
    requireInteraction: true,
    silent: false,
    vibrate: [400, 150, 400, 150, 500, 150, 400],
    data: {
      url: targetUrl,
      bookingId: params.bookingId || '',
      workerUid: params.workerUid || '',
      type: params.type || 'new_order',
    },
  };

  // Prefer the root `/` PWA Service Worker so tapping notifications opens inside the installed Home Screen app.
  try {
    const primaryReg = await getPrimaryPwaServiceWorker();
    if (primaryReg && typeof primaryReg.showNotification === 'function') {
      await primaryReg.showNotification(params.title, notificationOptions);
      return true;
    }
  } catch {
    // Fall back to messaging SW
  }

  try {
    const fcmReg = await ensureMessagingServiceWorker();
    if (fcmReg && typeof fcmReg.showNotification === 'function') {
      await fcmReg.showNotification(params.title, notificationOptions);
      return true;
    }
  } catch {
    // Fall back to Window Notification
  }

  try {
    const notif = new Notification(params.title, notificationOptions);
    notif.onclick = () => {
      try {
        window.location.hash = targetUrl.replace(/^\/+/, '');
        window.focus();
      } catch {
        // Ignore focus errors
      }
      notif.close();
    };
    return true;
  } catch {
    return false;
  }
}

export function subscribeServiceWorkerNotifications(
  onNotificationClick: (payload: AdminNotificationClickPayload) => void,
  onPushMessage?: (payload: Record<string, unknown>) => void
): () => void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return () => undefined;
  }

  const handler = (event: MessageEvent) => {
    const data = event.data as Record<string, unknown> | undefined;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'LAHORETASK_NOTIFICATION_CLICK') {
      onNotificationClick({
        url: typeof data.url === 'string' ? data.url : '/#admin',
        bookingId: typeof data.bookingId === 'string' ? data.bookingId : undefined,
        workerUid: typeof data.workerUid === 'string' ? data.workerUid : undefined,
        alertType: typeof data.alertType === 'string' ? data.alertType : undefined,
      });
    } else if (data.type === 'FCM_PUSH_RECEIVED' && onPushMessage) {
      onPushMessage(data);
    }
  };

  navigator.serviceWorker.addEventListener('message', handler);
  return () => {
    navigator.serviceWorker.removeEventListener('message', handler);
  };
}
