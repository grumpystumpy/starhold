/**
 * Public shell only. Never caches /api, cookies, or player state.
 * Does not reload the page. A newer worker waits until the next visit
 * unless the page itself reloads after the fleet screen is closed.
 */
export const CACHE_NAME = "starhold-shell-v1";
export const CACHE_PREFIX = "starhold-shell-";
export const MAX_CACHE_ENTRIES = 24;

const PRECACHE = [
  "/index.html",
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-512-maskable.png",
  "/icons/apple-touch-icon.png",
];

/** @returns {"bypass" | "network-first" | "cache-first"} */
export function classifyRequest(rawUrl, origin) {
  let url;
  try {
    url = new URL(rawUrl, origin);
  } catch {
    return "bypass";
  }
  if (url.origin !== origin) return "bypass";
  const path = url.pathname;
  if (path === "/api" || path.startsWith("/api/") || path === "/mcp") return "bypass";
  if (path === "/" || path === "/index.html" || path === "/manifest.webmanifest") {
    return "network-first";
  }
  if (path.startsWith("/icons/") && path.endsWith(".png")) return "cache-first";
  if (/^\/assets\/[^/]+\.(js|css)$/.test(path)) return "cache-first";
  return "bypass";
}

/** One cache key for the document so query strings (player ids) are never stored. */
export function documentCacheUrl(origin) {
  return `${origin}/index.html`;
}

export function networkFirstCacheUrl(rawUrl, origin) {
  const url = new URL(rawUrl, origin);
  if (url.pathname === "/manifest.webmanifest") {
    return `${origin}/manifest.webmanifest`;
  }
  return documentCacheUrl(origin);
}

export function obsoleteCacheNames(names, current = CACHE_NAME) {
  return names.filter((name) => name.startsWith(CACHE_PREFIX) && name !== current);
}

async function trimCache(cache) {
  const keys = await cache.keys();
  if (keys.length <= MAX_CACHE_ENTRIES) return;
  let overflow = keys.length - MAX_CACHE_ENTRIES;
  for (const req of keys) {
    if (overflow <= 0) break;
    const path = new URL(req.url).pathname;
    if (path === "/index.html" || path === "/manifest.webmanifest") continue;
    if (path.startsWith("/icons/")) continue;
    await cache.delete(req);
    overflow -= 1;
  }
}

async function store(cache, key, response) {
  if (!response || !response.ok || response.type !== "basic") return;
  if (response.headers.get("set-cookie")) return;
  await cache.put(key, response.clone());
  await trimCache(cache);
}

async function networkFirst(request, origin) {
  const cache = await caches.open(CACHE_NAME);
  const url = new URL(request.url);
  const isDocument = url.pathname === "/" || url.pathname === "/index.html";
  const key = networkFirstCacheUrl(request.url, origin);
  try {
    const response = await fetch(request);
    await store(cache, key, response);
    return response;
  } catch {
    const cached =
      (await cache.match(key)) ?? (isDocument ? await cache.match("/index.html") : undefined);
    if (cached) return cached;
    return new Response(
      "Offline. Starhold needs a connection and does not play from this device.",
      { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } },
    );
  }
}

export { networkFirst };

const SHOWN_DB = "starhold-push-shown";
const SHOWN_STORE = "keys";
const SHOWN_KEEP_MS = 8 * 24 * 60 * 60 * 1000;
const shownMemory = new Set();

function idbRequest(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function openShownDb() {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    let request;
    try {
      request = indexedDB.open(SHOWN_DB, 1);
    } catch {
      resolve(null);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(SHOWN_STORE)) db.createObjectStore(SHOWN_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });
}

async function persistedShown(key) {
  try {
    const db = await openShownDb();
    if (!db) return false;
    const exp = await idbRequest(db.transaction(SHOWN_STORE).objectStore(SHOWN_STORE).get(key));
    return typeof exp === "number" && exp > Date.now();
  } catch {
    return false;
  }
}

async function persistShown(key) {
  try {
    const db = await openShownDb();
    if (!db) return;
    await idbRequest(
      db.transaction(SHOWN_STORE, "readwrite").objectStore(SHOWN_STORE).put(Date.now() + SHOWN_KEEP_MS, key),
    );
  } catch {
    /* this worker still remembers the key */
  }
}

async function claimPushShown(key, shown) {
  if (shown && typeof shown.claim === "function") return shown.claim(key);
  if (shownMemory.has(key)) return false;
  shownMemory.add(key);
  if (await persistedShown(key)) return false;
  await persistShown(key);
  return true;
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  await store(cache, request, response);
  return response;
}

export async function onPush(event, deps = {}) {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const registration = deps.registration;
  let alerts = [];
  try {
    const response = await fetchImpl("/api/push/pending", { credentials: "include" });
    if (response && response.ok) {
      const data = await response.json();
      if (data && Array.isArray(data.alerts)) alerts = data.alerts;
    }
  } catch {
    alerts = [];
  }
  const notify =
    deps.showNotification ??
    (registration && typeof registration.showNotification === "function"
      ? registration.showNotification.bind(registration)
      : null);
  if (!notify) return;
  if (alerts.length === 0) {
    alerts = [{ title: "Starhold", body: "Open Starhold", dedupeKey: "starhold" }];
  } else {
    const fresh = [];
    for (const alert of alerts) {
      const key = String((alert && alert.dedupeKey) || "");
      if (!key || (await claimPushShown(key, deps.shown))) fresh.push(alert);
    }
    alerts = fresh;
  }
  if (alerts.length === 0) return;
  await Promise.all(
    alerts.map((alert) =>
      notify(alert.title || "Starhold", {
        body: alert.body || "Open Starhold",
        tag: String(alert.dedupeKey || "starhold").slice(0, 32),
        data: { url: "/" },
      }),
    ),
  );
}

export function onNotificationClick(event, deps = {}) {
  if (event?.notification && typeof event.notification.close === "function") {
    event.notification.close();
  }
  const clients = deps.clients;
  const origin = deps.origin ?? "";
  const done = (async () => {
    const list = clients ? await clients.matchAll({ type: "window", includeUncontrolled: true }) : [];
    for (const client of list) {
      const url = typeof client.url === "string" ? client.url : "";
      if (origin && !url.startsWith(origin)) continue;
      if (typeof client.focus === "function") {
        await client.focus();
        return;
      }
    }
    if (clients && typeof clients.openWindow === "function") await clients.openWindow("/");
  })();
  if (event && typeof event.waitUntil === "function") event.waitUntil(done);
  return done;
}

const workerGlobal = globalThis;
const inWorker =
  typeof workerGlobal.ServiceWorkerGlobalScope === "function" &&
  workerGlobal instanceof workerGlobal.ServiceWorkerGlobalScope;

if (inWorker) {
  const worker = workerGlobal;
  worker.addEventListener("install", (event) => {
    event.waitUntil(
      caches
        .open(CACHE_NAME)
        .then((cache) => cache.addAll(PRECACHE))
        .then(() => worker.skipWaiting()),
    );
  });

  worker.addEventListener("activate", (event) => {
    event.waitUntil(
      caches.keys().then((names) =>
        Promise.all(obsoleteCacheNames(names).map((name) => caches.delete(name))),
      ),
    );
  });

  worker.addEventListener("fetch", (event) => {
    const request = event.request;
    if (request.method !== "GET") return;
    const kind = classifyRequest(request.url, worker.location.origin);
    if (kind === "bypass") return;
    if (kind === "network-first") {
      event.respondWith(networkFirst(request, worker.location.origin));
      return;
    }
    event.respondWith(cacheFirst(request));
  });

  worker.addEventListener("push", (event) => {
    event.waitUntil(onPush(event, { registration: worker.registration }));
  });

  worker.addEventListener("notificationclick", (event) => {
    onNotificationClick(event, { clients: worker.clients, origin: worker.location.origin });
  });
}
