/* Digital Currency Converter service worker */
const CACHE_VERSION = "v1.0.3";
const STATIC_CACHE = `dcc-static-${CACHE_VERSION}`;
const RUNTIME_CACHE = `dcc-runtime-${CACHE_VERSION}`;

const APP_SHELL = ["./","./index.html","./style.css","./script.js","./manifest.json"];

const isSameOrigin = (url) => {
  try { return new URL(url).origin === self.location.origin; }
  catch { return false; }
};

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(STATIC_CACHE).then((cache) => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k)=>![STATIC_CACHE,RUNTIME_CACHE].includes(k)).map((k)=>caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET") return;

  const isRateApi = url.hostname.includes("exchangerate.host") ||
                    url.hostname.includes("frankfurter.app") ||
                    url.hostname.includes("open.er-api.com");
  if (isRateApi) {
    event.respondWith(
      fetch(req).then((res)=>{
        const copy=res.clone(); caches.open(RUNTIME_CACHE).then((c)=>c.put(req,copy)); return res;
      }).catch(()=>caches.match(req))
    );
    return;
  }

  const isFlagCdn = url.hostname.includes("flagcdn.com");
  if (isFlagCdn) {
    event.respondWith(
      caches.match(req).then((cached)=>{
        const fetchPromise = fetch(req).then((res)=>{
          const copy=res.clone(); caches.open(RUNTIME_CACHE).then((c)=>c.put(req,copy)); return res;
        }).catch(()=>cached);
        return cached || fetchPromise;
      })
    );
    return;
  }

  if (isSameOrigin(req.url)) {
    event.respondWith(
      caches.match(req).then((cached)=>{
        if (cached) return cached;
        return fetch(req).then((res)=>{
          const copy=res.clone(); caches.open(STATIC_CACHE).then((c)=>c.put(req,copy)); return res;
        });
      })
    );
    return;
  }

  event.respondWith(fetch(req).catch(()=>caches.match(req)));
});
