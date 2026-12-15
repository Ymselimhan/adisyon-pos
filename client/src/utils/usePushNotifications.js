/**
 * usePushNotifications — Web Push Notification hook
 *
 * Kullanım:
 *   const { supported, granted, subscribe } = usePushNotifications();
 *   useEffect(() => { if (granted) subscribe(); }, [granted]);
 */

import { useState, useEffect, useCallback } from 'react';
import { authFetch } from './authFetch';

// Base64url → Uint8Array (VAPID public key dönüştürücü)
function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64  = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = window.atob(base64);
    return Uint8Array.from([...rawData].map((c) => c.charCodeAt(0)));
}

let _vapidKey = null; // modül seviyesi cache

async function getVapidKey() {
    if (_vapidKey) return _vapidKey;
    const res  = await fetch('/api/push/vapid-key');
    const data = await res.json();
    _vapidKey  = data.publicKey;
    return _vapidKey;
}

export function usePushNotifications() {
    const [supported, setSupported] = useState(false);
    const [granted,   setGranted]   = useState(false);
    const [subscribed, setSubscribed] = useState(false);

    useEffect(() => {
        const sw  = 'serviceWorker' in navigator;
        const pp  = 'PushManager' in window;
        const ntf = 'Notification' in window;
        setSupported(sw && pp && ntf);

        if (ntf) {
            setGranted(Notification.permission === 'granted');
        }
    }, []);

    /** İzin iste + SW kaydet + backend'e subscription gönder */
    const subscribe = useCallback(async () => {
        try {
            if (!('serviceWorker' in navigator)) return false;

            // 1. İzin iste
            const permission = await Notification.requestPermission();
            setGranted(permission === 'granted');
            if (permission !== 'granted') return false;

            // 2. SW kaydet (zaten kayıtlıysa mevcut döner)
            const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
            await navigator.serviceWorker.ready;

            // 3. VAPID public key
            const vapidKey = await getVapidKey();
            const appServerKey = urlBase64ToUint8Array(vapidKey);

            // 4. Push subscription al (ya da mevcut olanı döndür)
            let sub = await reg.pushManager.getSubscription();
            if (!sub) {
                sub = await reg.pushManager.subscribe({
                    userVisibleOnly: true,
                    applicationServerKey: appServerKey,
                });
            }

            // 5. Subscription'ı backend'e gönder
            await authFetch('/api/push/subscribe', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ subscription: sub.toJSON() }),
            });

            setSubscribed(true);
            return true;
        } catch (err) {
            console.warn('[Push] Abonelik hatası:', err);
            return false;
        }
    }, []);

    return { supported, granted, subscribed, subscribe };
}
