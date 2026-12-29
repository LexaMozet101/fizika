// Работа без интернета. Лежит в корне сайта; файлы курса складывает в память браузера.
//
// Файл с меткой содержимого (assets/app.js?v=1a2b3c4d) никогда не меняется, поэтому берём его из памяти сразу.
// Страницы и всё остальное сначала спрашиваем в сети, чтобы не застрять на старой версии,
// а если сети нет или она молчит, берём сохранённое.
'use strict';

const CACHE = 'fizika-v1';
const WAIT = 4000;   // столько ждём медленную сеть, если есть сохранённая копия

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

const isFont = (url) => /\/fonts\/[^/]+\.woff2$/.test(url.pathname);
const isPage = (req, url) => req.mode === 'navigate' || url.pathname.endsWith('.html') || url.pathname.endsWith('/');

// Адрес, под которым храним: страницы без «?s=mech», чтобы не плодить копии; «…/» — это index.html.
function keyFor(req, url) {
  if (!isPage(req, url)) return url.origin + url.pathname + (url.searchParams.has('v') ? `?v=${url.searchParams.get('v')}` : '');
  return url.origin + (url.pathname.endsWith('/') ? `${url.pathname}index.html` : url.pathname);
}

async function save(key, res) {
  if (!res.ok || res.status !== 200 || res.redirected) return;
  try {
    const cache = await caches.open(CACHE);
    await cache.put(key, res);
    // Новая версия файла пришла — прежние больше не нужны.
    if (key.includes('?v=')) {
      const path = key.split('?')[0];
      for (const old of await cache.keys()) if (old.url !== key && old.url.split('?')[0] === path) await cache.delete(old);
    }
  } catch (e) { /* нет места: сайт работает, просто без копии */ }
}

const isMissing = (res) => res.status === 404 || res.status >= 500;

const noPage = () => new Response('<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Нет интернета</title><body style="font:18px/1.5 sans-serif;background:#050705;color:#e8efe2;padding:32px"><h1>Нет интернета</h1><p>Эта страница ещё не сохранена. Когда появится связь, открой <a style="color:#a3ec37" href="kurs.html#bez-interneta">Курс</a> и нажми «Скачать курс».</p></body></html>',
  { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });

async function answer(e, req, url) {
  const key = keyFor(req, url);
  const marked = key.includes('?v=');
  const cache = await caches.open(CACHE);
  const exact = await cache.match(key);
  if (exact && (marked || isFont(url))) return exact;

  // Страницу каждый раз сверяем с сервером: иначе браузер ещё десять минут показывал бы вчерашнюю.
  const net = isPage(req, url) ? fetch(req, { cache: 'no-cache' }) : fetch(req);
  e.waitUntil(net.then((res) => save(key, res.clone())).catch(() => {}));

  // Прежняя версия помеченного файла годится, только когда сети нет совсем: со свежей страницей она может не сойтись.
  const saved = exact || await cache.match(key, { ignoreSearch: true });
  if (!saved) return isPage(req, url) ? net.catch(noPage) : net;
  const best = net.then((res) => (isMissing(res) ? saved : res), () => saved);
  if (marked) return best;
  return Promise.race([best, new Promise((resolve) => { setTimeout(() => resolve(saved.clone()), WAIT); })]);
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || req.headers.has('range')) return;
  if (url.pathname.endsWith('/files.json')) return;   // список файлов всегда свежий
  if (req.cache === 'reload') return;   // кнопка «Скачать курс» качает мимо памяти, иначе сохранит старое под новой меткой
  e.respondWith(answer(e, req, url));
});
