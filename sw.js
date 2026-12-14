// Order flow: "bada sauda" (ek bhav par bahut zyada volume) ka notification dikhane wala service worker. Payload server par encrypt hota hai;
// phone yahin kholkar dikha deta hai, Render (free plan, so jaata hai) se kuch nahi maangta.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Order flow', { body: d.body || '', tag: d.tag || undefined, renotify: !!d.tag, vibrate: [200, 100, 200], data: { url: d.url || '/orderflow' } }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/orderflow', self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((ws) => {
    for (const w of ws) if (w.url.includes('/orderflow') && 'focus' in w) return (w.navigate ? w.navigate(url).catch(() => w) : Promise.resolve(w)).then((x) => (x || w).focus());
    return self.clients.openWindow(url);
  }));
});
