// Vanilla service worker for awesumgram. Bump CACHE_NAME on any layout change
// (iOS holds onto old SWs aggressively).
const CACHE_NAME = "awesumgram-v1"
const PRECACHE = ["/"]

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE))
      .catch(() => undefined),
  )
  self.skipWaiting()
})

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  )
})

const isPassthrough = (url) =>
  url.pathname.startsWith("/api/") ||
  url.pathname.startsWith("/xrpc/") ||
  url.pathname.startsWith("/admin") ||
  url.pathname.startsWith("/_next/data/") ||
  url.search.includes("_rsc=")

self.addEventListener("fetch", (event) => {
  const request = event.request
  if (request.method !== "GET") return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (isPassthrough(url)) return

  // Navigations: network-first, fall back to cached HTML, then "/" shell.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((res) => {
          const copy = res.clone()
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy))
          return res
        })
        .catch(() =>
          caches.match(request).then((cached) => cached || caches.match("/")),
        ),
    )
    return
  }

  // Static / assets: stale-while-revalidate.
  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request)
        .then((res) => {
          if (res && res.status === 200 && res.type === "basic") {
            const copy = res.clone()
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy))
          }
          return res
        })
        .catch(() => cached)
      return cached || network
    }),
  )
})
