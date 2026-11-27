// Service worker v13 — niente più pagine "incastrate" dopo un aggiornamento.
//
// La differenza rispetto alla v12: le PAGINE (HTML) e i dati di navigazione di
// Next (`?_rsc=`) NON vengono più messi in cache. Prima ogni pagina visitata
// finiva nella cache e, dopo una pubblicazione, il service worker poteva
// riservire HTML vecchio che puntava a file JavaScript non più esistenti:
// risultato, la schermata bianca "Application error: a client-side exception"
// che non se ne andava nemmeno ricaricando. Ora il contenuto delle pagine arriva
// sempre dalla rete; in cache restano solo i file statici (immagini, font,
// bundle con nome univoco), che non possono diventare "vecchi".

const CACHE_NAME = 'appointment-manager-v13';

const ASSETS_TO_CACHE = [
  '/manifest.json',
  '/app_icon_512.png?v=12',
];

/** Icone delle notifiche push (generate da scripts/genera_icone_notifica.js) */
const NOTIFICA_ICONA = '/notification-icon.png?v=12'; // grande, a colori (cono arancione)
const NOTIFICA_BADGE = '/notification-badge.png?v=12'; // piccola, silhouette bianca (Android)

/** True per le richieste che devono SEMPRE andare in rete (pagine e dati Next). */
function eRichiestaDiPagina(request) {
  if (request.mode === 'navigate') return true;
  const url = new URL(request.url);
  // Payload di navigazione dell'App Router
  if (url.searchParams.has('_rsc')) return true;
  // HTML servito come dato
  const accept = request.headers.get('accept') || '';
  return accept.includes('text/html') || accept.includes('text/x-component');
}

// Install: si attiva subito e mette in cache solo i file sicuri
self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS_TO_CACHE))
  );
});

// Activate: elimina TUTTE le cache vecchie (comprese quelle della v12, che
// tenevano in ostaggio le pagine) e prende il controllo delle schede aperte.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) =>
        Promise.all(
          cacheNames.map((cacheName) => {
            if (cacheName !== CACHE_NAME) {
              console.log('SW: rimuovo la cache vecchia', cacheName);
              return caches.delete(cacheName);
            }
          })
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  // Pagine e dati di navigazione: SOLO rete. Se la rete manca si prova la cache,
  // ma non si scrive mai: così una pagina vecchia non può restare al comando.
  if (eRichiestaDiPagina(event.request)) {
    event.respondWith(
      fetch(event.request).catch(() =>
        caches.match(event.request).then((risposta) => risposta || caches.match('/'))
      )
    );
    return;
  }

  // Tutto il resto (immagini, font, bundle con hash): rete, con copia in cache
  // per l'uso offline. I bundle hanno il nome che cambia a ogni build, quindi
  // non c'è rischio di servire codice vecchio a una pagina nuova.
  event.respondWith(
    fetch(event.request)
      .then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
          const responseToCache = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, responseToCache);
          });
        }
        return networkResponse;
      })
      .catch(() =>
        caches.match(event.request).then((cachedResponse) => cachedResponse || undefined)
      )
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
  // Richiesta esplicita di "ripristino" dalla pagina di emergenza
  if (event.data && event.data.type === 'PULISCI_CACHE') {
    event.waitUntil(
      caches
        .keys()
        .then((nomi) => Promise.all(nomi.map((n) => caches.delete(n))))
        .then(() => self.registration.unregister())
    );
  }
});

// ── Web Push Notifications ──────────────────────────────────
self.addEventListener('push', function (event) {
  if (!event.data) return;

  try {
    const data = event.data.json();
    const title = data.title || 'Agenda Guide';
    const options = {
      body: data.body,
      // Immagine grande: a colori, il cono arancione dell'autoscuola.
      icon: data.icon || NOTIFICA_ICONA,
      // Icona piccola (barra di stato Android): DEVE essere monocromatica bianca
      // su sfondo trasparente, altrimenti Android la mostra come quadratino bianco.
      badge: NOTIFICA_BADGE,
      data: {
        url: data.url || '/',
      },
      vibrate: [200, 100, 200],
    };

    event.waitUntil(self.registration.showNotification(title, options));
  } catch (err) {
    console.error('Push event error:', err);
  }
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();

  const urlToOpen = event.notification.data.url || '/';

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      // Se c'è già una scheda aperta la si riusa
      for (let i = 0; i < windowClients.length; i++) {
        const client = windowClients[i];
        if (client.url.includes(urlToOpen) && 'focus' in client) {
          return client.focus();
        }
      }
      // Altrimenti se ne apre una nuova
      if (clients.openWindow) {
        return clients.openWindow(urlToOpen);
      }
    })
  );
});
