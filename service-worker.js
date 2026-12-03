const CACHE_NAME = "efb-cache-v6";

// Vul hier de exacte paden in van alle bestanden die direct offline moeten werken
// (inclusief HTML-tabbladen die via fetch() / loadScreen() worden geladen).
const PRECACHE_ASSETS = [
  "./",
  "./index.html",
  "./style.css",
  "./app.js",
  "./manifest.json",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./input.html",
  "./loading.html",
  "./weather.html",
  "./settings.html"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);

      for (const asset of PRECACHE_ASSETS) {
        try {
          const response = await fetch(asset, { cache: "reload" });
          if (!response.ok) {
            console.warn(
              `[SW] Precache overgeslagen (${response.status}): ${asset}`
            );
            continue;
          }
          await cache.put(asset, response);
        } catch (err) {
          console.warn(`[SW] Precache fout voor ${asset}:`, err);
        }
      }
    })()
  );

  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;

  const url = new URL(event.request.url);

  // Externe requests (zoals Google Sheets CSV) via netwerk proberen,
  // met fallback naar eventuele cache als offline.
  if (url.origin !== self.location.origin) {
    event.respondWith(
      fetch(event.request).catch(() => caches.match(event.request))
    );
    return;
  }

  // Eigen app-bestanden: cache-first, anders netwerk ophalen en in actieve cache zetten.
  event.respondWith(
    (async () => {
      const cached = await caches.match(event.request);
      if (cached) {
        return cached;
      }

      try {
        const networkResponse = await fetch(event.request);
        if (networkResponse && networkResponse.status === 200) {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(event.request, networkResponse.clone());
        }
        return networkResponse;
      } catch (err) {
        // Voor navigatieverzoeken eventueel terugvallen op index.html uit de cache
        if (event.request.mode === "navigate") {
          const fallbackIndex = await caches.match("./index.html");
          if (fallbackIndex) return fallbackIndex;
        }
        throw err;
      }
    })()
  );
});