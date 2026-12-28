// Keeps a copy of the site so that it works without a network. site.mjs fills in FILES, whose hashes
// make a new version of this script, and so a new copy, whenever any page changes.
const FILES = {}; // path: hash
const VERSION = '';

// Other sites share this origin, so name our caches and leave theirs alone.
const PREFIX = 'chant-anything-';
const LIST = 'saved-files.json';

/** The previous copy, whose unchanged files need no second download. */
async function previous() {
  const names = await caches.keys();
  const name = names.findLast((name) => name.startsWith(PREFIX) && name !== PREFIX + VERSION);
  const cache = name && (await caches.open(name));
  const list = await (cache && cache.match(LIST));
  return { cache, files: list ? await list.json() : {} };
}

async function save() {
  const cache = await caches.open(PREFIX + VERSION);
  const old = await previous();
  await Promise.all(
    Object.entries(FILES).map(async ([path, integrity]) => {
      const kept = old.files[path] === integrity && (await old.cache.match(path));
      // The hash refuses a file from another version, as may turn up while the site is being
      // published. The browser then tries again on a later visit.
      const file = kept || (await fetch(path, { cache: 'reload', integrity }));
      if (!file.ok) throw new Error(`${path}: ${file.status}`);
      await cache.put(path, file);
    }),
  );
  await cache.put(LIST, Response.json(FILES));
}

async function forget() {
  for (const name of await caches.keys()) {
    if (name.startsWith(PREFIX) && name !== PREFIX + VERSION) await caches.delete(name);
  }
  await self.clients.claim();
}

async function answer(request) {
  // Opening a cache would bring it back if a newer version had just deleted it.
  const cacheName = PREFIX + VERSION;
  const saved = await caches.match(request, { cacheName, ignoreSearch: true });
  if (saved) return saved;
  try {
    return await fetch(request);
  } catch (error) {
    const missing = request.mode === 'navigate' && (await caches.match('404.html', { cacheName }));
    if (missing) return missing;
    throw error;
  }
}

self.addEventListener('install', (event) =>
  event.waitUntil(
    save().catch(async (error) => {
      await caches.delete(PREFIX + VERSION);
      throw error;
    }),
  ),
);
self.addEventListener('activate', (event) => event.waitUntil(forget()));
self.addEventListener('message', (event) => {
  if (event.data === 'take over') self.skipWaiting();
});
self.addEventListener('fetch', (event) => {
  const { method, url } = event.request;
  if (method === 'GET' && url.startsWith(self.registration.scope)) {
    event.respondWith(answer(event.request));
  }
});
