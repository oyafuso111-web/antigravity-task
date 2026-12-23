// Kill-switch Service Worker
// Replaces any legacy Workbox / VitePWA service worker still installed on older
// clients (e.g. mobile browsers holding cached HTML/JS from before VitePWA was
// disabled). Upon activation it wipes all caches and unregisters itself so
// future loads always fetch fresh assets directly from the network.

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      try {
        await self.clients.claim();
      } catch {
        // Ignore claim failures
      }

      try {
        if (typeof caches !== 'undefined') {
          const cacheNames = await caches.keys();
          await Promise.all(cacheNames.map((name) => caches.delete(name)));
        }
      } catch {
        // Ignore cache cleanup failures
      }

      try {
        if (typeof self.indexedDB !== 'undefined') {
          self.indexedDB.deleteDatabase('workbox-background-sync');
        }
      } catch {
        // Ignore IndexedDB cleanup failures
      }

      try {
        await self.registration.unregister();
      } catch {
        // Ignore unregister failures
      }

      try {
        const windowClients = await self.clients.matchAll({
          type: 'window',
          includeUncontrolled: true,
        });
        await Promise.all(
          windowClients.map(async (client) => {
            try {
              if (client.url) {
                await client.navigate(client.url);
              }
            } catch {
              // Ignore navigation failures for individual clients
            }
          })
        );
      } catch {
        // Ignore client enumeration failures
      }
    })()
  );
});
