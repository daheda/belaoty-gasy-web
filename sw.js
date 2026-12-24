// Belaoty Gasy - service worker: the game opens without a connection once it has been loaded.
// Network first: when online, the newest version is always used. (Filled in by vite.config.ts.)
const NAME = 'belotte-gasy-0.12.1-1u7roo3';
const FILES = ["./","manifest.webmanifest","icon.svg","icon-192.png","icon-512.png","fonts/AtkinsonHyperlegible-Bold.ttf","assets/index-BORRkOE2.js","assets/index-BXQgCpxD.css","assets/worker-Rx1DD8cW.js","assets/belotte-core-dMopNaUm.wasm"];
const PATIENCE = 4000; // ms for a slow network, before the saved copy is used

// The browser's own cache may keep a file for as long as the host allows: 'no-cache' always asks the host whether it is still the newest.
const FRESH = { cache: 'no-cache' };
// Some browsers refuse a page's request with anything changed (its mode is 'navigate'): the page is asked for by its address.
const ask = (r) => (r.mode === 'navigate' ? fetch(r.url, { ...FRESH, credentials: 'same-origin', redirect: 'manual' }) : fetch(r, FRESH));
// './' is the page. It is only saved beside its own files: a newer one comes with its own worker, which saves all of them together.
// Without any file in assets/ it isn't the game: a host may answer with a page of its own.
const isOurs = (html) => { const names = html.match(/assets\/[\w.-]+/g) ?? []; return names.length > 0 && names.every((f) => FILES.includes(f)); };
const copies = async () => (await caches.keys()).filter((k) => k.startsWith('belotte-gasy-')); // the oldest first

// The page is saved last: a copy that has it is whole. If the host still gives an older page, in the middle of publishing, nothing is
// kept and the version before stays; the browser tries again at the next visit.
async function save() {
  await caches.delete(NAME); // from an earlier try, or this version again after going back: it becomes the newest
  try {
    const c = await caches.open(NAME), page = await fetch('./', FRESH);
    if (!page.ok || !isOurs(await page.clone().text())) throw new Error('not the page of this version');
    await c.addAll(FILES.filter((f) => f !== './').map((f) => new Request(f, FRESH)));
    await c.put('./', page);
  } catch (e) { await caches.delete(NAME); throw e; }
}
// A tab may still show the version before, and need its files: the newest whole copy but this one stays until the next update.
async function tidy() {
  const others = (await copies()).filter((k) => k !== NAME), whole = [];
  for (const k of others) if (await (await caches.open(k)).match('./')) whole.push(k);
  await Promise.all(others.filter((k) => k !== whole.at(-1)).map((k) => caches.delete(k)));
}
async function find(request, page, asset) {
  const own = await (await caches.open(NAME)).match(page ? './' : request, { ignoreSearch: true });
  if (own || !asset) return own;
  for (const k of await copies()) { const other = await (await caches.open(k)).match(request); if (other) return other; }
}

self.addEventListener('install', (e) => { e.waitUntil(save().then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(tidy().then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url), home = new URL('./', self.location.href);
  if (e.request.method !== 'GET' || url.origin !== home.origin) return;
  const page = e.request.mode === 'navigate', main = page && /^(index\.html)?$/.test(url.pathname.replace(home.pathname, ''));
  const asset = url.pathname.startsWith(`${home.pathname}assets/`), saved = find(e.request, page, asset).catch(() => undefined);
  let copy = null; // of a new page, taken before the browser reads it
  const answer = (async () => {
    // A file in assets/ has its contents in its name: the saved one is always right.
    if (asset) { const own = await saved; if (own) return own; }
    const a = await ask(e.request);
    if (main && a.ok) copy = a.clone();
    return a;
  })();
  const keep = async () => {
    await answer;
    if (copy && isOurs(await copy.clone().text())) await (await caches.open(NAME)).put('./', copy);
  };
  e.waitUntil(keep().catch(() => {}));
  e.respondWith((async () => {
    let timer;
    const late = new Promise((done) => { timer = setTimeout(() => done(saved), PATIENCE); });
    try { return (await Promise.race([answer, late])) ?? (await answer); } // nothing saved: wait for the network
    catch { return (await saved) ?? Response.error(); }
    finally { clearTimeout(timer); }
  })());
});
