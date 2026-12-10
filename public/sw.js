const STATIC_CACHE = "misapuntesu-static-v3";
const SHELL_CACHE = "misapuntesu-shell-v1";
const AUDIO_CACHE = "misapuntesu-audio-v1";
const AUDIO_CACHE_PREFIX = "misapuntesu-audio-";

const OFFLINE_DB_NAME = "misapuntesu-study-offline";
const OFFLINE_DB_VERSION = 1;
const MUTATION_QUEUE_STORE = "mutation_queue";
const SYNC_TAG = "misapuntesu-offline-sync";

const PRECACHE_ASSETS = [
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/apple-touch-icon.png",
  "/manifest.webmanifest",
];

const SHELL_PRECACHE_ROUTES = ["/offline"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    Promise.all([
      caches
        .open(STATIC_CACHE)
        .then((cache) => cache.addAll(PRECACHE_ASSETS))
        .catch(() => {}),
      caches
        .open(SHELL_CACHE)
        .then((cache) =>
          Promise.allSettled(SHELL_PRECACHE_ROUTES.map((route) => cache.add(route)))
        )
        .catch(() => {}),
    ]).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (k) =>
                k !== STATIC_CACHE &&
                k !== SHELL_CACHE &&
                !k.startsWith(AUDIO_CACHE_PREFIX)
            )
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

/**
 * Construye una respuesta 200 o 206 Partial Content a partir de un audio en caché
 * para que <audio> pueda hacer seek sin conexión en iOS Safari y Android Chrome.
 */
async function buildAudioResponseWithRange(request, cachedResponse) {
  const buffer = await cachedResponse.arrayBuffer();
  const totalBytes = buffer.byteLength;
  const contentType = cachedResponse.headers.get("Content-Type") || "audio/ogg";
  const rangeHeader = request.headers.get("range");

  if (!rangeHeader) {
    return new Response(buffer, {
      status: 200,
      statusText: "OK",
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(totalBytes),
        "Accept-Ranges": "bytes",
        "Cache-Control": "private, max-age=31536000",
      },
    });
  }

  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match) {
    return new Response(null, {
      status: 416,
      statusText: "Range Not Satisfiable",
      headers: {
        "Content-Range": `bytes */${totalBytes}`,
        "Accept-Ranges": "bytes",
      },
    });
  }

  const startStr = match[1];
  const endStr = match[2];
  let start = 0;
  let end = totalBytes - 1;

  if (startStr === "" && endStr !== "") {
    const suffixLength = Number(endStr);
    start = Math.max(0, totalBytes - suffixLength);
    end = totalBytes - 1;
  } else {
    start = Number(startStr);
    end = endStr !== "" ? Math.min(totalBytes - 1, Number(endStr)) : totalBytes - 1;
  }

  if (
    Number.isNaN(start) ||
    Number.isNaN(end) ||
    start < 0 ||
    start >= totalBytes ||
    start > end
  ) {
    return new Response(null, {
      status: 416,
      statusText: "Range Not Satisfiable",
      headers: {
        "Content-Range": `bytes */${totalBytes}`,
        "Accept-Ranges": "bytes",
      },
    });
  }

  const sliced = buffer.slice(start, end + 1);
  return new Response(sliced, {
    status: 206,
    statusText: "Partial Content",
    headers: {
      "Content-Type": contentType,
      "Content-Range": `bytes ${start}-${end}/${totalBytes}`,
      "Content-Length": String(sliced.byteLength),
      "Accept-Ranges": "bytes",
    },
  });
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Audio-cápsulas offline con soporte Range (206 Partial Content)
  if (url.pathname.startsWith("/api/audio-capsules/")) {
    event.respondWith(
      (async () => {
        const audioCache = await caches.open(AUDIO_CACHE);
        const canonicalUrl = `${url.origin}${url.pathname}`;
        const cached =
          (await audioCache.match(canonicalUrl)) || (await audioCache.match(request));
        if (cached) {
          return buildAudioResponseWithRange(request, cached);
        }
        return fetch(request);
      })()
    );
    return;
  }

  if (url.pathname.startsWith("/api/")) return;

  // Caché rápida para iconos, fondos artísticos, manifest y estáticos inmutables de Next.js
  if (
    url.pathname.startsWith("/icons/") ||
    url.pathname.startsWith("/quote-backgrounds/") ||
    url.pathname.startsWith("/_next/static/") ||
    url.pathname === "/manifest.webmanifest"
  ) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (response && response.status === 200) {
              const clone = response.clone();
              caches.open(STATIC_CACHE).then((cache) => cache.put(request, clone));
            }
            return response;
          })
      )
    );
    return;
  }

  // Navegación HTML: Network-First con caché de shell por sesión y fallback a /offline
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const contentType = response.headers.get("content-type") || "";
          if (
            response &&
            response.status === 200 &&
            !response.redirected &&
            contentType.includes("text/html") &&
            !url.pathname.startsWith("/login") &&
            !url.pathname.startsWith("/register")
          ) {
            const clone = response.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put(request, clone));
          }
          return response;
        })
        .catch(async () => {
          const shellCache = await caches.open(SHELL_CACHE);
          const exact = await shellCache.match(request);
          if (exact) return exact;
          const offlinePage = await shellCache.match("/offline");
          if (offlinePage) return offlinePage;
          const home = await shellCache.match("/");
          return home || Response.error();
        })
    );
  }
});

function openOfflineDbFromSw() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      resolve(null);
      return;
    }
    const req = indexedDB.open(OFFLINE_DB_NAME, OFFLINE_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("study_packs")) {
        const store = db.createObjectStore("study_packs", { keyPath: "packKey" });
        store.createIndex("by_subjectId", "subjectId", { unique: false });
        store.createIndex("by_updatedAt", "updatedAt", { unique: false });
      }
      if (!db.objectStoreNames.contains("study_items")) {
        const store = db.createObjectStore("study_items", { keyPath: "itemKey" });
        store.createIndex("by_packKey", "packKey", { unique: false });
        store.createIndex("by_subjectId", "subjectId", { unique: false });
        store.createIndex("by_kind", "kind", { unique: false });
      }
      if (!db.objectStoreNames.contains("drafts_local")) {
        const store = db.createObjectStore("drafts_local", { keyPath: "taskId" });
        store.createIndex("by_updatedAt", "updatedAt", { unique: false });
      }
      if (!db.objectStoreNames.contains(MUTATION_QUEUE_STORE)) {
        const store = db.createObjectStore(MUTATION_QUEUE_STORE, {
          keyPath: "idempotencyKey",
        });
        store.createIndex("by_status", "status", { unique: false });
        store.createIndex("by_createdAt", "createdAt", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function getAllQueueItemsFromSw(db) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(MUTATION_QUEUE_STORE, "readonly");
    const store = tx.objectStore(MUTATION_QUEUE_STORE);
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

function deleteQueueKeysFromSw(db, keys) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(MUTATION_QUEUE_STORE, "readwrite");
    const store = tx.objectStore(MUTATION_QUEUE_STORE);
    keys.forEach((key) => store.delete(key));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function flushOfflineMutationsFromSw() {
  let applied = 0;
  let deduplicated = 0;

  try {
    const db = await openOfflineDbFromSw();
    if (db) {
      const all = await getAllQueueItemsFromSw(db);
      const now = Date.now();
      const pending = all
        .filter((item) => item && item.status === "pending" && (item.nextRetryAt || 0) <= now)
        .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));

      if (pending.length > 0) {
        const res = await fetch("/api/offline/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            mutations: pending.map((item) => ({
              clientMutationId: item.idempotencyKey,
              type: item.type,
              payload: item.payload,
            })),
          }),
        });

        if (res.ok) {
          const data = await res.json();
          applied = Number(data?.applied || 0);
          deduplicated = Number(data?.deduplicated || 0);
          const errorIds = new Set(
            Array.isArray(data?.errors) ? data.errors.map((e) => e.clientMutationId) : []
          );
          const doneKeys = pending
            .map((item) => item.idempotencyKey)
            .filter((key) => !errorIds.has(key));
          if (doneKeys.length > 0) {
            await deleteQueueKeysFromSw(db, doneKeys);
          }
        }
      }
      db.close();
    }
  } catch {
    // Silencioso; el cliente reintentará al recuperar conexión
  }

  const clients = await self.clients.matchAll({
    type: "window",
    includeUncontrolled: true,
  });
  for (const client of clients) {
    client.postMessage({
      type: "OFFLINE_SYNC_COMPLETE",
      applied,
      deduplicated,
    });
  }
}

self.addEventListener("sync", (event) => {
  if (event.tag === SYNC_TAG) {
    event.waitUntil(flushOfflineMutationsFromSw());
  }
});

self.addEventListener("push", (event) => {
  let payload = {
    title: "MisApuntesU · Dosis Diaria",
    body: "Tienes un nuevo concepto corto y un reto de 15 segundos listo para repasar.",
    url: "/?dose=1",
    tag: "misapuntesu-daily-dose",
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
  };

  try {
    if (event.data) {
      const parsed = event.data.json();
      if (parsed && typeof parsed === "object") {
        payload = { ...payload, ...parsed };
      }
    }
  } catch {
    try {
      const txt = event.data ? event.data.text() : "";
      if (txt) payload.body = txt;
    } catch {}
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: payload.icon || "/icons/icon-192.png",
      badge: payload.badge || "/icons/icon-192.png",
      tag: payload.tag || "misapuntesu-daily-dose",
      renotify: true,
      data: { url: payload.url || "/" },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl =
    (event.notification && event.notification.data && event.notification.data.url) || "/";

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if ("focus" in client) {
            if ("navigate" in client && client.url !== targetUrl) {
              return client.navigate(targetUrl).then((c) => (c ? c.focus() : client.focus()));
            }
            return client.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      })
  );
});
