/* ================================================
   Adisyon POS — Push Notification Service Worker
   ================================================ */

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
    let data = {};
    try {
        data = event.data ? event.data.json() : {};
    } catch (_) {
        data = { title: 'Bildirim', body: event.data ? event.data.text() : '' };
    }

    const title   = data.title   || 'Adisyon POS';
    const options = {
        body:    data.body    || '',
        icon:    data.icon    || '/logo.png',
        badge:   data.badge   || '/logo.png',
        tag:     data.tag     || 'adisyon-notif',
        data:    data.data    || {},
        vibrate: [200, 100, 200],
        requireInteraction: data.requireInteraction || false,
    };

    event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    event.waitUntil(
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
            // Zaten açık bir sekme varsa ona odaklan
            for (const client of clientList) {
                if (client.focus) {
                    client.focus();
                    return;
                }
            }
            // Yoksa yeni sekme aç
            if (self.clients.openWindow) {
                return self.clients.openWindow('/');
            }
        })
    );
});
