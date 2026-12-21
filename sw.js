// Gear Check service worker: app shell cache, network-first for pages, never caches API calls.
const CACHE = "gearcheck-v47";
const SHELL = ["./", "index.html", "borrow.html", "css/app.css", "js/app.js", "js/borrow.js", "js/config.js",
  "crew.html", "hire.html", "js/workflow.js", "js/labels-unique.js","js/labels-bold.js", "js/crew.js", "js/hire.js", "js/brand.js", "js/picker.js", "js/line-ui.js", "js/cal-ui.js", "js/site.js", "css/crew.css", "css/borrow.css",
  "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.hostname.endsWith("supabase.co")) return;
  const sameOrigin = u.origin === location.origin;
  e.respondWith(fetch(sameOrigin ? new Request(e.request, { cache: "no-cache" }) : e.request).then(r => {
    if (r.ok && (sameOrigin || /cdnjs|jsdelivr|fonts\.(googleapis|gstatic)/.test(u.hostname))) { const cp = r.clone(); caches.open(CACHE).then(c => c.put(e.request, cp)); }
    return r;
  }).catch(() => caches.match(e.request).then(m => m || (e.request.mode === "navigate" ? caches.match("index.html") : undefined))));
});

