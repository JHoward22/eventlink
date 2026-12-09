/*
 * Covert Tickets service worker: makes the app installable and lets it open without a signal.
 *
 * What it keeps on the device, and nothing else:
 * - the app's versioned code files (/assets/*, which never change once published);
 * - the app's page frame (the HTML the server sends; it holds no orders, fans or tickets — the app
 *   loads all data itself once it starts), so the installed app and the door scanner open offline.
 *   The scanner keeps its own offline ticket list in the browser's storage;
 * - the offline screen and the app icon.
 *
 * Pages always come from the network first, so a new release shows up as soon as you're online.
 * Data requests (the shared database, Stripe, edge functions) are never touched.
 */
const VERSION = "covert-tickets-sw-v2";
const SHELL_CACHE = `${VERSION}-shell`;
const ASSET_CACHE = `${VERSION}-assets`;
const OFFLINE_URL = "/offline.html";
/** The last page frame that loaded, used when a page can't be fetched. */
const APP_SHELL_KEY = "/__covert-app-shell";
const SHELL_FILES = [OFFLINE_URL, "/icons/covert-tickets-v2-192.png"];
const MAX_ASSETS = 200;

/**
 * A copy that can answer a page request. Some hosts redirect addresses (offline.html → offline),
 * and a redirected response can't be used for a page, so keep the body and headers, not the hop.
 */
async function cleanCopy(response) {
  if (!response.redirected) return response;
  return new Response(await response.blob(), {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      await Promise.all(
        SHELL_FILES.map(async (path) => {
          const response = await fetch(path, { cache: "reload" });
          if (response.ok) await cache.put(path, await cleanCopy(response));
        }),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith("covert-tickets-sw-") && !key.startsWith(VERSION))
          .map((key) => caches.delete(key)),
      );
      if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
      await self.clients.claim();
    })(),
  );
});

async function trimAssets() {
  const cache = await caches.open(ASSET_CACHE);
  const keys = await cache.keys();
  await Promise.all(
    keys.slice(0, Math.max(0, keys.length - MAX_ASSETS)).map((key) => cache.delete(key)),
  );
}

// The app sends the code files it already loaded (before this worker was in charge), so the very
// first visit is enough for it to open offline.
self.addEventListener("message", (event) => {
  const data = event.data || {};
  if (data.type !== "covert:cache-assets" || !Array.isArray(data.urls)) return;
  const urls = data.urls
    .map((value) => {
      try {
        return new URL(value, self.location.origin);
      } catch {
        return null;
      }
    })
    .filter(
      (url) => url && url.origin === self.location.origin && url.pathname.startsWith("/assets/"),
    )
    .slice(0, MAX_ASSETS)
    .map((url) => url.href);
  event.waitUntil(
    caches.open(ASSET_CACHE).then(async (cache) => {
      for (const href of urls) {
        if (await cache.match(href)) continue;
        try {
          const response = await fetch(href);
          if (response.ok && response.type === "basic") await cache.put(href, response);
        } catch {
          // Offline or gone: it's cached the next time it loads.
        }
      }
      await trimAssets();
    }),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Pages: the network first; offline, the last page frame that loaded (the app then opens on the
  // address you asked for), or the offline screen if the app hasn't been opened here yet.
  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          const response = (await event.preloadResponse) || (await fetch(request));
          const type = response.headers.get("content-type") || "";
          if (response.ok && response.type === "basic" && type.includes("text/html")) {
            const copy = response.clone();
            event.waitUntil(
              cleanCopy(copy).then((clean) =>
                caches.open(SHELL_CACHE).then((cache) => cache.put(APP_SHELL_KEY, clean)),
              ),
            );
          }
          return response;
        } catch {
          const cache = await caches.open(SHELL_CACHE);
          return (
            (await cache.match(APP_SHELL_KEY)) ||
            (await cache.match(OFFLINE_URL)) ||
            Response.error()
          );
        }
      })(),
    );
    return;
  }

  // Versioned app code: published once and never changed, so it's safe to reuse.
  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(ASSET_CACHE);
        const hit = await cache.match(request);
        if (hit) return hit;
        const response = await fetch(request);
        if (response.ok && response.type === "basic") {
          event.waitUntil(cache.put(request, response.clone()).then(trimAssets));
        }
        return response;
      })(),
    );
  }
});
