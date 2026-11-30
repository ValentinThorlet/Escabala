// Service worker: guarda la app en el celular para que abra SIN internet.
// Si cambiás algún archivo de la app, subí el número de VERSION.
const VERSION = "escabala-v20";
const ARCHIVOS = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./iconos.js",
  "./datos.js",
  "./db-local.js",
  "./db-firebase.js",
  "./firebase-config.js",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/apple-touch-icon.png",
  "./icons/logo.png",
  "./vendor/firebase-app.js",
  "./vendor/firebase-firestore.js",
  "./vendor/firebase-auth.js",
  "./vendor/xlsx.mini.min.js",
  "./img/equipo-boca.jpg",
  "./img/equipo-river.jpg",
  "./img/equipo-argentina.jpg",
  "./fuentes/barlow-condensed-latin-600-normal.woff2",
  "./fuentes/barlow-condensed-latin-700-normal.woff2",
  "./fuentes/barlow-condensed-latin-800-normal.woff2",
  "./fuentes/barlow-latin-400-normal.woff2",
  "./fuentes/barlow-latin-500-normal.woff2",
  "./fuentes/barlow-latin-600-normal.woff2",
  "./fuentes/barlow-latin-700-normal.woff2",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(ARCHIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Primero intenta internet (para tener siempre la última versión);
// si no hay señal, usa lo guardado. Solo para archivos de la propia app.
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((resp) => {
        if (resp.ok) {
          const copia = resp.clone();
          caches.open(VERSION).then((c) => c.put(e.request, copia));
        }
        return resp;
      })
      .catch(() =>
        caches.match(e.request, { ignoreSearch: true })
          .then((r) => r || (e.request.mode === "navigate" ? caches.match("./index.html") : undefined))
      )
  );
});
