// «Насквозь»: одна прокрутка ведёт через девять миров. Один цикл отрисовки, без библиотек.
(() => {
  'use strict';
  const $ = (i) => document.getElementById(i), root = document.documentElement, SITE = 'kurs.html#sec-';
  const W = [
    { id: 'mech', nm: 'Чёрная дыра', sec: 'Механика', w: 2.7e11, act: 'Скормить ей заголовок', tint: [1.3, .62, .22] },
    { id: 'mag', nm: 'Солнце', sec: 'Магнетизм', w: 2.4e9, act: 'Вызвать вспышку', tint: [1.4, .6, .15] },
    { id: 'el', nm: 'Гроза', sec: 'Электричество', w: 5e3, act: 'Ударить молнией', tap: 1, tint: [.6, .7, 1.4] },
    { id: 'osc', nm: 'Океан', sec: 'Колебания и волны', w: 60, act: 'Поднять шторм', tint: [.35, .8, .9] },
    { id: 'opt', nm: 'Капля', sec: 'Оптика', w: 5e-3, act: 'Зажечь радугу', tint: [.8, 1, 1.1] },
    { id: 'em', nm: 'Свет', sec: 'Электромагнитные волны', w: 3e-6, act: 'Включить белый свет', tint: [.5, 1.3, .4] },
    { id: 'mol', nm: 'Вода', sec: 'Молекулярная физика', w: 3.4e-9, act: 'Греть', tint: [.35, .85, 1.3] },
    { id: 'q', nm: 'Атом', sec: 'Квантовая физика', w: 6e-10, act: 'Измерить электрон', tap: 1, tint: [.6, 1.3, .3] },
    { id: 'nuc', nm: 'Ядро', sec: 'Ядерная физика', w: 1e-14, act: 'Сдавить ядра', tint: [1.4, .5, .3] }];
  document.querySelectorAll('[data-motion]').forEach((b) => b.addEventListener('click', () => { try { localStorage.setItem('fizika.motion', b.dataset.motion); } catch (e) { /* хранилище закрыто */ } scrollTo(0, 0); if (b.dataset.motion === 'on' && window.WebGL2RenderingContext) { root.className = 'live'; boot(); } else location.search = '?motion=off'; }));
  try { if (/"topics":\{"/.test(localStorage.getItem('fizika.progress') || '')) document.querySelector('[data-kurs-btn]').textContent = 'Продолжить курс'; } catch (e) { /* хранилище закрыто */ }
  $('menu').innerHTML = W.map((s, i) => `<li><a href="${SITE}${s.id}" data-i="${i}">${s.sec}</a><span>${s.nm.toLowerCase()}</span></li>`).join('');
  let booted = false; if (root.classList.contains('live')) boot();
  function boot() { if (booted) return; booted = true; // запуск без перезагрузки, работает и там, где хранилище закрыто
  const canvas = $('gl'), K = window.GLKIT(canvas), still = () => { root.className = 'still'; }; if (!K) { still(); return; }
  const phone = Math.min(innerWidth, innerHeight) < 620 && matchMedia('(pointer:coarse)').matches || innerWidth < 700, scenes = window.SCENES.map(() => null), n = W.length, clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  const make = (i) => (scenes[i] = scenes[i] || window.SCENES[i](K, phone)); make(0);
  let padPx = 24, vw = 0, vh = 0, q = 1, S = 1, span = 1, pos = 0, goal = 0, now = 0, shake = 0, press = false, stopped = false, menu = -1; const track = $('track'), end = $('end'), O = [0, 0], M = [0, 0], T = [0, 0], st = W.map(() => ({ hold: 0, done: false, note: '' })), snd = window.SOUND ? window.SOUND() : null;
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); stopped = true; still(); });
  function size() { const w = innerWidth, h = $('stage').clientHeight; if (w === vw && Math.abs(h - vh) < 90 && vh) { vh = h; } vw = w; vh = h; const d = Math.min(devicePixelRatio || 1, phone ? 2 : 1.5); canvas.width = Math.round(w * d); canvas.height = Math.round(h * d); const budget = (phone ? 6e5 : 2.1e6) * q; padPx = parseFloat(getComputedStyle($('s1').querySelector('.say')).left) || 24; S = Math.min(1, Math.sqrt(budget / (canvas.width * canvas.height))); K.resize(canvas.width, canvas.height, S); span = track.offsetHeight / n; if (scenes[0]) scenes[0].refont(); O[0] = vw > vh * 1.05 ? .30 * Math.min(1, vw / vh / 1.6) : 0; O[1] = vw > vh * 1.05 ? .03 : .20; }
  const unit = () => Math.min(vh, vw * 1.35);
  const base = (p, hold) => { const rw = K.A.w, rh = K.A.h, k = rw / vw, wide = vw > vh * 1.05; return { uRes: [rw, rh], uS: unit() * k, uT: now, uP: p, uH: hold, uM: M, uO: O, uK: (phone ? .3 : 1) * clamp(q * 1.1, .3, 1), phone: !wide, pad: padPx / unit(), floor: (wide ? 92 : 112) / unit() }; };

  /* ---------- подписи ---------- */
  const secs = W.map((s, i) => $(`s${i + 1}`)), rail = $('rail'); rail.innerHTML = W.map((s, i) => `<li><button type="button" data-i="${i}"><span>${s.nm}</span><i></i></button></li>`).join(''); const rb = [...rail.querySelectorAll('button')]; rb.forEach((b) => b.addEventListener('click', () => scrollTo({ top: (+b.dataset.i + .3) * span, behavior: 'smooth' })));
  const num = (x) => (x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(0) : x.toFixed(1).replace(/\.0$/, '')).replace('.', ','), len = (m) => { for (const [k, u] of [[1e12, 'млрд км'], [1e9, 'млн км'], [1e6, 'тыс. км'], [1e3, 'км'], [1, 'м'], [1e-2, 'см'], [1e-3, 'мм'], [1e-6, 'мкм'], [1e-9, 'нм'], [1e-12, 'пм'], [1e-15, 'фм']]) if (m >= k * .9995) return `${num(m / k)} ${u}`; return `${num(m / 1e-15)} фм`; };
  let wt = '', nt = '', cur = -1; const lw = W.map((s) => Math.log10(s.w));
  function hud(i, p) { const s = clamp(pos, 0, n - .001), a = Math.floor(s), f = s - a, L = lw[a] + (a < n - 1 ? (lw[a + 1] - lw[a]) * ss(.74, 1, f) : 0) - .12 * Math.min(f, .74), t = len(10 ** L); if (t !== wt) $('width').textContent = wt = t; const note = st[i].note || ''; if (note !== nt) $('note').textContent = nt = note; if (i !== cur) { cur = i; rb.forEach((b, k) => (k === i ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current'))); root.style.setProperty('--tint', `rgb(${W[i].tint.map((c) => Math.round(clamp(c / 1.4) * 255)).join(' ')})`); }
    const hb = holds[i], hv = st[i].hold; if (!W[i].tap && hb._h !== hv) { hb._h = hv; hb.style.setProperty('--h', hv.toFixed(3)); } secs.forEach((el, k) => { const d = pos - k, o = k === 0 ? 1 - ss(.10, .34, d) : ss(-.10, .04, d) * (k === n - 1 ? 1 : 1 - ss(.62, .80, d)), on = o > .01 && endK < .5; if (el._on !== on) { el._on = on; el.classList.toggle('on', on); el.inert = !on; } if (on) { el.style.opacity = o.toFixed(3); el.style.transform = `scale(${(d < .04 ? 1 - .10 * (1 - ss(-.10, .04, d)) * (k ? 1 : 0) : 1 + .35 * ss(k ? .62 : .10, k ? .80 : .34, d)).toFixed(4)})`; } }); void p; }
  function done(i) { if (st[i].done) return; st[i].done = true; rb[i].classList.add('ok'); $('menu').children[i].classList.add('ok'); if (snd) snd.play('ok'); const c = st.filter((s) => s.done).length; $('score').textContent = c === n ? 'Ты запустил все девять явлений. Уважение.' : `Ты запустил ${c} ${c === 1 ? 'явление' : c < 5 ? 'явления' : 'явлений'} из девяти. Непройденные отмечены пустым кружком, вернись за ними.`; }

  /* ---------- рука ---------- */
  const at = (e) => { const u = unit(); T[0] = (e.clientX - vw / 2) / u; T[1] = (vh / 2 - e.clientY) / u; seen = now; }; let seen = -99, timer = 0; const holds = W.map((w, i) => document.querySelector(`[data-act="${i}"]`)); const cx = () => clamp(Math.round(pos - .34), 0, n - 1), active = () => clamp(Math.floor(pos + .12), 0, n - 1);
  addEventListener('pointermove', at, { passive: true });
  const down = (e) => { if (e.button) return; at(e); clearTimeout(timer); timer = setTimeout(() => { press = true; }, e.pointerType === 'touch' ? 130 : 0); }, up = () => { clearTimeout(timer); press = false; }; $('stage').addEventListener('pointerdown', (e) => { if (!e.target.closest('a,button')) down(e); }); addEventListener('pointerup', up); addEventListener('pointercancel', up); addEventListener('blur', up); $('stage').addEventListener('contextmenu', (e) => { if (!e.target.closest('a')) e.preventDefault(); });
  const tap = (i) => { const sc = scenes[i]; if (sc && sc.tap && sc.ready()) sc.tap(ctx(i, 0), base(0, 0)); };
  $('stage').addEventListener('click', (e) => { const i = active(); if (e.target.closest('a,button') || !W[i].tap) return; at(e); M[0] = T[0]; M[1] = T[1]; tap(i); });
  document.querySelectorAll('[data-act]').forEach((b) => { const i = +b.dataset.act; if (W[i].tap) b.addEventListener('click', () => { if (i === 2) { M[0] = T[0] = (Math.random() - .3) * vw / unit() * .6; M[1] = T[1] = -.2 + Math.random() * .2; } tap(i); }); else { b.addEventListener('pointerdown', () => { press = true; }); b.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); press = true; } }); b.addEventListener('keyup', up); b.addEventListener('blur', up); } });
  if ($('sound')) $('sound').addEventListener('click', () => { const on = snd.toggle(); $('sound').setAttribute('aria-pressed', on); $('sound').textContent = on ? 'Звук включён' : 'Включить звук'; });
  document.querySelectorAll('#menu a').forEach((a) => { const f = () => { menu = +a.dataset.i; }; a.addEventListener('pointerenter', f); a.addEventListener('focus', f); });

  /* ---------- кадр ---------- */
  let endK = 0; function ctx(i, dt) { const s = st[i]; return { t: now, dt, hold: s.hold, press: press && i === active(), active: i === active() && endK < .5, seen: now - seen < 6, shake: (k) => { shake = Math.max(shake, k); if (k > .8 && navigator.vibrate) navigator.vibrate(Math.round(k * 50)); }, sound: (nm, v) => { if (snd && i === active()) snd.play(nm, v); }, done: () => done(i), set note(v) { s.note = v; }, set tone(v) { s.tone = v; } }; }
  function render(i, p, dt, target) { const sc = scenes[i] || make(i); K.bind(target); K.blend(); if (!sc.ready()) return null; const b = base(p, st[i].hold); sc.draw(b, ctx(i, dt)); return sc.focus(b); }
  let last = 0, first = true, slow = [], warm = 1, bgA = 8, bgB = 8, bgK = 1, frames = 0;
  function frame(ms) { if (stopped) return; requestAnimationFrame(frame); if (document.hidden) { last = ms; return; } const raw = (ms - last) / 1e3; last = ms; const dt = clamp(raw, .001, .05); now += dt; frames++;
    if (raw < .25 && frames > 40) { slow.push(raw); if (slow.length >= 40) { const m = slow.sort((a, z) => a - z)[20]; slow = []; if (m > .0225 && q > .22) { q *= m > .034 ? .62 : .8; size(); } } }
    if (warm < n && frames % 12 === 0 && scenes[warm - 1].ready()) make(warm++); else if (warm === n && frames % 20 === 0 && scenes[7].prepare) scenes[7].prepare();
    goal = clamp(scrollY / span, 0, n); pos = first ? goal : pos + (goal - pos) * (1 - Math.exp(-dt * 8)); if (Math.abs(pos - goal) < 1e-5) pos = goal; first = false; const k = 1 - Math.exp(-dt * 9); M[0] += (T[0] - M[0]) * k; M[1] += (T[1] - M[1]) * k; const act = active();
    st.forEach((s, i) => { const on = press && i === act && endK < .5 && !W[i].tap; s.hold = clamp(s.hold + (on ? dt / 1.5 : -dt / 1.1)); });
    endK = clamp((scrollY + vh - end.offsetTop) / (vh * .8)); shake *= Math.exp(-dt * 5.5); canvas.style.transform = shake > .01 ? `translate(${((Math.random() - .5) * shake * 16).toFixed(1)}px,${((Math.random() - .5) * shake * 16).toFixed(1)}px) scale(1.012)` : '';
    let src = K.A, flash = 0, ab = 0, dim = 1;
    if (endK > .55) { const w = menu < 0 ? 8 : menu; if (w !== bgB && bgK >= 1) { bgA = bgB; bgB = w; bgK = 0; } bgK = Math.min(1, bgK + dt * 1.5); if (bgK < 1) { const f = render(bgA, .3, dt, K.A) || [0, 0]; render(bgB, .1, dt, K.B); K.blend(); src = K.mix(base(0, 0), bgK, f, W[bgB].tint); } else render(bgB, .2, dt, K.A); dim = 1 - .62 * ss(.4, 1, endK); }
    else { const s = clamp(pos, 0, n - .0001), i = Math.floor(s), f = s - i, z = i < n - 1 ? clamp((f - .74) / .26) : 0; const F = render(i, f, dt, K.A); if (z > 0) { render(i + 1, (f - 1) * .8, dt, K.B); K.blend(); src = K.mix(base(0, 0), z, F || [0, 0], W[i + 1].tint); ab = Math.sin(z * Math.PI); } if (i === 8 && scenes[8]) flash = scenes[8].flash; dim = 1 - .62 * ss(.4, 1, endK); hud(cx(), f); }
    if (endK > .5) hud(n - 1, 0); $('ui').style.opacity = ((1 - ss(.15, .5, endK)) * (1 - ss(.04, .3, flash))).toFixed(3); K.finish(src, now, { uFlash: flash, uAb: ab + Math.min(1, shake * .5), uDim: dim }); root.classList.toggle('moved', pos > .06); root.classList.toggle('ending', endK > .6); if (snd) snd.update(act, st[act], endK, now); }
  window.__d = { set(p) { scrollTo(0, p * span); pos = goal = p; first = true; }, st, scenes, get q() { return q; }, get S() { return S; }, press(v) { press = v; }, tap, T, seen() { seen = now; }, ready: () => scenes.map((s) => !!s && s.ready()), get pos() { return pos; } };
  const go = () => { size(); addEventListener('resize', size); requestAnimationFrame((t) => { last = t; frame(t); }); }; Promise.race([document.fonts.load('700 100px Oswald', 'Физика'), new Promise((r) => setTimeout(r, 1500))]).then(go); document.fonts.ready.then(() => scenes[0].refont());
  }
})();
