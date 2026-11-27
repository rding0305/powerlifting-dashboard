// Service worker: makes the app installable and lets it open with no signal (a basement gym).
// It caches only the app itself, never /api: training data always comes from the server, so
// nothing personal is ever kept in this cache.
//  - Pages: network first, falling back to the cached app shell when offline.
//  - /assets/*: cache first (file names carry a content hash, so a cached file never goes stale).
// It also shows the morning workout reminder the server pushes (spec part 7), and opens Today
// when it's tapped.
// Bump VERSION to drop old caches.
var VERSION = 'v1';
var SHELL = 'shell-' + VERSION;
var ASSETS = 'assets-' + VERSION;

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches
      .open(SHELL)
      .then(function (cache) {
        return cache.addAll(['/', '/theme.js', '/manifest.webmanifest', '/icon-192.png']);
      })
      .then(function () {
        return self.skipWaiting();
      }),
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches
      .keys()
      .then(function (keys) {
        return Promise.all(
          keys
            .filter(function (k) {
              return k !== SHELL && k !== ASSETS;
            })
            .map(function (k) {
              return caches.delete(k);
            }),
        );
      })
      .then(function () {
        return self.clients.claim();
      }),
  );
});

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (request.method !== 'GET') return;
  var url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.indexOf('/api/') === 0) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then(function (response) {
          if (response.ok) {
            var copy = response.clone();
            caches.open(SHELL).then(function (cache) {
              cache.put('/', copy);
            });
          }
          return response;
        })
        .catch(function () {
          return caches.match('/');
        }),
    );
    return;
  }

  if (url.pathname.indexOf('/assets/') === 0) {
    event.respondWith(
      caches.match(request).then(function (cached) {
        return (
          cached ||
          fetch(request).then(function (response) {
            if (response.ok) {
              var copy = response.clone();
              caches.open(ASSETS).then(function (cache) {
                cache.put(request, copy);
              });
            }
            return response;
          })
        );
      }),
    );
  }
});

self.addEventListener('push', function (event) {
  var message = { title: 'Workout today', body: 'Open Today to see the plan.', url: '/today' };
  try {
    if (event.data) message = Object.assign(message, event.data.json());
  } catch {
    // Not JSON: keep the plain reminder.
  }
  event.waitUntil(
    self.registration.showNotification(message.title, {
      body: message.body,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: 'workout-reminder',
      data: { url: message.url },
    }),
  );
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  var path = (event.notification.data && event.notification.data.url) || '/today';
  // Only ever our own pages.
  var target = new URL(path, self.location.origin);
  if (target.origin !== self.location.origin) target = new URL('/today', self.location.origin);
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
      for (var client of list) {
        if (new URL(client.url).origin === self.location.origin && 'focus' in client) {
          // navigate() refuses a window this worker doesn't control: then open a fresh one.
          return client
            .navigate(target.href)
            .then(function (c) {
              return (c || client).focus();
            })
            .catch(function () {
              return self.clients.openWindow(target.href);
            });
        }
      }
      return self.clients.openWindow(target.href);
    }),
  );
});
