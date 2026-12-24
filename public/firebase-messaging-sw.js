/* LahoreTask Admin-Only Firebase Cloud Messaging & Push Notification Service Worker */
self.addEventListener('install', function (event) {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', function (event) {
  event.waitUntil(self.clients.claim());
});

function isAdminSessionActiveFcm() {
  if (typeof caches === 'undefined') {
    return Promise.resolve(false);
  }
  return caches
    .open('lahoretask-admin-state')
    .then(function (cache) {
      return cache.match('/admin-active-flag');
    })
    .then(function (response) {
      if (!response) return false;
      return response.text().then(function (txt) {
        return txt === '1';
      });
    })
    .catch(function () {
      return false;
    });
}

self.addEventListener('push', function (event) {
  event.waitUntil(
    isAdminSessionActiveFcm().then(function (isAdminActive) {
      if (!isAdminActive) {
        return undefined;
      }

      var payload = {};
      if (event.data) {
        try {
          payload = event.data.json() || {};
        } catch (err) {
          payload = { notification: { title: 'LahoreTask Admin Alert', body: event.data.text() } };
        }
      }

      var notification = payload.notification || {};
      var data = payload.data || {};
      var bookingId = data.bookingId || data.orderId || '';
      var workerUid = data.workerUid || '';
      var alertType = data.type || (workerUid ? 'new_worker' : 'new_order');
      var title =
        notification.title ||
        data.title ||
        (alertType === 'new_worker'
          ? 'New Partner Joined · LahoreTask'
          : 'NEW ORDER RECEIVED · LahoreTask');
      var body =
        notification.body ||
        data.body ||
        'New update received on LahoreTask Admin Panel.';
      var targetUrl = data.url || notification.click_action || '/#admin';
      if (!data.url && !notification.click_action) {
        if (bookingId) {
          targetUrl = '/#admin?orderId=' + encodeURIComponent(bookingId);
        } else if (alertType === 'new_worker') {
          targetUrl =
            '/#admin?tab=workers' +
            (workerUid ? '&workerUid=' + encodeURIComponent(workerUid) : '');
        }
      }
      var tag =
        data.tag ||
        notification.tag ||
        (bookingId
          ? 'lahoretask-order-' + bookingId
          : workerUid
          ? 'lahoretask-worker-' + workerUid
          : 'lahoretask-admin-push');

      var options = {
        body: body,
        icon: notification.icon || '/pwa-192x192.png',
        badge: '/pwa-192x192.png',
        tag: tag,
        renotify: true,
        requireInteraction: true,
        silent: false,
        vibrate: [400, 150, 400, 150, 500, 150, 400],
        data: {
          url: targetUrl,
          bookingId: bookingId,
          workerUid: workerUid,
          type: alertType,
        },
      };

      return self.registration.showNotification(title, options).then(function () {
        return self.clients
          .matchAll({ type: 'window', includeUncontrolled: true })
          .then(function (clientList) {
            clientList.forEach(function (client) {
              client.postMessage({
                type: 'FCM_PUSH_RECEIVED',
                payload: payload,
                bookingId: bookingId,
                workerUid: workerUid,
                alertType: alertType,
              });
            });
          });
      });
    })
  );
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  var notifData = (event.notification && event.notification.data) || {};
  var targetUrl = notifData.url || '/#admin';
  var bookingId = notifData.bookingId || '';
  var workerUid = notifData.workerUid || '';
  var alertType = notifData.type || 'new_order';

  event.waitUntil(
    isAdminSessionActiveFcm().then(function (isAdminActive) {
      if (!isAdminActive) {
        return undefined;
      }

      return self.clients
        .matchAll({ type: 'window', includeUncontrolled: true })
        .then(function (clientList) {
          if (clientList && clientList.length > 0) {
            var targetClient = clientList[0];
            for (var i = 0; i < clientList.length; i += 1) {
              if (clientList[i].url && clientList[i].url.indexOf('#admin') !== -1) {
                targetClient = clientList[i];
                break;
              }
            }

            targetClient.postMessage({
              type: 'LAHORETASK_NOTIFICATION_CLICK',
              url: targetUrl,
              bookingId: bookingId,
              workerUid: workerUid,
              alertType: alertType,
            });

            if ('navigate' in targetClient) {
              return targetClient
                .navigate(targetUrl)
                .catch(function () {
                  return targetClient;
                })
                .then(function (navigatedClient) {
                  if (navigatedClient && 'focus' in navigatedClient) {
                    return navigatedClient.focus();
                  }
                  if ('focus' in targetClient) {
                    return targetClient.focus();
                  }
                  return undefined;
                });
            }

            if ('focus' in targetClient) {
              return targetClient.focus();
            }
          }

          if (self.clients.openWindow) {
            return self.clients.openWindow(targetUrl);
          }
          return undefined;
        });
    })
  );
});
