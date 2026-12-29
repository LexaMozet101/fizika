/* core.js */
// Общие помощники. Работают и в браузере, и в сборке (node), поэтому без DOM.
(function (g) {
  'use strict';

  // tex`...` сохраняет обратные слэши: tex`\frac{a}{b}`.
  const tex = String.raw;

  const SUP = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };

  // Разложить число на мантиссу и порядок, если оно очень большое или маленькое.
  function split(x, sig) {
    if (!isFinite(x)) return { m: String(x), e: 0 };
    if (x === 0) return { m: '0', e: 0 };
    const ax = Math.abs(x);
    if (ax >= 1e5 || ax < 1e-3) {
      let e = Math.floor(Math.log10(ax));
      let m = Number((x / Math.pow(10, e)).toPrecision(sig));
      if (Math.abs(m) >= 10) { e += 1; m = Number((m / 10).toPrecision(sig)); }
      return { m: String(m), e };
    }
    // Number(...) убирает лишние нули: 2.50 → 2.5, 1534 при sig=3 → 1530.
    const m = Number(x.toPrecision(sig));
    if (Math.abs(m) >= 1e5) return split(m, sig);
    return { m: String(m), e: 0 };
  }

  // Число для формулы KaTeX: 9{,}8 или 1{,}6\cdot10^{-19}.
  function num(x, sig = 3) {
    const { m, e } = split(x, sig);
    const body = m.replace('.', '{,}');
    return e === 0 ? body : `${body}\\cdot10^{${e}}`;
  }

  // Число для обычного текста: 9,8 или 1,6·10⁻¹⁹.
  function fmt(x, sig = 3) {
    const { m, e } = split(x, sig);
    const body = m.replace('-', '−').replace('.', ',');
    if (e === 0) return body;
    const pow = String(e).split('').map((c) => SUP[c] || c).join('');
    return `${body}·10${pow}`;
  }

  // Разобрать ответ ученика: «9,8», «1.6e-19», «1,6·10^-19», «1,6*10^(-19)», «1,6х10⁻¹⁹», «2,5 м/с».
  // После числа можно написать единицы, но не другое число: «5*100», «1,2,3», «3+4» не принимаем (NaN),
  // чтобы ответ не прочитался молча как первое число.
  function parseAnswer(raw) {
    if (raw == null) return NaN;
    const SUPS = '⁰¹²³⁴⁵⁶⁷⁸⁹';
    const s = String(raw).trim().toLowerCase()
      // надстрочная степень «10⁻¹⁹» → «10^-19»
      .replace(/([⁻⁺]?)([⁰¹²³⁴⁵⁶⁷⁸⁹]+)/g, (_, sign, d) =>
        '^' + (sign === '⁻' ? '-' : '') + d.split('').map((c) => SUPS.indexOf(c)).join(''))
      .replace(/\s+/g, '')
      .replace(/−|–|—/g, '-')
      .replace(/,/g, '.')
      .replace(/е(?=[+-]?\d)/g, 'e')            // русская «е» в записи 1,6е-19
      .replace(/[×·∙⋅x*х]/g, '*');               // латинская x и русская х — знак умножения
    const re = /^([+-]?(?:\d+\.?\d*|\.\d+))(?:\*10(?:\^\(?([+-]?\d+)\)?)?|e([+-]?\d+))?/;
    const m = s.match(re);
    if (!m) return NaN;
    const rest = s.slice(m[0].length);
    if (rest && !/^[a-zа-яё/°%]/.test(rest)) return NaN;
    const base = parseFloat(m[1]);
    const times10 = m[0].indexOf('*10') >= 0;
    const exp = m[2] != null ? parseInt(m[2], 10) : m[3] != null ? parseInt(m[3], 10) : times10 ? 1 : 0;
    return base * Math.pow(10, exp);
  }

  // Совпадает ли ответ с точным значением с относительным допуском tol.
  function close(answer, exact, tol = 0.02) {
    if (!isFinite(answer) || !isFinite(exact)) return false;
    if (exact === 0) return Math.abs(answer) < 1e-9;
    return Math.abs(answer - exact) <= Math.abs(exact) * tol;
  }

  // Случайное значение параметра задачи с шагом step.
  function pick(spec, random = Math.random) {
    const n = Math.floor((spec.max - spec.min) / spec.step + 1e-9);
    const k = Math.floor(random() * (n + 1));
    const v = spec.min + k * spec.step;
    return Number(v.toFixed(6));
  }

  // Набор параметров по умолчанию или случайный (с проверкой условия valid).
  function params(problem, randomize, random = Math.random) {
    const out = {};
    const specs = problem.params || {};
    for (let attempt = 0; attempt < 60; attempt++) {
      for (const k of Object.keys(specs)) out[k] = randomize ? pick(specs[k], random) : specs[k].value;
      if (!problem.valid || problem.valid(out)) return out;
      if (!randomize) break;
    }
    for (const k of Object.keys(specs)) out[k] = specs[k].value;
    return out;
  }

  const deg = (a) => (a * Math.PI) / 180;
  const sq = (x) => x * x;

  const F = { tex, num, fmt, parseAnswer, close, pick, params, deg, sq, g: 9.81 };
  g.F = F;
  g.tex = tex;
  g.num = num;
  g.fmt = fmt;
  g.deg = deg;
  g.sq = sq;
})(typeof globalThis !== 'undefined' ? globalThis : window);

/* texrender.js */
// Набор формул: $…$ — в строке, $$…$$ — отдельной строкой, \$ — просто знак доллара.
// Используется и сборкой (node, строгий режим), и браузером (для задач с новыми числами).
(function (g) {
  'use strict';

  const PATTERN = /\\\$|\$\$([\s\S]+?)\$\$|\$((?:[^$\\]|\\[\s\S])+?)\$/g;

  const MACROS = {
    '\\ups': '\\upsilon',
    '\\vu': '\\vec{\\upsilon}',
    '\\vr': '\\vec{r}',
    '\\va': '\\vec{a}',
    '\\dd': '\\mathrm{d}',
    '\\ed': '\\,\\text{#1}',
  };

  function renderTex(html, katex, opts) {
    const o = opts || {};
    return String(html).replace(PATTERN, (match, display, inline) => {
      if (match === '\\$') return '$';
      const src = display != null ? display : inline;
      try {
        return katex.renderToString(src.trim(), {
          displayMode: display != null,
          throwOnError: true,
          strict: o.strict ? 'error' : 'ignore',
          macros: Object.assign({}, MACROS),
          output: o.output || 'htmlAndMathml',
        });
      } catch (e) {
        if (o.strict) {
          const where = o.where ? ` (${o.where})` : '';
          throw new Error(`Формула не набирается${where}: ${src.trim().slice(0, 120)}\n  ${e.message}`);
        }
        const esc = (x) => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
        return `<code class="tex-error" title="${esc(e.message)}">${esc(src)}</code>`;
      }
    });
  }

  g.renderTex = renderTex;
})(typeof globalThis !== 'undefined' ? globalThis : window);

/* progress.js */
// Прогресс ученика. Хранит только факты (что прочитано, что решено, лучший балл).
// Очки, ранг, медали и серию дней считает из фактов, поэтому правила можно менять.
(function (g) {
  'use strict';

  const KEY = 'fizika.progress';
  const BACKUP_KEY = 'fizika.progress.backup';
  const VERSION = 1;

  // Сколько очков за что.
  const XP = {
    mastered: 120, grade5: 60, grade4: 40, grade3: 15,
    probClean: 25, probHint: 15, probShown: 5, qual: 15,
    check: 3, explain: 15,
    ticket: 10, review: 10, final5: 100, final4: 70, final3: 30,
  };

  // Повторение: через сколько дней после сдачи теста (и дальше после каждого удачного повторения).
  const REVIEW_DAYS = [1, 3, 7, 21];
  const DAY_MS = 864e5;

  // Ранги: чем больше очков, тем богаче карточка.
  const RANKS = [
    { id: 'galileo', name: 'Галилей', xp: 0, motto: 'Сначала смотри, как движется' },
    { id: 'hooke', name: 'Гук', xp: 400, motto: 'Каждая сила оставляет след' },
    { id: 'newton', name: 'Ньютон', xp: 1200, motto: 'Причина движения найдена' },
    { id: 'bernoulli', name: 'Бернулли', xp: 2500, motto: 'Энергия течёт, но не исчезает' },
    { id: 'carnot', name: 'Карно', xp: 4200, motto: 'Тепло работает по правилам' },
    { id: 'faraday', name: 'Фарадей', xp: 6500, motto: 'Поле можно увидеть' },
    { id: 'maxwell', name: 'Максвелл', xp: 9200, motto: 'Свет — это волна поля' },
    { id: 'rutherford', name: 'Резерфорд', xp: 12500, motto: 'Внутри атома пусто и тесно' },
    { id: 'bohr', name: 'Бор', xp: 16000, motto: 'Энергия бывает порциями' },
    { id: 'einstein', name: 'Эйнштейн', xp: 20000, motto: 'Время тоже относительно' },
  ];

  const PASS_PCT = 75; // тест на 4 или 5

  function dayKey(d = new Date()) {
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  function blank() {
    return { v: VERSION, topics: {}, days: {}, exam: {}, review: {}, finals: {}, created: Date.now() };
  }

  // ---------- проверка данных ----------
  // Всё, что читаем из хранилища или из кода прогресса, собираем заново по белому списку:
  // только известные поля, только конечные числа, только безопасные ключи (без __proto__).
  const KEY_RE = /^[A-Za-z0-9][\w.-]{0,79}$/;
  const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
  const MAX_CODE = 300000;

  const isObj = (o) => o !== null && typeof o === 'object' && !Array.isArray(o);
  function num(x, lo, hi) { return typeof x === 'number' && isFinite(x) ? Math.min(hi, Math.max(lo, x)) : null; }
  function stamp(x) { const n = num(x, 0, 1e15); return n === null ? undefined : n; }

  function cleanMap(src, fn, keyRe = KEY_RE) {
    const out = {};
    if (!isObj(src)) return out;
    for (const k of Object.keys(src)) {
      if (!keyRe.test(k)) continue;
      const v = fn(src[k]);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }

  function cleanQuiz(q) {
    if (!isObj(q) || num(q.best, 0, 100) === null) return null;
    const out = { best: num(q.best, 0, 100), attempts: Math.round(num(q.attempts, 0, 1e6) || 0) };
    if (num(q.last, 0, 100) !== null) out.last = num(q.last, 0, 100);
    if (stamp(q.lastAt) !== undefined) out.lastAt = stamp(q.lastAt);
    return out;
  }

  function cleanProb(p) {
    if (!isObj(p)) return undefined;
    return { shown: p.shown === true, hints: Math.round(num(p.hints, 0, 99) || 0), kind: p.kind === 'qual' ? 'qual' : 'calc', at: stamp(p.at) || 0 };
  }

  function cleanCheck(c) { return isObj(c) ? { ok: c.ok === true, at: stamp(c.at) || 0 } : undefined; }

  function cleanTopic(t) {
    if (!isObj(t)) return undefined;
    return {
      chunks: cleanMap(t.chunks, stamp), checks: cleanMap(t.checks, cleanCheck), quiz: cleanQuiz(t.quiz),
      probs: cleanMap(t.probs, cleanProb), explain: cleanMap(t.explain, stamp),
    };
  }

  // Билеты: доля мыслей из образца при последнем ответе. Итоговая: лучшая и последняя, в процентах.
  function cleanTicket(e) {
    if (!isObj(e) || num(e.last, 0, 100) === null) return undefined;
    return { last: num(e.last, 0, 100), n: Math.round(num(e.n, 0, 1e6) || 0), at: stamp(e.at) || 0 };
  }

  function cleanReview(r) {
    if (!isObj(r)) return undefined;
    const step = Math.round(num(r.step, 0, REVIEW_DAYS.length) || 0);
    return { step, top: Math.max(step, Math.round(num(r.top, 0, REVIEW_DAYS.length) || 0)), at: stamp(r.at) || 0 };
  }

  function cleanFinal(f) {
    if (!isObj(f) || num(f.best, 0, 100) === null) return undefined;
    return { best: num(f.best, 0, 100), last: num(f.last, 0, 100) || 0, attempts: Math.round(num(f.attempts, 0, 1e6) || 0), at: stamp(f.at) || 0 };
  }

  function sanitize(s) {
    if (!isObj(s) || !isObj(s.topics)) throw new Error('неверный формат прогресса');
    return {
      v: VERSION,
      topics: cleanMap(s.topics, cleanTopic),
      days: cleanMap(s.days, (n) => { const x = num(n, 0, 1e6); return x === null ? undefined : Math.round(x); }, DAY_RE),
      exam: cleanMap(s.exam, cleanTicket),
      review: cleanMap(s.review, cleanReview),
      finals: cleanMap(s.finals, cleanFinal),
      created: stamp(s.created) || Date.now(),
    };
  }

  function storage() {
    try { return g.localStorage; } catch (e) { return null; }
  }

  function load() {
    const ls = storage();
    if (!ls) return blank();
    let raw = null;
    try {
      raw = ls.getItem(KEY);
      return raw ? sanitize(JSON.parse(raw)) : blank();
    } catch (e) {
      // Не стираем: кладём сломанную запись в резерв и начинаем с чистого листа.
      try { if (raw && !ls.getItem(BACKUP_KEY)) ls.setItem(BACKUP_KEY, raw); } catch (e2) { /* хранилище недоступно */ }
      console.warn('Прогресс не прочитан, копия сохранена в', BACKUP_KEY, e);
      return blank();
    }
  }

  let state = load();
  const listeners = [];

  function save() {
    const ls = storage();
    if (ls) {
      try { ls.setItem(KEY, JSON.stringify(state)); } catch (e) { console.warn('Прогресс не сохранён', e); }
    }
    listeners.forEach((fn) => fn(state));
  }

  function onChange(fn) { listeners.push(fn); }

  // Открыто две вкладки: когда другая вкладка сохранила прогресс, перечитываем его,
  // иначе эта вкладка при следующем сохранении затёрла бы чужие результаты.
  g.addEventListener('storage', (e) => {
    if (e.key !== KEY) return;
    state = load();
    listeners.forEach((fn) => fn(state));
  });

  function topic(id) {
    if (!state.topics[id]) state.topics[id] = { chunks: {}, checks: {}, quiz: null, probs: {}, explain: {} };
    return state.topics[id];
  }

  function peek(id) { return state.topics[id] || null; }

  function activity() {
    const d = dayKey();
    state.days[d] = (state.days[d] || 0) + 1;
  }

  // ---------- запись фактов ----------

  function readChunk(id, chunk) {
    const t = topic(id);
    if (t.chunks[chunk]) return;
    t.chunks[chunk] = Date.now();
    activity();
    save();
  }

  // Засчитываем только первую попытку: так «проверь себя» честнее.
  function answerCheck(id, check, ok) {
    const t = topic(id);
    if (t.checks[check]) return;
    t.checks[check] = { ok: !!ok, at: Date.now() };
    activity();
    save();
  }

  function grade(pct) {
    if (pct >= 90) return 5;
    if (pct >= 75) return 4;
    if (pct >= 50) return 3;
    return 2;
  }

  function quizResult(id, pct) {
    const t = topic(id);
    const q = t.quiz || { best: 0, attempts: 0 };
    q.attempts += 1;
    q.last = pct;
    q.lastAt = Date.now();
    if (pct > q.best) q.best = pct;
    t.quiz = q;
    activity();
    save();
    return grade(pct);
  }

  // Лучший результат: без показа решения лучше, чем с ним; меньше подсказок лучше.
  function better(a, b) {
    if (!a) return b;
    if (a.shown !== b.shown) return a.shown ? b : a;
    return (b.hints || 0) < (a.hints || 0) ? b : a;
  }

  function problemSolved(id, prob, result) {
    const t = topic(id);
    const r = { shown: !!result.shown, hints: result.hints || 0, kind: result.kind || 'calc', at: Date.now() };
    t.probs[prob] = better(t.probs[prob], r);
    activity();
    save();
  }

  function explainDone(id, eid) {
    const t = topic(id);
    if (t.explain[eid]) return;
    t.explain[eid] = Date.now();
    activity();
    save();
  }

  function ticketAnswered(n, pct) {
    const was = state.exam[n];
    state.exam[n] = { last: pct, n: (was ? was.n : 0) + 1, at: Date.now() };
    activity();
    save();
  }

  // Повторение темы: всё вспомнил — следующий, более длинный перерыв; половину — тот же; меньше — сначала.
  function reviewed(id, right, total) {
    const was = state.review[id] || { step: 0, top: 0 };
    const share = right / total;
    const step = share >= PASS_PCT / 100 ? Math.min(REVIEW_DAYS.length, was.step + 1) : share >= 0.5 ? was.step : 0;
    state.review[id] = { step, top: Math.max(was.top, step), at: Date.now() };
    activity();
    save();
    return reviewPlan(id);
  }

  function finalResult(id, pct) {
    const was = state.finals[id] || { best: 0, attempts: 0 };
    state.finals[id] = { best: Math.max(was.best, pct), last: pct, attempts: was.attempts + 1, at: Date.now() };
    activity();
    save();
    return grade(pct);
  }

  // ---------- выводы из фактов ----------

  const ticketState = (n) => (state.exam[n] ? (state.exam[n].last >= PASS_PCT ? 'know' : 'weak') : 'new');

  // Когда повторять тему. null — тест ещё не сдан; done — все четыре повторения пройдены.
  // Считаем календарными днями: сдал тест поздно вечером, а повторить можно уже завтра утром.
  function reviewPlan(id) {
    const t = peek(id);
    if (!t || !t.quiz || t.quiz.best < PASS_PCT) return null;
    const r = state.review[id] || { step: 0, at: 0 };
    if (r.step >= REVIEW_DAYS.length) return { id, step: r.step, done: true, days: 1e6 };
    const from = new Date(r.at || t.quiz.lastAt || Date.now() - REVIEW_DAYS[0] * DAY_MS);
    from.setHours(12, 0, 0, 0);
    from.setDate(from.getDate() + REVIEW_DAYS[r.step]);
    const today = new Date();
    today.setHours(12, 0, 0, 0);
    return { id, step: r.step, done: false, date: from, days: Math.round((from - today) / DAY_MS) };
  }

  // Все темы в повторении: сначала те, что ждут дольше всех.
  function reviewList() {
    return Object.keys(state.topics).filter(courseTopic).map(reviewPlan).filter(Boolean).sort((a, b) => a.days - b.days);
  }

  function courseTopic(id) {
    const c = g.COURSE;
    if (!c) return null;
    for (const s of c.sections) for (const t of s.topics) if (t.id === id) return t;
    return null;
  }

  function isMastered(id) {
    const t = peek(id);
    const meta = courseTopic(id);
    if (!t || !meta || !meta.ready) return false;
    if (!t.quiz || t.quiz.best < PASS_PCT) return false;
    return (meta.required || []).every((p) => t.probs[p] && !t.probs[p].shown);
  }

  function topicXp(id) {
    const t = peek(id);
    if (!t) return 0;
    let xp = 0;
    for (const c of Object.values(t.checks)) if (c.ok) xp += XP.check;
    if (t.quiz) {
      const gr = grade(t.quiz.best);
      xp += gr === 5 ? XP.grade5 : gr === 4 ? XP.grade4 : gr === 3 ? XP.grade3 : 0;
    }
    for (const p of Object.values(t.probs)) {
      if (p.kind === 'qual') xp += XP.qual;
      else xp += p.shown ? XP.probShown : p.hints ? XP.probHint : XP.probClean;
    }
    xp += Object.keys(t.explain).length * XP.explain;
    if (isMastered(id)) xp += XP.mastered;
    return xp;
  }

  function totalXp() {
    const topics = Object.keys(state.topics).reduce((sum, id) => sum + topicXp(id), 0);
    const tickets = Object.keys(state.exam).filter((n) => ticketState(n) === 'know').length * XP.ticket;
    const reviews = Object.values(state.review).reduce((sum, r) => sum + r.top, 0) * XP.review;
    const finals = Object.values(state.finals).reduce((sum, f) => sum + (XP[`final${grade(f.best)}`] || 0), 0);
    return topics + tickets + reviews + finals;
  }

  function rank(xp = totalXp()) {
    let i = 0;
    while (i + 1 < RANKS.length && xp >= RANKS[i + 1].xp) i++;
    const cur = RANKS[i];
    const next = RANKS[i + 1] || null;
    const progress = next ? (xp - cur.xp) / (next.xp - cur.xp) : 1;
    return { index: i, current: cur, next, progress, xp };
  }

  // Серия дней подряд: считаем от сегодня (или от вчера, если сегодня ещё не занимался).
  function streak() {
    const d = new Date();
    if (!state.days[dayKey(d)]) d.setDate(d.getDate() - 1);
    let n = 0;
    while (state.days[dayKey(d)]) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }

  function bestStreak() {
    const keys = Object.keys(state.days).sort();
    let best = 0, run = 0, prev = null;
    for (const k of keys) {
      const d = new Date(k + 'T12:00:00');
      if (prev && (d - prev) / 864e5 < 1.5) run++; else run = 1;
      best = Math.max(best, run);
      prev = d;
    }
    return best;
  }

  // Календарь занятий за weeks недель: массив недель по 7 дней (пн…вс).
  function heat(weeks = 18) {
    const end = new Date();
    const start = new Date(end);
    const shift = (end.getDay() + 6) % 7; // понедельник = 0
    start.setDate(end.getDate() - shift - (weeks - 1) * 7);
    const out = [];
    for (let w = 0; w < weeks; w++) {
      const col = [];
      for (let i = 0; i < 7; i++) {
        const d = new Date(start);
        d.setDate(start.getDate() + w * 7 + i);
        const k = dayKey(d);
        col.push({ date: k, n: state.days[k] || 0, future: d > end });
      }
      out.push(col);
    }
    return out;
  }

  function sectionStats(section) {
    const ready = section.topics.filter((t) => t.ready);
    const mastered = ready.filter((t) => isMastered(t.id));
    const grades = ready.map((t) => (peek(t.id) && peek(t.id).quiz ? grade(peek(t.id).quiz.best) : 0));
    const avg = grades.length ? grades.reduce((a, b) => a + b, 0) / grades.length : 0;
    let medal = null;
    if (ready.length && ready.length === section.topics.length && mastered.length === ready.length) {
      medal = 'bronze';
      if (avg >= 4.5) medal = 'silver';
      const allClean = ready.every((t) => Object.values((peek(t.id) || {}).probs || {}).every((p) => !p.shown && !p.hints));
      if (grades.every((x) => x === 5) && allClean) medal = 'gold';
    }
    return { total: section.topics.length, ready: ready.length, mastered: mastered.length, avg, medal };
  }

  // ---------- перенос на другое устройство ----------

  function checksum(str) {
    let h = 5381;
    for (let i = 0; i < str.length; i++) h = ((h * 33) ^ str.charCodeAt(i)) >>> 0;
    return h.toString(36).slice(-4).padStart(4, '0');
  }

  function toBase64(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }

  function fromBase64(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function exportCode() {
    const body = toBase64(JSON.stringify(state));
    return `FZ1-${body}-${checksum(body)}`;
  }

  function mergeTopic(a, b) {
    const out = JSON.parse(JSON.stringify(a || { chunks: {}, checks: {}, quiz: null, probs: {}, explain: {} }));
    Object.assign(out.chunks, Object.assign({}, b.chunks, out.chunks));
    Object.assign(out.checks, Object.assign({}, b.checks, out.checks));
    Object.assign(out.explain, Object.assign({}, b.explain, out.explain));
    for (const [k, p] of Object.entries(b.probs || {})) out.probs[k] = better(out.probs[k], p);
    if (b.quiz) {
      if (!out.quiz) out.quiz = b.quiz;
      else {
        out.quiz.best = Math.max(out.quiz.best, b.quiz.best);
        out.quiz.attempts = Math.max(out.quiz.attempts, b.quiz.attempts);
        if ((b.quiz.lastAt || 0) > (out.quiz.lastAt || 0)) { out.quiz.lastAt = b.quiz.lastAt; out.quiz.last = b.quiz.last; }
      }
    }
    return out;
  }

  // Код с другого устройства не заменяет, а дополняет текущий прогресс.
  // Пробелы и переносы строк (мессенджеры их добавляют) убираем перед проверкой.
  function importCode(code) {
    const clean = String(code).replace(/\s+/g, '');
    if (clean.length > MAX_CODE) throw new Error('Код слишком длинный: это не код прогресса.');
    const m = clean.match(/^FZ1-([A-Za-z0-9+/=]+)-([0-9a-z]{4})$/);
    if (!m) throw new Error('Это не код прогресса. Код начинается с FZ1-.');
    if (checksum(m[1]) !== m[2]) throw new Error('Код повреждён: скопируй его целиком ещё раз.');
    let other;
    try { other = sanitize(JSON.parse(fromBase64(m[1]))); } catch (e) { throw new Error('Код не читается: скопируй его целиком ещё раз.'); }
    // Сливаем в копию и подменяем состояние только целиком, чтобы сбой не оставил полу-слияние.
    const next = JSON.parse(JSON.stringify(state));
    for (const [id, t] of Object.entries(other.topics)) next.topics[id] = mergeTopic(next.topics[id], t);
    for (const [d, n] of Object.entries(other.days)) next.days[d] = Math.max(next.days[d] || 0, n);
    // Билеты и повторения: верим более свежей записи. Итоговые: лучший результат из двух.
    const fresher = (a, b) => (!a || b.at > a.at ? b : a);
    for (const [n, e] of Object.entries(other.exam)) next.exam[n] = fresher(next.exam[n], e);
    for (const [id, r] of Object.entries(other.review)) {
      const top = Math.max(r.top, next.review[id] ? next.review[id].top : 0);
      next.review[id] = Object.assign({}, fresher(next.review[id], r), { top });
    }
    for (const [id, f] of Object.entries(other.finals)) {
      const best = Math.max(f.best, next.finals[id] ? next.finals[id].best : 0);
      next.finals[id] = Object.assign({}, fresher(next.finals[id], f), { best });
    }
    state = next;
    save();
  }

  function requestPersist() {
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { /* не важно */ }
  }

  g.Progress = {
    XP, RANKS, PASS_PCT, REVIEW_DAYS, dayKey, grade,
    readChunk, answerCheck, quizResult, problemSolved, explainDone, ticketAnswered, reviewed, finalResult,
    ticketState, reviewPlan, reviewList, courseTopic,
    peek, isMastered, topicXp, totalXp, rank, streak, bestStreak, heat, sectionStats,
    exportCode, importCode, onChange, requestPersist,
    get state() { return state; },
  };
})(window);

/* ui.js */
// Общие элементы интерфейса: тема, код прогресса, очки в шапке, карточка вопроса.
(function (g) {
  'use strict';
  const App = (g.App = g.App || {});

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

  // Создать элемент: h('div', {class: 'x'}, 'текст', child)
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'html') el.innerHTML = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(kid));
    return el;
  }

  // Строка с формулами из функций задач набирается здесь, в браузере.
  const tx = (s) => (g.katex ? g.renderTex(s, g.katex) : s);

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  const prefersReducedMotion = () => g.matchMedia && g.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- оформление ----------

  function setTheme(id, persist = true) {
    document.documentElement.setAttribute('data-theme', id);
    if (persist) { try { localStorage.setItem('fizika.theme', id); } catch (e) { /* без сохранения */ } }
    document.dispatchEvent(new CustomEvent('themechange', { detail: id }));
  }

  function initThemeMenu() {
    const btn = $('[data-theme-open]');
    const menu = $('[data-theme-menu]');
    if (!btn || !menu) return;
    const markCurrent = () => {
      const cur = document.documentElement.getAttribute('data-theme');
      $$('[data-set-theme]', menu).forEach((b) => b.setAttribute('aria-pressed', String(b.getAttribute('data-set-theme') === cur)));
    };
    const close = (refocus) => {
      if (menu.hidden) return;
      menu.hidden = true;
      btn.setAttribute('aria-expanded', 'false');
      if (refocus) btn.focus();
    };
    btn.setAttribute('aria-expanded', 'false');
    markCurrent();
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      menu.hidden = !menu.hidden;
      btn.setAttribute('aria-expanded', String(!menu.hidden));
      if (!menu.hidden) { markCurrent(); const first = $('[data-set-theme]', menu); if (first) first.focus(); }
    });
    document.addEventListener('click', (e) => { if (!menu.hidden && !menu.contains(e.target)) close(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(menu.contains(document.activeElement)); });
    document.addEventListener('click', (e) => {
      const b = e.target.closest('[data-set-theme]');
      if (!b) return;
      setTheme(b.getAttribute('data-set-theme'));
      markCurrent();
      close(true);
      if (b.dataset.go) location.href = b.dataset.go;
    });
  }

  // ---------- код прогресса ----------

  function initCodeDialog() {
    const dlg = $('[data-code-dialog]');
    const open = $('[data-progress-code]');
    if (!dlg || !open || !g.Progress) return;
    const out = $('[data-code-out]', dlg);
    const inp = $('[data-code-in]', dlg);
    const msg = $('[data-code-msg]', dlg);
    open.addEventListener('click', () => {
      out.value = g.Progress.exportCode();
      msg.textContent = '';
      if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
    });
    $('[data-code-copy]', dlg).addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(out.value); msg.textContent = 'Код скопирован.'; }
      catch (e) { out.select(); msg.textContent = 'Выдели код и скопируй его вручную (Ctrl+C).'; }
    });
    $('[data-code-import]', dlg).addEventListener('click', () => {
      try {
        g.Progress.importCode(inp.value);
        msg.textContent = 'Прогресс добавлен. Страница обновится.';
        setTimeout(() => location.reload(), 900);
      } catch (e) { msg.textContent = e.message; }
    });
  }

  // ---------- очки в шапке ----------

  function updateXpMini() {
    const el = $('[data-xp-mini]');
    if (!el || !g.Progress) return;
    const r = g.Progress.rank();
    el.innerHTML = '';
    el.append(h('span', { class: 'xm-rank' }, r.current.name), h('span', { class: 'xm-xp' }, `${r.xp} оч.`));
  }

  // ---------- карточка вопроса (для «проверь себя» и теста) ----------
  // q: {text, type:'one'|'many'|'num', options:[{t, ok, why}], value, tol, unit, why}
  // opts.instant — ответ сразу по нажатию (для «проверь себя»); иначе кнопка «Проверить».
  let qSeq = 0;
  function question(q, opts) {
    const o = opts || {};
    const type = q.type || 'one';
    const qid = `q-text-${++qSeq}`;
    const card = h('div', { class: 'qcard' + (o.className ? ' ' + o.className : '') });
    if (o.label) card.append(h('p', { class: 'q-label' }, o.label));
    card.append(h('div', { class: 'q-text', id: qid, html: q.text }));
    const feedback = h('div', { class: 'q-feedback', role: 'status', 'aria-live': 'polite', tabindex: '-1' });
    let done = false;
    const finish = (ok, parts) => {
      done = true;
      card.classList.add(ok ? 'is-right' : 'is-wrong');
      feedback.innerHTML = '';
      feedback.append(h('p', { class: 'q-verdict' }, ok ? 'Верно.' : 'Не совсем.'));
      parts.forEach((p) => feedback.append(p));
      if (o.onAnswer) o.onAnswer(ok);
      // Кнопка, на которой стоял фокус, стала неактивной: переносим фокус на разбор,
      // если onAnswer не перенёс его сам (в тесте он ставит фокус на «Следующий вопрос»).
      const a = document.activeElement;
      if (!a || a === document.body || a.disabled || a.hidden) feedback.focus({ preventScroll: true });
    };

    if (type === 'num') {
      const input = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', 'aria-labelledby': qid });
      const check = h('button', { type: 'button', class: 'btn' }, 'Проверить');
      const go = () => {
        if (done) return;
        const val = g.F.parseAnswer(input.value);
        if (!isFinite(val)) { input.setAttribute('aria-invalid', 'true'); feedback.textContent = 'Введи одно число, например 9,8 или 1,6·10^-19. После числа можно написать единицы.'; return; }
        input.removeAttribute('aria-invalid');
        const ok = g.F.close(val, q.value, q.tol || 0.02);
        input.disabled = true; check.disabled = true;
        finish(ok, [h('div', { html: `Ответ: ${g.F.fmt(q.value)}${q.unit ? ' ' + q.unit : ''}. ${q.why}` })]);
      };
      check.addEventListener('click', go);
      // preventDefault: иначе тот же Enter нажмёт кнопку «Дальше», на которую перейдёт фокус.
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
      card.append(h('div', { class: 'q-num' }, input, q.unit ? h('span', { class: 'q-unit' }, q.unit) : null, check));
      card.append(feedback);
      return card;
    }

    // Варианты — кнопки-переключатели (aria-pressed): один щелчок выбирает вариант.
    const list = h('ul', { class: 'q-opts', role: 'group', 'aria-labelledby': qid });
    const options = o.keepOrder ? q.options.map((x, i) => ({ ...x, i })) : shuffle(q.options.map((x, i) => ({ ...x, i })));
    const chosen = new Set();
    const buttons = options.map((opt) => {
      const b = h('button', { type: 'button', class: 'q-opt', 'aria-pressed': 'false', html: opt.t });
      b.addEventListener('click', () => {
        if (done) return;
        const was = chosen.has(opt.i);
        if (type === 'one') { chosen.clear(); buttons.forEach((x) => x.setAttribute('aria-pressed', 'false')); }
        if (was) { chosen.delete(opt.i); b.setAttribute('aria-pressed', 'false'); }
        else { chosen.add(opt.i); b.setAttribute('aria-pressed', 'true'); }
        if (o.instant && type === 'one') grade();
        else check.disabled = chosen.size === 0;
      });
      list.append(h('li', {}, b));
      return b;
    });

    function grade() {
      if (done) return;   // ответ засчитывается один раз
      const right = new Set(q.options.map((x, i) => (x.ok ? i : -1)).filter((i) => i >= 0));
      const ok = chosen.size === right.size && [...chosen].every((i) => right.has(i));
      const parts = [];
      options.forEach((opt, k) => {
        const b = buttons[k];
        b.disabled = true;
        const picked = chosen.has(opt.i);
        // Верно или нет — не только цветом, но и словами (их видно и слышно).
        if (opt.ok) { b.classList.add('opt-right'); b.prepend(h('span', { class: 'opt-mark' }, picked ? 'Твой ответ, верно: ' : 'Верный ответ: ')); }
        if (picked && !opt.ok) { b.classList.add('opt-wrong'); b.prepend(h('span', { class: 'opt-mark' }, 'Твой ответ, неверно: ')); }
        // Объясняем выбранное и то, что нужно было выбрать.
        if (picked || opt.ok) parts.push(h('div', { class: 'q-why ' + (opt.ok ? 'why-right' : 'why-wrong') },
          h('span', { class: 'opt-mark' }, opt.ok ? 'Верно: ' : 'Неверно: '), h('span', { class: 'q-why-opt', html: opt.t }), h('span', { html: opt.why })));
      });
      check.hidden = true;
      finish(ok, parts);
    }

    const check = h('button', { type: 'button', class: 'btn', disabled: true }, 'Проверить');
    check.addEventListener('click', grade);
    card.append(list);
    if (!(o.instant && type === 'one')) card.append(check);
    if (type === 'many') card.insertBefore(h('p', { class: 'q-hint' }, 'Верных вариантов может быть несколько.'), list);
    card.append(feedback);
    return card;
  }

  App.ui = { $, $$, h, tx, shuffle, setTheme, question, updateXpMini, prefersReducedMotion };

  // Общая подготовка любой страницы.
  initThemeMenu();
  initCodeDialog();
  updateXpMini();
  if (g.Progress) {
    g.Progress.onChange(updateXpMini);
    g.Progress.requestPersist();
  }
})(window);

/* checks.js */
// «Проверь себя»: короткие вопросы внутри теории. Ответ сразу, с объяснением.
(function (g) {
  'use strict';
  const App = g.App;

  App.renderChecks = function (topicId, checks) {
    const { $$, h, question } = App.ui;
    $$('[data-check]').forEach((slot) => {
      const cid = slot.getAttribute('data-check');
      const q = checks[cid];
      if (!q) return;
      const rec = g.Progress.peek(topicId);
      const prev = rec && rec.checks[cid];
      const card = question(q, {
        instant: true,
        label: 'Проверь себя',
        className: 'check',
        onAnswer: (ok) => g.Progress.answerCheck(topicId, cid, ok),
      });
      if (prev) {
        card.append(h('p', { class: 'q-prev' }, prev.ok
          ? 'Раньше ты уже ответил здесь верно с первого раза.'
          : 'В первый раз здесь была ошибка. Ответь ещё раз и прочитай объяснение.'));
      }
      slot.classList.add('check-slot');
      slot.append(card);
    });
  };
})(window);

/* quiz.js */
// Тест по теме: из банка вопросов каждый раз берутся случайные 10.
(function (g) {
  'use strict';
  const App = g.App;
  const SIZE = 10;

  // Разбор ошибок: вопрос и верный ответ с объяснением. wrong: [{ q }].
  App.errorList = function (wrong) {
    const { h } = App.ui;
    return h('ol', { class: 'quiz-review' }, wrong.map(({ q }) => h('li', {},
      h('div', { class: 'q-text', html: q.text }),
      q.type === 'num'
        ? h('div', { class: 'q-why why-right' }, h('span', { html: `Ответ: ${g.F.fmt(q.value)} ${q.unit || ''}. ${q.why}` }))
        : q.options.filter((o) => o.ok).map((o) => h('div', { class: 'q-why why-right' }, h('span', { class: 'q-why-opt', html: o.t }), h('span', { html: o.why }))))));
  };

  App.renderQuiz = function (topicId, bank, root) {
    const { h, shuffle, question } = App.ui;
    const P = g.Progress;

    function bestLine() {
      const rec = P.peek(topicId);
      if (!rec || !rec.quiz) return 'Ты ещё не проходил этот тест.';
      return `Лучший результат: ${rec.quiz.best}% (оценка ${P.grade(rec.quiz.best)}), попыток: ${rec.quiz.attempts}.`;
    }

    function start() {
      root.innerHTML = '';
      root.append(
        h('div', { class: 'quiz-start' },
          h('p', {}, `В банке ${bank.length} вопросов, тебе попадутся случайные ${Math.min(SIZE, bank.length)}. Больше половины — на понимание: что изменится, какой график верный, где ошибка в рассуждении.`),
          h('ul', { class: 'grade-scale' },
            h('li', {}, h('b', {}, '5'), ' от 90%'),
            h('li', {}, h('b', {}, '4'), ' от 75%'),
            h('li', {}, h('b', {}, '3'), ' от 50%'),
            h('li', {}, h('b', {}, '2'), ' меньше 50%')),
          h('p', { class: 'quiz-best' }, bestLine()),
          h('p', {}, 'Тема считается освоенной, когда тест сдан на 4 или 5 и решены обязательные задачи.'),
          h('button', { type: 'button', class: 'btn-primary', onclick: run }, 'Начать тест')));
    }

    function run() {
      if (!bank.length) { root.textContent = 'Вопросы теста ещё не готовы.'; return; }
      const picked = shuffle(bank).slice(0, SIZE);
      const results = [];
      let i = 0;

      function show() {
        root.innerHTML = '';
        const q = picked[i];
        const bar = h('div', { class: 'quiz-progress', role: 'progressbar', 'aria-label': 'Пройдено вопросов', 'aria-valuemin': '0', 'aria-valuemax': String(picked.length), 'aria-valuenow': String(i) },
          h('span', { style: `width:${(i / picked.length) * 100}%` }));
        const next = h('button', { type: 'button', class: 'btn-primary', hidden: true }, i + 1 < picked.length ? 'Следующий вопрос' : 'Узнать оценку');
        const card = question(q, {
          label: `Вопрос ${i + 1} из ${picked.length}`,
          onAnswer: (ok) => {
            results.push({ q, ok });
            next.hidden = false;
            next.focus();
          },
        });
        next.addEventListener('click', () => { i++; if (i < picked.length) show(); else finish(); });
        root.append(bar, card, next);
        const first = card.querySelector('button, input');
        if (first) first.focus({ preventScroll: true });
      }

      function finish() {
        const right = results.filter((r) => r.ok).length;
        const pct = Math.round((right / results.length) * 100);
        const before = P.totalXp();
        const grade = P.quizResult(topicId, pct);
        const gained = P.totalXp() - before;
        root.innerHTML = '';
        const wrong = results.filter((r) => !r.ok);
        root.append(h('div', { class: 'quiz-result' },
          h('div', { class: `stamp stamp-${grade}`, 'aria-hidden': 'true' }, String(grade)),
          h('div', {},
            h('p', { class: 'qr-score', tabindex: '-1' }, `Оценка ${grade}: ${right} из ${results.length} верно, ${pct}%`),
            h('p', {}, gained > 0
              ? `+${gained} очков`
              : grade <= 2
                ? 'За оценку 2 очков нет. Разбери ошибки ниже и пройди тест снова: вопросы будут другие.'
                : 'Очки за этот тест уже были начислены раньше: засчитывается лучший результат.'),
            h('p', { class: 'quiz-best' }, bestLine()),
            pct >= P.PASS_PCT ? h('p', {}, 'Тема попала в ', h('a', { href: 'povtor.html' }, 'повторение'), ': оно напомнит о ней, когда она начнёт забываться.') : null)));
        if (wrong.length) {
          root.append(h('h3', {}, 'Разбор ошибок'));
          root.append(App.errorList(wrong));
        }
        root.append(h('button', { type: 'button', class: 'btn', onclick: run }, 'Пройти ещё раз с другими вопросами'));
        root.scrollIntoView({ behavior: App.ui.prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
        root.querySelector('.qr-score').focus({ preventScroll: true });   // кнопка «Узнать оценку» исчезла
      }

      show();
    }

    start();
  };
})(window);

/* problems.js */
// Задачи: качественные (рассуждение) и расчётные (с проверкой числа, подсказками и новыми числами).
(function (g) {
  'use strict';
  const App = g.App;

  const KIND = { qual: 'Качественная', calc: 'Расчётная', combo: 'Комбинированная', estimate: 'Оценка по жизни' };

  function noteKey(topicId, id) { return `fizika.note.${topicId}.${id}`; }
  function loadNote(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
  function saveNote(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* не важно */ } }

  // Поле для ответа своими словами: текст сразу сохраняется в этом браузере.
  App.noteField = function ({ topicId, id, labelledBy, placeholder }) {
    const area = App.ui.h('textarea', { rows: '4', placeholder: placeholder || 'Напиши ответ своими словами. Он сохранится только у тебя в браузере.',
      'aria-labelledby': labelledBy || null, 'aria-label': labelledBy ? null : 'Твой ответ' });
    area.value = loadNote(noteKey(topicId, id));
    area.addEventListener('input', () => saveNote(noteKey(topicId, id), area.value));
    return area;
  };

  // Список мыслей с галочками. onChange получает, сколько отмечено.
  App.pointList = function (points, onChange) {
    const { h } = App.ui;
    const boxes = points.map(() => h('input', { type: 'checkbox' }));
    const list = h('ul', { class: 'sc-points' }, points.map((p, i) => h('li', {}, h('label', {}, boxes[i], h('span', { html: p })))));
    const count = () => boxes.filter((b) => b.checked).length;
    boxes.forEach((b) => b.addEventListener('change', () => onChange(count())));
    return { list, count };
  };

  // Поле «твой ответ» + сравнение с образцом. Используется в качественных задачах и «Объясни сам».
  App.selfCheck = function ({ topicId, id, model, points, onAccept, acceptLabel, labelledBy }) {
    const { h } = App.ui;
    const box = h('div', { class: 'selfcheck' });
    // Поле подписано заголовком своей задачи, чтобы диктор не читал везде одинаковое «Твой ответ».
    const area = App.noteField({ topicId, id, labelledBy });
    const reveal = h('button', { type: 'button', class: 'btn' }, 'Сравнить с образцом');
    const out = h('div', { class: 'sc-model', hidden: true });
    reveal.addEventListener('click', () => {
      out.hidden = false;
      reveal.hidden = true;
      out.innerHTML = '';
      const title = h('h4', { tabindex: '-1' }, 'Образцовый ответ');
      out.append(title, h('div', { html: model }));
      out.append(h('p', { class: 'sc-points-title' }, 'Отметь, что из этого есть в твоём ответе:'));
      const accept = h('button', { type: 'button', class: 'btn-primary', disabled: true }, acceptLabel || 'Засчитать');
      const msg = h('p', { class: 'sc-msg', role: 'status' });
      const need = Math.ceil(points.length * 0.75);
      const sync = (n) => {
        accept.disabled = n < need;
        msg.textContent = accept.disabled ? `Чтобы засчитать, нужно хотя бы ${need} из ${points.length} мыслей. Допиши ответ и отметь снова.` : '';
      };
      const { list } = App.pointList(points, sync);
      sync(0);
      accept.addEventListener('click', () => { onAccept(); accept.disabled = true; accept.textContent = 'Засчитано'; msg.textContent = ''; });
      out.append(list, msg, accept);
      title.focus();   // кнопка «Сравнить» спряталась — фокус переходит к образцу
    });
    box.append(area, reveal, out);
    return box;
  };

  function header(p, i, topicId) {
    const { h } = App.ui;
    const rec = g.Progress.peek(topicId);
    const done = rec && rec.probs[p.id];
    const level = '●'.repeat(p.level || 1) + '○'.repeat(3 - (p.level || 1));
    return h('header', { class: 'prob-head' },
      h('h3', { id: `p-${p.id}-title` }, `Задача ${i + 1}. ${p.title}`),
      h('p', { class: 'prob-tags' },
        h('span', { class: 'tag' }, KIND[p.kind] || 'Задача'),
        h('span', { class: 'tag level', title: 'Сложность', role: 'img', 'aria-label': `Сложность ${p.level || 1} из 3` }, level),
        h('span', { class: 'tag' }, p.required === false ? 'по желанию' : 'обязательная'),
        h('span', { class: 'tag tag-done', 'data-prob-done': '', hidden: !done }, done && done.shown ? 'разобрана с решением' : 'решена')));
  }

  function qualCard(topicId, p, i) {
    const { h, tx } = App.ui;
    const card = h('article', { class: 'prob prob-qual', id: `p-${p.id}` });
    card.append(header(p, i, topicId));
    card.append(h('div', { class: 'prob-text', html: tx(p.text) }));
    if (p.figure) card.append(h('div', { class: 'prob-fig', html: p.figure }));
    card.append(App.selfCheck({
      topicId, id: p.id, model: p.answer, points: p.points, labelledBy: `p-${p.id}-title`,
      acceptLabel: 'Засчитать: я рассуждал так же',
      onAccept: () => { g.Progress.problemSolved(topicId, p.id, { kind: 'qual' }); markDone(card, false); },
    }));
    return card;
  }

  function markDone(card, shown) {
    const tag = card.querySelector('[data-prob-done]');
    if (tag) { tag.hidden = false; tag.textContent = shown ? 'разобрана с решением' : 'решена'; }
    card.classList.add('is-solved');
  }

  const pick = (x, params) => (typeof x === 'function' ? x(params) : x);

  // Условие, «Дано / Найти» и поля ответа расчётной задачи.
  function statement(p, params, r, prefix) {
    const { h, tx } = App.ui;
    const list = (x) => h('ul', {}, (pick(x, params) || []).map((t) => h('li', { html: tx(t) })));
    const inputs = r.answers.map((a, k) => {
      const id = `in-${prefix}${p.id}-${k}`;
      const inp = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', id });
      return { a, inp, row: h('div', { class: 'ans-row' }, h('label', { for: id, html: tx(a.label || 'Ответ') }), inp, h('span', { class: 'ans-unit' }, a.unit || '')) };
    });
    const nodes = [
      h('div', { class: 'prob-text', html: tx(pick(p.text, params)) }),
      p.figure ? h('div', { class: 'prob-fig', html: tx(pick(p.figure, params)) }) : null,
      h('div', { class: 'given-find' },
        h('div', { class: 'gf-given' }, h('h4', {}, 'Дано'), list(p.given)),
        h('div', { class: 'gf-find' }, h('h4', {}, 'Найти'), list(p.find))),
      h('div', { class: 'answers' }, inputs.map((x) => x.row)),
    ].filter(Boolean);
    return { nodes, inputs };
  }

  // Сверка полей с ответом: номера пустых и неверных полей (с единицы).
  function verify(p, inputs) {
    const empty = [];
    const wrong = [];
    inputs.forEach(({ a, inp }, k) => {
      const v = g.F.parseAnswer(inp.value);
      const ok = isFinite(v) && g.F.close(v, a.value, a.tol || p.tol || 0.02);
      inp.classList.toggle('ok', ok);
      inp.classList.toggle('bad', isFinite(v) && !ok);
      if (ok) inp.removeAttribute('aria-invalid'); else { inp.setAttribute('aria-invalid', 'true'); (isFinite(v) ? wrong : empty).push(k + 1); }
    });
    return { empty, wrong, ok: !empty.length && !wrong.length };
  }

  // Шаги решения и проверка ответа. Возвращает заголовок, чтобы перевести на него фокус.
  function fillSolution(sol, title, r) {
    const { h, tx } = App.ui;
    const head = h('h4', { tabindex: '-1' }, title);
    sol.hidden = false;
    sol.innerHTML = '';
    sol.append(head, h('ol', { class: 'steps' }, (r.steps || []).map((s) => h('li', { html: tx(s) }))));
    if (r.checks && r.checks.length) sol.append(h('h4', {}, 'Проверка ответа'), h('ul', { class: 'answer-checks' }, r.checks.map((s) => h('li', { html: tx(s) }))));
    return head;
  }

  // Задача на экзамене: новые числа, без подсказок и названия темы, проверка одна.
  // submit() возвращает true или false; null — поле пустое или число не разобрать, попытка не потрачена.
  // Второй раз с тем же пустым полем считается отказом от ответа.
  App.examProblem = function (p, prefix) {
    const { h } = App.ui;
    const params = g.F.params(p, true);
    const r = p.solve(params);
    const { nodes, inputs } = statement(p, params, r, prefix);
    const sol = h('div', { class: 'solution', hidden: true });
    const msg = h('p', { class: 'prob-msg', role: 'status' });
    const el = h('div', { class: 'prob-body' }, nodes, msg, sol);
    let warned = false;
    const submit = () => {
      const res = verify(p, inputs);
      if (res.empty.length && !warned) {
        warned = true;
        inputs.forEach(({ inp }) => { inp.classList.remove('ok', 'bad'); });   // верность остальных полей пока не выдаём
        msg.textContent = 'В задаче нет числа. Впиши одно, например 9,8 или 1,6·10^-19. Не знаешь ответа, нажми кнопку ещё раз.';
        inputs[res.empty[0] - 1].inp.focus();
        return null;
      }
      msg.textContent = '';
      inputs.forEach(({ inp }) => { inp.disabled = true; });
      fillSolution(sol, res.ok ? 'Верно. Решение для сверки' : 'Не сошлось. Разбери решение', r);
      return res.ok;
    };
    return { el, submit };
  };

  function calcCard(topicId, p, i) {
    const { h, tx } = App.ui;
    const card = h('article', { class: `prob prob-${p.kind}`, id: `p-${p.id}` });
    card.append(header(p, i, topicId));
    const body = h('div', { class: 'prob-body' });
    card.append(body);

    function render(params) {
      let hints = 0;
      let shown = false;
      let solved = false;
      const r = p.solve(params);
      body.innerHTML = '';
      const { nodes, inputs } = statement(p, params, r, '');
      body.append(...nodes);
      inputs.forEach(({ inp }) => inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); check(); } }));

      const msg = h('p', { class: 'prob-msg', role: 'status', 'aria-live': 'polite' });
      const hintBox = h('ol', { class: 'hints', 'aria-live': 'polite' });
      const sol = h('div', { class: 'solution', hidden: true });
      const bCheck = h('button', { type: 'button', class: 'btn-primary' }, 'Проверить');
      const bHint = h('button', { type: 'button', class: 'btn' }, `Подсказка (0 из ${p.hints.length})`);
      const bShow = h('button', { type: 'button', class: 'btn btn-quiet' }, 'Показать решение');
      const bNew = h('button', { type: 'button', class: 'btn btn-quiet' }, 'Новые числа');

      // Кнопка, на которой был фокус, прячется, поэтому переходим к решению.
      const showSolution = (title) => fillSolution(sol, title, r).focus();

      function check() {
        if (solved) return;
        const { empty, wrong, ok } = verify(p, inputs);
        // Если полей несколько, говорим, в каком именно беда (по порядку сверху).
        const which = (list) => (inputs.length > 1 ? ` (${list.length > 1 ? 'поля' : 'поле'} ${list.join(', ')})` : '');
        if (empty.length) { msg.textContent = `Впиши одно число${which(empty)}. Можно с запятой и степенью: 9,8 или 1,6·10^-19, после числа — единицы.`; return; }
        if (!ok) {
          msg.textContent = hints < p.hints.length
            ? `Пока не сходится${which(wrong)}. Проверь единицы и знаки, а если застрял, возьми подсказку.`
            : `Пока не сходится${which(wrong)}. Подсказки кончились: сверься с решением.`;
          return;
        }
        solved = true;
        inputs.forEach(({ inp }) => { inp.disabled = true; });
        msg.textContent = shown ? 'Верно. Решение ты уже видел, поэтому очков меньше.' : hints ? `Верно, с подсказками: ${hints}.` : 'Верно и без подсказок.';
        g.Progress.problemSolved(topicId, p.id, { hints, shown, kind: p.kind });
        markDone(card, shown);
        showSolution('Полное решение, сверь ход мысли');
        bCheck.disabled = true; bHint.disabled = true; bShow.hidden = true;
      }

      bCheck.addEventListener('click', check);
      bHint.addEventListener('click', () => {
        if (hints >= p.hints.length) return;
        hintBox.append(h('li', { html: tx(pick(p.hints[hints], params)) }));
        hints++;
        bHint.textContent = `Подсказка (${hints} из ${p.hints.length})`;
        if (hints >= p.hints.length) bHint.disabled = true;
      });
      bShow.addEventListener('click', () => {
        shown = true;
        showSolution('Решение');
        bShow.hidden = true;
        msg.textContent = 'Разбери решение, потом нажми «Новые числа» и реши такую же задачу сам: тогда она засчитается полностью.';
      });
      bNew.addEventListener('click', () => {
        render(g.F.params(p, true));
        const first = body.querySelector('input');   // старая кнопка исчезла — фокус на первое поле
        if (first) first.focus();
      });

      body.append(h('div', { class: 'prob-actions' }, bCheck, bHint, bShow, bNew), msg, hintBox, sol);
    }

    render(g.F.params(p, false));
    const rec = g.Progress.peek(topicId);
    if (rec && rec.probs[p.id]) card.classList.add('is-solved');
    return card;
  }

  App.renderProblems = function (topicId, problems, root) {
    root.innerHTML = '';
    root.append(App.ui.h('p', { class: 'prob-intro' }, 'Задачи идут от простой к трудной. Подсказки открываются по одной: первая подсказывает идею, следующие ближе к формулам. Кнопка «Новые числа» даёт ту же задачу с другими данными.'));
    problems.forEach((p, i) => root.append(p.kind === 'qual' ? qualCard(topicId, p, i) : calcCard(topicId, p, i)));
  };
})(window);

/* explain.js */
// «Объясни сам»: ответ своими словами и сверка с образцом.
(function (g) {
  'use strict';
  const App = g.App;

  App.renderExplain = function (topicId, items, root) {
    const { h } = App.ui;
    root.innerHTML = '';
    root.append(h('p', {}, 'Если можешь объяснить другу своими словами, значит понял. Напиши ответ, потом сравни с образцом и честно отметь, какие мысли у тебя есть.'));
    items.forEach((e, i) => {
      const rec = g.Progress.peek(topicId);
      const done = rec && rec.explain[e.id];
      const card = h('article', { class: 'explain-card' + (done ? ' is-solved' : '') },
        h('h3', { id: `ex-${e.id}`, html: `${i + 1}. ${e.q}` }));
      card.append(App.selfCheck({
        topicId, id: e.id, model: e.model, points: e.points, labelledBy: `ex-${e.id}`,
        onAccept: () => { g.Progress.explainDone(topicId, e.id); card.classList.add('is-solved'); },
      }));
      root.append(card);
    });
  };
})(window);

/* train.js */
// Общее для билетов, повторения и итоговых: загрузка тем, серия вопросов, часы.
(function (g) {
  'use strict';
  const App = g.App;

  // Банк вопросов и задач темы. Подключаем файлом <script>, а не fetch: так работает и без сервера, двойным щелчком.
  const cache = {};
  App.loadTopicData = function (id) {
    if (cache[id]) return cache[id];
    const meta = g.Progress.courseTopic(id);
    cache[id] = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = `assets/data/${id}.js${meta && meta.v ? `?v=${meta.v}` : ''}`;
      s.onload = () => {
        const data = g.TOPIC;
        g.TOPIC = undefined;
        s.remove();
        if (data && data.id === id) resolve(data); else reject(new Error(id));
      };
      s.onerror = () => { s.remove(); reject(new Error(id)); };
      document.head.append(s);
    });
    cache[id].catch(() => { delete cache[id]; });   // не вышло — в следующий раз пробуем заново
    return cache[id];
  };

  // Пока темы грузятся, показываем строку; нет связи — кнопку «Попробовать ещё раз».
  // Ученик мог уйти на другой экран, пока темы грузились: тогда ответ уже не нужен.
  let request = 0;
  App.dropTopics = () => { request++; };

  App.withTopics = async function (ids, root, use) {
    const { h } = App.ui;
    const mine = ++request;
    root.replaceChildren(h('p', { class: 'tr-wait', role: 'status' }, 'Достаю вопросы…'));
    let data;
    try {
      data = await Promise.all(ids.map(App.loadTopicData));
    } catch (e) {
      if (mine !== request) return;
      const again = h('button', { type: 'button', class: 'btn', onclick: () => App.withTopics(ids, root, use) }, 'Попробовать ещё раз');
      root.replaceChildren(h('p', { role: 'alert' }, 'Вопросы не загрузились: похоже, нет интернета. Чтобы сайт работал без связи, скачай курс на странице «Курс», раздел «Без интернета».'), again);
      again.focus();
      return;
    }
    if (mine !== request) return;
    use(Object.fromEntries(data.map((d) => [d.id, d])));
  };

  App.calcProblems = (data) => data.problems.filter((p) => typeof p.solve === 'function');

  // Серия вопросов и задач по одному. items: { topic, q } или { topic, p }.
  // onAnswer(item, ok) — после каждого, onDone(results) — в конце.
  App.runSeries = function (root, items, { onAnswer, onDone }) {
    const { h, question } = App.ui;
    const results = [];
    let i = 0;

    function show() {
      const item = items[i];
      const label = `${item.p ? 'Задача' : 'Вопрос'}, ${i + 1} из ${items.length}`;
      const bar = h('div', { class: 'quiz-progress', role: 'progressbar', 'aria-label': 'Пройдено', 'aria-valuemin': '0', 'aria-valuemax': String(items.length), 'aria-valuenow': String(i) },
        h('span', { style: `width:${(i / items.length) * 100}%` }));
      const next = h('button', { type: 'button', class: 'btn-primary tr-next', hidden: true }, i + 1 < items.length ? 'Дальше' : 'Узнать результат');
      const answered = (ok) => {
        results.push({ item, ok });
        if (onAnswer) onAnswer(item, ok);
        next.hidden = false;
      };
      next.addEventListener('click', () => { i++; if (i < items.length) show(); else onDone(results); });

      let card;
      if (item.p) {
        const ex = App.examProblem(item.p, `s${i}-`);
        const send = h('button', { type: 'button', class: 'btn-primary' }, 'Ответить');
        send.addEventListener('click', () => { const ok = ex.submit(); if (ok === null) return; send.hidden = true; answered(ok); ex.el.querySelector('.solution h4').focus(); });
        card = h('div', { class: 'prob' }, h('p', { class: 'q-label' }, label), ex.el, send);
      } else {
        card = question(item.q, { label, onAnswer: (ok) => { answered(ok); next.focus(); } });
      }
      root.replaceChildren(bar, card, next);
      const top = root.getBoundingClientRect().top;
      if (top < 0) g.scrollBy(0, top - 80);   // длинный разбор прокрутил страницу вниз
      const first = card.querySelector('button, input');
      if (first) first.focus({ preventScroll: true });
    }

    show();
  };

  // Печать с оценкой и строками рядом. Заголовок получает фокус.
  App.showGrade = function (root, grade, title, ...lines) {
    const { h } = App.ui;
    const head = h('h2', { class: 'qr-score', tabindex: '-1' }, title);
    root.replaceChildren(h('div', { class: 'quiz-result' },
      h('div', { class: `stamp stamp-${grade}`, 'aria-hidden': 'true' }, String(grade)),
      h('div', {}, head, lines.map((x) => (x ? h('p', {}, x) : null)))));
    const top = root.getBoundingClientRect().top;
    if (top < 0) g.scrollBy(0, top - 80);
    head.focus({ preventScroll: true });
  };

  // Часы на ответ. Ничего не запрещают, только показывают время; их можно спрятать.
  const HIDE_KEY = 'fizika.timer.hidden';
  App.timer = function (minutes) {
    const { h } = App.ui;
    const read = () => { try { return localStorage.getItem(HIDE_KEY) === '1'; } catch (e) { return false; } };
    let hidden = read();
    const end = Date.now() + minutes * 6e4;
    const digits = h('span', { class: 'tm-digits' });
    const said = h('span', { class: 'sr-only', role: 'status' });
    const toggle = h('button', { type: 'button', class: 'linkish' });
    const el = h('div', { class: 'tr-timer' }, digits, toggle, said);
    let over = false;
    const tick = () => {
      const left = Math.round((end - Date.now()) / 1000);
      const s = Math.abs(left);
      digits.textContent = `${left < 0 ? 'сверх времени ' : ''}${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
      el.classList.toggle('is-over', left < 0);
      if (left < 0 && !over) { over = true; if (!hidden) said.textContent = 'Время вышло, но ответ можно закончить.'; }
    };
    const sync = () => { digits.hidden = hidden; toggle.textContent = hidden ? 'Показать время' : 'Скрыть время'; };
    toggle.addEventListener('click', () => { hidden = !hidden; try { localStorage.setItem(HIDE_KEY, hidden ? '1' : '0'); } catch (e) { /* не важно */ } sync(); });
    tick();
    sync();
    const id = setInterval(tick, 500);
    return { el, stop: () => clearInterval(id) };
  };

  // «через 3 дня», «завтра» и т. п.
  App.plural = (n, one, few, many) => {
    const a = n % 10, b = n % 100;
    return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many;
  };
  App.inDays = (n) => (n <= 0 ? 'сегодня' : n === 1 ? 'завтра' : `через ${n} ${App.plural(n, 'день', 'дня', 'дней')}`);
})(window);

/* tickets.js */
// Билеты: вопросы кафедры, ответ своими словами, сверка с планом ответа.
(function (g) {
  'use strict';
  const App = g.App;

  const QUESTION_MIN = 10;   // минут на один вопрос
  const TICKET_MIN = 40;     // на билет целиком
  const SCOPE_KEY = 'fizika.exam.scope';
  const WEIGHT = { new: 4, weak: 3, know: 1 };   // что чаще попадается при случайном выборе
  const STATE = { new: 'не отвечал', weak: 'слабо', know: 'знаю' };

  App.initTickets = function () {
    const { $, h, tx } = App.ui;
    const P = g.Progress;
    const root = $('[data-tickets]');
    const head = $('[data-head]');
    const groups = g.EXAM;
    const all = groups.flatMap((gr, gi) => gr.list.map((t) => Object.assign({ gi, group: gr.title }, t)));
    const recent = [];
    let clock = null;

    // ---------- какие разделы спрашивать (первый семестр сдаёт не весь список) ----------

    let scope = new Set();
    try { scope = new Set((JSON.parse(localStorage.getItem(SCOPE_KEY)) || []).filter((i) => groups[i])); } catch (e) { /* спрашиваем всё */ }
    const inScope = (t) => !scope.size || scope.has(t.gi);

    function draw(pool) {
      const fresh = pool.filter((t) => !recent.includes(t.n));
      const from = fresh.length ? fresh : pool;
      const weights = from.map((t) => WEIGHT[P.ticketState(t.n)]);
      let x = Math.random() * weights.reduce((a, b) => a + b, 0);
      const i = weights.findIndex((w) => (x -= w) < 0);
      const t = from[i < 0 ? from.length - 1 : i];
      recent.push(t.n);
      if (recent.length > 6) recent.shift();
      return t;
    }

    // ---------- список ----------

    function counts(list) {
      const c = { know: 0, weak: 0, new: 0 };
      list.forEach((t) => { c[P.ticketState(t.n)]++; });
      return c;
    }

    function home() {
      head.hidden = false;
      const c = counts(all);
      const stat = (n, label) => h('div', { class: 'stat' }, h('span', { class: 'stat-num' }, String(n)), h('span', { class: 'stat-label' }, label));
      const chips = groups.map((gr, i) => {
        const b = h('button', { type: 'button', class: 'chip', 'aria-pressed': String(scope.has(i)) }, gr.title);
        b.addEventListener('click', () => {
          if (scope.has(i)) scope.delete(i); else scope.add(i);
          b.setAttribute('aria-pressed', String(scope.has(i)));
          try { localStorage.setItem(SCOPE_KEY, JSON.stringify([...scope])); } catch (e) { /* не важно */ }
          said();
        });
        return b;
      });
      const note = h('p', { class: 'tr-note', role: 'status' });
      const said = () => {
        const n = all.filter(inScope).length;
        note.textContent = scope.size ? `Спрошу из выбранного: ${n} ${App.plural(n, 'вопрос', 'вопроса', 'вопросов')}.` : 'Ничего не выбрано, поэтому спрошу из всего списка.';
      };
      said();

      root.replaceChildren(
        h('section', { class: 'dash-stats tr-stats', 'aria-label': 'Как идёт подготовка' }, stat(c.know, 'знаю'), stat(c.weak, 'слабо'), stat(c.new, 'не отвечал')),
        h('section', { class: 'tr-start' },
          h('h2', {}, 'Начать'),
          h('p', { id: 'scope-title' }, 'Отметь разделы, которые будут на экзамене:'),
          h('div', { class: 'chips', role: 'group', 'aria-labelledby': 'scope-title' }, chips),
          note,
          h('div', { class: 'tr-actions' },
            h('button', { type: 'button', class: 'btn-primary', onclick: () => go(`v${draw(all.filter(inScope)).n}`) }, 'Случайный вопрос'),
            h('button', { type: 'button', class: 'btn', onclick: () => go('bilet') }, 'Целый билет')),
          h('p', { class: 'tr-note' }, `В билете два вопроса и задача, на всё ${TICKET_MIN} минут. Это обычный вид билета. Если на твоей кафедре по-другому, тренируйся отдельными вопросами.`)),
        h('section', { class: 'tr-list' }, h('h2', {}, 'Все вопросы'),
          groups.map((gr, i) => {
            const list = all.filter((t) => t.gi === i);
            return h('details', { class: 'tk-group' },
              h('summary', {}, h('span', { class: 'tk-title' }, gr.title),
                h('span', { class: 'tk-dots', 'aria-hidden': 'true' }, list.map((t) => h('i', { class: `is-${P.ticketState(t.n)}` }))),
                h('span', { class: 'tk-count' }, `знаю ${counts(list).know} из ${list.length}`)),
              h('ol', { class: 'tk-questions' }, list.map((t) => h('li', { value: String(t.n) },
                h('a', { href: `#v${t.n}` }, t.q), ' ',
                h('span', { class: `tk-state is-${P.ticketState(t.n)}` }, STATE[P.ticketState(t.n)])))));
          })));
    }

    // ---------- один вопрос ----------

    // Поле для ответа и план, который открывается после него.
    function answerCard(t, tag) {
      const id = `tk-${t.n}`;
      const plan = h('div', { class: 'sc-model', hidden: true });
      const el = h('article', { class: 'explain-card' },
        h('p', { class: 'q-label' }, `Вопрос ${t.n}, ${t.group.toLowerCase()}`),
        h(tag, { id, class: 'tk-q' }, t.q),
        App.noteField({ topicId: 'exam', id: String(t.n), labelledBy: id, placeholder: 'План ответа и формулы своими словами. Можно ответить вслух и ничего не писать.' }),
        plan);
      let count = () => 0;
      const reveal = (onChange) => {
        const points = App.pointList(t.points.map(tx), onChange);
        count = points.count;
        const title = h('h3', { tabindex: '-1' }, 'План хорошего ответа');
        plan.replaceChildren(title,
          h('p', { class: 'sc-points-title' }, 'Отметь мысли, которые у тебя были. Честно: на экзамене подсказать будет некому.'),
          points.list,
          h('p', { class: 'tk-links' }, 'Подробно в курсе: ', t.links.map(([topic, chunk, name], i) => [i ? ', ' : '', h('a', { href: `t-${topic}.html#${chunk}` }, name)]).flat(), '.'));
        plan.hidden = false;
        return title;
      };
      return { t, el, reveal, share: () => Math.round((count() / t.points.length) * 100), count: () => count() };
    }

    const need = (t) => Math.ceil(t.points.length * (P.PASS_PCT / 100));

    function bar(minutes) {
      clock = App.timer(minutes);
      return h('div', { class: 'tr-bar' }, h('a', { href: '#spisok' }, 'К списку вопросов'), clock.el);
    }

    function single(t) {
      const card = answerCard(t, 'h1');
      const compare = h('button', { type: 'button', class: 'btn-primary' }, 'Сравнить с планом');
      const save = h('button', { type: 'button', class: 'btn-primary', hidden: true }, 'Записать результат');
      const msg = h('p', { class: 'sc-msg', role: 'status' });
      const after = h('div', { class: 'tr-actions', hidden: true },
        h('button', { type: 'button', class: 'btn-primary', onclick: () => go(`v${draw(all.filter((x) => inScope(x) && x.n !== t.n)).n}`) }, 'Следующий вопрос'),
        h('a', { class: 'btn', href: '#spisok' }, 'К списку'));
      const progress = (n) => { msg.textContent = `Отмечено ${n} из ${t.points.length}. Чтобы вопрос перешёл в «знаю», нужно ${need(t)}.`; };
      compare.addEventListener('click', () => { compare.hidden = true; save.hidden = false; clock.stop(); progress(0); card.reveal(progress).focus(); });
      save.addEventListener('click', () => {
        const share = card.share();
        P.ticketAnswered(t.n, share);
        card.el.querySelectorAll('.sc-points input').forEach((x) => { x.disabled = true; });
        msg.textContent = share >= P.PASS_PCT
          ? 'Записано в «знаю». Вопрос ещё попадётся, но реже.'
          : 'Записано в «слабо». Перечитай разделы по ссылкам выше, вопрос скоро попадётся снова.';
        save.hidden = true;
        after.hidden = false;
        after.firstChild.focus();
      });
      root.replaceChildren(bar(QUESTION_MIN), card.el, compare, msg, save, after);
    }

    // ---------- целый билет ----------

    function ticket() {
      const pool = all.filter(inScope);
      const a = draw(pool);
      const other = pool.filter((t) => t.gi !== a.gi);
      const b = draw(other.length ? other : pool.filter((t) => t.n !== a.n));
      // Задача по теме, о которой в этом билете ещё не спросили.
      const used = new Set([a, b].flatMap((t) => t.links.map((l) => l[0])));
      const topics = [...new Set(pool.flatMap((t) => t.links.map((l) => l[0])))];
      const free = topics.filter((id) => !used.has(id));
      const topic = App.ui.shuffle(free.length ? free : topics)[0];

      App.withTopics([topic], root, (data) => {
        const calc = App.calcProblems(data[topic]);
        const easy = calc.filter((p) => (p.level || 1) <= 2);
        const ex = App.examProblem(App.ui.shuffle(easy.length ? easy : calc)[0], 'tk-');
        const cards = [answerCard(a, 'h2'), answerCard(b, 'h2')];
        const send = h('button', { type: 'button', class: 'btn-primary' }, 'Сдать билет');
        const total = h('button', { type: 'button', class: 'btn-primary', hidden: true }, 'Узнать оценку');
        const msg = h('p', { class: 'sc-msg', role: 'status' });
        const result = h('div', {});
        let solved = false;

        send.addEventListener('click', () => {
          const ok = ex.submit();
          if (ok === null) return;
          solved = ok;
          clock.stop();
          const titles = cards.map((c) => c.reveal(() => {}));
          send.hidden = true;
          total.hidden = false;
          msg.textContent = 'Сверь оба ответа с планом, отметь свои мысли и узнай оценку.';
          titles[0].focus();
          titles[0].scrollIntoView({ block: 'center' });
        });
        total.addEventListener('click', () => {
          cards.forEach((c) => { P.ticketAnswered(c.t.n, c.share()); c.el.querySelectorAll('input').forEach((x) => { x.disabled = true; }); });
          const pct = Math.round((cards[0].share() + cards[1].share() + (solved ? 100 : 0)) / 3);
          const grade = P.grade(pct);
          total.hidden = true;
          msg.textContent = '';
          App.showGrade(result, grade, `За этот билет ${grade}`,
            ...cards.map((c) => `Вопрос ${c.t.n}: ${c.count()} из ${c.t.points.length} мыслей.`),
            solved ? 'Задача решена.' : h('span', {}, 'Задача не сошлась. Она из темы ', h('a', { href: `t-${topic}.html#problems` }, `«${data[topic].title || P.courseTopic(topic).title}»`), '.'));
          result.append(h('div', { class: 'tr-actions' },
            h('button', { type: 'button', class: 'btn-primary', onclick: () => { g.scrollTo(0, 0); route(); } }, 'Ещё билет'),
            h('a', { class: 'btn', href: '#spisok' }, 'К списку')));
        });

        root.replaceChildren(bar(TICKET_MIN), h('h1', { class: 'tr-h1' }, 'Билет'), cards[0].el, cards[1].el,
          h('article', { class: 'prob' }, h('h2', { class: 'tk-q' }, 'Задача'), ex.el), send, msg, total, result);
      });
    }

    // ---------- адреса: #v12 — вопрос, #bilet — билет, остальное — список ----------

    function go(hash) { if (location.hash === `#${hash}`) route(); else location.hash = hash; }

    function route() {
      App.dropTopics();
      if (clock) { clock.stop(); clock = null; }
      const m = location.hash.match(/^#v(\d+)$/);
      const t = m && all.find((x) => x.n === Number(m[1]));
      const isTicket = location.hash === '#bilet';
      head.hidden = !!t || isTicket;
      if (t) single(t); else if (isTicket) ticket(); else home();
      if (t || isTicket) g.scrollTo(0, 0);
    }
    // «Перейти к содержанию» меняет адрес на #main, а здесь адрес решает, что открыто: переводим фокус без него.
    $('.skip').addEventListener('click', (e) => { e.preventDefault(); const m = $('#main'); m.tabIndex = -1; m.focus(); });
    g.addEventListener('hashchange', route);
    route();
  };
})(window);

/* review.js */
// Повторение (через 1, 3, 7 и 21 день после теста) и итоговые по разделам.
(function (g) {
  'use strict';
  const App = g.App;

  // ---------- повторение ----------

  const PER_TOPIC = 4;
  const PER_SESSION = 5;

  App.initReview = function () {
    const { $, h, shuffle } = App.ui;
    const P = g.Progress;
    const root = $('[data-review]');
    const title = (id) => P.courseTopic(id).title;
    const dots = (step) => h('span', { class: 'rv-dots', role: 'img', 'aria-label': `Пройдено повторений: ${step} из ${P.REVIEW_DAYS.length}` },
      P.REVIEW_DAYS.map((_, i) => h('i', { class: i < step ? 'on' : '' })));
    const row = (r, when) => h('li', {}, h('a', { href: `t-${r.id}.html` }, title(r.id)), dots(r.step), h('span', { class: 'rv-when' }, when));

    function home() {
      const list = P.reviewList();
      const due = list.filter((r) => !r.done && r.days <= 0);
      const later = list.filter((r) => !r.done && r.days > 0);
      const done = list.filter((r) => r.done);
      if (!list.length) {
        root.replaceChildren(h('div', { class: 'tr-start' }, h('h2', {}, 'Пока повторять нечего'),
          h('p', {}, 'Тема появится здесь на следующий день после того, как ты сдашь тест по ней на 4 или 5.'),
          h('a', { class: 'btn-primary', href: 'kurs.html#course' }, 'Выбрать тему')));
        return;
      }
      const batch = due.slice(0, PER_SESSION);
      const n = batch.length * PER_TOPIC;
      root.replaceChildren(...[
        h('section', { class: 'tr-start' },
          h('h2', {}, due.length ? `Сегодня ${due.length} ${App.plural(due.length, 'тема', 'темы', 'тем')}` : 'На сегодня всё'),
          due.length
            ? h('p', {}, `${n} ${App.plural(n, 'вопрос', 'вопроса', 'вопросов')} вперемешку, минут на ${Math.max(3, Math.round(n * 0.7))}.${due.length > PER_SESSION ? ` За один раз не больше ${PER_SESSION} тем, остальные следом.` : ''}`)
            : h('p', {}, `Следующее повторение ${later.length ? App.inDays(later[0].days) : 'не запланировано: все темы закреплены'}.`),
          due.length ? h('button', { type: 'button', class: 'btn-primary', onclick: () => run(batch.map((r) => r.id)) }, 'Повторить') : null),
        due.length ? h('section', {}, h('h2', {}, 'Пора повторить'), h('ul', { class: 'rv-list' }, due.map((r) => row(r, r.days < 0 ? `ждёт ${-r.days} ${App.plural(-r.days, 'день', 'дня', 'дней')}` : 'сегодня')))) : null,
        later.length ? h('section', {}, h('h2', {}, 'Дальше по плану'), h('ul', { class: 'rv-list' }, later.map((r) => row(r, App.inDays(r.days))))) : null,
        done.length ? h('section', {}, h('h2', {}, 'Закреплены'), h('ul', { class: 'rv-list' }, done.map((r) => row(r, 'четыре повторения пройдены')))) : null,
      ].filter(Boolean));
    }

    function run(ids) {
      App.withTopics(ids, root, (data) => {
        const items = shuffle(ids.flatMap((id) => shuffle(data[id].quiz).slice(0, PER_TOPIC).map((q) => ({ topic: id, q }))));
        const score = Object.fromEntries(ids.map((id) => [id, { right: 0, seen: 0, plan: null }]));
        App.runSeries(root, items, {
          onAnswer: ({ topic }, ok) => {
            const s = score[topic];
            s.seen++;
            if (ok) s.right++;
            // Тема закончилась — записываем сразу: даже если закрыть страницу, результат не пропадёт.
            if (s.seen === PER_TOPIC) s.plan = P.reviewed(topic, s.right, PER_TOPIC);
          },
          onDone: (results) => {
            const wrong = results.filter((r) => !r.ok).map((r) => r.item);
            const head = h('h2', { tabindex: '-1' }, `Вспомнил ${results.length - wrong.length} из ${results.length}`);
            root.replaceChildren(...[head,
              h('ul', { class: 'rv-list' }, ids.map((id) => {
                const s = score[id];
                return row(s.plan, `${s.right} из ${PER_TOPIC}, ${s.plan.done ? 'тема закреплена' : `снова ${App.inDays(s.plan.days)}`}`);
              })),
              wrong.length ? h('h3', {}, 'Разбор ошибок') : null,
              wrong.length ? App.errorList(wrong) : null,
              h('div', { class: 'tr-actions' }, h('button', { type: 'button', class: 'btn-primary', onclick: () => { g.scrollTo(0, 0); home(); } }, 'К списку повторений')),
            ].filter(Boolean));
            g.scrollTo(0, 0);
            head.focus({ preventScroll: true });
          },
        });
      });
    }

    home();
  };

  // ---------- итоговая по разделу ----------

  const QUESTIONS = 12;
  const PROBLEMS = 3;
  const PROBLEM_WEIGHT = 2;   // задача весит как два вопроса

  App.initFinals = function () {
    const { $, h, shuffle } = App.ui;
    const P = g.Progress;
    const root = $('[data-finals]');
    const section = g.COURSE.sections.find((s) => s.id === new URLSearchParams(location.search).get('s'));
    const best = (id) => {
      const f = P.state.finals[id];
      return f ? `лучшая оценка ${P.grade(f.best)}, ${f.best}%` : 'ещё не пробовал';
    };

    if (!section) {
      root.replaceChildren(h('ul', { class: 'rv-list fn-list' }, g.COURSE.sections.map((s) => h('li', {},
        h('a', { href: `itog.html?s=${s.id}` }, `${s.n}. ${s.title}`), h('span', { class: 'rv-when' }, best(s.id))))));
      return;
    }

    $('[data-head] h1').textContent = `Итоговая: ${section.title}`;

    function start() {
      const st = P.sectionStats(section);
      root.replaceChildren(h('section', { class: 'tr-start' },
        h('h2', {}, 'Как всё устроено'),
        h('p', {}, `${QUESTIONS} вопросов и ${PROBLEMS} задачи из разных тем раздела, вперемешку. Из какой темы вопрос, узнаешь в самом конце: на экзамене тоже придётся самому понять, какой закон применить.`),
        h('p', {}, 'Подсказок нет, ответ на каждый вопрос один. Задача весит как два вопроса.'),
        st.mastered < st.total ? h('p', { class: 'tr-note' }, `Освоено тем: ${st.mastered} из ${st.total}. Пробовать можно и сейчас, просто часть вопросов будет незнакомой.`) : null,
        h('p', { class: 'tr-note' }, `Твой результат: ${best(section.id)}.`),
        h('div', { class: 'tr-actions' }, h('button', { type: 'button', class: 'btn-primary', onclick: run }, 'Начать'),
          h('a', { class: 'btn', href: 'itog.html' }, 'Другой раздел'))));
    }

    function run() {
      const topics = shuffle(section.topics.filter((t) => t.ready).map((t) => t.id));
      const forQuestions = Array.from({ length: QUESTIONS }, (_, i) => topics[i % topics.length]);
      const forProblems = Array.from({ length: PROBLEMS }, (_, i) => topics[topics.length - 1 - (i % topics.length)]);
      App.withTopics([...new Set([...forQuestions, ...forProblems])], root, (data) => {
        const bank = {};
        const take = (id, kind, list) => { const k = `${kind}.${id}`; bank[k] = bank[k] || shuffle(list()); return bank[k].pop(); };
        const items = shuffle([
          ...forQuestions.map((id) => ({ topic: id, q: take(id, 'q', () => data[id].quiz) })),
          ...forProblems.map((id) => ({ topic: id, p: take(id, 'p', () => App.calcProblems(data[id])) })),
        ].filter((x) => x.q || x.p));
        App.runSeries(root, items, { onDone: finish });
      });
    }

    function finish(results) {
      const weight = (r) => (r.item.p ? PROBLEM_WEIGHT : 1);
      const sum = (list) => list.reduce((n, r) => n + weight(r), 0);
      const pct = Math.round((sum(results.filter((r) => r.ok)) / sum(results)) * 100);
      const before = P.totalXp();
      const grade = P.finalResult(section.id, pct);
      const gained = P.totalXp() - before;
      const wrong = results.filter((r) => !r.ok);
      const count = (kind) => { const list = results.filter((r) => r.item[kind]); return `${list.filter((r) => r.ok).length} из ${list.length}`; };
      App.showGrade(root, grade, `Оценка ${grade}, ${pct}%`, `Вопросы: ${count('q')}. Задачи: ${count('p')}.`, gained > 0 ? `+${gained} очков` : null);

      const weak = [...new Set(wrong.map((r) => r.item.topic))];
      if (weak.length) {
        root.append(h('h2', {}, 'Где слабо'), h('ul', { class: 'rv-list' }, weak.map((id) => {
          const mine = wrong.filter((r) => r.item.topic === id);
          const q = mine.filter((r) => r.item.q).length;
          const p = mine.length - q;
          const what = [q ? `${q} ${App.plural(q, 'вопрос', 'вопроса', 'вопросов')}` : '', p ? `${p} ${App.plural(p, 'задача', 'задачи', 'задач')}` : ''].filter(Boolean).join(' и ');
          return h('li', {}, h('a', { href: `t-${id}.html${q ? '' : '#problems'}` }, P.courseTopic(id).title), h('span', { class: 'rv-when' }, `мимо: ${what}`));
        })));
        const questions = wrong.filter((r) => r.item.q).map((r) => r.item);
        if (questions.length) root.append(h('details', { class: 'tk-group' }, h('summary', {}, h('span', { class: 'tk-title' }, 'Разбор вопросов')), App.errorList(questions)));
      } else {
        root.append(h('p', {}, 'Ни одной ошибки. Раздел ты знаешь.'));
      }
      root.append(h('div', { class: 'tr-actions' },
        h('button', { type: 'button', class: 'btn-primary', onclick: run }, 'Ещё раз, вопросы будут другие'),
        h('a', { class: 'btn', href: 'itog.html' }, 'Другой раздел')));
    }

    start();
  };
})(window);

/* formulas.js */
// Формулы и поиск: найти формулу, раздел теории или вопрос экзамена; собрать шпаргалку и напечатать.
(function (g) {
  'use strict';
  const App = g.App;

  const LIMIT = { formulas: 24, chunks: 12, exam: 8 };
  const PICK_KEY = 'fizika.sheet';

  // «Ёмкости» и «емкость» должны находить одно и то же: ё → е, окончание отбрасываем.
  const lower = (s) => String(s).toLowerCase().replace(/ё/g, 'е');
  const ENDING = /(?:иями|ями|ами|ого|его|ому|ему|ыми|ими|иях|ях|ах|ией|ов|ев|ей|ой|ый|ий|ая|яя|ое|ее|ые|ие|ую|юю|ом|ем|ам|ям|ия|ию|ии|а|я|о|е|ы|и|у|ю|ь|й)$/;
  const stem = (w) => { const s = w.length > 4 ? w.replace(ENDING, '') : w; return s.length >= 3 ? s : w; };
  const words = (s) => lower(s).split(/[^a-zа-я0-9]+/).filter(Boolean);
  const STOP = new Set(['и', 'в', 'на', 'для', 'по', 'из', 'от', 'с', 'к', 'о', 'об', 'формула', 'формулы', 'закон', 'законы']);
  const text = (s) => words(String(s).replace(/\$[^$]*\$/g, ' ')).join(' ');

  // Все слова запроса должны найтись как начала слов. title — где совпадение ценнее.
  function score(tokens, title, body) {
    let sum = 0;
    for (const t of tokens) {
      if (` ${title}`.includes(` ${t}`)) sum += 3;
      else if (` ${body}`.includes(` ${t}`)) sum += 1;
      else return 0;
    }
    return sum;
  }

  App.initFormulas = function () {
    const { $, h, tx } = App.ui;
    const root = $('[data-formulas]');
    const index = g.INDEX;
    const allTopics = index.flatMap((s) => s.topics.map((t) => Object.assign({ section: s }, t)));

    // Формула в data.js записана либо голым TeX, либо уже в $$…$$, иногда с текстом рядом.
    // \displaystyle: иначе дроби на бумаге выходят слишком мелкими.
    const formula = (f) => tx((/\$/.test(f) ? f.replace(/\$\$/g, '$') : `$${f}$`).replace(/\$([^$]+)\$/g, (_, t) => `$\\displaystyle ${t}$`));
    const rowOf = ([f, when, name], from) => h('li', { class: 'fm-row' }, h('div', { class: 'fm-name' }, name), h('div', { class: 'fm-tex', html: formula(f) }),
      h('div', { class: 'fm-when' }, h('span', { html: tx(when || '') }), from ? h('a', { href: `t-${from.id}.html#formulas` }, from.title) : null));

    const docs = allTopics.flatMap((t) => {
      const title = text(t.title);
      return [
        ...t.formulas.map((f) => ({ kind: 'formulas', t, f, title: text(f[2]), body: `${text(f[3])} ${text(f[1])} ${title}` })),
        ...t.chunks.map(([id, name]) => ({ kind: 'chunks', t, id, name, title: text(name), body: title })),
      ];
    }).concat(g.EXAM.flatMap((gr) => gr.list.map((q) => ({ kind: 'exam', q, title: text(q.q), body: text(gr.title) }))));

    // ---------- поиск ----------

    const input = h('input', { type: 'search', id: 'fm-search', class: 'fm-input', placeholder: 'Например: ёмкость конденсатора', autocomplete: 'off', enterkeyhint: 'search' });
    const status = h('p', { class: 'tr-note', role: 'status' });
    const found = h('div', { class: 'fm-found' });

    function search() {
      const all = words(input.value);
      const useful = all.filter((w) => !STOP.has(w));
      const tokens = (useful.length ? useful : all).map(stem);
      const query = tokens.join('').length >= 2;
      sheet.hidden = query;
      found.replaceChildren();
      status.textContent = '';
      const url = input.value.trim() ? `?q=${encodeURIComponent(input.value.trim())}` : location.pathname.split('/').pop();
      try { history.replaceState(null, '', url); } catch (e) { /* с диска адрес не меняем */ }
      if (!query) return;
      const hits = docs.map((d) => ({ d, s: score(tokens, d.title, d.body) })).filter((x) => x.s).sort((a, b) => b.s - a.s).map((x) => x.d);
      const part = (kind, title, make) => {
        const list = hits.filter((d) => d.kind === kind);
        if (!list.length) return 0;
        const ul = h('ul', { class: kind === 'formulas' ? 'fm-list' : 'rv-list' }, list.slice(0, LIMIT[kind]).map(make));
        const rest = list.slice(LIMIT[kind]);
        const more = rest.length ? h('button', { type: 'button', class: 'btn btn-quiet' }, `Показать ещё ${rest.length}`) : null;
        if (more) more.addEventListener('click', () => { const added = rest.map(make); ul.append(...added); more.remove(); const a = added[0].querySelector('a'); if (a) a.focus(); });
        found.append(h('section', {}, h('h2', {}, title), ul, more));
        return list.length;
      };
      const n = part('formulas', 'Формулы', (d) => rowOf(d.f, d.t))
        + part('chunks', 'Разделы теории', (d) => h('li', {}, h('a', { href: `t-${d.t.id}.html#${d.id}` }, d.name), h('span', { class: 'rv-when' }, d.t.title)))
        + part('exam', 'Вопросы экзамена', (d) => h('li', {}, h('a', { href: `bilety.html#v${d.q.n}` }, `${d.q.n}. ${d.q.q}`)));
      status.textContent = n ? `Нашлось: ${n}.` : 'Ничего не нашлось. Попробуй одно слово, например «импульс», или другое название.';
    }

    let timer = null;
    input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(search, 120); });

    // ---------- шпаргалка ----------

    let picked = new Set();
    try { picked = new Set((JSON.parse(localStorage.getItem(PICK_KEY)) || []).filter((id) => index.some((s) => s.id === id))); } catch (e) { /* начнём с пустой */ }
    if (!picked.size) picked.add(index[0].id);

    const pages = h('div', { class: 'fm-sheet' });
    const built = {};   // раздел набираем один раз
    const count = h('p', { class: 'tr-note', role: 'status' });
    const print = h('button', { type: 'button', class: 'btn-primary', onclick: () => g.print() }, 'Распечатать');
    const short = h('input', { type: 'checkbox' });
    short.addEventListener('change', () => pages.classList.toggle('is-short', short.checked));

    function build(s) {
      if (!built[s.id]) {
        built[s.id] = h('section', { class: 'fm-section' }, h('h2', {}, `${s.n}. ${s.title}`),
          s.topics.map((t) => h('div', { class: 'fm-topic' }, h('h3', {}, h('a', { href: `t-${t.id}.html` }, t.title)),
            h('ul', { class: 'fm-list' }, t.formulas.map((f) => rowOf(f))))));
      }
      return built[s.id];
    }

    function sync() {
      const list = index.filter((s) => picked.has(s.id));
      pages.replaceChildren(...list.map(build));
      const n = list.reduce((a, s) => a + s.topics.reduce((b, t) => b + t.formulas.length, 0), 0);
      count.textContent = n ? `${n} ${App.plural(n, 'формула', 'формулы', 'формул')}.` : 'Выбери хотя бы один раздел.';
      print.disabled = !n;
      try { localStorage.setItem(PICK_KEY, JSON.stringify([...picked])); } catch (e) { /* не важно */ }
    }

    const chips = index.map((s) => {
      const b = h('button', { type: 'button', class: 'chip', 'aria-pressed': String(picked.has(s.id)) }, s.title);
      b.addEventListener('click', () => {
        if (picked.has(s.id)) picked.delete(s.id); else picked.add(s.id);
        b.setAttribute('aria-pressed', String(picked.has(s.id)));
        sync();
      });
      return b;
    });

    const sheet = h('section', { class: 'fm-build' },
      h('div', { class: 'fm-tools' },
        h('h2', { id: 'sheet-title' }, 'Шпаргалка'),
        h('p', {}, 'Выбери разделы. На бумаге формулы встанут в две колонки, без тёмного фона.'),
        h('div', { class: 'chips', role: 'group', 'aria-labelledby': 'sheet-title' }, chips),
        count,
        h('div', { class: 'tr-actions' }, print, h('label', { class: 'fm-short' }, short, ' без пояснений, когда формула верна'))),
      pages);

    sync();
    root.replaceChildren(h('div', { class: 'fm-search', role: 'search' }, h('label', { for: 'fm-search' }, 'Что найти'), input, status), found, sheet);
    const q = new URLSearchParams(location.search).get('q');
    if (q) { input.value = q; search(); }
  };
})(window);

/* offline.js */
// «Без интернета»: скачать курс в память браузера и поставить сайт как приложение.
(function (g) {
  'use strict';
  const App = g.App;
  const CACHE = 'fizika-v1';   // то же имя, что в sw.js
  const PARALLEL = 6;

  // Служебный скрипт браузера работает только у сайта с адресом https (и на localhost).
  const can = 'serviceWorker' in navigator && g.isSecureContext && /^https?:$/.test(location.protocol) && 'caches' in g;
  if (can && !/[?&]embed=1/.test(location.search)) {
    g.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Без интернета не заработает', e)));
  }

  let installEvent = null;
  g.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e; document.dispatchEvent(new CustomEvent('caninstall')); });

  const keyOf = ([path, , hash]) => new URL(hash ? `${path}?v=${hash}` : path, location.href).href;
  const mb = (n) => Math.max(1, Math.round(n / 1e6));

  App.initOffline = function () {
    const { $, h } = App.ui;
    const root = $('[data-offline]');
    if (!root) return;
    if (!can) {
      root.replaceChildren(h('p', { class: 'tr-note' }, location.protocol === 'file:'
        ? 'Ты открыл сайт с диска, он и так работает без интернета.'
        : 'Этот браузер не умеет сохранять сайты. Открой ссылку в Chrome, Safari или Яндекс Браузере.'));
      return;
    }

    const bar = h('div', { class: 'xp-bar', role: 'progressbar', 'aria-label': 'Скачано', 'aria-valuemin': '0', 'aria-valuemax': '100', hidden: true }, h('span', {}));
    const msg = h('p', { class: 'tr-note', role: 'status' });
    const load = h('button', { type: 'button', class: 'btn-primary', hidden: true }, 'Скачать курс');
    const install = h('button', { type: 'button', class: 'btn', hidden: true }, 'Поставить как приложение');
    root.replaceChildren(h('div', { class: 'tr-actions' }, load, install), bar, msg);

    const showInstall = () => { install.hidden = !installEvent; };
    document.addEventListener('caninstall', showInstall);
    showInstall();
    install.addEventListener('click', async () => { const e = installEvent; installEvent = null; install.hidden = true; if (e) await e.prompt(); });

    // Что из списка уже лежит в памяти. Страницы хранятся без метки, поэтому их версию помним отдельно.
    const PAGES_KEY = 'fizika.offline.pages';
    const pageMarks = () => { try { return JSON.parse(localStorage.getItem(PAGES_KEY)) || {}; } catch (e) { return {}; } };

    async function plan() {
      const res = await fetch('files.json', { cache: 'no-cache' });
      if (!res.ok) throw new Error(`files.json: ${res.status}`);
      const { files } = await res.json();
      const cache = await caches.open(CACHE);
      const have = new Set((await cache.keys()).map((r) => r.url));
      const marks = pageMarks();
      const isPage = (f) => f[0].endsWith('.html');
      const missing = files.filter((f) => (isPage(f) ? !have.has(keyOf([f[0]])) || marks[f[0]] !== f[2] : !have.has(keyOf(f))));
      return { files, missing, cache, some: files.length - missing.length };
    }

    const total = (list) => list.reduce((n, f) => n + f[1], 0);

    async function check() {
      try {
        const p = await plan();
        load.hidden = !p.missing.length;
        if (!p.missing.length) msg.textContent = 'Курс скачан целиком. Он откроется и без интернета.';
        else {
          const fresh = !localStorage.getItem(PAGES_KEY);
          load.textContent = fresh ? 'Скачать курс' : 'Докачать обновления';
          msg.textContent = `Уйдёт около ${mb(total(p.missing))} МБ трафика, лучше по вайфаю.`;
        }
      } catch (e) {
        msg.textContent = navigator.onLine === false || e instanceof TypeError
          ? 'Сейчас нет связи. Всё, что уже скачано, открывается.'
          : 'Список файлов не загрузился. Обнови страницу.';
      }
    }

    async function download() {
      load.disabled = true;
      bar.hidden = false;
      msg.textContent = 'Скачиваю…';
      const fill = bar.firstChild;
      try {
        const { files, missing, cache } = await plan();
        const all = total(missing) || 1;
        const marks = pageMarks();
        const queue = missing.slice();
        const failed = [];
        let got = 0;
        const worker = async () => {
          for (let f = queue.shift(); f; f = queue.shift()) {
            const page = f[0].endsWith('.html');
            try {
              // «reload» — мимо памяти браузера и sw.js: иначе вместо новой версии сохранится вчерашняя.
              const res = await fetch(page ? f[0] : keyOf(f), { cache: 'reload' });
              if (!res.ok) throw new Error(String(res.status));
              await cache.put(page ? keyOf([f[0]]) : keyOf(f), res);
              if (page) { marks[f[0]] = f[2]; localStorage.setItem(PAGES_KEY, JSON.stringify(marks)); }
            } catch (e) {
              if (e && e.name === 'QuotaExceededError') throw e;
              failed.push(f);
            }
            got += f[1];
            const pct = Math.min(100, Math.round((got / all) * 100));
            fill.style.width = `${pct}%`;
            bar.setAttribute('aria-valuenow', String(pct));
          }
        };
        await Promise.all(Array.from({ length: PARALLEL }, worker));
        // Убираем старые версии, но только когда всё новое на месте.
        const keep = new Set(files.map((f) => (f[0].endsWith('.html') ? keyOf([f[0]]) : keyOf(f))));
        if (!failed.length) for (const r of await cache.keys()) if (!r.url.split('?')[0].endsWith('.html') && !keep.has(r.url)) await cache.delete(r);
        bar.hidden = true;
        load.disabled = false;
        if (failed.length) { load.textContent = 'Докачать'; msg.textContent = `Не докачалось файлов: ${failed.length}. Проверь связь и нажми ещё раз, готовое заново не качается.`; }
        else { load.hidden = true; msg.textContent = 'Готово. Курс откроется и без интернета.'; }
      } catch (e) {
        bar.hidden = true;
        load.disabled = false;
        msg.textContent = e && e.name === 'QuotaExceededError'
          ? 'На телефоне не хватило места. Освободи около 80 МБ и нажми ещё раз.'
          : 'Не получилось: похоже, пропала связь. Нажми ещё раз, готовое заново не качается.';
      }
    }

    load.addEventListener('click', download);
    check();
  };
})(window);

/* topic.js */
// Страница темы: оглавление, учёт прочитанного, анимации, тест, задачи, статус освоения.
(function (g) {
  'use strict';
  const App = g.App;
  g.DEMOS = g.DEMOS || {};

  const BLOCK_TITLES = { video: 'Ролик', formulas: 'Шпаргалка', explain: 'Объясни сам', quiz: 'Тест', problems: 'Задачи' };

  function buildToc(topicId) {
    const { $, $$, h } = App.ui;
    const toc = $('[data-toc]');
    const list = h('ol', { class: 'toc-list' });
    const chunks = $$('.theory > .chunk');
    chunks.forEach((c) => {
      const title = c.querySelector('h2');
      list.append(h('li', { 'data-toc-for': c.id }, h('a', { href: `#${c.id}` }, title ? title.textContent : c.id)));
    });
    const extra = h('ul', { class: 'toc-extra' });
    $$('.theory > .block').forEach((b) => {
      const key = b.getAttribute('data-block');
      extra.append(h('li', { 'data-toc-for': b.id }, h('a', { href: `#${b.id}` }, BLOCK_TITLES[key] || key)));
    });
    toc.append(h('p', { class: 'toc-title' }, 'Теория'), list, extra);

    // Подсветка раздела, который сейчас на экране.
    if ('IntersectionObserver' in g) {
      const items = $$('[data-toc-for]', toc);
      const io = new IntersectionObserver((entries) => {
        entries.forEach((e) => {
          if (!e.isIntersecting) return;
          items.forEach((it) => {
            const here = it.getAttribute('data-toc-for') === e.target.id;
            it.classList.toggle('is-here', here);
            const a = it.querySelector('a');
            if (here) a.setAttribute('aria-current', 'location'); else a.removeAttribute('aria-current');
          });
        });
      }, { rootMargin: '-35% 0px -60% 0px' });
      [...chunks, ...$$('.theory > .block')].forEach((el) => io.observe(el));
    }
    return chunks;
  }

  // Кусок теории считается прочитанным, когда дочитан до конца и пробыл на экране хотя бы 20 секунд.
  function trackReading(topicId, chunks) {
    const MIN_MS = 20000;
    const seen = {};
    if (!('IntersectionObserver' in g)) return;
    const startIo = new IntersectionObserver((entries) => {
      entries.forEach((e) => { if (e.isIntersecting && !seen[e.target.id]) seen[e.target.id] = Date.now(); });
    }, { threshold: 0.15 });
    const endIo = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (!e.isIntersecting) return;
        const chunk = e.target.parentElement;
        const t0 = seen[chunk.id];
        if (t0 && Date.now() - t0 >= MIN_MS) {
          g.Progress.readChunk(topicId, chunk.id);
          endIo.unobserve(e.target);
        }
      });
    }, { threshold: 1 });
    chunks.forEach((c) => {
      startIo.observe(c);
      const end = document.createElement('span');
      end.className = 'chunk-end';
      end.setAttribute('aria-hidden', 'true');
      c.append(end);
      endIo.observe(end);
    });
  }

  function initDemos() {
    App.ui.$$('[data-demo]').forEach((el) => {
      const name = el.getAttribute('data-demo');
      const fn = g.DEMOS[name];
      let opts = {};
      try { opts = JSON.parse(el.getAttribute('data-opts') || '{}'); } catch (e) { console.error('Неверные data-opts у анимации', name, e); }
      if (!fn) { el.textContent = 'Анимация не загрузилась.'; console.error('Нет анимации', name); return; }
      try { fn(el, opts); } catch (e) { el.textContent = 'Анимация не запустилась.'; console.error(name, e); }
    });
  }

  // Кнопка «Пауза» под роликом. Ролик живёт в iframe, поэтому говорим с ним сообщениями
  // (так работает и с сервера, и при открытии файла двойным щелчком).
  function initVideoToggle() {
    const { $ } = App.ui;
    const btn = $('[data-video-toggle]');
    const frame = $('[data-video-frame]');
    if (!btn || !frame) return;
    const show = (paused) => {
      btn.hidden = false;
      btn.textContent = paused ? 'Смотреть' : 'Пауза';
      btn.setAttribute('aria-pressed', String(!!paused));
    };
    g.addEventListener('message', (e) => {
      const d = e.data;
      if (e.source === frame.contentWindow && d && d.fizika === 'video-state') show(d.paused);
    });
    btn.addEventListener('click', () => {
      if (frame.contentWindow) frame.contentWindow.postMessage({ fizika: 'video', cmd: 'toggle' }, '*');
    });
  }

  function renderStatus(topicId, chunks) {
    const { $, h } = App.ui;
    const P = g.Progress;
    const box = $('[data-topic-status]');
    const meta = (g.COURSE.sections.flatMap((s) => s.topics).find((t) => t.id === topicId)) || {};
    const rec = P.peek(topicId) || { chunks: {}, checks: {}, probs: {}, explain: {} };
    const T = g.TOPIC;
    const read = chunks.filter((c) => rec.chunks[c.id]).length;
    const checksTotal = Object.keys(T.checks || {}).length;
    const checksOk = Object.values(rec.checks).filter((c) => c.ok).length;
    const req = meta.required || [];
    const reqDone = req.filter((p) => rec.probs[p] && !rec.probs[p].shown).length;
    const quiz = rec.quiz;
    const mastered = P.isMastered(topicId);

    box.innerHTML = '';
    box.append(h('p', { class: 'ts-title' }, mastered ? 'Тема освоена' : 'До освоения темы'));
    const row = (label, value, ok) => h('li', { class: ok ? 'ok' : '' }, h('span', {}, label), h('b', {}, value));
    box.append(h('ul', { class: 'ts-list' },
      row('Теория прочитана', `${read} из ${chunks.length}`, read === chunks.length),
      row('Проверь себя', `${checksOk} из ${checksTotal}`, checksOk === checksTotal),
      row('Тест', quiz ? `${quiz.best}%, оценка ${P.grade(quiz.best)}` : 'не сдан', quiz && quiz.best >= P.PASS_PCT),
      row('Обязательные задачи', `${reqDone} из ${req.length}`, reqDone === req.length)));
    box.append(h('p', { class: 'ts-xp' }, `Очки за тему: ${P.topicXp(topicId)}`));
    App.ui.$$('[data-toc-for]').forEach((li) => li.classList.toggle('is-read', !!rec.chunks[li.getAttribute('data-toc-for')]));
  }

  App.initTopic = function (topicId) {
    const { $ } = App.ui;
    const T = g.TOPIC;
    if (!T) { console.error('Нет данных темы', topicId); return; }
    const chunks = buildToc(topicId);
    trackReading(topicId, chunks);
    App.renderChecks(topicId, T.checks || {});
    initDemos();
    initVideoToggle();
    App.renderExplain(topicId, T.explain || [], $('[data-explain]'));
    App.renderQuiz(topicId, T.quiz || [], $('[data-quiz]'));
    App.renderProblems(topicId, T.problems || [], $('[data-problems]'));
    renderStatus(topicId, chunks);
    g.Progress.onChange(() => renderStatus(topicId, chunks));
  };
})(window);

/* dashboard.js */
// Главная: ранг, кольцо прогресса по разделам, серия дней, календарь, карта курса.
(function (g) {
  'use strict';
  const App = g.App;
  const SVGNS = 'http://www.w3.org/2000/svg';

  function svg(tag, attrs) {
    const el = document.createElementNS(SVGNS, tag);
    for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
    return el;
  }

  // Кольцо: по дуге на раздел, закрашена доля освоенных тем.
  function ring(sections) {
    const P = g.Progress;
    const size = 220, r = 92, cx = 110, cy = 110, gap = 0.035;
    const root = svg('svg', { viewBox: `0 0 ${size} ${size}`, class: 'ring', role: 'img' });
    const total = sections.reduce((n, s) => n + s.topics.length, 0);
    let mastered = 0;
    let a0 = -Math.PI / 2;
    sections.forEach((s) => {
      const share = s.topics.length / total;
      const a1 = a0 + share * Math.PI * 2;
      const st = P.sectionStats(s);
      mastered += st.mastered;
      const arc = (from, to) => {
        const p = (a) => `${cx + r * Math.cos(a)} ${cy + r * Math.sin(a)}`;
        return `M ${p(from)} A ${r} ${r} 0 ${to - from > Math.PI ? 1 : 0} 1 ${p(to)}`;
      };
      const from = a0 + gap / 2, to = a1 - gap / 2;
      root.append(svg('path', { d: arc(from, to), class: 'ring-track' }));
      if (st.mastered) root.append(svg('path', { d: arc(from, from + (to - from) * (st.mastered / s.topics.length)), class: 'ring-fill' }));
      a0 = a1;
    });
    const pct = Math.round((mastered / total) * 100);
    const t1 = svg('text', { x: cx, y: cy + 6, class: 'ring-num', 'text-anchor': 'middle' });
    t1.textContent = `${pct}%`;
    const t2 = svg('text', { x: cx, y: cy + 30, class: 'ring-label', 'text-anchor': 'middle' });
    t2.textContent = 'курса освоено';
    root.append(t1, t2);
    root.setAttribute('aria-label', `Освоено ${mastered} тем из ${total}, ${pct}% курса`);
    return root;
  }

  function heat(container) {
    const { h } = App.ui;
    const weeks = g.innerWidth < 640 ? 12 : 22;
    const cols = g.Progress.heat(weeks);
    const level = (n) => (n === 0 ? 0 : n < 4 ? 1 : n < 10 ? 2 : n < 20 ? 3 : 4);
    const grid = h('div', { class: 'heat-grid', role: 'img', 'aria-label': 'Календарь занятий: чем ярче клетка, тем больше сделано за день' });
    cols.forEach((col) => {
      const c = h('div', { class: 'heat-col' });
      col.forEach((d) => c.append(h('span', { class: `heat-cell l${level(d.n)}${d.future ? ' future' : ''}`, title: `${d.date}: действий ${d.n}` })));
      grid.append(c);
    });
    const days = h('div', { class: 'heat-days', 'aria-hidden': 'true' }, ...['пн', '', 'ср', '', 'пт', '', 'вс'].map((d) => h('span', {}, d)));
    container.append(h('div', { class: 'heat-wrap' }, days, grid),
      h('p', { class: 'heat-legend' }, 'меньше ', ...[0, 1, 2, 3, 4].map((l) => h('span', { class: `heat-cell l${l}` })), ' больше'));
  }

  // Карточка ранга во всех оформлениях (CSS показывает одну). Нет своей — берём неоновую (основную),
  // нет и её — убираем картинку и помечаем контейнер классом no-art.
  function rankImgs(container, rank, alt) {
    const { h } = App.ui;
    const list = g.COURSE && g.COURSE.rankArt;
    const have = list ? (list[rank.id] || []) : null;
    if (have && !have.length) { container.classList.add('no-art'); return; }
    ['gold', 'neon', 'copper', 'notebook'].forEach((t) => {
      // Список от сборки: сразу берём файл, который точно есть (своё оформление или неон).
      const file = !have || have.includes(t) ? t : have.includes('neon') ? 'neon' : have[0];
      const img = h('img', { class: `rank-img art-${t}`, src: `assets/art/rank-${rank.id}.${file}.jpg`, alt, loading: 'lazy', decoding: 'async' });
      img.addEventListener('error', () => {
        if (t !== 'neon' && !img.dataset.fallback) { img.dataset.fallback = '1'; img.src = `assets/art/rank-${rank.id}.neon.jpg`; return; }
        img.remove(); container.classList.add('no-art');
      });
      container.append(img);
    });
  }

  function rankArt(container, rank) {
    container.innerHTML = '';
    rankImgs(container, rank, `Карточка ранга ${rank.name}`);
  }

  App.initDashboard = function () {
    const { $, h } = App.ui;
    const P = g.Progress;
    const C = g.COURSE;
    const r = P.rank();

    rankArt($('[data-rank-art]'), r.current);
    $('[data-rank-name]').textContent = r.current.name;
    $('[data-rank-motto]').textContent = r.current.motto;
    $('[data-xp-bar] span').style.width = `${Math.round(r.progress * 100)}%`;
    $('[data-xp-text]').textContent = r.next
      ? `${r.xp} очков. До ранга «${r.next.name}» осталось ${r.next.xp - r.xp}.`
      : `${r.xp} очков. Это высший ранг.`;

    const all = C.sections.flatMap((s) => s.topics);
    const ready = all.filter((t) => t.ready);
    const nextTopic = ready.find((t) => !P.isMastered(t.id));
    const started = ready.some((t) => P.peek(t.id));
    const cont = $('[data-continue]');
    if (nextTopic) {
      cont.href = `t-${nextTopic.id}.html`;
      cont.textContent = started ? `Продолжить: ${nextTopic.title}` : `Начать: ${nextTopic.title}`;
    } else {
      cont.textContent = 'Все готовые темы освоены';
      cont.removeAttribute('href');
    }

    $('[data-ring]').append(ring(C.sections));
    $('[data-stat="mastered"]').textContent = `${all.filter((t) => P.isMastered(t.id)).length}`;
    $('[data-stat="streak"]').textContent = String(P.streak());
    $('[data-stat="best"]').textContent = String(P.bestStreak());
    $('[data-stat="xp"]').textContent = String(r.xp);
    heat($('[data-heat]'));

    const ranks = $('[data-ranks]');
    P.RANKS.forEach((k, i) => {
      const state = i < r.index ? 'passed' : i === r.index ? 'current' : 'locked';
      // Состояние ранга — словами (для диктора), а не только прозрачностью.
      const said = { passed: 'пройден', current: 'твой ранг сейчас', locked: 'ещё закрыт' }[state];
      // Миниатюра — украшение (имя и состояние уже сказаны текстом), поэтому скрыта от диктора.
      const thumb = h('span', { class: 'ri-thumb', 'aria-hidden': 'true' });
      rankImgs(thumb, k, '');
      if (state === 'locked') thumb.append(h('span', { class: 'ri-lock' }));
      ranks.append(h('li', { class: `rank-item ${state}`, 'aria-current': state === 'current' ? 'step' : null },
        thumb,
        h('span', { class: 'ri-name' }, k.name),
        h('span', { class: 'sr-only' }, `, ${said}, `),
        h('span', { class: 'ri-xp' }, i === 0 ? 'с начала' : `${k.xp} оч.`)));
    });

    const know = Object.keys(P.state.exam).filter((n) => P.ticketState(n) === 'know').length;
    const due = P.reviewList().filter((x) => !x.done && x.days <= 0).length;
    $('[data-train="tickets"]').textContent = know ? `знаю ${know} из 91` : 'ещё не начат';
    $('[data-train="review"]').textContent = due ? `сегодня ${due} ${App.plural(due, 'тема', 'темы', 'тем')}` : 'на сегодня пусто';
    App.initOffline();

    C.sections.forEach((s) => {
      const final = P.state.finals[s.id];
      if (final) $(`[data-final-for="${s.id}"]`).textContent = `Итоговая: ${P.grade(final.best)}`;
      const st = P.sectionStats(s);
      const count = $(`[data-count-for="${s.id}"]`);
      count.textContent = st.ready ? `освоено ${st.mastered} из ${st.total}` : 'скоро';
      const medal = $(`[data-medal-for="${s.id}"]`);
      if (st.medal) { medal.className = `sec-medal medal-${st.medal}`; medal.textContent = { bronze: 'бронза', silver: 'серебро', gold: 'золото' }[st.medal]; }
      s.topics.forEach((t) => {
        const cell = $(`[data-state-for="${t.id}"]`);
        const item = $(`[data-topic-item="${t.id}"]`);
        let state = 'soon', label = 'скоро';
        if (t.ready) {
          const rec = P.peek(t.id);
          if (P.isMastered(t.id)) { state = 'mastered'; label = 'освоена'; }
          else if (rec) { state = 'started'; label = 'начата'; }
          else { state = 'new'; label = 'новая'; }
        }
        cell.textContent = label;
        item.classList.add(`st-${state}`);
      });
    });
  };
})(window);

/* design.js */
// Страница выбора оформления: четыре окошка с одним и тем же сайтом.
(function (g) {
  'use strict';
  const App = g.App;

  const PAGE_W = 1280; // ширина, на которой показываем сайт внутри окошка

  // Окошко показывает уменьшенную копию страницы шириной PAGE_W во всю ширину карточки.
  function fitFrames() {
    App.ui.$$('.dz-frame').forEach((box) => {
      const f = box.querySelector('iframe');
      const k = box.clientWidth / PAGE_W;
      f.style.width = PAGE_W + 'px';
      f.style.height = Math.ceil(box.clientHeight / k) + 'px';
      f.style.transform = `scale(${k})`;
    });
  }

  App.initDesign = function () {
    const { $$ } = App.ui;
    fitFrames();
    g.addEventListener('resize', fitFrames);
    const buttons = $$('[data-dz-show]');
    buttons.forEach((b) => b.addEventListener('click', () => {
      const page = b.getAttribute('data-dz-show');
      buttons.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      $$('[data-dz]').forEach((card) => {
        const theme = card.getAttribute('data-dz');
        const [file, hash] = page.split('#');
        card.querySelector('[data-dz-frame]').src = `${file}?theme=${theme}&embed=1${hash ? '#' + hash : ''}`;
      });
    }));
  };
})(window);

/* анимации */
// Набор деталей для анимаций: SVG, стрелки-векторы, ползунки, табло с числами.
(function (g) {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';

  function s(tag, attrs, parent) {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
    if (parent) parent.append(el);
    return el;
  }

  // Стрелка: линия и треугольный наконечник. cls задаёт цвет (vec-u, vec-a …).
  function arrow(parent, cls, width) {
    const grp = s('g', { class: cls }, parent);
    const line = s('line', { 'stroke-width': width || 2.6, 'stroke-linecap': 'round' }, grp);
    const head = s('polygon', { stroke: 'none' }, grp);
    return {
      el: grp,
      set(x1, y1, x2, y2) {
        const dx = x2 - x1, dy = y2 - y1;
        const len = Math.hypot(dx, dy);
        if (len < 1) { grp.setAttribute('visibility', 'hidden'); return; }
        grp.setAttribute('visibility', 'visible');
        const hl = Math.min(12, len * 0.45), hw = hl * 0.5;
        const ux = dx / len, uy = dy / len;
        const bx = x2 - ux * hl, by = y2 - uy * hl;
        line.setAttribute('x1', x1); line.setAttribute('y1', y1);
        line.setAttribute('x2', bx); line.setAttribute('y2', by);
        head.setAttribute('points', `${x2},${y2} ${bx - uy * hw},${by + ux * hw} ${bx + uy * hw},${by - ux * hw}`);
      },
      hide() { grp.setAttribute('visibility', 'hidden'); },
    };
  }

  function label(parent, cls, html) {
    const t = s('text', { class: cls }, parent);
    t.textContent = html;
    return t;
  }

  // Каркас: заголовок, подсказка «попробуй», сцена, ползунки, табло, кнопки.
  function frame(el, { title, note, w, h, aria }) {
    el.classList.add('demo-ready');
    if (title) el.append(Object.assign(document.createElement('p'), { className: 'demo-title', textContent: title }));
    if (note) { const p = document.createElement('p'); p.className = 'demo-note'; p.innerHTML = note; el.append(p); }
    const svg = s('svg', { viewBox: `0 0 ${w} ${h}`, class: 'demo-stage', role: 'img', 'aria-label': aria || title || 'Анимация' });
    el.append(svg);
    const controls = document.createElement('div'); controls.className = 'demo-controls';
    const buttons = document.createElement('div'); buttons.className = 'demo-buttons';
    const read = document.createElement('div'); read.className = 'demo-read';
    el.append(controls, buttons, read);
    return { svg, controls, buttons, read };
  }

  function slider(container, { label: text, min, max, step, value, show }, onInput) {
    const lab = document.createElement('label');
    const row = document.createElement('span'); row.className = 'demo-row';
    const name = document.createElement('span'); name.innerHTML = text;
    const out = document.createElement('output');
    const input = Object.assign(document.createElement('input'), { type: 'range', min, max, step, value });
    input.setAttribute('aria-label', text.replace(/<[^>]+>/g, ''));
    const render = () => { out.textContent = show ? show(+input.value) : input.value; input.setAttribute('aria-valuetext', out.textContent); };
    input.addEventListener('input', () => { render(); onInput(+input.value); });
    row.append(name, out); lab.append(row, input); container.append(lab);
    render();
    return { input, set(v) { input.value = v; render(); }, get value() { return +input.value; } };
  }

  function button(container, text, onClick) {
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'btn', textContent: text });
    b.addEventListener('click', onClick);
    container.append(b);
    return b;
  }

  // Табло: {ключ: 'подпись'} → update({ключ: 'значение'})
  function readout(container, labels) {
    const cells = {};
    const names = {};
    for (const [k, l] of Object.entries(labels)) {
      const d = document.createElement('div');
      const span = document.createElement('span'); span.innerHTML = l + ' ';
      const b = document.createElement('b');
      b.setAttribute('aria-hidden', 'true');
      d.append(span, b); container.append(d); cells[k] = b; names[k] = span.textContent.trim();
    }
    const live = document.createElement('p');
    live.className = 'sr-only';
    live.setAttribute('aria-live', 'polite');
    container.append(live);
    let timer = 0;
    return (vals) => {
      for (const [k, v] of Object.entries(vals)) if (cells[k]) cells[k].textContent = v;
      clearTimeout(timer);
      timer = setTimeout(() => { live.textContent = Object.keys(cells).map((k) => `${names[k]} ${cells[k].textContent}`).join('; '); }, 700);
    };
  }

  // Плавная анимация по нажатию кнопки.
  function animate(duration, onFrame, onDone) {
    // Настройку «меньше движения» здесь не учитываем: анимацию запускает сам читатель кнопкой,
    // и движение в ней — содержание. Сама по себе ни одна демонстрация не стартует.
    let raf = 0, off = false; // off: остановка может прийти и изнутри кадра
    const t0 = performance.now();
    const step = (now) => {
      if (off) return;
      const k = Math.max(0, Math.min(1, (now - t0) / duration));
      onFrame(k);
      if (off) return;
      if (k < 1) raf = requestAnimationFrame(step); else if (onDone) onDone();
    };
    raf = requestAnimationFrame(step);
    return () => { off = true; cancelAnimationFrame(raf); };
  }

  const f = (x, d = 2) => (Math.abs(x) < 1e-9 ? '0' : x.toFixed(d).replace('-', '−').replace('.', ','));

  // Приблизительный цвет света с длиной волны nm: три числа от 0 до 1.
  function rgb(nm) {
    const seg = (a, b) => (nm - a) / (b - a);
    let c = [0, 0, 0];
    if (nm < 380 || nm > 780) return c;
    if (nm < 440) c = [1 - seg(380, 440), 0, 1];
    else if (nm < 490) c = [0, seg(440, 490), 1];
    else if (nm < 510) c = [0, 1, 1 - seg(490, 510)];
    else if (nm < 580) c = [seg(510, 580), 1, 0];
    else if (nm < 645) c = [1, 1 - seg(580, 645), 0];
    else c = [1, 0, 0];
    const k = nm < 420 ? 0.45 + 0.55 * seg(380, 420) : nm > 700 ? 0.45 + 0.55 * (780 - nm) / 80 : 1;
    return c.map((v) => v * k);
  }
  const css = (c, k = 1) => `rgb(${c.map((v) => Math.round(255 * Math.min(1, Math.max(0, v * k)) ** 0.8)).join(',')})`;

  g.DemoKit = { rgb, css, s, arrow, label, frame, slider, button, readout, animate, f };
  g.DEMOS = g.DEMOS || {};
})(window);

// Последовательная цепь RLC: вращающиеся векторы напряжений и графики напряжения источника и тока.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['ac-phasor'] = function (el) {
    const W = 720, H = 440, CX = 176, CY = 226, GX = 400, GW = 290, GY = 200, U0 = 100;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Сложи напряжения стрелками',
      note: 'Источник даёт 100 В в пике. Найди частоту, на которой ток идёт точно в такт с напряжением. Что на ней происходит со стрелками катушки и конденсатора? Может ли напряжение на катушке стать больше, чем у источника?',
      w: W, h: H, aria: 'Векторная диаграмма напряжений и графики напряжения и тока',
    });
    const st = { f: 50, R: 60, L: 0.3, C: 20, a: 0 };
    const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; };
    const wire = (d, c = 'ink', w = 3) => K.s('path', { d, fill: 'none', stroke: `var(--fig-${c})`, 'stroke-width': w }, svg);
    const mk = (c, w) => { const a = K.arrow(svg, '', w); a.el.querySelector('line').style.stroke = `var(--fig-${c})`; a.el.querySelector('polygon').style.fill = `var(--fig-${c})`; return a; };
    K.s('circle', { cx: CX, cy: CY, r: 4, fill: 'var(--fig-ink)' }, svg); const ax = wire('', 'soft', 1.6); ax.setAttribute('stroke-dasharray', '6 6'); const aR = mk('d', 4), aL = mk('a', 4), aC = mk('c', 4), aU = mk('ink', 5), aI = mk('b', 3);
    [['резистор', 'lbl-d'], ['катушка', 'lbl-a'], ['конденсатор', 'lbl-c'], ['источник', 'lbl-m'], ['ток', 'lbl-b']].reduce((x, [t, c]) => { put(t, x, 28, 'start', c); return x + t.length * 14.6 + 24; }, 16);
    wire(`M${GX} ${GY - 130}V${GY + 130}M${GX} ${GY}H${GX + GW + 14}`, 'soft', 2); put('два периода', GX + GW / 2, GY + 156); const cU = wire('', 'ink', 3.4), cI = wire('', 'b', 3.4), pU = K.s('circle', { r: 7, fill: 'var(--fig-ink)' }, svg), pI = K.s('circle', { r: 7, fill: 'var(--fig-b)' }, svg);
    const show = K.readout(read, { z: 'полное сопротивление', i: 'ток в пике', p: 'сдвиг фаз', l: 'на катушке', c: 'на конденсаторе', w: 'средняя мощность' });
    function draw() {
      const w = 2 * Math.PI * st.f, XL = w * st.L, XC = 1 / (w * st.C * 1e-6), X = XL - XC, Z = Math.hypot(st.R, X), I = U0 / Z, ph = Math.atan2(X, st.R), UL = I * XL, UC = I * XC, UR = I * st.R, k = 128 / Math.max(U0, UL, UC), a = st.a - ph; // a — фаза тока
      const v = (ar, x0, y0, r, t) => { const x = x0 + r * k * Math.cos(t), y = y0 - r * k * Math.sin(t); ar.set(x0, y0, x, y); return [x, y]; };
      const [rx, ry] = v(aR, CX, CY, UR, a), [lx, ly] = v(aL, rx, ry, UL, a + Math.PI / 2); v(aC, lx + 7 * Math.cos(a), ly - 7 * Math.sin(a), UC, a - Math.PI / 2); v(aU, CX, CY, U0, st.a); aI.set(CX, CY, CX + 54 * Math.cos(a), CY - 54 * Math.sin(a)); ax.setAttribute('d', `M${CX} ${CY}L${CX + 150 * Math.cos(a)} ${CY - 150 * Math.sin(a)}`);
      let d = '', e = ''; const hi = 112 * I / (U0 / st.R); for (let n = 0; n <= 160; n++) { const t = 4 * Math.PI * n / 160, x = GX + GW * n / 160; d += `${n ? 'L' : 'M'}${x.toFixed(1)} ${(GY - 116 * Math.cos(t)).toFixed(1)}`; e += `${n ? 'L' : 'M'}${x.toFixed(1)} ${(GY - hi * Math.cos(t - ph)).toFixed(1)}`; } cU.setAttribute('d', d); cI.setAttribute('d', e);
      const x = GX + GW * (st.a % (4 * Math.PI)) / (4 * Math.PI); pU.setAttribute('cx', x); pU.setAttribute('cy', GY - 116 * Math.cos(st.a)); pI.setAttribute('cx', x); pI.setAttribute('cy', GY - hi * Math.cos(a));
      const deg = ph * 180 / Math.PI; show({ z: `${K.f(Z, 0)} Ом`, i: `${K.f(I, 2)} А`, p: Math.abs(deg) < 3 ? 'почти нет, резонанс' : `${K.f(Math.abs(deg), 0)}°, ток ${deg > 0 ? 'отстаёт' : 'опережает'}`, l: `${K.f(UL, 0)} В`, c: `${K.f(UC, 0)} В`, w: `${K.f(U0 * I * Math.cos(ph) / 2, 0)} Вт` });
    }
    let stop = () => {}; const S = (o, k) => K.slider(controls, o, (x) => { stop(); st[k] = x; draw(); });
    S({ label: 'частота', min: 20, max: 150, step: 1, value: st.f, show: (x) => `${K.f(x, 0)} Гц` }, 'f'); S({ label: 'сопротивление', min: 20, max: 200, step: 5, value: st.R, show: (x) => `${K.f(x, 0)} Ом` }, 'R'); S({ label: 'индуктивность', min: 0.05, max: 0.6, step: 0.05, value: st.L, show: (x) => `${K.f(x, 2)} Гн` }, 'L'); S({ label: 'ёмкость', min: 5, max: 60, step: 1, value: st.C, show: (x) => `${K.f(x, 0)} мкФ` }, 'C');
    K.button(buttons, 'Вращать', () => { stop(); stop = K.animate(10000, (k) => { st.a = 4 * Math.PI * Math.min(k, 0.9999); draw(); }); }); st.a = 0.6; draw();
  };
})(window);

// Опыт Резерфорда: путь альфа-частицы у ядра золота и в «размазанном» атоме Томсона.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['alpha-scatter'] = function (el) {
    const W = 720, H = 400, OX = 400, OY = 200, S = 2.2; // S пикселей на 1 фм
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Обстреляй ядро золота',
      note: 'Прицел показывает, насколько мимо центра летит частица. Найди промах, при котором она отлетит ровно вбок, на 90°. Потом размажь заряд по атому, как у Томсона, и повтори.',
      w: W, h: H, aria: 'Траектория альфа-частицы возле ядра золота',
    });
    const st = { b: 20, E: 7.7, th: false };
    const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; };
    const ln = (c, w, da) => K.s('path', Object.assign({ fill: 'none', stroke: `var(--fig-${c})`, 'stroke-width': w, 'stroke-linejoin': 'round' }, da ? { 'stroke-dasharray': da } : {}), svg);
    const haze = K.s('rect', { x: 0, y: 0, width: W, height: H, fill: 'var(--fig-c)', opacity: 0 }, svg); ln('soft', 1.4, '6 6').setAttribute('d', `M10 ${OY}H710`);
    const beam = Array.from({ length: 25 }, () => ln('d', 1.6)), tr = ln('a', 3), nuc = K.s('circle', { cx: OX, cy: OY, r: 7 * S, fill: 'var(--fig-c)', opacity: 0.8 }, svg), aim = ln('b', 2), tN = put('ядро', OX, OY + 38, 'middle', 'lbl-c'), a = K.s('circle', { r: 6, fill: 'var(--fig-d)' }, svg);
    ln('ink', 2).setAttribute('d', `M30 372h${50 * S}M30 366v12M${30 + 50 * S} 366v12`); put('50 фм', 30 + 25 * S, 360); const D = () => 2 * 79 * 1.44 / st.E;
    // путь: интегрируем движение в единицах скорости на бесконечности
    const run = (b) => { const p = []; let x = -OX / S - 40, y = -b, vx = 1, vy = 0, m = 1e9; const q = D() / 2; { const r0 = Math.hypot(x, y); vx = Math.sqrt(1 - D() / r0); } for (let i = 0; i < 6000; i++) { const r = Math.hypot(x, y); if (r < m) m = r; if (i % 3 === 0) p.push([OX + x * S, OY + y * S]); if (i > 20 && (Math.abs(y) * S > 260 || x * S > 360 || (vx < 0 && x * S < -OX - 20))) break; const h = Math.min(0.9, r / 30), k = st.th ? 0 : q / r ** 3; const ax = k * x, ay = k * y; x += vx * h + ax * h * h / 2; y += vy * h + ay * h * h / 2; const r2 = Math.hypot(x, y), k2 = st.th ? 0 : q / r2 ** 3; vx += (ax + k2 * x) * h / 2; vy += (ay + k2 * y) * h / 2; } return { p, m, a: Math.atan2(Math.abs(vy), vx) * 180 / Math.PI }; };
    const D2 = (p) => p.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');
    const show = K.readout(read, { a: 'отклонение', r: 'ближе всего', n: 'назад летит' }); let cur;
    function draw() {
      cur = run(st.b); const [x, y] = cur.p[cur.p.length - 1]; tr.setAttribute('d', D2(cur.p)); a.setAttribute('cx', x); a.setAttribute('cy', y); a.setAttribute('visibility', 'hidden'); beam.forEach((o) => o.setAttribute('d', '')); nuc.setAttribute('visibility', st.th ? 'hidden' : 'visible'); tN.textContent = st.th ? 'ядра нет, заряд размазан' : 'ядро'; haze.setAttribute('opacity', st.th ? 0.12 : 0); aim.setAttribute('d', `M24 ${OY}v${(-st.b * S).toFixed(1)}`);
      const an = st.b < 0.01 ? 180 : 2 * Math.atan(D() / 2 / st.b) * 180 / Math.PI, f = 5.9e28 * 2e-6 * Math.PI * (D() / 2 * 1e-15) ** 2; show({ a: st.th ? 'меньше 0,03°' : `${K.f(an, 0)}°`, r: st.th ? 'не важно' : `${K.f(D() / 2 + Math.hypot(D() / 2, st.b), 0)} фм`, n: st.th ? 'ни одна' : `одна из ${K.f(Math.round(1 / f / 100) * 100, 0)}` });
    }
    let stop = null; const halt = () => { if (stop) stop(); stop = null; };
    K.slider(controls, { label: 'промах мимо центра', min: 0, max: 80, step: 1, value: st.b, show: (x) => `${K.f(x, 0)} фм` }, (x) => { halt(); st.b = x; draw(); }); K.slider(controls, { label: 'энергия частицы', min: 4, max: 9, step: 0.1, value: st.E, show: (x) => `${K.f(x, 1)} МэВ` }, (x) => { halt(); st.E = x; draw(); });
    K.button(buttons, 'Выстрелить', () => { halt(); draw(); const p = cur.p; a.setAttribute('visibility', 'visible'); stop = K.animate(2600, (k) => { const n = Math.max(1, Math.round(k * (p.length - 1))); tr.setAttribute('d', D2(p.slice(0, n + 1))); a.setAttribute('cx', p[n][0]); a.setAttribute('cy', p[n][1]); }); });
    K.button(buttons, 'Пустить пучок', () => { halt(); draw(); const P = beam.map((_, i) => run((i - 12) * 6.5 + 1).p); stop = K.animate(3000, (k) => beam.forEach((o, i) => o.setAttribute('d', D2(P[i].slice(0, Math.max(2, Math.round(k * P[i].length))))))); });
    const bt = K.button(buttons, 'Размазать заряд', () => { halt(); st.th = !st.th; bt.textContent = st.th ? 'Вернуть ядро' : 'Размазать заряд'; draw(); }); draw();
  };
})(window);

// Моменты атомов (8 магнетонов, как у гадолиния в соли) в поле B при температуре T: распределение Больцмана, среднее по формуле Ланжевена.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['atoms-in-field'] = function (el) {
    const W = 720, H = 430, NX = 9, NY = 6, N = NX * NY, GX = 430, GW = 260, G1 = 330, HG = 250, XM = 6; // график: ось x = p_mB/kT до 6
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Поле выстраивает, тепло мешает',
      note: 'Моменты по 8 магнетонов, как у ионов гадолиния в соли. Предскажи: сколько порядка даст поле 1 Тл при комнатной температуре? А при 2 К? Что изменится, если удвоить и поле, и температуру? Точка на графике показывает, где мы сейчас.',
      w: W, h: H, aria: 'Стрелки магнитных моментов и график намагниченности',
    });
    const st = { B: 2, T: 4, k: 0 };
    const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; }, pth = (o) => K.s('path', Object.assign({ fill: 'none' }, o), svg);
    K.s('rect', { x: 20, y: 40, width: 370, height: 290, rx: 6, fill: 'var(--fig-c)', 'fill-opacity': 0.06, stroke: 'var(--fig-soft)', 'stroke-width': 2 }, svg);
    const A = Array.from({ length: N }, (_, i) => { const a = K.arrow(svg, '', 3); a.el.querySelector('line').style.stroke = 'var(--fig-c)'; a.el.querySelector('polygon').style.fill = 'var(--fig-c)'; return { a, x: 46 + (i % NX) * 40, y: 66 + Math.floor(i / NX) * 47, u: ((i * 34 + 11) % N + 0.5) / N, s: (i * 7) % 5 < 2 ? 1 : -1, w: 3 + (i * 5) % 7 }; });
    const aB = K.arrow(svg, '', 4); aB.el.querySelector('line').style.stroke = 'var(--fig-d)'; aB.el.querySelector('polygon').style.fill = 'var(--fig-d)'; const lB = put('поле', 40, 392, 'start');
    pth({ d: `M${GX} ${G1 - HG - 14}V${G1}H${GX + GW + 14}`, stroke: 'var(--fig-soft)', 'stroke-width': 2 }); pth({ d: `M${GX} ${G1 - HG}H${GX + GW}`, stroke: 'var(--fig-d)', 'stroke-width': 2, 'stroke-dasharray': '7 6' }); put('доля от насыщения', GX + 8, G1 - HG - 20, 'start'); put('1', GX - 8, G1 - HG + 6, 'end'); [2, 4, 6].forEach((q) => put(String(q), GX + q / XM * GW, G1 + 24)); put('pB / kT', GX + GW / 2, G1 + 52);
    const L = (x) => (x < 0.01 ? x / 3 : 1 / Math.tanh(x) - 1 / x); let d = ''; for (let n = 0; n <= 120; n++) { const x = XM * n / 120; d += `${n ? 'L' : 'M'}${(GX + GW * n / 120).toFixed(1)} ${(G1 - HG * L(x)).toFixed(1)}`; } pth({ d, stroke: 'var(--fig-a)', 'stroke-width': 3.4 }); const pt = K.s('circle', { r: 8, fill: 'var(--fig-ink)' }, svg), show = K.readout(read, { x: 'pB / kT', m: 'доля от насыщения', c: 'режим' });
    const tri = (q) => { const v = ((q % 2) + 2) % 2; return v < 1 ? v : 2 - v; };
    function draw(k) {
      st.k = k; const x = 8 * 9.274e-24 * st.B / (1.381e-23 * st.T), m = L(x);
      A.forEach((o) => { const u = Math.min(0.999, Math.max(0.001, tri(o.u + k * o.w))), c = x < 0.001 ? 2 * u - 1 : 1 + Math.log(u + (1 - u) * Math.exp(-2 * x)) / x, th = o.s * Math.acos(Math.max(-1, Math.min(1, c))) + 0.12 * Math.sin(k * 40 + o.w), dx = 15 * Math.cos(th), dy = -15 * Math.sin(th); o.a.set(o.x - dx, o.y - dy, o.x + dx, o.y + dy); });
      if (st.B > 0.05) aB.set(100, 386, 100 + 28 * st.B, 386); else aB.hide(); lB.textContent = st.B > 0.05 ? 'поле' : 'поля нет'; pt.setAttribute('cx', GX + GW * Math.min(1, x / XM)); pt.setAttribute('cy', G1 - HG * (x > XM ? L(XM) : m)); pt.setAttribute('fill-opacity', x > XM ? 0.45 : 1);
      show({ x: K.f(x, x < 0.1 ? 4 : 2), m: `${K.f(m * 100, m < 0.02 ? 2 : 0)} %`, c: x > XM ? 'почти насыщение' : x < 0.5 ? 'закон Кюри' : 'переход' });
    }
    let stop = () => {}; const go = () => { stop(); stop = K.animate(9000, (k) => draw(k)); };
    K.slider(controls, { label: 'поле', min: 0, max: 10, step: 0.5, value: st.B, show: (x) => `${K.f(x, 1)} Тл` }, (x) => { st.B = x; draw(st.k); }); const sT = K.slider(controls, { label: 'температура', min: 1, max: 300, step: 1, value: st.T, show: (x) => `${K.f(x, 0)} К` }, (x) => { st.T = x; draw(st.k); });
    K.button(buttons, 'Оживить', go); K.button(buttons, 'Комната, 300 К', () => { sT.set(300); st.T = 300; draw(st.k); }); K.button(buttons, 'Жидкий гелий, 4 К', () => { sT.set(4); st.T = 4; draw(st.k); }); draw(0);
  };
})(window);

// Чистый полупроводник: тепло и свет рождают пары, поле гонит электроны и дырки в разные стороны.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['band-heat'] = function (el) {
    const W = 720, H = 420, X0 = 50, X1 = 420, YV = 330, HB = 56, PX = 66, KB = 8.61733e-5;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Пары от тепла и света',
      note: 'Пар в кубическом сантиметре бывает от нуля до десятков миллиардов миллиардов, поэтому точек на рисунке столько, сколько нулей в этом числе: одна лишняя точка означает в 10 раз больше. Сузь щель, прибавь тепла, потом включи поле.',
      w: W, h: H, aria: 'Две зоны, электроны и дырки между ними, график числа пар от температуры',
    });
    const st = { E: 1.12, T: 300, l: 900, f: 0 };
    const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; };
    const ln = (c, w, da) => K.s('path', Object.assign({ fill: 'none', stroke: `var(--fig-${c})`, 'stroke-width': w, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, da ? { 'stroke-dasharray': da } : {}), svg);
    const cb = K.s('rect', { x: X0, width: X1 - X0, height: HB, fill: 'var(--fig-a)', 'fill-opacity': 0.08, stroke: 'var(--fig-soft)', 'stroke-width': 1.6 }, svg); K.s('rect', { x: X0, y: YV, width: X1 - X0, height: HB, fill: 'var(--fig-b)', 'fill-opacity': 0.35 }, svg); put('валентная зона', X0, YV + HB + 22, 'start'); const tc = put('зона проводимости', X0, 0, 'start');
    const gp = ln('d', 1.8, '5 5'), tg = put('', 0, 0, 'start', 'lbl-d'), ph = ln('e', 3), pe = K.s('path', { fill: 'none', stroke: 'var(--fig-a)', 'stroke-width': 12, 'stroke-linecap': 'round' }, svg), hs = Array.from({ length: 24 }, () => K.s('circle', { r: 6, fill: 'var(--fig-bg, #050805)', stroke: 'var(--fig-c)', 'stroke-width': 2.4 }, svg)), fa = (() => { const a = K.arrow(svg, '', 2.6); a.el.querySelector('line').style.stroke = 'var(--fig-c)'; a.el.querySelector('polygon').style.fill = 'var(--fig-c)'; return a; })(), tf = put('поле', X1 - 40, 24, 'end', 'lbl-c');
    const GX = 490, GY = 330, GW = 200, GH = 250; ln('ink', 2).setAttribute('d', `M${GX} ${GY - GH}V${GY}H${GX + GW}`); put('пар в см³', GX + 6, GY - GH - 10, 'start', 'lbl-a'); put('горячее', GX, GY + 24, 'start'); put('1/T', GX + GW, GY + 24, 'end'); const cu = ln('a', 3), dt = K.s('circle', { r: 6, fill: 'var(--fig-d)' }, svg); [0, 10, 20].forEach((q) => { const y = GY - q / 22 * GH; ln('soft', 1.4).setAttribute('d', `M${GX - 5} ${y}H${GX}`); put(q ? `10${q === 10 ? '¹⁰' : '²⁰'}` : '1', GX - 9, y + 5, 'end'); });
    const show = K.readout(read, { n: 'пар в см³', kt: 'тепло kT', l: 'граница света', w: 'фотон' }), sup = (q) => String(q).replace(/-/g, '⁻').replace(/\d/g, (c) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[+c]);
    const lg = (T, E = st.E) => Math.log10(2.5e19 * (T / 300) ** 1.5) - E / 2 / KB / T * Math.LOG10E, TX = (T) => GX + (1000 / T - 0.8) / (6 - 0.8) * GW;
    let extra = [], t0 = 0, stop = null, seed = 5; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; const P = Array.from({ length: 24 }, () => [rnd(), rnd(), rnd()]);
    const yc = () => YV - st.E * PX - HB, wrap = (x) => ((x % 1) + 1) % 1;
    function draw() {
      const n = Math.max(0, Math.min(21, Math.floor(lg(st.T)))), y = yc(); cb.setAttribute('y', y); tc.setAttribute('y', y - 8); gp.setAttribute('d', `M${X1 - 26} ${YV - 2}V${y + HB + 2}`); tg.setAttribute('x', X1 + 6); tg.setAttribute('y', (YV + y + HB) / 2 + 5); tg.textContent = `${K.f(st.E, 2)}`;
      let d = ''; hs.forEach((h, i) => { const on = i < n + extra.length, p = P[i], w = X1 - X0 - 24, j = 0.012 * Math.sin(t0 * 5 + i * 2); if (on) { d += `M${(X0 + 12 + w * wrap(p[0] + j - st.f * t0 * 0.1)).toFixed(1)} ${(y + 12 + p[1] * (HB - 24)).toFixed(1)}h.1`; h.setAttribute('cx', X0 + 12 + w * wrap(p[0] - j + st.f * t0 * 0.05)); h.setAttribute('cy', YV + 12 + p[2] * (HB - 24)); } h.setAttribute('visibility', on ? 'visible' : 'hidden'); }); pe.setAttribute('d', d || 'M-20 -20');
      if (st.f) fa.set(X1 - 34, 18, X1 + 26, 18); else fa.hide(); tf.setAttribute('visibility', st.f ? 'visible' : 'hidden');
      let c = ''; for (let T = 170; T <= 1250; T += 10) { const v = lg(T); if (v < 0) continue; c += `${c ? 'L' : 'M'}${TX(T).toFixed(1)} ${(GY - v / 22 * GH).toFixed(1)}`; } cu.setAttribute('d', c || 'M0 0'); dt.setAttribute('cx', TX(st.T)); dt.setAttribute('cy', GY - Math.max(0, lg(st.T)) / 22 * GH);
      const q = lg(st.T), e = 1239.84 / st.l; show({ n: q < 0 ? 'меньше одной' : `${K.f(10 ** (q - Math.floor(q)), 1)}·10${sup(Math.floor(q))}`, kt: `${K.f(KB * st.T, 3)} эВ`, l: `короче ${K.f(1239.84 / st.E, 0)} нм`, w: `${K.f(e, 2)} эВ, ${e >= st.E ? 'хватает' : 'мало'}` });
    }
    const run = (sec) => { if (stop) stop(); let last = 0; stop = K.animate(sec * 1000, (k) => { t0 += k * sec - last; last = k * sec; draw(); }, () => { stop = null; }); };
    function light() {
      if (stop) stop(); extra = []; const ok = 1239.84 / st.l >= st.E, base = t0; let c = 0;
      stop = K.animate(6000, (k) => { t0 = base + k * 6; const u = (k * 5) % 1, i = Math.floor(k * 5), y = yc(), x = X0 + 60 + i * 50, top = y + HB, yy = ok ? 18 + (YV + 10 - 18) * Math.min(1, u * 1.6) : 18 + 392 * u; if (ok && u > 0.62 && c <= i && i < 5) { c = i + 1; extra.push(1); } let d = ''; if (!(ok && u > 0.62) && k < 1) for (let q = 0; q <= 40; q++) d += `${q ? 'L' : 'M'}${(x + 6 * Math.sin(q * 0.8 - k * 60)).toFixed(1)} ${Math.max(8, yy - q).toFixed(1)}`; if (ok && u > 0.62 && k < 1) d = `M${x} ${YV}L${x} ${YV - (YV - top) * Math.min(1, (u - 0.62) / 0.25)}`; ph.setAttribute('d', d || 'M0 0'); draw(); }, () => { ph.setAttribute('d', 'M0 0'); extra = []; stop = null; draw(); });
    }
    K.slider(controls, { label: 'ширина щели', min: 0.2, max: 3, step: 0.02, value: st.E, show: (x) => `${K.f(x, 2)} эВ` }, (x) => { st.E = x; draw(); });
    K.slider(controls, { label: 'температура', min: 170, max: 1200, step: 10, value: st.T, show: (x) => `${K.f(x, 0)} К` }, (x) => { st.T = x; draw(); });
    K.slider(controls, { label: 'длина волны света', min: 300, max: 2500, step: 10, value: st.l, show: (x) => `${K.f(x, 0)} нм` }, (x) => { st.l = x; draw(); });
    const b = K.button(buttons, 'Включить поле', () => { st.f = 1 - st.f; b.textContent = st.f ? 'Выключить поле' : 'Включить поле'; if (st.f) run(20); else { if (stop) stop(); stop = null; draw(); } }); K.button(buttons, 'Посветить', light); draw();
  };
})(window);

// Атом Бора: орбиты в масштабе, лестница уровней и полоса спектра, на которой копятся линии.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['bohr-atom'] = function (el) {
    const W = 720, H = 430, OX = 178, OY = 180, R1 = 4.55, LX = 420, LY = 30, LH = 280, SX = 24, SW = 672;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Заставь атом светиться',
      note: 'Выбери два уровня и нажми «Прыгнуть». Линии остаются на полосе внизу. Собери серию Бальмера: прыжки на второй уровень с третьего, четвёртого, пятого и шестого.',
      w: W, h: H, aria: 'Орбиты Бора, уровни энергии и спектр',
    });
    const st = { m: 3, n: 2, Z: 1 }, lines = [];
    const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; };
    const ln = (c, w, da) => K.s('path', Object.assign({ fill: 'none', stroke: `var(--fig-${c})`, 'stroke-width': w, 'stroke-linejoin': 'round' }, da ? { 'stroke-dasharray': da } : {}), svg);
    for (let n = 1; n <= 6; n++) K.s('circle', { cx: OX, cy: OY, r: R1 * n * n, fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 1.4 }, svg); K.s('circle', { cx: OX, cy: OY, r: 2.4, fill: 'var(--fig-c)' }, svg);
    const LE = (n) => LY + LH / n ** 2; for (let n = 1; n <= 6; n++) ln(n < 5 ? 'ink' : 'soft', 2).setAttribute('d', `M${LX} ${LE(n)}H${LX + 170}`); const tn = [1, 2, 3].map((n) => (put(`n = ${n}`, LX - 12, LE(n) + 5, 'end'), put('', LX + 182, LE(n) + 5, 'start')));
    const hi = K.s('circle', { r: 6, fill: 'var(--fig-b)' }, svg), ar = K.arrow(svg, 'q', 3), wave = ln('d', 3), e = K.s('circle', { r: 7, fill: 'var(--fig-b)' }, svg); ar.el.setAttribute('stroke', 'var(--fig-a)'); ar.el.setAttribute('fill', 'var(--fig-a)');
    // полоса спектра: логарифмическая шкала 10 нм … 10 мкм
    const X = (l) => SX + SW * (Math.log10(l) - 1) / 3; K.s('rect', { x: SX, y: 356, width: SW, height: 34, fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 1.6 }, svg); for (let l = 380; l < 780; l += 10) K.s('rect', { x: X(l), y: 356, width: X(l + 10) - X(l) + 0.4, height: 34, fill: K.css(K.rgb(l + 5)), opacity: 0.22 }, svg);
    put('10 нм', SX, 412, 'start'); put('100 нм', X(100), 412); put('1 мкм', X(1000), 412); put('10 мкм', SX + SW, 412, 'end'); const spec = K.s('g', {}, svg);
    const E = () => 13.6 * st.Z ** 2 * (1 / st.n ** 2 - 1 / st.m ** 2), L = () => 1239.8 / E(), col = (l) => (l > 380 && l < 780 ? K.css(K.rgb(l)) : l < 380 ? 'var(--fig-b)' : 'var(--fig-c)'), kind = (l) => (l < 380 ? 'ультрафиолет' : l < 780 ? 'видимый' : 'инфракрасный');
    const show = K.readout(read, { e: 'фотон', l: 'длина волны', k: 'свет', r: 'радиусы' }), at = (r, a) => { e.setAttribute('cx', OX + r * Math.cos(a)); e.setAttribute('cy', OY - r * Math.sin(a)); };
    function draw() { const x = LX + 85; ar.set(x, LE(st.m), x, LE(st.n)); hi.setAttribute('cx', x - 30); hi.setAttribute('cy', LE(st.m)); at(R1 * st.m ** 2, 0.6); wave.setAttribute('d', ''); tn.forEach((o, i) => { o.textContent = `${K.f(-13.6 * st.Z ** 2 / (i + 1) ** 2, 1)} эВ`; }); const l = L(), a0 = 0.0529 / st.Z; show({ e: `${K.f(E(), 2)} эВ`, l: l < 1000 ? `${K.f(l, 0)} нм` : `${K.f(l / 1000, 2)} мкм`, k: kind(l), r: `${K.f(a0 * st.m ** 2, 2)} → ${K.f(a0 * st.n ** 2, 2)} нм` }); }
    function mark() { const l = L(), id = `${st.Z}-${st.m}-${st.n}`; if (lines.includes(id) || l < 10 || l > 10000) return; lines.push(id); K.s('rect', { x: X(l) - 1.6, y: 352, width: 3.2, height: 42, fill: col(l) }, spec); }
    let stop = null; const halt = () => { if (stop) stop(); stop = null; };
    const sm = K.slider(controls, { label: 'с уровня', min: 2, max: 6, step: 1, value: st.m, show: (x) => `${x}` }, (x) => { halt(); st.m = x; if (st.n >= x) { st.n = x - 1; sn.set(st.n); } draw(); }), sn = K.slider(controls, { label: 'на уровень', min: 1, max: 5, step: 1, value: st.n, show: (x) => `${x}` }, (x) => { halt(); st.n = x; if (st.m <= x) { st.m = x + 1; sm.set(st.m); } draw(); });
    K.button(buttons, 'Прыгнуть', () => { halt(); const r1 = R1 * st.m ** 2, r2 = R1 * st.n ** 2, wl = Math.max(7, Math.min(46, 16 * Math.sqrt(L() / 300))); draw(); wave.setAttribute('stroke', col(L())); let hit = false; stop = K.animate(4200, (k) => { const j = Math.min(1, Math.max(0, (k - 0.4) / 0.1)), r = r1 + (r2 - r1) * j, a = 0.6 + (k < 0.4 ? 9 * k * 3 / st.m : 9 * 0.4 * 3 / st.m + (k - 0.4) * 22 / st.n); at(r, a); hi.setAttribute('cy', LE(st.m) + (LE(st.n) - LE(st.m)) * j); if (k > 0.45) { if (!hit) { hit = true; mark(); } const s = (k - 0.45) / 0.55 * 260, c = 0.8, q = 0.6; let d = ''; for (let i = 0; i <= 80; i++) { const u = i, h = 10 * Math.sin(Math.PI * i / 80) * Math.sin(2 * Math.PI * u / wl); d += `${i ? 'L' : 'M'}${(OX + (s + u) * c - h * q).toFixed(1)} ${(OY - (s + u) * q - h * c).toFixed(1)}`; } wave.setAttribute('d', d); wave.setAttribute('opacity', Math.min(1, (1 - k) * 5)); } }); });
    const N = { 1: 'водород', 2: 'ион He⁺', 3: 'ион Li²⁺' }, bz = K.button(buttons, 'Атом: водород', () => { halt(); st.Z = st.Z % 3 + 1; bz.textContent = `Атом: ${N[st.Z]}`; draw(); }); K.button(buttons, 'Стереть линии', () => { lines.length = 0; spec.replaceChildren(); }); draw();
  };
})(window);

// Отражение от границы: доли для двух направлений колебаний и угол Брюстера.
(function (g) {
  'use strict';
  const K = g.DemoKit, D = Math.PI / 180;
  g.DEMOS['brewster-angle'] = function (el) {
    const W = 720, H = 400, O = [190, 190], X = (a) => 420 + a * 3.1, Yy = (v) => 330 - v * 290;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Погаси блик',
      note: 'Меняй угол падения и следи за двумя кривыми. Точки в лучах — колебания поперёк рисунка, чёрточки — в его плоскости. Найди угол, при котором чёрточки в отражённом луче исчезают.',
      w: W, h: H, aria: 'Лучи на границе воздуха и вещества, справа доля отражённого света для двух поляризаций',
    });
    const st = { a: 40, n: 1.5 };
    const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; };
    const ln = (c, w, da) => K.s('path', Object.assign({ fill: 'none', stroke: `var(--fig-${c})`, 'stroke-width': w, 'stroke-linecap': 'round' }, da ? { 'stroke-dasharray': da } : {}), svg);
    K.s('rect', { x: 10, y: O[1], width: 360, height: 180, fill: 'var(--fig-b)', 'fill-opacity': 0.18 }, svg); ln('b', 3).setAttribute('d', `M10 ${O[1]}H370`); ln('soft', 1.6, '7 6').setAttribute('d', `M${O[0]} 16V364`);
    const ray = ['d', 'a', 'c'].map((c) => ln(c, 5)), dots = [0, 1, 2].map((k) => [0, 1].map(() => K.s('circle', { fill: `var(--fig-${['d', 'a', 'c'][k]})`, stroke: 'var(--fig-ink)', 'stroke-width': 1.5 }, svg))), dash = [0, 1, 2].map((k) => [0, 1].map(() => ln('ink', 3.4)));
    ln('ink', 2).setAttribute('d', `M${X(0)} 30V330H${X(90)}`); [0, 30, 60, 90].forEach((a) => put(`${a}°`, X(a), 358)); put('1', X(0) - 10, 46, 'end'); put('отражается', 560, 392); const c1 = ln('a', 3), c2 = ln('d', 3), cur = ln('c', 2, '6 5'), p1 = K.s('circle', { r: 7, fill: 'var(--fig-a)' }, svg), p2 = K.s('circle', { r: 7, fill: 'var(--fig-d)' }, svg); put('поперёк', X(4), Yy(0.62), 'start', 'lbl-a'); put('в плоскости', X(4), Yy(0.5), 'start', 'lbl-d');
    const show = K.readout(read, { b: 'угол Брюстера', r: 'отражается', p: 'поляризация блика' });
    const R = (deg) => { const a = Math.min(89.99, Math.max(0.01, deg)) * D, b = Math.asin(Math.sin(a) / st.n); return { b, s: (Math.sin(a - b) / Math.sin(a + b)) ** 2, p: (Math.tan(a - b) / Math.tan(a + b)) ** 2 }; };
    function draw() {
      const a = st.a * D, q = R(st.a), L = 168, V = [[-Math.sin(a), -Math.cos(a)], [Math.sin(a), -Math.cos(a)], [Math.sin(q.b), Math.cos(q.b)]], amp = [[1, 1], [Math.sqrt(q.s), Math.sqrt(q.p)], [Math.sqrt(1 - q.s), Math.sqrt(1 - q.p)]], I = [1, (q.s + q.p) / 2, 1 - (q.s + q.p) / 2];
      V.forEach((v, k) => { ray[k].setAttribute('d', `M${O[0]} ${O[1]}L${O[0] + L * v[0]} ${O[1] + L * v[1]}`); ray[k].setAttribute('opacity', 0.25 + 0.75 * Math.sqrt(I[k])); [0, 1].forEach((j) => { const f = 72 + j * 52, x = O[0] + f * v[0], y = O[1] + f * v[1], r = 9 * amp[k][0], h = 17 * amp[k][1], x2 = x + 24 * v[0], y2 = y + 24 * v[1]; dots[k][j].setAttribute('cx', x); dots[k][j].setAttribute('cy', y); dots[k][j].setAttribute('r', r); dash[k][j].setAttribute('d', `M${x2 - h * v[1]} ${y2 + h * v[0]}L${x2 + h * v[1]} ${y2 - h * v[0]}`); dash[k][j].setAttribute('opacity', h < 1.2 ? 0 : 1); }); });
      let d1 = '', d2 = ''; for (let i = 0; i <= 180; i++) { const u = R(i / 2); d1 += `${i ? 'L' : 'M'}${X(i / 2).toFixed(1)} ${Yy(u.s).toFixed(1)}`; d2 += `${i ? 'L' : 'M'}${X(i / 2).toFixed(1)} ${Yy(u.p).toFixed(1)}`; } c1.setAttribute('d', d1); c2.setAttribute('d', d2); cur.setAttribute('d', `M${X(st.a)} 30V330`); [[p1, q.s], [p2, q.p]].forEach(([o, v]) => { o.setAttribute('cx', X(st.a)); o.setAttribute('cy', Yy(v)); });
      show({ b: `${K.f(Math.atan(st.n) / D, 1)}°`, r: `${K.f(50 * (q.s + q.p), 1)} % света`, p: `${K.f(100 * Math.abs(q.s - q.p) / (q.s + q.p), 0)} %` });
    }
    const s1 = K.slider(controls, { label: 'угол падения', min: 0, max: 89, step: 0.5, value: st.a, show: (x) => `${K.f(x, 1)}°` }, (x) => { st.a = x; draw(); });
    K.slider(controls, { label: 'n вещества', min: 1.2, max: 2.4, step: 0.01, value: st.n, show: (x) => K.f(x, 2) }, (x) => { st.n = x; draw(); });
    K.button(buttons, 'Поставить угол Брюстера', () => { st.a = Math.atan(st.n) / D; s1.set(Math.round(st.a * 2) / 2); draw(); });
    draw();
  };
})(window);

// Шестьдесят пылинок стартуют из одной точки; их облако растёт как корень из времени.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['brown-walk'] = function (el) {
    const W = 720, H = 380, CX = 180, CY = 180, R = 165, GX = 430, GY = 300, GW = 260, GH = 230, M = 60, NS = 400;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Шестьдесят пылинок',
      note: 'Все стартуют из центра, каждая делает случайные шаги одной длины. Предскажи, где окажется облако за вчетверо большее время. Круг показывает среднее квадратичное смещение по формуле.',
      w: W, h: H, aria: 'Слева облако блуждающих частиц и путь одной из них, справа рост смещения со временем',
    });
    const st = { n: 0, l: 6, z: 1 };
    const s = (d, w, c = '--fig-ink', dash = '') => K.s('path', { d, fill: 'none', stroke: `var(${c})`, 'stroke-width': w, 'stroke-dasharray': dash, 'stroke-linejoin': 'round' }, svg);
    const ring = K.s('circle', { cx: CX, cy: CY, r: 1, fill: 'none', stroke: 'var(--fig-d)', 'stroke-width': 2.4, 'stroke-dasharray': '7 6' }, svg), tr = s('', 1.8, '--fig-c'), dots = Array.from({ length: M }, (_, i) => K.s('circle', { r: i ? 4 : 7, fill: `var(${i ? '--fig-a' : '--fig-c'})` }, svg));
    s(`M${GX} ${GY - GH}V${GY}H${GX + GW}`, 2); const th = s('', 2.4, '--fig-d', '7 6'), me = s('', 3.4, '--fig-a');
    const put = (cls, t, x, y, a = 'start') => { const l = K.label(svg, cls, t); l.setAttribute('x', x); l.setAttribute('y', y); l.setAttribute('text-anchor', a); return l; };
    put('lbl-m', 'смещение', GX + 8, GY - GH + 6); put('lbl-m', 'шаги', GX + GW, GY + 26, 'end');
    const show = K.readout(read, { n: 'сделано шагов', p: 'пройденный путь', r: 'смещение измерено', f: 'по формуле l√N' });
    let P = [], ms = [];
    function gen() { let q = 1234 + st.z * 7919; const rnd = () => { q = (q * 16807) % 2147483647; return q / 2147483647; }; for (let i = 0; i < 20; i++) rnd(); P = Array.from({ length: M }, () => { let x = 0, y = 0; const a = [[0, 0]]; for (let i = 0; i < NS; i++) { const f = 6.283185 * rnd(); x += Math.cos(f); y += Math.sin(f); a.push([x, y]); } return a; }); ms = Array.from({ length: NS + 1 }, (_, i) => Math.sqrt(P.reduce((c, a) => c + a[i][0] ** 2 + a[i][1] ** 2, 0) / M)); }
    function draw() {
      const n = Math.round(st.n), L = st.l, cl = (v) => Math.max(-R, Math.min(R, v));
      dots.forEach((o, i) => { o.setAttribute('cx', (CX + cl(P[i][n][0] * L)).toFixed(1)); o.setAttribute('cy', (CY + cl(P[i][n][1] * L)).toFixed(1)); });
      let d = ''; for (let i = 0; i <= n; i++) d += `${i ? 'L' : 'M'}${(CX + cl(P[0][i][0] * L)).toFixed(1)} ${(CY + cl(P[0][i][1] * L)).toFixed(1)}`; tr.setAttribute('d', d); ring.setAttribute('r', Math.max(1, Math.min(R + 10, L * Math.sqrt(n))));
      const X = (i) => GX + i * GW / NS, Y = (r) => GY - r * L * 1.25; let a = '', b = ''; for (let i = 0; i <= NS; i += 4) { b += `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(Math.sqrt(i)).toFixed(1)}`; if (i <= n) a += `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(ms[i]).toFixed(1)}`; } th.setAttribute('d', b); me.setAttribute('d', a);
      show({ n: String(n), p: `${K.f(n * L / 10, 0)} мкм`, r: `${K.f(ms[n] * L / 10, 1)} мкм`, f: `${K.f(Math.sqrt(n) * L / 10, 1)} мкм` });
    }
    let stop = () => {};
    K.slider(controls, { label: 'длина шага', min: 2, max: 8, step: 0.5, value: st.l, show: (x) => `${K.f(x / 10, 2)} мкм` }, (x) => { st.l = x; draw(); });
    const sl = K.slider(controls, { label: 'число шагов', min: 0, max: NS, step: 4, value: 0, show: (x) => K.f(x, 0) }, (x) => { stop(); st.n = x; draw(); });
    K.button(buttons, 'Пуск', () => { stop(); stop = K.animate(12000, (k) => { st.n = NS * k; sl.set(Math.round(st.n / 4) * 4); draw(); }); });
    K.button(buttons, 'Другие пылинки', () => { st.z += 1; gen(); draw(); });
    gen(); st.n = 100; sl.set(100); draw();
  };
})(window);

// Пушка Ньютона: выстрел вбок с высокой горы. По скорости решается, что получится: падение, круг, эллипс или уход навсегда.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  const GM = 398600, R = 6371, H0 = 700;                               // км³/с², км, высота горы, км

  g.DEMOS.cannon = function (el) {
    const W = 720, H = 470, CX = 300, CY = 236;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Пушка на высокой горе',
      note: 'Гора высотой 700 км, воздуха нет, выстрел вбок. На такой высоте круговая скорость 7,5 км/с, а скорость ухода 10,6: обе чуть меньше, чем у поверхности. Найди скорость, при которой снаряд впервые промахнётся мимо Земли, потом ту, при которой получится круг, и ту, с которой он уже не вернётся.',
      w: W, h: H, aria: 'Земля и траектория снаряда, выпущенного горизонтально с вершины горы',
    });
    const st = { v: 6.5, t: 0 };
    const r0 = R + H0;
    const earth = K.s('circle', { cx: CX, cy: CY, fill: 'var(--fig-soft)', 'fill-opacity': .4, stroke: 'var(--fig-ink)', 'stroke-width': 2.2 }, svg), hill = K.s('path', { fill: 'var(--fig-soft)', stroke: 'var(--fig-ink)', 'stroke-width': 2 }, svg);
    const orb = K.s('path', { fill: 'none', stroke: 'var(--fig-d)', 'stroke-width': 2.4, 'stroke-dasharray': '6 6' }, svg), done = K.s('path', { fill: 'none', stroke: 'var(--fig-a)', 'stroke-width': 3.4 }, svg);
    const ball = K.s('circle', { r: 8, fill: 'var(--fig-a)', stroke: 'var(--fig-ink)', 'stroke-width': 1.8 }, svg), aV = K.arrow(svg, 'vec-u', 3.2), aF = K.arrow(svg, 'vec-t', 3.2);
    const verdict = K.label(svg, 'lbl-d', ''); verdict.setAttribute('x', W - 16); verdict.setAttribute('y', 34); verdict.setAttribute('text-anchor', 'end');
    const show = K.readout(read, { v: 'скорость сейчас', h: 'высота', E: 'энергия на 1 кг', T: 'период' });
    let tr, sc;
    function solve() {
      const E = (st.v ** 2) / 2 - GM / r0, a = -GM / (2 * E), T = E < 0 ? 2 * Math.PI * Math.sqrt(a ** 3 / GM) : Infinity, rmax = E < 0 ? Math.max(r0, 2 * a - r0) : Infinity;
      const p = [[0, r0, st.v, 0, 0]]; let [x, y, vx, vy] = p[0], t = 0, hit = false;
      const A = (X, Y) => { const q = -GM / Math.hypot(X, Y) ** 3; return [q * X, q * Y]; };
      let [ax, ay] = A(x, y);
      const span = Math.min(rmax, r0 * 6);
      for (let i = 0; i < 60000; i++) {
        const dt = 4 * Math.pow(Math.hypot(x, y) / R, 1.5); vx += (ax * dt) / 2; vy += (ay * dt) / 2; x += vx * dt; y += vy * dt; [ax, ay] = A(x, y); vx += (ax * dt) / 2; vy += (ay * dt) / 2; t += dt; p.push([x, y, vx, vy, t]);
        const r = Math.hypot(x, y); if (r < R) { hit = true; break; } if (t >= T || r > span * 1.02) break;
      }
      const ys = p.map((q) => q[1]), low = Math.min(-R, ...ys);
      sc = Math.min((H - 60) / (r0 - low), 300 / Math.max(r0, ...p.map((q) => Math.abs(q[0]))));
      tr = { p, hit, T, E, rmax, cy: 34 + r0 * sc };
    }
    const X = (x) => CX + x * sc, Y = (y) => tr.cy - y * sc, poly = (a) => `M${a.filter((_, i) => i % 5 === 0 || i === a.length - 1).map((q) => `${X(q[0]).toFixed(1)} ${Y(q[1]).toFixed(1)}`).join('L')}`;
    function draw() {
      const last = tr.p.length - 1, tEnd = tr.p[last][4]; let n = st.t >= 1 ? last : 0;
      while (n < last && tr.p[n + 1][4] <= st.t * tEnd) n++;                   // шаги по времени разные, поэтому ищем по времени, а не по номеру
      const q = tr.p[n], r = Math.hypot(q[0], q[1]), v = Math.hypot(q[2], q[3]);
      earth.setAttribute('r', R * sc); earth.setAttribute('cy', Y(0)); hill.setAttribute('d', `M${X(-900)} ${Y(R - 70)}L${X(0)} ${Y(r0)}L${X(900)} ${Y(R - 70)}Z`);
      orb.setAttribute('d', poly(tr.p)); done.setAttribute('d', n ? poly(tr.p.slice(0, n + 1)) : 'M0 0'); ball.setAttribute('cx', X(q[0])); ball.setAttribute('cy', Y(q[1]));
      aV.set(X(q[0]), Y(q[1]), X(q[0]) + q[2] * 6, Y(q[1]) - q[3] * 6); const f = Math.max(10, 44 * (r0 / r) ** 2); aF.set(X(q[0]), Y(q[1]), X(q[0]) - (q[0] / r) * f, Y(q[1]) + (q[1] / r) * f);
      const v1 = Math.sqrt(GM / r0); verdict.textContent = tr.hit ? 'упадёт на Землю' : tr.E >= 0 ? 'уйдёт навсегда' : Math.abs(st.v - v1) < 0.03 ? 'почти круг' : tr.rmax > r0 * 6 ? 'эллипс, вернётся не скоро' : 'эллипс';
      show({ v: `${K.f(v, 2)} км/с`, h: `${K.f(Math.max(0, r - R), 0)} км`, E: `${K.f(tr.E, 1)} МДж`, T: tr.hit || tr.E >= 0 ? 'нет' : `${K.f(tr.T / 60, 0)} мин` });
    }
    let stop = () => {};
    K.slider(controls, { label: 'скорость выстрела', min: 4, max: 11, step: 0.05, value: st.v, show: (x) => `${K.f(x, 2)} км/с` }, (x) => { stop(); st.v = x; st.t = 0; solve(); draw(); });
    K.button(buttons, 'Выстрел', () => { stop(); stop = K.animate(6500, (k) => { st.t = k; draw(); }); });
    K.button(buttons, 'Сначала', () => { stop(); st.t = 0; draw(); });
    solve(); draw();
  };
})(window);

// Плоский конденсатор: батарея подключена или нет, во сколько раз меняются C, U, Q, E и W.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['cap-lab'] = function (el) {
    const W = 720, H = 430, CX = 235, CY = 165;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Конденсатор с ключом',
      note: 'Справа видно, во сколько раз величина отличается от начальной. Длина полосы растёт медленнее числа: каждое удвоение добавляет одинаковый кусок. Когда значков заряда много, их число перестаёт расти, смотри на Q. Разомкни ключ, раздвинь пластины и предскажи каждую строку до того, как посмотришь. Потом сделай то же с замкнутым ключом. Какая строка поведёт себя наоборот?',
      w: W, h: H, aria: 'Плоский конденсатор с батареей и ключом, рядом полосы изменения ёмкости, напряжения, заряда, поля и энергии',
    });
    const E0 = 8.854e-12, U0 = 500, st = { S: 200, d: 5, e: 1, on: true, Q: 0 }, C = () => E0 * st.e * st.S * 1e-4 / (st.d * 1e-3);
    const vals = () => { const c = C(), U = st.on ? U0 : st.Q / c, Q = st.on ? c * U0 : st.Q; return { c, U, Q, E: U / (st.d * 1e-3), W: Q * U / 2 }; };
    const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const l = K.label(svg, c, t); l.setAttribute('x', x); l.setAttribute('y', y); l.setAttribute('text-anchor', a); return l; };
    const wire = K.s('path', { fill: 'none', stroke: 'var(--fig-ink)', 'stroke-width': 2.4 }, svg), bat = K.s('path', { stroke: 'var(--fig-ink)', 'stroke-width': 5, d: 'M26 156H62' }, svg), bat2 = K.s('path', { stroke: 'var(--fig-ink)', 'stroke-width': 5, d: 'M34 172H54' }, svg), key = K.s('path', { stroke: 'var(--fig-d)', 'stroke-width': 4, 'stroke-linecap': 'round' }, svg); [bat, bat2].forEach((b) => b.setAttribute('stroke-linecap', 'round'));
    const die = K.s('rect', { fill: 'var(--fig-b)' }, svg), ln = K.s('path', { fill: 'none', stroke: 'var(--fig-a)' }, svg), hd = K.s('path', { fill: 'var(--fig-a)' }, svg), p1 = K.s('path', { stroke: 'var(--fig-c)', 'stroke-width': 9 }, svg), p2 = K.s('path', { stroke: 'var(--fig-b)', 'stroke-width': 9 }, svg), ch = K.s('g', {}, svg), stat = put('', 235, 392);
    const RX = 575, RH = 62, U = 15, rows = [['C', 'ёмкость'], ['U', 'напряжение'], ['Q', 'заряд'], ['E', 'поле'], ['W', 'энергия']].map(([n, w], i) => { const y = 52 + i * RH; put(w, RX, y - 12); K.s('path', { d: `M${RX} ${y - 4}V${y + 24}`, stroke: 'var(--fig-ink)', 'stroke-width': 2 }, svg); return { n, b: K.s('rect', { y, height: 20, rx: 3, fill: i === 4 ? 'var(--fig-d)' : 'var(--fig-a)' }, svg), t: put('', RX, y + 17, 'start') }; });
    const show = K.readout(read, { c: 'C', u: 'U', q: 'Q', e: 'E', w: 'W' }); let base;
    const fr = (k) => (Math.abs(k - 1) < 0.004 ? 'как было' : k > 1 ? `в ${K.f(k, k < 10 ? 1 : 0)} раза больше`.replace(/(\d) раза/, (m, z) => (k >= 9.95 ? `${z} раз` : m)) : `в ${K.f(1 / k, 1 / k < 10 ? 1 : 0)} раза меньше`.replace(/(\d) раза/, (m, z) => (1 / k >= 9.95 ? `${z} раз` : m)));
    function draw() {
      const v = vals(), L = 40 + st.S * 0.3, G = 12 + st.d * 15, y1 = CY - G / 2, y2 = CY + G / 2, a = CX - L, b = CX + L;
      wire.setAttribute('d', `M44 156V${y1 - 40}H100M136 ${y1 - 40}H${CX}V${y1}M44 172V${y2 + 40}H${CX}V${y2}`); key.setAttribute('d', st.on ? `M100 ${y1 - 40}H136` : `M100 ${y1 - 40}L130 ${y1 - 62}`);
      p1.setAttribute('d', `M${a} ${y1}H${b}`); p2.setAttribute('d', `M${a} ${y2}H${b}`); die.setAttribute('x', a); die.setAttribute('width', 2 * L); die.setAttribute('y', y1 + 5); die.setAttribute('height', Math.max(0, G - 10)); die.setAttribute('fill-opacity', st.e > 1 ? 0.06 + st.e * 0.04 : 0);
      const w = Math.max(0.7, Math.min(7, v.E / 45000)); let d = '', h = ''; for (let i = 0; i < 7; i++) { const x = a + (i + 0.5) * 2 * L / 7, m = Math.min(y2 - 6, CY + 7); d += `M${x} ${y1 + 5}V${y2 - 5}`; h += `M${x} ${m + 4}l-${4 + w} -${9 + w}h${8 + 2 * w}z`; } ln.setAttribute('d', d); ln.setAttribute('stroke-width', w.toFixed(1)); hd.setAttribute('d', h);
      const n = Math.max(1, Math.min(28, Math.round(v.Q * 1e9 / 3))); let c = ''; for (let i = 0; i < n; i++) { const x = a + (i + 0.5) * 2 * L / n; c += `<path d="M${x - 5} ${y1 - 13}h10M${x} ${y1 - 18}v10" stroke="var(--fig-c)" stroke-width="2.4"/><path d="M${x - 5} ${y2 + 13}h10" stroke="var(--fig-b)" stroke-width="2.4"/>`; } ch.innerHTML = c;
      if (!base) base = v; const q = { C: v.c / base.c, U: v.U / base.U, Q: v.Q / base.Q, E: v.E / base.E, W: v.W / base.W };
      rows.forEach((r) => { const k = q[r.n], z = Math.max(-118, Math.min(118, Math.log2(k) * 17)); r.b.setAttribute('x', RX + Math.min(0, z)); r.b.setAttribute('width', Math.max(1, Math.abs(z))); r.t.textContent = fr(k); r.t.setAttribute('text-anchor', z >= 0 ? 'end' : 'start'); r.t.setAttribute('x', z >= 0 ? RX - 10 : RX + 10); });
      const br = v.E > 3e6 * (st.e > 1 ? 5 : 1); stat.textContent = br ? 'поле выше пробойного, тут была бы искра' : st.on ? 'ключ замкнут: U держит батарея' : 'ключ разомкнут: заряд заперт';
      show({ c: `${K.f(v.c * 1e12, 1)} пФ`, u: `${K.f(v.U, 0)} В`, q: `${K.f(v.Q * 1e9, 1)} нКл`, e: `${K.f(v.E / 1000, 0)} кВ/м`, w: `${K.f(v.W * 1e6, 2)} мкДж` });
    }
    const sS = K.slider(controls, { label: 'площадь', min: 100, max: 400, step: 20, value: st.S, show: (x) => `${K.f(x, 0)} см²` }, (x) => { st.S = x; draw(); });
    const sD = K.slider(controls, { label: 'зазор', min: 2, max: 10, step: 0.5, value: st.d, show: (x) => `${K.f(x, 1)} мм` }, (x) => { st.d = x; draw(); });
    const sE = K.slider(controls, { label: 'проницаемость ε', min: 1, max: 5, step: 0.5, value: st.e, show: (x) => K.f(x, 1) }, (x) => { st.e = x; draw(); });
    K.button(buttons, 'Замкнуть / разомкнуть ключ', () => { if (st.on) st.Q = C() * U0; st.on = !st.on; draw(); });
    K.button(buttons, 'Принять за начало', () => { base = vals(); draw(); });
    K.button(buttons, 'Сначала', () => { st.S = 200; st.d = 5; st.e = 1; st.on = true; sS.set(200); sD.set(5); sE.set(1); base = null; draw(); });
    draw();
  };
})(window);

// Подъём жидкости в капилляре: ползунки радиуса и краевого угла, выбор жидкости.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['capillary'] = function (el) {
    const W = 720, H = 420, Y0 = 250, KY = 1.3, CX = 170, BX = 470, BW = 120, G = 9.8;
    const LIQ = [['вода', 0.073, 1000, 0, '--fig-b'], ['спирт', 0.022, 790, 0, '--fig-a'], ['ртуть', 0.47, 13600, 135, '--fig-d']];
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Насколько высоко залезет',
      note: 'Предскажи: как изменится высота, если радиус уменьшить вдвое? Кто поднимется выше, вода или спирт? Потом сделай краевой угол больше 90° и посмотри на уровень.',
      w: W, h: H, aria: 'Слева трубка в сосуде с жидкостью, справа поверхность в трубке крупным планом',
    });
    const st = { r: 0.3, th: 0, k: 0, h: 0 };
    const s = (w, c = '--fig-ink', dash = '') => K.s('path', { fill: 'none', stroke: `var(${c})`, 'stroke-width': w, 'stroke-dasharray': dash }, svg);
    const put = (t, x, y, a = 'start') => { const l = K.label(svg, 'lbl-m', t); l.setAttribute('x', x); l.setAttribute('y', y); l.setAttribute('text-anchor', a); return l; };
    const pool = K.s('rect', { x: 40, y: Y0, width: 260, height: 120, 'fill-opacity': 0.25 }, svg), col = K.s('path', { 'fill-opacity': 0.5 }, svg), tube = s(3), lev = s(2, '--fig-soft', '6 5'), dim = s(2.4, '--fig-d'), hT = put('', CX + 60, 0); s(3).setAttribute('d', `M40 ${Y0 - 30}V${Y0 + 120}H300V${Y0 - 30}`);
    s(4).setAttribute('d', `M${BX} 50V330M${BX + BW} 50V330`); const big = K.s('path', { 'fill-opacity': 0.4 }, svg), surf = s(3.4), tan = s(2.4, '--fig-c'), cap = put('', BX + BW / 2, 366, 'middle'); put('поверхность крупно', BX + BW / 2, 34, 'middle');
    const show = K.readout(read, { h: 'высота', p: 'давление под поверхностью', R: 'радиус изгиба' });
    const target = () => { const [, sg, ro] = LIQ[st.k]; return 1000 * 2 * sg * Math.cos(st.th * Math.PI / 180) / (ro * G * st.r / 1000); };
    /* край поверхности у стенки: a — половина ширины, угол θ; q > 0 — вогнутая */
    const edge = (a) => { const c = Math.cos(st.th * Math.PI / 180); if (Math.abs(c) < 0.02) return { q: 0, R: 1e6 }; const R = a / Math.abs(c), q = (R - Math.sqrt(Math.max(0, R * R - a * a))) * Math.sign(c); return { q, R }; };
    function draw() {
      const [, sg, , , c] = LIQ[st.k], a = 4 + st.r * 26, out = st.h < -66, y = Y0 - Math.max(st.h, -66) * KY, e = edge(a), A = (R, q) => `A${R.toFixed(1)} ${R.toFixed(1)} 0 0 ${q > 0 ? 0 : 1}`;
      pool.setAttribute('fill', `var(${c})`); col.setAttribute('fill', `var(${c})`); big.setAttribute('fill', `var(${c})`); surf.setAttribute('stroke', `var(${c})`);
      tube.setAttribute('d', `M${CX - a} 24V${Y0 + 95}M${CX + a} 24V${Y0 + 95}`); col.setAttribute('d', `M${CX - a} ${y - e.q}${A(e.R, e.q)} ${CX + a} ${y - e.q}V${Y0 + 95}H${CX - a}Z`); lev.setAttribute('d', `M40 ${Y0}H300`); dim.setAttribute('d', Math.abs(st.h) > 1 ? `M${CX + 48} ${Y0}V${y}M${CX + 41} ${y}h14` : ''); hT.setAttribute('y', (Y0 + y) / 2 + 5); hT.textContent = Math.abs(st.h) > 6 && !out ? `${K.f(st.h, 0)} мм` : '';
      const b = BW / 2, z = edge(b), by = 170; big.setAttribute('d', `M${BX} ${by - z.q}${A(z.R, z.q)} ${BX + BW} ${by - z.q}V330H${BX}Z`); surf.setAttribute('d', `M${BX} ${by - z.q}${A(z.R, z.q)} ${BX + BW} ${by - z.q}`); const t = st.th * Math.PI / 180; tan.setAttribute('d', `M${BX + BW} ${by - z.q}l${-60 * Math.sin(t)} ${60 * Math.cos(t)}`);
      cap.textContent = out ? 'жидкость не вошла в трубку' : st.th < 88 ? 'вогнутая, тянет вверх' : st.th > 92 ? 'выпуклая, давит вниз' : 'плоская, лишнего давления нет';
      const cs = Math.cos(t), dp = -2 * sg * cs / (st.r / 1000); show({ h: out ? 'ниже конца трубки' : `${K.f(st.h, 1)} мм`, p: Math.abs(dp) < 1 ? 'как у атмосферы' : `${dp < 0 ? 'меньше' : 'больше'} атмосферного на ${K.f(Math.abs(dp), 0)} Па`, R: Math.abs(cs) < 0.02 ? 'плоская' : `${K.f(st.r / Math.abs(cs), 2)} мм` });
    }
    let stop = () => {}; const go = () => { stop(); const a = st.h, b = target(); stop = K.animate(900, (k) => { st.h = a + (b - a) * (1 - (1 - k) ** 3); draw(); }); };
    K.slider(controls, { label: 'радиус трубки', min: 0.1, max: 1, step: 0.05, value: st.r, show: (x) => `${K.f(x, 2)} мм` }, (x) => { st.r = x; go(); });
    const ang = K.slider(controls, { label: 'краевой угол', min: 0, max: 150, step: 5, value: st.th, show: (x) => `${K.f(x, 0)}°` }, (x) => { st.th = x; go(); });
    LIQ.forEach(([n, , , th], i) => K.button(buttons, n[0].toUpperCase() + n.slice(1), () => { st.k = i; st.th = th; ang.set(th); go(); }));
    st.h = target(); draw();
  };
})(window);

// Цикл Карно: поршень и точка на диаграмме идут вместе, печь и река подключаются по очереди.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['carnot'] = function (el) {
    const W = 720, H = 420, R = 8.31, G = 1.4, GX = 300, GY = 350, GW = 390, GH = 290, BX = 40, BW = 130, BOT = 330, N = 18;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Карно по шагам',
      note: 'Моль воздуха проходит цикл. Предскажи: КПД вырастет сильнее, если нагреть печь на 100 К или охладить реку на 100 К? Проверь ползунками. А потом меняй первое расширение: КПД изменится?',
      w: W, h: H, aria: 'Слева цилиндр с поршнем на печи или на реке, справа цикл Карно на диаграмме давление — объём',
    });
    const st = { T1: 600, T2: 300, r: 2, u: 0, t: 0 };
    const s = (d, w, c = '--fig-ink', dash = '') => K.s('path', { d, fill: 'none', stroke: `var(${c})`, 'stroke-width': w, 'stroke-dasharray': dash, 'stroke-linejoin': 'round' }, svg);
    const put = (cls, t, x, y, a = 'start') => { const l = K.label(svg, cls, t); l.setAttribute('x', x); l.setAttribute('y', y); l.setAttribute('text-anchor', a); return l; };
    s(`M${BX} 60V${BOT}H${BX + BW}V60`, 4); const warm = K.s('rect', { x: BX + 2, width: BW - 4, fill: 'var(--fig-c)' }, svg), mols = Array.from({ length: N }, () => K.s('circle', { r: 5.5, fill: 'var(--fig-a)' }, svg)), pis = K.s('rect', { x: BX + 3, width: BW - 6, height: 14, fill: 'var(--fig-soft)', stroke: 'var(--fig-ink)', 'stroke-width': 2 }, svg);
    const pad = K.s('rect', { x: BX - 10, y: BOT + 6, width: BW + 20, height: 26, rx: 4 }, svg), padT = put('lbl-m', '', BX + BW / 2, BOT + 54, 'middle'), step = put('lbl-m', '', BX, 34);
    s(`M${GX} 50V${GY}H${GX + GW}`, 2); put('lbl-m', 'p', GX - 12, 62, 'end'); put('lbl-m', 'V', GX + GW, GY + 24, 'end');
    const area = K.s('path', { fill: 'none' }, svg), seg = ['--fig-c', '--fig-a', '--fig-b', '--fig-d'].map((c) => s('', 3.6, c)), pt = K.s('circle', { r: 8, fill: 'var(--fig-ink)' }, svg), num = [1, 2, 3, 4].map((n) => put('lbl-m', String(n), 0, 0, 'middle'));
    const show = K.readout(read, { q1: 'взял', q2: 'отдал', A: 'работа', e: 'КПД' }), seed = mols.map((_, i) => [(i * 0.7549 + 0.1) % 1, (i * 0.5698 + 0.13) % 1, (i * 2.399) % 6.283, 0.7 + 0.6 * ((i * 0.29) % 1)]), tri = (u, L) => { const m = ((u % (2 * L)) + 2 * L) % (2 * L); return m < L ? m : 2 * L - m; };
    const TXT = ['1–2: стоит на печи, расширяется', '2–3: сам по себе, остывает', '3–4: стоит на реке, сжимают', '4–1: сам по себе, греется'];
    function geom() { const k = (st.T1 / st.T2) ** (1 / (G - 1)), V = [1, st.r, st.r * k, k]; return { V, k }; }
    /* состояние на участке i, доля x (по логарифму объёма) */
    function at(i, x) { const { V } = geom(), a = V[i], b = V[(i + 1) % 4], v = a * (b / a) ** x, T = i === 0 ? st.T1 : i === 2 ? st.T2 : i === 1 ? st.T1 * (V[1] / v) ** (G - 1) : st.T2 * (V[3] / v) ** (G - 1); return [v, T, T / v]; }
    /* объёмы отличаются в десятки раз, поэтому обе оси логарифмические: изотермы и адиабаты прямые */
    function draw() {
      const { V } = geom(), lv = Math.log(V[2]), pm = Math.log(st.T1), pn = Math.log(st.T2 / V[2]), X = (v) => GX + 30 + (GW - 70) * Math.log(v) / lv, Y = (p) => GY - 24 - (GH - 50) * (Math.log(p) - pn) / (pm - pn);
      const P = [0, 1, 2, 3].map((i) => at(i, 0)); seg.forEach((q, i) => { const a = P[i], b = P[(i + 1) % 4]; q.setAttribute('d', `M${X(a[0])} ${Y(a[2])}L${X(b[0])} ${Y(b[2])}`); }); area.setAttribute('d', `M${P.map((q) => `${X(q[0])} ${Y(q[2])}`).join('L')}Z`);
      num.forEach((l, i) => { l.setAttribute('x', X(P[i][0]) + [-14, 14, 14, -14][i]); l.setAttribute('y', Y(P[i][2]) + [0, -8, 16, 18][i]); });
      const i = Math.min(3, Math.floor(st.u * 4)), [v, T, p] = at(i, st.u * 4 - i), h = 46 + 190 * Math.log(v) / lv, y = BOT - h; pt.setAttribute('cx', X(v)); pt.setAttribute('cy', Y(p)); pis.setAttribute('y', y - 14); warm.setAttribute('y', y); warm.setAttribute('height', h); warm.setAttribute('fill-opacity', (0.06 + 0.4 * (T - st.T2) / Math.max(1, st.T1 - st.T2)).toFixed(3));
      mols.forEach((o, j) => { const q = seed[j], w = 80 * q[3] * st.t; o.setAttribute('cx', (BX + 9 + tri(q[0] * (BW - 18) + Math.cos(q[2]) * w, BW - 18)).toFixed(1)); o.setAttribute('cy', (y + 8 + tri(q[1] * (BOT - 60) + Math.sin(q[2]) * w, BOT - 60) / (BOT - 60) * (h - 16)).toFixed(1)); });
      pad.setAttribute('fill', `var(${i === 0 ? '--fig-c' : i === 2 ? '--fig-b' : '--fig-soft'})`); pad.setAttribute('fill-opacity', i % 2 ? 0.15 : 0.8); padT.textContent = i === 0 ? `печь ${st.T1} К` : i === 2 ? `река ${st.T2} К` : 'ничего не подключено'; step.textContent = TXT[i];
      const q1 = R * st.T1 * Math.log(st.r), q2 = q1 * st.T2 / st.T1; show({ q1: `${K.f(q1, 0)} Дж`, q2: `${K.f(q2, 0)} Дж`, A: `${K.f(q1 - q2, 0)} Дж`, e: `${K.f(100 * (1 - st.T2 / st.T1), 0)} %` });
    }
    let stop = () => {}; const off = () => { stop(); st.u = 0; };
    K.slider(controls, { label: 'печь', min: 400, max: 900, step: 50, value: st.T1, show: (x) => `${K.f(x, 0)} К` }, (x) => { off(); st.T1 = x; draw(); });
    K.slider(controls, { label: 'река', min: 200, max: 350, step: 50, value: st.T2, show: (x) => `${K.f(x, 0)} К` }, (x) => { off(); st.T2 = x; draw(); });
    K.slider(controls, { label: 'первое расширение', min: 1.5, max: 4, step: 0.5, value: st.r, show: (x) => `в ${K.f(x, Number.isInteger(x) ? 0 : 1)} раза` }, (x) => { off(); st.r = x; draw(); });
    K.button(buttons, 'Пройти цикл', () => { off(); let kp = 0; stop = K.animate(12000, (k) => { st.u = k < 1 ? k : 0; st.t += 12 * (k - kp) * Math.sqrt(at(Math.min(3, Math.floor(k * 4)), k * 4 - Math.min(3, Math.floor(k * 4)))[1] / 600); kp = k; draw(); }); });
    put('lbl-m', 'оси логарифмические, площадь не равна работе', GX + GW, GY + 50, 'end'); draw();
  };
})(window);

// Шайба на карусели: слева вид с земли, справа вид с самой карусели. Скользит одинаково, выглядит по-разному.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  const R = 3;                                                          // радиус карусели, м

  g.DEMOS.carousel = function (el) {
    const W = 720, H = 400, CY = 206, PX = 50, CA = 180, CB = 540;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Один бросок, два взгляда',
      note: 'Шайба скользит по гладкой карусели без трения. Слева смотрит человек с земли, справа тот, кто едет на карусели. Останови вращение ползунком и сравни. Потом пусти шайбу с края к центру. Стрелки показывают силы инерции.',
      w: W, h: H, aria: 'Две карусели: слева вид с земли, справа вид с карусели, путь шайбы прямой и кривой',
    });
    const st = { w: 0.8, v: 1.5, edge: false, t: 0 };
    const disc = (cx) => K.s('circle', { cx, cy: CY, r: R * PX, fill: 'var(--fig-soft)', 'fill-opacity': .16, stroke: 'var(--fig-ink)', 'stroke-width': 2.2 }, svg);
    disc(CA); disc(CB);
    const spokes = [CA, CB].map((cx) => [cx, Array.from({ length: 6 }, (_, i) => K.s('line', { x1: cx, y1: CY, stroke: 'var(--fig-soft)', 'stroke-width': i ? 1.4 : 3.6 }, svg))]);
    const tr = [0, 1].map(() => K.s('path', { fill: 'none', stroke: 'var(--fig-a)', 'stroke-width': 3.4 }, svg)), balls = [0, 1].map(() => K.s('circle', { r: 9, fill: 'var(--fig-a)', stroke: 'var(--fig-ink)', 'stroke-width': 1.8 }, svg));
    const aV = [0, 1].map(() => K.arrow(svg, 'vec-u', 3.2)), aC = K.arrow(svg, 'vec-a', 3.2), aK = K.arrow(svg, 'vec-a', 3.2);
    const cap = (x, s) => { const l = K.label(svg, 'lbl-m', s); l.setAttribute('x', x); l.setAttribute('y', H - 14); l.setAttribute('text-anchor', 'middle'); }; cap(CA, 'с земли'); cap(CB, 'с карусели');
    const lC = K.label(svg, 'lbl-c', 'Fцб'), lK = K.label(svg, 'lbl-c', 'Fк');
    const show = K.readout(read, { v: 'скорость по карусели', c: 'центробежное', k: 'кориолисово', t: 'время' });
    // начальные условия: с края бросок к центру относительно карусели, с земли добавится скорость края
    const start = () => (st.edge ? { p: [-R, 0], u: [st.v, -st.w * R] } : { p: [0, 0], u: [st.v, 0] });
    const ground = (t) => { const s = start(); return [s.p[0] + s.u[0] * t, s.p[1] + s.u[1] * t]; };
    const rot = ([x, y], a) => [x * Math.cos(a) + y * Math.sin(a), -x * Math.sin(a) + y * Math.cos(a)];
    const Tend = () => { const { p, u } = start(), a = u[0] ** 2 + u[1] ** 2, b = p[0] * u[0] + p[1] * u[1]; return (-b + Math.sqrt(b * b + a * (R * R - p[0] ** 2 - p[1] ** 2))) / a; };
    function draw() {
      const T = Tend(), t = st.t * T, a = st.w * t, G = ground(t), P = rot(G, a), u = start().u;
      const vr = rot([u[0] + st.w * G[1], u[1] - st.w * G[0]], a), r = Math.hypot(...P), X = [CA + G[0] * PX, CB + P[0] * PX], Y = [CY - G[1] * PX, CY - P[1] * PX];
      spokes.forEach(([cx, ls], k) => ls.forEach((l, i) => { const f = (i * Math.PI) / 3 + (k ? 0 : a); l.setAttribute('x2', cx + R * PX * Math.cos(f)); l.setAttribute('y2', CY - R * PX * Math.sin(f)); }));
      tr.forEach((l, k) => { let d = ''; for (let i = 0; i <= 80; i++) { const q = (t * i) / 80, p = k ? rot(ground(q), st.w * q) : ground(q); d += `${i ? 'L' : 'M'}${((k ? CB : CA) + p[0] * PX).toFixed(1)} ${(CY - p[1] * PX).toFixed(1)}`; } l.setAttribute('d', d); });
      balls.forEach((b, k) => { b.setAttribute('cx', X[k]); b.setAttribute('cy', Y[k]); });
      const S = 24; aV[0].set(X[0], Y[0], X[0] + u[0] * S, Y[0] - u[1] * S); aV[1].set(X[1], Y[1], X[1] + vr[0] * S, Y[1] - vr[1] * S);
      const Q = Math.min(17, 66 / (2 * st.w * Math.hypot(st.v, st.w * R) || 1)), c = [st.w ** 2 * P[0], st.w ** 2 * P[1]], k = [2 * st.w * vr[1], -2 * st.w * vr[0]];
      const put = (ar, l, f) => { const m = Math.hypot(...f); if (m * Q < 9) { ar.hide(); l.setAttribute('opacity', 0); return; } ar.set(X[1], Y[1], X[1] + f[0] * Q, Y[1] - f[1] * Q); l.setAttribute('opacity', 1); l.setAttribute('x', X[1] + f[0] * Q + (f[0] / m) * 16 - 12); l.setAttribute('y', Y[1] - f[1] * Q - (f[1] / m) * 16 + 6); };
      put(aC, lC, c); put(aK, lK, k);
      show({ v: `${K.f(Math.hypot(...vr), 2)} м/с`, c: `${K.f(st.w ** 2 * r, 2)} м/с²`, k: `${K.f(2 * Math.abs(st.w) * Math.hypot(...vr), 2)} м/с²`, t: `${K.f(t, 1)} с` });
    }
    let stop = () => {};
    const on = (key) => (x) => { stop(); st[key] = x; st.t = 0; draw(); };
    K.slider(controls, { label: 'вращение ω', min: 0, max: 1.6, step: 0.1, value: st.w, show: (x) => `${K.f(x, 1)} рад/с` }, on('w'));
    K.slider(controls, { label: 'скорость шайбы', min: 0.8, max: 3, step: 0.1, value: st.v, show: (x) => `${K.f(x, 1)} м/с` }, on('v'));
    K.button(buttons, 'Пустить', () => { stop(); stop = K.animate(Tend() * 1600, (k) => { st.t = k; draw(); }); });
    K.button(buttons, 'Центр / край', () => { stop(); st.edge = !st.edge; st.t = 0; draw(); });
    draw();
  };
})(window);

// Две тележки сцепляются. Ту же картину можно смотреть с земли и из системы центра масс.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  const PX = 50, KV = 26, KP = 8;               // пикселей на метр, на м/с и на кг·м/с

  g.DEMOS['carts-com'] = function (el) {
    const W = 720, H = 440, CX = 360, FLOOR = 190, BX = 400;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Сцепка с двух точек зрения',
      note: 'Крестик показывает центр масс. Нажми «Пустить» и смотри на него в момент удара. Потом выбери «Из ц-системы» и пусти ещё раз. Сравни полоски импульсов внизу до и после удара.',
      w: W, h: H, aria: 'Две тележки едут по рельсам и сцепляются, крестиком отмечен центр масс, внизу полоски импульсов',
    });
    const st = { m1: 2, m2: 1, v1: 3, v2: 0, t: 0, com: false };

    K.s('line', { x1: 0, y1: FLOOR, x2: W, y2: FLOOR, stroke: 'var(--fig-ink)', 'stroke-width': 2 }, svg);
    const ticks = K.s('g', { stroke: 'var(--fig-soft)', 'stroke-width': 1.6 }, svg);
    for (let i = -1; i <= 15; i++) K.s('line', { x1: i * PX, y1: FLOOR + 4, x2: i * PX, y2: FLOOR + 14 }, ticks);
    const carts = [0, 1].map(() => {
      const grp = K.s('g', {}, svg);
      const body = K.s('rect', { rx: 5, fill: 'var(--fig-soft)', 'fill-opacity': .4, stroke: 'var(--fig-ink)', 'stroke-width': 2 }, grp);
      const wheels = [0, 1].map(() => K.s('circle', { r: 8, cy: FLOOR - 9, fill: 'var(--fig-soft)', stroke: 'var(--fig-ink)', 'stroke-width': 2 }, grp));
      const name = K.label(grp, '', ''); name.setAttribute('text-anchor', 'middle');
      return { grp, body, wheels, name, vec: K.arrow(svg, 'vec-u', 3.2), lab: K.label(svg, 'lbl-a', '') };
    });
    const mark = K.s('g', { stroke: 'var(--fig-c)', 'stroke-width': 2.6, fill: 'none' }, svg);
    K.s('circle', { r: 9 }, mark); K.s('path', { d: 'M-14 0H14M0 -14V14' }, mark);
    const mlab = K.label(svg, 'lbl-c', 'C'); mlab.setAttribute('text-anchor', 'middle');
    const verdict = K.label(svg, 'lbl-m', ''); verdict.setAttribute('x', 20); verdict.setAttribute('y', 30);

    // полоски импульсов: вправо плюс, влево минус
    K.s('line', { x1: BX, y1: 262, x2: BX, y2: 424, stroke: 'var(--fig-soft)', 'stroke-width': 1.6 }, svg);
    const bars = [['p₁', 'var(--fig-d)', 272], ['p₂', 'var(--fig-d)', 324], ['P', 'var(--fig-c)', 384]].map(([name, color, y]) => {
      const l = K.label(svg, name === 'P' ? 'lbl-c' : 'lbl-d', name); l.setAttribute('x', 20); l.setAttribute('y', y + 24);
      return { rect: K.s('rect', { y, height: 32, rx: 3, fill: color, 'fill-opacity': .75 }, svg), num: K.label(svg, '', ''), y };
    });
    const show = K.readout(read, { a: 'υ₁ =', b: 'υ₂ =', c: 'υ центра масс =', P: 'P =' });

    const width = (m) => 60 + m * 14;
    function model() {
      const M = st.m1 + st.m2, vc = (st.m1 * st.v1 + st.m2 * st.v2) / M;
      const tc = Math.min(3, 5 / Math.max(st.v1, Math.abs(st.v2)));            // удар в этот момент, чтобы всё поместилось в кадр
      const after = Math.min(2.4, 4.6 / Math.max(Math.abs(vc), 0.01));
      const gap = (width(st.m1) + width(st.m2)) / 2 / PX;
      return { M, vc, tc, end: tc + after, c1: (-gap * st.m2) / M, c2: (gap * st.m1) / M };
    }

    function draw() {
      const r = model(), dt = st.t - r.tc, hit = dt >= 0, xc = r.vc * dt, view = st.com ? xc : 0, sh = st.com ? r.vc : 0;
      const V = hit ? [r.vc, r.vc] : [st.v1, st.v2];
      const X = [r.c1 + (hit ? xc : st.v1 * dt), r.c2 + (hit ? xc : st.v2 * dt)];
      [st.m1, st.m2].forEach((m, i) => {
        const w = width(m), h = 34 + m * 9, x = CX + (X[i] - view) * PX, c = carts[i], v = V[i] - sh, top = FLOOR - 17 - h;
        c.body.setAttribute('x', x - w / 2); c.body.setAttribute('y', top); c.body.setAttribute('width', w); c.body.setAttribute('height', h);
        c.wheels[0].setAttribute('cx', x - w / 2 + 16); c.wheels[1].setAttribute('cx', x + w / 2 - 16);
        c.name.textContent = `${K.f(m, 1)} кг`; c.name.setAttribute('x', x); c.name.setAttribute('y', top + h / 2 + 7);
        const y = 76, vis = Math.abs(v) > 0.02 && !(hit && i);
        const x0 = hit ? CX + (xc - view) * PX : x;
        if (vis) c.vec.set(x0 - (v * KV) / 2, y, x0 + (v * KV) / 2, y); else c.vec.hide();
        c.lab.textContent = hit && i ? '' : `${K.f(Math.abs(v), 1)} м/с`; c.lab.setAttribute('x', x0); c.lab.setAttribute('y', y - 12); c.lab.setAttribute('text-anchor', 'middle');
      });
      const xm = CX + (xc - view) * PX;
      mark.setAttribute('transform', `translate(${xm} ${FLOOR + 32})`); mlab.setAttribute('x', xm + 26); mlab.setAttribute('y', FLOOR + 39);
      ticks.setAttribute('transform', `translate(${-(((view * PX) % PX) + PX) % PX} 0)`);
      const p = [st.m1 * (V[0] - sh), st.m2 * (V[1] - sh)]; p.push(p[0] + p[1]);
      p.forEach((q, i) => {
        const b = bars[i], w = Math.abs(q) * KP;
        b.rect.setAttribute('x', q < 0 ? BX - w : BX); b.rect.setAttribute('width', Math.max(0.1, w));
        b.num.textContent = K.f(q, 1); b.num.setAttribute('x', q < 0 ? BX + 10 : BX - 10); b.num.setAttribute('y', b.y + 24); b.num.setAttribute('text-anchor', q < 0 ? 'start' : 'end');
      });
      verdict.textContent = hit ? (Math.abs(r.vc - sh) < 0.02 ? 'сцепились и стоят' : 'сцепились и едут вместе') : st.com ? 'взгляд из ц-системы' : 'взгляд с земли';
      show({ a: `${K.f(V[0] - sh)} м/с`, b: `${K.f(V[1] - sh)} м/с`, c: `${K.f(r.vc - sh)} м/с`, P: `${K.f(p[2], 1)} кг·м/с` });
    }

    let stop = () => {};
    const on = (key) => (x) => { stop(); st[key] = x; st.t = 0; draw(); };
    K.slider(controls, { label: 'масса левой m₁', min: 0.5, max: 4, step: 0.5, value: st.m1, show: (x) => `${K.f(x, 1)} кг` }, on('m1'));
    K.slider(controls, { label: 'масса правой m₂', min: 0.5, max: 4, step: 0.5, value: st.m2, show: (x) => `${K.f(x, 1)} кг` }, on('m2'));
    const ms = (x) => `${K.f(x, 1)} м/с`;
    // левая должна догонять правую, поэтому второй ползунок при нужде подвигается
    const s1 = K.slider(controls, { label: 'скорость левой υ₁', min: 0.5, max: 4, step: 0.5, value: st.v1, show: ms },
      (x) => { stop(); st.t = 0; st.v1 = x; if (st.v2 > x - 0.5) { st.v2 = x - 0.5; s2.set(st.v2); } draw(); });
    const s2 = K.slider(controls, { label: 'скорость правой υ₂', min: -4, max: 3.5, step: 0.5, value: st.v2, show: ms },
      (x) => { stop(); st.t = 0; st.v2 = x; if (st.v1 < x + 0.5) { st.v1 = x + 0.5; s1.set(st.v1); } draw(); });
    K.button(buttons, 'Пустить', () => { stop(); const T = model().end; stop = K.animate(T * 1000, (k) => { st.t = k * T; draw(); }); });
    const views = [['С земли', false], ['Из ц-системы', true]].map(([name, com]) => K.button(buttons, name, () => { st.com = com; press(); draw(); }));
    const press = () => views.forEach((b, i) => b.setAttribute('aria-pressed', String(Boolean(i) === st.com)));
    press(); draw();
  };
})(window);

// Цепная реакция в шаре из урана-235: нейтроны летят, рассеиваются, делят ядра или вылетают наружу.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  /* сечения на сантиметр для быстрых нейтронов в металле: деление, захват, рассеяние */
  const SF = 0.06528, SC = 0.013056, SS = 0.248064, NU = 2.43, V = 1.5, RO = 18.7;
  g.DEMOS['chain-reaction'] = function (el) {
    const W = 720, H = 400, CX = 186, CY = 200, PX = 14, GX = 436, GY = 346, GW = 260, GH = 280, TM = 120, CAP = 3000;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Собери критическую массу',
      note: 'Шар из чистого урана-235, в центр впрыснули 100 нейтронов. Найди массу, при которой их число держится ровно. Первые 10–20 нс не считай: нейтроны ещё не разошлись из центра. Потом возьми 100 кг и подбери поглотитель, чтобы снова погасить лавину. Шкала графика логарифмическая: экспонента на ней прямая.',
      w: W, h: H, aria: 'Шар из урана с летящими нейтронами и график их числа',
    });
    const st = { M: 30, ab: 0 }; const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; };
    const ln = (c, w, da) => K.s('path', Object.assign({ fill: 'none', stroke: `var(--fig-${c})`, 'stroke-width': w, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', d: 'M-9 -9' }, da ? { 'stroke-dasharray': da } : {}), svg);
    const ball = K.s('circle', { cx: CX, cy: CY, fill: 'var(--fig-c)', 'fill-opacity': 0.14, stroke: 'var(--fig-c)', 'stroke-width': 2.4 }, svg), fl = ln('d', 11), out = ln('soft', 4), nn = ln('b', 5); const rl = put('', CX, 392, 'middle', 'lbl-c');
    ln('ink', 1.8).setAttribute('d', `M${GX} ${GY - GH}V${GY}H${GX + GW}`); put('нейтронов', GX + 8, GY - GH + 2, 'start', 'lbl-b'); const Y = (n) => GY - (GH - 30) * Math.log10(Math.max(1, n)) / 3.5; [1, 10, 100, 1000].forEach((n) => { put(String(n), GX - 8, Y(n) + 5, 'end'); ln('soft', 1, '3 6').setAttribute('d', `M${GX} ${Y(n)}H${GX + GW}`); }); [40, 80, 120].forEach((t) => put(t === 120 ? '120 нс' : String(t), GX + GW * t / TM + (t === 120 ? 16 : 0), GY + 24, t === 120 ? 'end' : 'middle')); const cur = ln('a', 3.4);
    const show = K.readout(read, { k: 'коэффициент k', n: 'нейтронов', f: 'делений', o: 'вылетело', w: 'режим' }); let P = [], O = [], F = [], t = 0, h = [], fis = 0, esc = 0, stop = null, kk = 1;
    const dir = () => { const c = 2 * Math.random() - 1, f = 2 * Math.PI * Math.random(), s = Math.sqrt(1 - c * c); return [s * Math.cos(f), s * Math.sin(f), c]; }, rad = () => Math.cbrt(st.M * 1000 / RO * 3 / 4 / Math.PI);
    /* расчёт k методом Монте-Карло с одним и тем же рядом случайных чисел */
    function calc() { let sd = 77; const R = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; }, RC = rad(), SA = SC + st.ab, S = SF + SA + SS; let src = Array.from({ length: 12000 }, () => [(R() - 0.5) * RC, (R() - 0.5) * RC, (R() - 0.5) * RC]), a = 0, m = 0; for (let q = 0; q < 12; q++) { const nx = []; for (const p of src) { let [x, y, z] = p; for (;;) { const c = 2 * R() - 1, f = 6.28319 * R(), s = Math.sqrt(1 - c * c), l = -Math.log(1 - R()) / S; x += l * s * Math.cos(f); y += l * s * Math.sin(f); z += l * c; if (x * x + y * y + z * z > RC * RC) break; const u = R() * S; if (u < SF) { let j = Math.floor(NU + R()); while (j--) nx.push([x, y, z]); break; } if (u < SF + SA) break; } } if (q > 3) { a += nx.length / src.length; m++; } if (nx.length < 40) return nx.length / src.length; src = Array.from({ length: 12000 }, () => nx[Math.floor(R() * nx.length)]); } return a / m; }
    const word = () => (Math.abs(kk - 1) < 0.02 ? 'критический' : kk < 1 ? 'затухает' : 'разгоняется');
    function draw() { const RC = rad(); ball.setAttribute('r', RC * PX); rl.textContent = `${K.f(st.M, 0)} кг, радиус ${K.f(RC, 1)} см`; const q = (L) => L.map((p) => `M${(CX + p.p[0] * PX).toFixed(1)} ${(CY + p.p[1] * PX).toFixed(1)}h.1`).join('') || 'M-9 -9'; nn.setAttribute('d', q(P)); out.setAttribute('d', q(O)); fl.setAttribute('d', q(F)); cur.setAttribute('d', h.length > 1 ? h.map(([x, n], i) => `${i ? 'L' : 'M'}${(GX + GW * x / TM).toFixed(1)} ${Y(n).toFixed(1)}`).join('') : 'M-9 -9'); show({ k: K.f(kk, 2), n: String(P.length), f: String(fis), o: String(esc), w: word() }); }
    function step(dt) { const RC2 = rad() ** 2, S = SF + SC + st.ab + SS, pr = 1 - Math.exp(-S * V * dt), nx = []; t += dt; for (const n of P) { n.p = n.p.map((c, i) => c + n.v[i] * V * dt); if (n.p[0] ** 2 + n.p[1] ** 2 + n.p[2] ** 2 > RC2) { esc++; if (O.length < 400) O.push(n); continue; } if (Math.random() < pr) { const u = Math.random() * S; if (u < SF) { fis++; if (F.length < 160) F.push({ p: n.p, t }); let j = Math.floor(NU + Math.random()); while (j--) nx.push({ p: n.p.slice(), v: dir() }); continue; } if (u < SF + SC + st.ab) continue; n.v = dir(); } nx.push(n); } P = nx; O.forEach((n) => { n.p = n.p.map((c, i) => c + n.v[i] * V * dt); }); O = O.filter((n) => Math.abs(n.p[0]) < 12.6 && Math.abs(n.p[1]) < 13); F = F.filter((q) => t - q.t < 1.4); h.push([t, P.length]); }
    const halt = () => { if (stop) stop(); stop = null; }, seed = () => { P = Array.from({ length: 100 }, () => ({ p: dir().map((c) => c * 0.6), v: dir() })); O = []; F = []; t = 0; h = [[0, 100]]; fis = 0; esc = 0; };
    const reset = () => { halt(); kk = calc(); seed(); draw(); };
    K.slider(controls, { label: 'масса урана-235', min: 2, max: 100, step: 1, value: st.M, show: (x) => `${x} кг` }, (x) => { st.M = x; reset(); });
    K.slider(controls, { label: 'лишних захватов на 100 делений', min: 0, max: 60, step: 1, value: 0, show: (x) => String(x) }, (x) => { st.ab = SF * x / 100; reset(); });
    K.button(buttons, 'Впрыснуть нейтроны', () => { halt(); seed(); stop = K.animate(12000, (k) => { while (t < k * TM && P.length && P.length < CAP) step(0.2); if (!P.length) { F = []; O = []; } draw(); if (P.length >= CAP) halt(); }, () => { stop = null; }); }); K.button(buttons, 'Остановить', halt); reset();
  };
})(window);

// Заряженная частица между пластинами: парабола, потом прямая до экрана.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['charge-beam'] = function (el) {
    const W = 720, H = 400, S = 20, X0 = 130, Y0 = 190, L = 10, D = 15, G = 4; // S пикселей в сантиметре
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Луч между пластинами',
      note: 'Предскажи: во сколько раз изменится отклонение, если скорость увеличить вдвое? А если вместо электрона пустить протон с той же скоростью? Пластины длиной 10 см, экран в 15 см за ними.',
      w: W, h: H, aria: 'Частица влетает между заряженными пластинами, отклоняется и попадает на экран',
    });
    const st = { E: 5, v: 20, p: 0, k: 1 }, P = [['электрон', -1.602e-19, 9.109e-31], ['протон', 1.602e-19, 1.673e-27]];
    const s = (w, c, dash = '') => K.s('path', { fill: 'none', stroke: `var(${c})`, 'stroke-width': w, 'stroke-dasharray': dash, 'stroke-linecap': 'round' }, svg);
    const put = (t, x, y, a = 'middle') => { const l = K.label(svg, 'lbl-m', t); l.setAttribute('x', x); l.setAttribute('y', y); l.setAttribute('text-anchor', a); return l; };
    const X1 = X0 + L * S, XS = X1 + D * S, top = Y0 - G * S / 2, bot = Y0 + G * S / 2;
    const pl = [top - 7, bot + 7].map((y) => { const e = s(12, '--fig-c'); e.setAttribute('d', `M${X0} ${y}H${X1}`); return e; }), sg = [put('', (X0 + X1) / 2, top - 22), put('', (X0 + X1) / 2, bot + 34)];
    const fl = s(1.6, '--fig-soft'); s(1.4, '--fig-soft', '5 6').setAttribute('d', `M30 ${Y0}H${XS}`); s(6, '--fig-ink').setAttribute('d', `M${XS + 4} 30V350`); put('экран', XS + 4, 376);
    const back = s(1.6, '--fig-d', '5 6'), way = s(3.4, '--fig-a'), dim = s(2.4, '--fig-d'), dT = put('', XS - 12, 0, 'end'), ball = K.s('circle', { r: 9, fill: 'var(--fig-b)' }, svg);
    const show = K.readout(read, { t: 'время между пластинами', y: 'сдвиг на вылете', a: 'угол', e: 'сдвиг на экране' });
    const calc = () => { const [, q, m] = P[st.p], a = q * st.E * 1e3 / m, v = st.v * 1e6, t = L / 100 / v, y = a * t * t / 2 * 100, tg = a * t / v; const hit = Math.abs(y) > G / 2 ? L * Math.sqrt(G / 2 / Math.abs(y)) : 0; return { t, y, tg, hit, yS: y + tg * D }; };
    const path = (c, x) => (x <= L ? Math.max(0, x) ** 2 / L / L * c.y : c.y + c.tg * (x - L));
    function draw() {
      const c = calc(), end = c.hit || L + D, x = -5 + st.k * (end + 5), E = st.E; let d = `M${X0 - 5 * S} ${Y0}`;
      const N = 60; for (let i = 0; i <= N; i++) { const u = Math.min(x, end * i / N); if (u < 0) break; d += `L${(X0 + u * S).toFixed(1)} ${(Y0 + path(c, u) * S).toFixed(1)}`; if (u === x) break; } if (x < 0) d += `L${X0 + x * S} ${Y0}`; way.setAttribute('d', d);
      ball.setAttribute('cx', X0 + x * S); ball.setAttribute('cy', Y0 + (x > 0 ? path(c, x) : 0) * S); ball.setAttribute('fill', `var(${st.p ? '--fig-c' : '--fig-b'})`);
      pl[0].setAttribute('stroke', E > 0 ? 'var(--fig-c)' : E < 0 ? 'var(--fig-b)' : 'var(--fig-soft)'); pl[1].setAttribute('stroke', E > 0 ? 'var(--fig-b)' : E < 0 ? 'var(--fig-c)' : 'var(--fig-soft)'); sg[0].textContent = E > 0 ? '+ + + + +' : E < 0 ? '− − − − −' : ''; sg[1].textContent = E > 0 ? '− − − − −' : E < 0 ? '+ + + + +' : '';
      let f = ''; if (E) for (let i = 0; i < 6; i++) { const u = X0 + 20 + i * 32, a = E > 0 ? top + 8 : bot - 8, b = E > 0 ? bot - 8 : top + 8, z = Math.sign(b - a); f += `M${u} ${a}V${b}M${u - 5} ${b - 8 * z}L${u} ${b}L${u + 5} ${b - 8 * z}`; } fl.setAttribute('d', f);
      const fin = st.k >= 1 && !c.hit, ys = c.yS * S, off = Math.abs(ys) > 156; back.setAttribute('d', fin && Math.abs(c.y) > 0.05 ? `M${X1} ${Y0 + c.y * S}L${(X0 + X1) / 2} ${Y0}` : ''); dim.setAttribute('d', fin && Math.abs(ys) > 8 && !off ? `M${XS - 6} ${Y0}V${Y0 + ys}` : ''); dT.setAttribute('y', Y0 + ys / 2 + 5); dT.textContent = fin && Math.abs(ys) > 24 && !off ? `${K.f(Math.abs(c.yS), 1)} см` : '';
      const mm = (z) => (Math.abs(z) < 0.01 ? `${K.f(Math.abs(z) * 1e4, 1)} мкм` : `${K.f(Math.abs(z) * 10, 1)} мм`), deg = Math.atan(Math.abs(c.tg)) * 180 / Math.PI;
      show({ t: `${K.f(c.t * 1e9, 1)} нс`, y: c.hit ? 'попал в пластину' : mm(c.y), a: c.hit ? 'не вылетел' : `${K.f(deg, deg < 0.1 ? 3 : 1)}°`, e: c.hit ? 'не долетел' : off ? 'мимо экрана' : mm(c.yS) });
    }
    let stop = () => {}; const go = () => { stop(); stop = K.animate(1800, (k) => { st.k = k; draw(); }); };
    K.slider(controls, { label: 'поле, вниз со знаком плюс', min: -10, max: 10, step: 0.5, value: st.E, show: (x) => `${K.f(x, 1)} кВ/м` }, (x) => { stop(); st.E = x; st.k = 1; draw(); });
    K.slider(controls, { label: 'скорость влёта', min: 10, max: 50, step: 1, value: st.v, show: (x) => `${K.f(x, 0)} млн м/с` }, (x) => { stop(); st.v = x; st.k = 1; draw(); });
    K.button(buttons, 'Пустить', go); P.forEach(([n], i) => K.button(buttons, n[0].toUpperCase() + n.slice(1), () => { st.p = i; go(); }));
    draw();
  };
})(window);

// Протон (или частица той же массы с зарядом −e) в однородных полях: B перпендикулярно экрану, E вдоль вертикали. Движение считается точно, поворотом скорости.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['charge-in-fields'] = function (el) {
    const W = 720, H = 400, X0 = 40, Y0 = 20, PX = 320, WX = 2, WY = 1.1, QM = 1.6e-19 / 1.67e-27; // 320 точек на метр
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Заряд в двух полях',
      note: 'Частица с массой протона влетает слева. Магнитное поле перпендикулярно экрану, электрическое вертикально. Сначала оставь только магнитное и увеличь скорость: что станет с радиусом и с периодом? Потом подбери электрическое поле, чтобы частица летела прямо.',
      w: W, h: H, aria: 'Траектория заряженной частицы в скрещенных электрическом и магнитном полях',
    });
    const st = { B: 10, E: 0, v: 4, q: 1 };
    K.s('rect', { x: X0, y: Y0, width: WX * PX, height: WY * PX, fill: 'var(--fig-soft)', 'fill-opacity': 0.06, stroke: 'var(--fig-soft)', 'stroke-width': 1.6, rx: 6 }, svg);
    const marks = []; for (let j = 0; j < 5; j++) for (let i = 0; i < 9; i++) { const G = K.s('g', { transform: `translate(${X0 + 40 + i * 70} ${Y0 + 36 + j * 70})`, opacity: 0.6 }, svg); marks.push({ G, d: K.s('circle', { r: 3.4, fill: 'var(--fig-soft)' }, G), x: K.s('path', { d: 'M-5 -5L5 5M-5 5L5 -5', stroke: 'var(--fig-soft)', 'stroke-width': 1.8 }, G) }); }
    const paint = (c, w) => { const a = K.arrow(svg, '', w); a.el.querySelector('line').style.stroke = `var(--fig-${c})`; a.el.querySelector('polygon').style.fill = `var(--fig-${c})`; return a; };
    const eA = [0, 1, 2].map(() => paint('d', 2.4)), trail = K.s('path', { fill: 'none', stroke: 'var(--fig-a)', 'stroke-width': 3.2, 'stroke-linejoin': 'round' }, svg), fE = paint('d', 3.4), fB = paint('a', 3.4), P = K.s('circle', { r: 10 }, svg);
    const show = K.readout(read, { r: 'радиус', T: 'период', s: 'прямо летят при', v: 'скорость сейчас' });
    function path() { // B > 0: поле от нас. Дрейфовая система: скорость поворачивается вокруг скорости дрейфа
      const B = st.B / 1000, E = -st.E * 1000, w = st.q * QM * B, P = [[0, WY / 2, st.v * 1e5, 0]], dt = 2e-9; let x = 0, y = WY / 2, vx = st.v * 1e5, vy = 0;
      const dx = B ? -E / B : 0; // при E_y + v_x B = 0 сила нулевая
      for (let i = 0; i < 6000; i++) {
        if (B) { const a = w * dt, c = Math.cos(a), s = Math.sin(a), ux = vx - dx; vx = dx + ux * c - vy * s; vy = ux * s + vy * c; } else vy += st.q * QM * E * dt;
        x += vx * dt; y += vy * dt; if (i % 5 === 4) P.push([x, y, vx, vy]); if (x < -0.001 || x > WX || y < 0 || y > WY) { P.push([x, y, vx, vy]); break; }
      }
      return P;
    }
    const sx = (x) => X0 + x * PX, sy = (y) => Y0 + (WY - y) * PX; let pts = [], stop = () => {};
    function draw(k = 1) {
      const n = Math.max(1, Math.round((pts.length - 1) * k)), [x, y, vx, vy] = pts[Math.min(n, pts.length - 1)], B = st.B / 1000, f = 3.4 / 1000;
      trail.setAttribute('d', pts.slice(0, n + 1).map((p, i) => `${i ? 'L' : 'M'}${sx(p[0]).toFixed(1)} ${sy(p[1]).toFixed(1)}`).join('')); P.setAttribute('cx', sx(x)); P.setAttribute('cy', sy(y)); P.setAttribute('fill', st.q > 0 ? 'var(--fig-c)' : 'var(--fig-b)');
      const X = sx(x), Y = sy(y), Fx = -st.q * vy * B * f, Fy = st.q * vx * B * f, Ef = -st.q * st.E * 1000 * f; if (st.B) fB.set(X, Y, X + Fx, Y - Fy); else fB.hide(); if (st.E) fE.set(X, Y, X, Y - Ef); else fE.hide();
      const T = B ? 2 * Math.PI / (QM * Math.abs(B)) : 0, v0 = st.B && st.E ? st.E / st.B * 10 : 0;
      show({ r: !B ? 'прямая или парабола' : st.E ? 'не окружность' : `${K.f(st.v * 1e5 / (QM * Math.abs(B)) * 100, 0)} см`, T: B ? `${K.f(T * 1e6, 1)} мкс` : 'нет', s: !st.B && !st.E ? 'любой скорости' : v0 > 0 ? `${K.f(v0, 1)}·10⁵ м/с` : 'нет такой', v: `${K.f(Math.hypot(vx, vy) / 1e5, 1)}·10⁵ м/с` });
    }
    function setup() { stop(); pts = path(); marks.forEach((m) => { m.G.setAttribute('visibility', st.B ? 'visible' : 'hidden'); m.d.style.display = st.B < 0 ? '' : 'none'; m.x.style.display = st.B > 0 ? '' : 'none'; }); eA.forEach((a, i) => { const x = X0 + 145 + i * 175, l = st.E * 7; if (st.E) a.set(x, Y0 + WY * PX / 2 - l, x, Y0 + WY * PX / 2 + l); else a.hide(); a.el.setAttribute('opacity', 0.5); }); draw(); }
    const fly = () => { setup(); draw(0); stop = K.animate(Math.min(7000, 1200 + pts.length * 5), draw); };
    const sB = K.slider(controls, { label: 'поле B', min: -20, max: 20, step: 1, value: st.B, show: (x) => (x ? `${K.f(Math.abs(x), 0)} мТл ${x > 0 ? 'от нас' : 'к нам'}` : 'нет') }, (x) => { st.B = x; setup(); });
    const sE = K.slider(controls, { label: 'поле E', min: -10, max: 10, step: 0.5, value: st.E, show: (x) => (x ? `${K.f(Math.abs(x), 1)} кВ/м ${x > 0 ? 'вниз' : 'вверх'}` : 'нет') }, (x) => { st.E = x; setup(); });
    const sv = K.slider(controls, { label: 'скорость', min: 1, max: 10, step: 0.5, value: st.v, show: (x) => `${K.f(x, 1)}·10⁵ м/с` }, (x) => { st.v = x; setup(); });
    K.button(buttons, 'Запустить', fly); K.button(buttons, 'Сменить знак заряда', () => { st.q = -st.q; fly(); }); K.button(buttons, 'Фильтр скоростей', () => { Object.assign(st, { B: 10, E: 5, v: 5 }); sB.set(10); sE.set(5); sv.set(5); fly(); });
    setup();
  };
})(window);

// Обход эллиптического контура в поле двух длинных проводов: на каждом шаге складываем B·dl и показываем набранную сумму в долях μ₀·(1 А).
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['circulation-loop'] = function (el) {
    const W = 720, H = 400, CX = 250, CY = 200, PX = 26, BX = 600, BY = 200, BH = 150; // 26 точек на сантиметр
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Считаем токи прогулкой',
      note: 'Точка обходит контур против часовой стрелки. Столбик показывает набранную циркуляцию. Предскажи до запуска: сколько наберётся, если внутри один провод? Оба? Ни одного? Сдвинь контур так, чтобы провод оказался у самого края, и проверь.',
      w: W, h: H, aria: 'Контур вокруг проводов с током и столбик набранной циркуляции',
    });
    const st = { a: 6, b: -4, x: 0, r: 5.2 }, X1 = -3, X2 = 3, N = 720; // токи, А; провода на оси, см
    const put = (t, x, y, a = 'middle') => { const l = K.label(svg, 'lbl-m', t); l.setAttribute('x', x); l.setAttribute('y', y); l.setAttribute('text-anchor', a); return l; };
    const loop = K.s('path', { fill: 'var(--fig-a)', 'fill-opacity': 0.06, stroke: 'var(--fig-soft)', 'stroke-width': 2.4 }, svg), done = K.s('path', { fill: 'none', stroke: 'var(--fig-a)', 'stroke-width': 4 }, svg);
    const wire = [X1, X2].map((x) => { const G = K.s('g', { transform: `translate(${CX + x * PX} ${CY})` }, svg); K.s('circle', { r: 14, fill: 'var(--fig-bg, #111)', stroke: 'var(--fig-c)', 'stroke-width': 3 }, G); return { d: K.s('circle', { r: 5, fill: 'var(--fig-c)' }, G), x: K.s('path', { d: 'M-7 -7L7 7M-7 7L7 -7', stroke: 'var(--fig-c)', 'stroke-width': 3 }, G) }; });
    const paint = (c, w) => { const a = K.arrow(svg, '', w); a.el.querySelector('line').style.stroke = `var(--fig-${c})`; a.el.querySelector('polygon').style.fill = `var(--fig-${c})`; return a; };
    const vB = paint('b', 3.4), P = K.s('circle', { r: 8, fill: 'var(--fig-ink)' }, svg);
    K.s('path', { d: `M${BX - 50} ${BY}H${BX + 50}M${BX - 50} ${BY - BH}V${BY + BH}`, stroke: 'var(--fig-soft)', 'stroke-width': 2 }, svg); const bar = K.s('rect', { x: BX - 26, width: 52, rx: 4 }, svg), goal = K.s('path', { stroke: 'var(--fig-d)', 'stroke-width': 3, 'stroke-dasharray': '7 5' }, svg); put('набрано', BX, BY + BH + 24);
    [10, 5, -5, -10].forEach((v) => put(`${v > 0 ? '' : '−'}${Math.abs(v)}`, BX - 58, BY - v / 12 * BH + 6, 'end'));
    const show = K.readout(read, { g: 'набрано, в μ₀', i: 'ток сквозь контур', b: 'поле в точке' });
    const pos = (f) => [st.x + st.r * Math.cos(f), st.r * 0.8 * Math.sin(f)], field = (x, y) => { let u = 0, v = 0; [[X1, st.a], [X2, st.b]].forEach(([a, I]) => { const dx = x - a, q = Math.max(1e-6, dx * dx + y * y); u -= I * y / q; v += I * dx / q; }); return [u, v]; }; // в единицах μ₀/2π на см
    const inside = (a) => (a - st.x) ** 2 / st.r ** 2 < 1, sx = (x) => CX + x * PX, sy = (y) => CY - y * PX; let sums = [];
    function calc() { sums = [0]; let s = 0; const m = 8; for (let i = 0; i < N; i++) { for (let j = 0; j < m; j++) { const f = 2 * Math.PI * (i + (j + 0.5) / m) / N, d = 2 * Math.PI / N / m, [x, y] = pos(f), [u, v] = field(x, y); s += (u * -st.r * Math.sin(f) + v * st.r * 0.8 * Math.cos(f)) * d / (2 * Math.PI); } sums.push(s); } }
    function draw(k) {
      const n = Math.round(N * k), f = 2 * Math.PI * n / N, [x, y] = pos(f), [u, v] = field(x, y), B = Math.hypot(u, v), s = sums[n], h = Math.max(-1, Math.min(1, s / 12)) * BH, Ien = (inside(X1) ? st.a : 0) + (inside(X2) ? st.b : 0); let d = ''; for (let i = 0; i <= n; i += 4) { const [p, q] = pos(2 * Math.PI * i / N); d += `${i ? 'L' : 'M'}${sx(p).toFixed(1)} ${sy(q).toFixed(1)}`; } done.setAttribute('d', d);
      P.setAttribute('cx', sx(x)); P.setAttribute('cy', sy(y)); if (B > 0.02) { const L = Math.min(90, 26 + 26 * B); vB.set(sx(x), sy(y), sx(x) + u / B * L, sy(y) - v / B * L); } else vB.hide();
      bar.setAttribute('y', h > 0 ? BY - h : BY); bar.setAttribute('height', Math.abs(h)); bar.setAttribute('fill', h > 0 ? 'var(--fig-a)' : 'var(--fig-b)'); goal.setAttribute('d', `M${BX - 44} ${BY - Ien / 12 * BH}H${BX + 44}`); show({ g: `${K.f(s, 1)} А`, i: `${K.f(Ien, 0)} А`, b: `${K.f(B * 20, 0)} мкТл` });
    }
    function setup(k = 1) { calc(); let d = ''; for (let i = 0; i <= 90; i++) { const [p, q] = pos(2 * Math.PI * i / 90); d += `${i ? 'L' : 'M'}${sx(p).toFixed(1)} ${sy(q).toFixed(1)}`; } loop.setAttribute('d', d + 'Z'); [st.a, st.b].forEach((I, i) => { wire[i].d.setAttribute('visibility', I > 0 ? 'visible' : 'hidden'); wire[i].x.setAttribute('visibility', I < 0 ? 'visible' : 'hidden'); }); draw(k); }
    let stop = () => {}; const go = () => { stop(); setup(0); stop = K.animate(6000, draw); };
    const cur = (x) => (x ? `${K.f(Math.abs(x), 0)} А ${x > 0 ? 'к нам' : 'от нас'}` : 'выключен');
    const s1 = K.slider(controls, { label: 'левый ток', min: -6, max: 6, step: 1, value: st.a, show: cur }, (x) => { stop(); st.a = x; setup(); }), s2 = K.slider(controls, { label: 'правый ток', min: -6, max: 6, step: 1, value: st.b, show: cur }, (x) => { stop(); st.b = x; setup(); });
    const s3 = K.slider(controls, { label: 'контур: сдвиг', min: -4, max: 4, step: 0.5, value: st.x, show: (x) => `${K.f(x, 1)} см` }, (x) => { stop(); st.x = x; setup(); }), s4 = K.slider(controls, { label: 'контур: размер', min: 1.2, max: 5.2, step: 0.5, value: st.r, show: (x) => `${K.f(x, 1)} см` }, (x) => { stop(); st.r = x; setup(); });
    const set = (o) => () => { Object.assign(st, o); s1.set(st.a); s2.set(st.b); s3.set(st.x); s4.set(st.r); go(); };
    K.button(buttons, 'Обойти', go); K.button(buttons, 'Один внутри', set({ a: 6, b: -4, x: -3, r: 4.2 })); K.button(buttons, 'Оба снаружи', set({ a: 6, b: 6, x: 0, r: 2.2 }));
    setup();
  };
})(window);

// Камера Вильсона в магнитном поле: пробег, толщина следа и радиус дуги у разных частиц.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  /* m — масса в МэВ, z — заряд, rng — пробег в воздухе (см) от энергии, inv — обратная функция */
  const P = { a: { t: 'альфа-частица', m: 3727.4, z: 2, w: 6.5, rng: (T) => (T < 3.263 ? 0.56 * T : 0.31 * T ** 1.5), inv: (R) => (R < 1.827 ? R / 0.56 : (R / 0.31) ** (2 / 3)) }, p: { t: 'протон', m: 938.27, z: 1, w: 4, rng: (T) => (T < 1 ? 1.806 * T ** 1.15 : 100 * (T / 9.3) ** 1.8), inv: (R) => (R < 1.806 ? (R / 1.806) ** (1 / 1.15) : 9.3 * (R / 100) ** (1 / 1.8)) }, e: { t: 'электрон', m: 0.511, z: -1, w: 2, rng: (T) => (T < 1.35 ? 342 * T ** 1.3 : 440 * T - 88), inv: (R) => (R < 505.5 ? (R / 342) ** (1 / 1.3) : (R + 88) / 440) }, b: { t: 'позитрон', m: 0.511, z: 1, w: 2, rng: (T) => (T < 1.35 ? 342 * T ** 1.3 : 440 * T - 88), inv: (R) => (R < 505.5 ? (R / 342) ** (1 / 1.3) : (R + 88) / 440) } };
  g.DEMOS['cloud-chamber'] = function (el) {
    const W = 720, H = 400, X0 = 24, Y0 = 20, CW = 672, CH = 336, PX = 16.8;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Камера Вильсона',
      note: 'Частицы влетают слева, поле направлено к тебе. Сравни следы альфа-частицы и электрона с одной энергией, потом электрона и позитрона. Гамма-квант следа не оставляет, но иногда выбивает электрон (в настоящей камере гораздо реже, чем здесь). Ширина камеры 40 см, газ — воздух.',
      w: W, h: H, aria: 'Следы частиц в камере Вильсона с магнитным полем',
    });
    const st = { T: 2, B: 0.1 };
    K.s('rect', { x: X0, y: Y0, width: CW, height: CH, rx: 6, fill: 'var(--fig-soft)', 'fill-opacity': 0.08, stroke: 'var(--fig-ink)', 'stroke-width': 2 }, svg); const fg = K.s('g', { opacity: 0.5 }, svg); for (let i = 0; i < 8; i++) for (let j = 0; j < 4; j++) { K.s('circle', { cx: 66 + i * 84, cy: 62 + j * 84, r: 7, fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 1.3 }, fg); K.s('circle', { cx: 66 + i * 84, cy: 62 + j * 84, r: 2, fill: 'var(--fig-soft)' }, fg); }
    const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; };
    K.s('path', { d: `M${X0 + CW - 10 * PX} ${H - 22}h${10 * PX}m0 -6v12m${-10 * PX} -12v12`, fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 1.6 }, svg); put('10 см', X0 + CW - 10 * PX - 10, H - 17, 'end'); const cap = put('', X0, H - 17, 'start', 'lbl-d');
    const box = K.s('g', {}, svg), show = K.readout(read, { r: 'радиус в начале', l: 'пробег в воздухе', p: 'импульс pc', v: 'скорость' }); let tr = [], stop = null, last = 'e', full = '';
    const pc = (q, T) => Math.sqrt(T * T + 2 * T * q.m), info = (k) => { const q = P[k], p = pc(q, st.T), r = st.B ? p / (299.79 * Math.abs(q.z) * st.B) * 100 : 0, L = q.rng(st.T); cap.textContent = q.t; show({ r: st.B ? (r > 500 ? `${K.f(r / 100, 0)} м` : r < 1 ? `${K.f(r * 10, 1)} мм` : `${K.f(r, 1)} см`) : 'след прямой', l: L > 100 ? `${K.f(L / 100, 1)} м` : L < 1 ? `${K.f(L * 10, 1)} мм` : `${K.f(L, 1)} см`, p: `${K.f(p, 1)} МэВ`, v: `${K.f(p / (st.T + q.m), 3)} c` }); };
    function path(k, x, y, f, T) {
      const q = P[k], c = q.z < 0 ? 'var(--fig-b)' : k === 'b' ? 'var(--fig-d)' : 'var(--fig-c)'; let R = q.rng(T), d = '', n = 0; const ds = 0.12, out = [];
      while (R > 0 && n < 5000 && x > X0 && x < X0 + CW && y > Y0 && y < Y0 + CH) { const E = Math.max(q.inv(R), 1e-3), p = pc(q, E); f += 299.79 * q.z * st.B * ds / 100 / p + (q.m < 1 ? (Math.random() - 0.5) * 0.05 / Math.sqrt(E + 0.05) : 0); x += Math.cos(f) * ds * PX; y += Math.sin(f) * ds * PX; R -= ds; n++; const w = q.w * 0.55; d += `M${(x + (Math.random() - 0.5) * w).toFixed(1)} ${(y + (Math.random() - 0.5) * w).toFixed(1)}h.1`; if (n % 6 === 0) { out.push(d); d = ''; } } if (d) out.push(d); return { d: out, c, w: q.w };
    }
    function shoot(k) {
      if (stop) { stop(); stop = null; if (tr.length) tr[tr.length - 1].setAttribute('d', full); } last = k === 'g' ? last : k; const y = Y0 + CH * (0.35 + 0.3 * Math.random()); let t; if (k === 'g') { cap.textContent = 'гамма-квант'; if (Math.random() < 0.65) { t = path('e', X0 + CW * (0.15 + 0.6 * Math.random()), y, (Math.random() - 0.5) * 1.2, Math.max(0.01, st.T * (2 * st.T / 0.511) / (1 + 2 * st.T / 0.511) * (0.2 + 0.8 * Math.random()))); cap.textContent = 'гамма-квант выбил электрон'; } else cap.textContent = 'гамма-квант пролетел незаметно'; show({ r: 'не отклоняется', l: 'нет, слабеет по экспоненте', p: `${K.f(st.T, 1)} МэВ`, v: '1 c' }); } else { info(k); t = path(k, X0 + 2, y, 0, st.T); }
      tr.forEach((o) => o.setAttribute('opacity', 0.38)); while (tr.length > 5) tr.shift().remove(); if (!t) return; const e = K.s('path', { fill: 'none', stroke: t.c, 'stroke-width': t.w, 'stroke-linecap': 'round', d: 'M-9 -9' }, box); tr.push(e); full = t.d.join(''); stop = K.animate(900, (u) => e.setAttribute('d', t.d.slice(0, Math.max(1, Math.ceil(u * t.d.length))).join('')), () => { stop = null; });
    }
    K.slider(controls, { label: 'энергия', min: -1, max: 0.9, step: 0.02, value: Math.log10(2), show: (x) => `${K.f(10 ** x, 10 ** x < 1 ? 2 : 1)} МэВ` }, (x) => { st.T = 10 ** x; info(last); });
    K.slider(controls, { label: 'магнитное поле', min: 0, max: 1, step: 0.01, value: st.B, show: (x) => `${K.f(x, 2)} Тл` }, (x) => { st.B = x; fg.setAttribute('opacity', x ? 0.15 + 0.6 * Math.sqrt(x) : 0); info(last); });
    [['Альфа', 'a'], ['Протон', 'p'], ['Электрон', 'e'], ['Позитрон', 'b'], ['Гамма-квант', 'g']].forEach(([n, k]) => K.button(buttons, n, () => shoot(k))); K.button(buttons, 'Очистить', () => { if (stop) stop(); stop = null; tr.forEach((o) => o.remove()); tr = []; }); info('e');
  };
})(window);

// Цуги: волна, раздвоенная и сдвинутая сама относительно себя. Видность полос равна доле, где перекрылись части одного цуга.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['coherence-trains'] = function (el) {
    const W = 720, H = 440, X0 = 40, U = 27, NL = 24, G0 = 260, GH = 74; // U пикселей на длину волны
    const { svg, controls, read } = K.frame(el, {
      title: 'Опоздай больше чем на цуг',
      note: 'Сверху волна, под ней её копия с опозданием. Зелёным залито место, где встретились части одного цуга. Увеличивай разность хода и следи за графиком внизу.',
      w: W, h: H, aria: 'Две копии волны из цугов, сдвинутые друг относительно друга, и график освещённости',
    });
    const st = { D: 1, l: 6 };
    const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; };
    const ln = (c, w, da) => K.s('path', Object.assign({ fill: 'none', stroke: `var(--fig-${c})`, 'stroke-width': w }, da ? { 'stroke-dasharray': da } : {}), svg);
    const ov = K.s('path', { fill: 'var(--fig-a)', 'fill-opacity': 0.2 }, svg), w1 = ln('d', 2.4), w2 = ln('b', 2.4), cut = ln('c', 2, '6 5');
    ln('ink', 2).setAttribute('d', `M${X0} ${G0 + 2 * GH}H700M${X0} ${G0 + 2 * GH}V${G0 - 8}`); const md = ln('soft', 1.6, '7 6'); md.setAttribute('d', `M${X0} ${G0 + GH}H700`);
    const gr = ln('a', 3), pt = K.s('circle', { r: 8, fill: 'var(--fig-c)' }, svg); put('освещённость', X0 + 8, G0 - 18, 'start'); put('разность хода', 700, H - 6, 'end');
    const show = K.readout(read, { D: 'разность хода', v: 'видность полос', i: 'освещённость здесь' });
    const ph = (k) => 2 * Math.PI * ((Math.sin(k * 127.1 + 3.7) * 43758.5453) % 1), wave = (s) => Math.sin(2 * Math.PI * s + ph(Math.floor(s / st.l)));
    const V = (D) => Math.max(0, 1 - D / st.l), I = (D) => 1 + V(D) * Math.cos(2 * Math.PI * D);
    function draw() {
      const row = (y, sh) => { let d = ''; for (let i = 0; i <= NL * 30; i++) { const s = i / 30; d += `${i ? 'L' : 'M'}${(X0 + s * U).toFixed(1)} ${(y - 28 * wave(s - sh)).toFixed(1)}`; } return d; };
      w1.setAttribute('d', row(56, 0)); w2.setAttribute('d', row(146, st.D)); let o = '', c = '';
      for (let k = -Math.ceil(st.D / st.l) - 1; k * st.l < NL; k++) { const a = k * st.l, b = a + st.l, cl = (v) => Math.min(NL, Math.max(0, v)); if (a > 0 && a < NL) c += `M${X0 + a * U} 20V96`; if (a + st.D > 0 && a + st.D < NL) c += `M${X0 + (a + st.D) * U} 108V184`; const p = cl(a + st.D), q = cl(b); if (q > p) o += `M${X0 + p * U} 20H${X0 + q * U}V184H${X0 + p * U}Z`; }
      ov.setAttribute('d', o); cut.setAttribute('d', c); let d = ''; for (let i = 0; i <= 1200; i++) { const D = i / 50; d += `${i ? 'L' : 'M'}${(X0 + D * U).toFixed(1)} ${(G0 + 2 * GH - GH * I(D)).toFixed(1)}`; } gr.setAttribute('d', d);
      pt.setAttribute('cx', X0 + st.D * U); pt.setAttribute('cy', G0 + 2 * GH - GH * I(st.D)); show({ D: `${K.f(st.D, 2)} λ`, v: K.f(V(st.D), 2), i: `${K.f(2 * I(st.D), 2)} I₀` });
    }
    K.slider(controls, { label: 'разность хода', min: 0, max: 20, step: 0.05, value: st.D, show: (x) => `${K.f(x, 2)} λ` }, (x) => { st.D = x; draw(); });
    K.slider(controls, { label: 'длина цуга', min: 2, max: 20, step: 1, value: st.l, show: (x) => `${K.f(x, 0)} λ` }, (x) => { st.l = x; draw(); });
    draw();
  };
})(window);

// Эффект Комптона: удар фотона об электрон, треугольник импульсов и сдвиг длины волны от угла.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['compton-hit'] = function (el) {
    const W = 720, H = 420, OX = 210, OY = 210, L = 180, GX = 470, GY = 170, KP = 3.4; // KP пикселей рисунка на 1 пм
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Ударь электрон фотоном',
      note: 'Выбери угол, под которым улетит фотон, и ударь. Меняй длину волны: сдвиг останется тем же, а доля потерянной энергии изменится.',
      w: W, h: H, aria: 'Рассеяние фотона на электроне и треугольник импульсов',
    });
    const st = { l: 8, t: 70, q: 1 }, LC = 2.426, rad = Math.PI / 180;
    const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; };
    const ln = (c, w, da) => K.s('path', Object.assign({ fill: 'none', stroke: `var(--fig-${c})`, 'stroke-width': w, 'stroke-linejoin': 'round' }, da ? { 'stroke-dasharray': da } : {}), svg);
    ln('soft', 1.4, '6 6').setAttribute('d', `M20 ${OY}H410`); const arc = ln('soft', 1.6), p1 = ln('d', 3), p2 = ln('c', 3), eT = ln('b', 2, '4 5'), e = K.s('circle', { r: 9, fill: 'var(--fig-b)' }, svg); const tT = put('', 0, 0), tE = put('электрон', 0, 0, 'middle', 'lbl-b');
    ln('ink', 2).setAttribute('d', `M${GX} 30V${GY}H700`); [0, 90, 180].forEach((a) => put(`${a}°`, GX + a * 1.2, GY + 24)); put('сдвиг, пм', GX + 8, 38, 'start'); let d = ''; for (let a = 0; a <= 180; a += 3) d += `${a ? 'L' : 'M'}${GX + a * 1.2} ${(GY - 23 * LC * (1 - Math.cos(a * rad))).toFixed(1)}`; ln('a', 3).setAttribute('d', d); const dot = K.s('circle', { r: 7, fill: 'var(--fig-c)' }, svg);
    put('импульсы', GX, 232, 'start'); const A = [K.arrow(svg, 'q', 3), K.arrow(svg, 'q', 3), K.arrow(svg, 'q', 3)]; ['d', 'c', 'b'].forEach((c, i) => { A[i].el.setAttribute('stroke', `var(--fig-${c})`); A[i].el.setAttribute('fill', `var(--fig-${c})`); }); put('фотон до', 700, 366, 'end', 'lbl-d'); put('после', 700, 388, 'end', 'lbl-c'); put('электрон', 700, 410, 'end', 'lbl-b');
    const wave = (x, y, c, s, len, l) => { let p = ''; for (let i = 0; i <= 120; i++) { const u = i * len / 120, a = 13 * Math.sin(Math.PI * i / 120) ** 0.6 * Math.sin(2 * Math.PI * u / l); p += `${i ? 'L' : 'M'}${(x + u * c - a * s).toFixed(1)} ${(y + u * s + a * c).toFixed(1)}`; } return p; };
    const show = K.readout(read, { a: 'стало', d: 'сдвиг', e: 'электрон получил', p: 'фотон потерял' });
    function draw() {
      const t = st.t * rad, l2 = st.l + LC * (1 - Math.cos(t)), pr = st.l / l2, ex = 1 - pr * Math.cos(t), ey = pr * Math.sin(t), ea = Math.atan2(ey, ex), q = st.q, len = 110, a = Math.min(1, q / 0.45), b = Math.max(0, (q - 0.45) / 0.55);
      p1.setAttribute('d', wave(20 + (OX - 24 - len - 10) * a, OY, 1, 0, len, st.l * KP)); p1.setAttribute('opacity', q >= 1 ? 0.45 : b > 0 ? Math.max(0.0, 0.45 * b) : 1); const D = 18 + (L - 128) * b; p2.setAttribute('d', wave(OX + D * Math.cos(t), OY - D * Math.sin(t), Math.cos(t), -Math.sin(t), len, l2 * KP)); p2.setAttribute('visibility', b > 0 ? 'visible' : 'hidden');
      const R = 170 * b * Math.min(1, 0.35 + Math.hypot(ex, ey) / 2); e.setAttribute('cx', OX + R * Math.cos(ea)); e.setAttribute('cy', OY + R * Math.sin(ea)); eT.setAttribute('d', `M${OX} ${OY}L${OX + R * Math.cos(ea)} ${OY + R * Math.sin(ea)}`); tE.setAttribute('x', OX + R * Math.cos(ea)); tE.setAttribute('y', OY + R * Math.sin(ea) + 30);
      arc.setAttribute('d', `M${OX + 46} ${OY}A46 46 0 0 0 ${OX + 46 * Math.cos(t)} ${OY - 46 * Math.sin(t)}`); tT.textContent = `${st.t}°`; tT.setAttribute('x', OX + 66 * Math.cos(t / 2)); tT.setAttribute('y', OY + 5 - 66 * Math.sin(t / 2)); dot.setAttribute('cx', GX + st.t * 1.2); dot.setAttribute('cy', GY - 23 * LC * (1 - Math.cos(t)));
      const X = 580, Y = 340, P = 100; A[0].set(X, Y, X + P, Y); A[1].set(X, Y, X + P * pr * Math.cos(t), Y - P * pr * Math.sin(t)); A[2].set(X + P * pr * Math.cos(t), Y - P * pr * Math.sin(t), X + P, Y);
      const Ee = 1239.8 / st.l - 1239.8 / l2; show({ a: `${K.f(st.l, 0)} → ${K.f(l2, 2)} пм`, d: `${K.f(l2 - st.l, 2)} пм`, e: `${K.f(Ee, Ee < 10 ? 2 : 0)} кэВ`, p: `${K.f(100 * (1 - pr), 0)} % энергии` });
    }
    let stop = null; const halt = () => { if (stop) stop(); stop = null; st.q = 1; };
    K.slider(controls, { label: 'длина волны фотона', min: 3, max: 40, step: 1, value: st.l, show: (x) => `${K.f(x, 0)} пм` }, (x) => { halt(); st.l = x; draw(); }); K.slider(controls, { label: 'угол рассеяния', min: 10, max: 180, step: 5, value: st.t, show: (x) => `${x}°` }, (x) => { halt(); st.t = x; draw(); });
    K.button(buttons, 'Ударить', () => { halt(); stop = K.animate(3200, (k) => { st.q = k; draw(); }); }); draw();
  };
})(window);

// Груз в жидкости: от слабого затухания до вязкого сползания.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['damped-osc'] = function (el) {
    const W = 720, H = 400, OX = 110, Y0 = 210, U = 90, X0 = 250, TM = 12, XT = 440 / TM, w0 = Math.PI;       // без трения период 2 с
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Добавляем трение',
      note: 'Груз отвели и отпустили. Меняй вязкость жидкости. Найди режим, в котором груз возвращается быстрее всего и не перескакивает. Без трения период был бы 2 с, следи, как мало он меняется при слабом затухании.',
      w: W, h: H, aria: 'Груз на пружине в сосуде с жидкостью и график его отклонения от времени',
    });
    const st = { z: 0.08, t: 0 };
    const s = (d, w, c = '--fig-ink', dash = '') => K.s('path', { d, fill: 'none', stroke: `var(${c})`, 'stroke-width': w, 'stroke-dasharray': dash, 'stroke-linejoin': 'round' }, svg);
    const liq = K.s('rect', { x: 42, y: 112, width: 136, height: 236, fill: 'var(--fig-c)', 'fill-opacity': 0.1 }, svg);
    s('M40 84V350H180V84', 2.6); s('M60 22H160', 5); s(`M${X0} 340V60M${X0} ${Y0}H708`, 1.6); s(`M56 ${Y0}H${X0}`, 1.2, '--fig-soft', '4 6');
    const spr = s('', 2.2), bx = K.s('rect', { x: OX - 26, width: 52, height: 40, rx: 4, fill: 'var(--fig-soft)', stroke: 'var(--fig-ink)', 'stroke-width': 2.2 }, svg);
    const e1 = s('', 1.8, '--fig-d', '6 5'), fut = s('', 1.6, '--fig-soft'), gr = s('', 3.2, '--fig-a'), lev = s('', 1.4, '--fig-soft', '4 5'), dt = K.s('circle', { r: 7, fill: 'var(--fig-a)' }, svg);
    const put = (cls, t, x, y) => { const l = K.label(svg, cls, t); l.setAttribute('x', x); l.setAttribute('y', y); return l; };
    put('', 'x', X0 + 10, 72); put('lbl-m', 't', 694, Y0 + 26); const mode = put('lbl-a', '', 330, 40);
    const show = K.readout(read, { b: 'β/ω₀', T: 'период', Q: 'добротность', n: 'осталось через 4 с' });
    const f = (t) => { const z = st.z, q = w0 * t; if (Math.abs(z - 1) < 1e-6) return (1 + q) * Math.exp(-q); if (z < 1) { const w = Math.sqrt(1 - z * z); return Math.exp(-z * q) * (Math.cos(w * q) + (z / w) * Math.sin(w * q)); } const k = Math.sqrt(z * z - 1), a = z - k, b = z + k; return (b * Math.exp(-a * q) - a * Math.exp(-b * q)) / (b - a); };
    const P = (T) => { let d = ''; const n = Math.max(2, Math.ceil(T * 40)); for (let i = 0; i <= n; i++) { const t = T * i / n; d += `${i ? 'L' : 'M'}${(X0 + t * XT).toFixed(1)} ${(Y0 - U * f(t)).toFixed(1)}`; } return d; };
    function draw() {
      const y = Y0 - U * f(st.t), z = st.z, top = y - 20;
      let d = `M${OX} 22V34`; const n = 10, h = (top - 44) / (2 * n); for (let i = 0; i < 2 * n; i++) d += `L${OX + (i % 2 ? -13 : 13)} ${(34 + h * (i + .5)).toFixed(1)}`; spr.setAttribute('d', `${d}L${OX} ${top - 10}V${top}`);
      bx.setAttribute('y', top); liq.setAttribute('fill-opacity', Math.min(0.5, 0.06 + z * 0.22)); dt.setAttribute('cx', X0 + st.t * XT); dt.setAttribute('cy', y); lev.setAttribute('d', `M${OX + 26} ${y}H${X0 + st.t * XT}`);
      fut.setAttribute('d', P(TM)); gr.setAttribute('d', st.t ? P(st.t) : '');
      let e = ''; if (z < 1 && z > 0) { const c = 1 / Math.sqrt(1 - z * z); for (const k of [1, -1]) for (let i = 0; i <= 80; i++) { const t = TM * i / 80, v = c * Math.exp(-z * w0 * t); e += `${i ? 'L' : 'M'}${(X0 + t * XT).toFixed(1)} ${(Y0 - k * U * Math.min(v, 1.5)).toFixed(1)}`; } } e1.setAttribute('d', z < 0.7 ? e : '');
      mode.textContent = z === 0 ? 'трения нет' : z < 0.999 ? 'затухающие колебания' : z < 1.001 ? 'критический режим' : 'сползание без раскачки';
      show({ b: K.f(z, 2), T: z < 0.999 ? `${K.f(2 / Math.sqrt(1 - z * z), 2)} с` : 'колебаний нет', Q: z ? K.f(1 / (2 * z), 1) : 'бесконечна', n: z < 0.999 ? `${K.f(100 * Math.exp(-z * w0 * 4), 1)} % размаха` : `${K.f(100 * f(4), 1)} % отклонения` });
    }
    let stop = () => {};
    K.slider(controls, { label: 'трение β/ω₀', min: 0, max: 3, step: 0.02, value: st.z, show: (x) => K.f(x, 2) }, (x) => { stop(); st.z = x; st.t = 0; draw(); });
    K.button(buttons, 'Отпустить', () => { stop(); stop = K.animate(TM * 1000, (k) => { st.t = TM * k; draw(); }); });
    K.button(buttons, 'Критический режим', () => { stop(); st.z = 1; st.t = 0; const inp = controls.querySelector('input'); if (inp) { inp.value = 1; inp.dispatchEvent(new Event('input', { bubbles: true })); } draw(); });
    K.button(buttons, 'Сначала', () => { stop(); st.t = 0; draw(); });
    draw();
  };
})(window);

// Распад: поле ядер, каждое распадается случайно; рядом ступенчатый график и плавная экспонента.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['decay-grid'] = function (el) {
    const W = 720, H = 360, GX = 400, GY = 306, GW = 290, GH = 256, NT = 4;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Кто распадётся следующим',
      note: 'Выбери глазами одно ядро и загадай, доживёт ли оно до конца второго периода. Запусти несколько раз: судьба твоего ядра каждый раз решается заново, а кривая почти одна и та же. Потом поставь всего 16 ядер и посмотри, как сильно она скачет.',
      w: W, h: H, aria: 'Поле ядер, которые случайно распадаются, и график числа оставшихся',
    });
    const st = { n: 400, T: 3 };
    const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; };
    const ln = (c, w, da) => K.s('path', Object.assign({ fill: 'none', stroke: `var(--fig-${c})`, 'stroke-width': w, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, da ? { 'stroke-dasharray': da } : {}), svg);
    const alive = ln('a', 10), dead = ln('soft', 6), fl = ln('d', 14); dead.setAttribute('stroke-opacity', 0.55);
    ln('ink', 1.8).setAttribute('d', `M${GX} ${GY - GH - 14}V${GY}H${GX + GW + 14}`); put('целых ядер', GX + 8, GY - GH - 14, 'start', 'lbl-a'); const y0 = put('', GX - 8, GY - GH + 5, 'end'), y1 = put('', GX - 8, GY - GH / 2 + 5, 'end');
    for (let i = 1; i <= NT; i++) { put(i > 1 ? `${i}T` : 'T', GX + GW * i / NT, GY + 24); ln('soft', 1, '3 6').setAttribute('d', `M${GX + GW * i / NT} ${GY}V${GY - GH * 2 ** -i}H${GX}`); }
    const th = ln('d', 2.4, '7 6'), re = ln('a', 3.2); { let d = ''; for (let i = 0; i <= 100; i++) d += `${i ? 'L' : 'M'}${(GX + GW * i / 100).toFixed(1)} ${(GY - GH * 2 ** (-NT * i / 100)).toFixed(1)}`; th.setAttribute('d', d); } put('пунктир: по закону', GX + GW, GY - GH + 20, 'end', 'lbl-d');
    const show = K.readout(read, { t: 'прошло', n: 'осталось', e: 'по закону', d: 'отличие' });
    let L = [], t = 0, stop = null; const side = () => Math.round(Math.sqrt(st.n)), pos = (i) => { const s = side(), h = 320 / s; return [24 + (i % s + 0.5) * h, 20 + (Math.floor(i / s) + 0.5) * h]; };
    const seed = () => { L = Array.from({ length: st.n }, () => -Math.log2(1 - Math.random())); t = 0; };
    function draw() {
      const h = 320 / side(), q = Math.min(22, h * 0.72); alive.setAttribute('stroke-width', q); dead.setAttribute('stroke-width', q * 0.45); fl.setAttribute('stroke-width', q * 1.35); let a = '', d = '', f = '', n = 0;
      L.forEach((v, i) => { const [x, y] = pos(i), p = `M${x.toFixed(1)} ${y.toFixed(1)}h.1`; if (v > t) { a += p; n++; } else { d += p; if (t - v < 0.05 && t < NT) f += p; } }); const z = 'M-30 -30'; alive.setAttribute('d', a || z); dead.setAttribute('d', d || z); fl.setAttribute('d', f || z);
      const s = L.filter((v) => v <= t).sort((p, r) => p - r); let c = `M${GX} ${GY - GH}`; s.forEach((v, i) => { const x = GX + GW * v / NT; c += `H${x.toFixed(1)}V${(GY - GH * (st.n - i - 1) / st.n).toFixed(1)}`; }); c += `H${(GX + GW * t / NT).toFixed(1)}`; re.setAttribute('d', c); y0.textContent = st.n; y1.textContent = st.n / 2;
      const e = st.n * 2 ** -t; show({ t: `${K.f(t, 1)} T, это ${K.f(t * st.T, 1)} с`, n: String(n), e: K.f(e, e < 10 ? 1 : 0), d: `${K.f(Math.abs(n - e) / Math.max(e, 0.01) * 100, 0)} %` });
    }
    const halt = () => { if (stop) stop(); stop = null; };
    K.slider(controls, { label: 'сколько ядер', min: 4, max: 30, step: 2, value: 20, show: (x) => String(x * x) }, (x) => { st.n = x * x; halt(); seed(); draw(); });
    K.slider(controls, { label: 'период полураспада', min: 1, max: 6, step: 0.5, value: st.T, show: (x) => `${K.f(x, 1)} с` }, (x) => { st.T = x; halt(); seed(); draw(); });
    K.button(buttons, 'Пустить время', () => { halt(); seed(); stop = K.animate(NT * st.T * 1000, (k) => { t = NT * k; draw(); }, () => { stop = null; }); }); K.button(buttons, 'Остановить', halt); seed(); draw();
  };
})(window);

// Диэлектрик между заряженными пластинами: молекулы, связанные заряды, линии поля и график потенциала.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['dielectric-slab'] = function (el) {
    const W = 720, H = 440, X0 = 70, X1 = 650, D = 580, T = 24, B = 224, GY = 414, GH = 140; // зазор 5,8 см: 100 точек = 1 см
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Вставляем диэлектрик',
      note: 'Поворот молекул сильно преувеличен. Заряд пластин не меняется, между ними 5,8 см. Предскажи: что станет с напряжением, если увеличить ε? А если сделать пластину тоньше? Зависит ли поле в пустых промежутках от того, что стоит рядом?',
      w: W, h: H, aria: 'Диэлектрик между двумя заряженными пластинами, линии поля, связанные заряды и график потенциала',
    });
    const st = { s: 200, e: 4, w: 300, x: 210 }, E0 = () => st.s * 1e-9 / 8.854e-12; // σ в нКл/м²
    const put = (t, x, y, a = 'middle') => { const l = K.label(svg, 'lbl-m', t); l.setAttribute('x', x); l.setAttribute('y', y); l.setAttribute('text-anchor', a); return l; };
    K.s('path', { d: `M${X0 - 5} ${T}V${B}`, stroke: 'var(--fig-c)', 'stroke-width': 10 }, svg); K.s('path', { d: `M${X1 + 5} ${T}V${B}`, stroke: 'var(--fig-b)', 'stroke-width': 10 }, svg);
    const slab = K.s('rect', { y: T, height: B - T, fill: 'var(--fig-b)', 'fill-opacity': 0.1, stroke: 'var(--fig-b)', 'stroke-width': 2, style: 'cursor:grab;touch-action:none' }, svg), mol = K.s('g', { style: 'pointer-events:none' }, svg), fl = K.s('path', { fill: 'none', stroke: 'var(--fig-a)', 'stroke-width': 2.2, style: 'pointer-events:none' }, svg), hd = K.s('path', { fill: 'var(--fig-a)', style: 'pointer-events:none' }, svg), bn = K.s('g', { style: 'pointer-events:none' }, svg);
    K.s('path', { d: `M${X0} ${GY - GH - 16}V${GY}H${X1 + 10}`, fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 2 }, svg); const gh = K.s('path', { fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 2, 'stroke-dasharray': '6 7' }, svg), gr = K.s('path', { fill: 'none', stroke: 'var(--fig-b)', 'stroke-width': 3.6, 'stroke-linejoin': 'round' }, svg); put('φ', X0 - 14, GY - GH - 4, 'end'); put('x', X1 + 8, GY + 22, 'end');
    const show = K.readout(read, { a: 'поле в пустоте', b: 'поле в диэлектрике', s: 'связанный заряд', u: 'напряжение' });
    const N = 12;
    function draw() {
      const e0 = E0(), ei = e0 / st.e, x = st.x, w = st.w, sb = st.s * (st.e - 1) / st.e, U0 = e0 * D / 1e4, U = e0 * (D - w) / 1e4 + ei * w / 1e4;
      slab.setAttribute('x', x); slab.setAttribute('width', w); let d = '', h = '', m = '', q = ''; const hh = (a, y) => { h += `M${a + 7} ${y}l-13 5v-10z`; }, thru = Math.max(1, Math.round(N / st.e));
      for (let i = 0; i < N; i++) { const y = T + 10 + i * (B - T - 20) / (N - 1), go = Math.floor((i + 0.5) * thru / N) !== Math.floor((i - 0.5) * thru / N) || (thru === N); if (go) { d += `M${X0} ${y}H${X1}`; hh(x + w / 2, y); } else { d += `M${X0} ${y}H${x}M${x + w} ${y}H${X1}`; q += `<circle cx="${x + 7}" cy="${y}" r="6" fill="var(--fig-b)"/><path d="M${x + 4} ${y}h6" stroke="#101010" stroke-width="2"/><circle cx="${x + w - 7}" cy="${y}" r="6" fill="var(--fig-c)"/><path d="M${x + w - 10} ${y}h6M${x + w - 7} ${y - 3}v6" stroke="#101010" stroke-width="2"/>`; } if (x - X0 > 34) hh((X0 + x) / 2, y); if (X1 - x - w > 34) hh((X1 + x + w) / 2, y); }
      const ord = Math.min(1, (st.e - 1) / 5) * Math.min(1, 0.35 + st.s / 500); for (let i = 0; i * 44 + 44 < w - 16; i++) for (let j = 0; j < 4; j++) { const a0 = Math.sin(i * 7.3 + j * 12.1) * 3.1, a = a0 * (1 - ord) * 57.3, L = 5 + 4 * ord; m += `<g transform="translate(${x + 38 + i * 44} ${T + 28 + j * 48}) rotate(${a.toFixed(0)})" opacity=".55"><path d="M${-L} 0H${L}" stroke="var(--fig-ink)" stroke-width="3"/><circle cx="${-L}" r="5" fill="var(--fig-b)"/><circle cx="${L}" r="5" fill="var(--fig-c)"/></g>`; }
      fl.setAttribute('d', d); hd.setAttribute('d', h); mol.innerHTML = m; bn.innerHTML = q;
      const Y = (u) => GY - u / 1500 * GH, F = (z) => U - e0 * Math.min(z, x - X0) / 1e4 - ei * Math.max(0, Math.min(z, x - X0 + w) - (x - X0)) / 1e4 - e0 * Math.max(0, z - (x - X0 + w)) / 1e4; gr.setAttribute('d', [0, x - X0, x - X0 + w, D].map((z, i) => `${i ? 'L' : 'M'}${X0 + z} ${Y(F(z)).toFixed(1)}`).join('')); gh.setAttribute('d', `M${X0} ${Y(U0)}L${X1} ${Y(0)}`);
      show({ a: `${K.f(e0 / 1000, 1)} кВ/м`, b: `${K.f(ei / 1000, 1)} кВ/м`, s: `${K.f(sb, 0)} нКл/м²`, u: `${K.f(U, 0)} В (без пластины ${K.f(U0, 0)} В)` });
    }
    let on = null; slab.addEventListener('pointerdown', (e) => { const b = svg.getBoundingClientRect(); on = (e.clientX - b.left) * W / b.width - st.x; slab.setPointerCapture(e.pointerId); e.preventDefault(); });
    slab.addEventListener('pointermove', (e) => { if (on === null) return; const b = svg.getBoundingClientRect(); st.x = Math.max(X0, Math.min(X1 - st.w, (e.clientX - b.left) * W / b.width - on)); draw(); }); ['pointerup', 'pointercancel'].forEach((n) => slab.addEventListener(n, () => { on = null; }));
    K.slider(controls, { label: 'заряд пластин', min: 50, max: 220, step: 10, value: st.s, show: (x) => `${K.f(x, 0)} нКл/м²` }, (x) => { st.s = x; draw(); });
    const sE = K.slider(controls, { label: 'проницаемость ε', min: 1, max: 12, step: 0.5, value: st.e, show: (x) => K.f(x, 1) }, (x) => { st.e = x; draw(); });
    const sW = K.slider(controls, { label: 'толщина', min: 60, max: 580, step: 20, value: st.w, show: (x) => `${K.f(x / 100, 1)} см` }, (x) => { st.x = Math.max(X0, Math.min(X1 - x, st.x + (st.w - x) / 2)); st.w = x; draw(); });
    const set = (e, w) => () => { st.e = e; st.w = w; st.x = X0 + (D - w) / 2; sE.set(e); sW.set(w); draw(); };
    K.button(buttons, 'Парафин, ε = 2', set(2, 300)); K.button(buttons, 'Стекло, ε = 7', set(7, 300)); K.button(buttons, 'Заполнить всё', () => set(st.e, 580)());
    draw();
  };
})(window);

// Два газа в одном сосуде: перегородку убрали, молекулы блуждают.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['diffusion-box'] = function (el) {
    const W = 720, H = 420, BX = 30, BY = 24, BW = 660, BH = 170, GY = 390, GH = 150, N = 320, NB = 22;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Перегородку убрали',
      note: 'Слева был один газ, справа другой. Каждая молекула делает случайные шаги и ничего не знает о соседях. Засеки, когда разность между половинами упадёт вдвое. Потом удвой пробег и предскажи новое время.',
      w: W, h: H, aria: 'Сверху сосуд с двумя сортами молекул, снизу график концентрации первого сорта',
    });
    const st = { l: 1, t: 0 }, s = (d, w, c = '--fig-ink', dash = '') => K.s('path', { d, fill: 'none', stroke: `var(${c})`, 'stroke-width': w, 'stroke-dasharray': dash }, svg);
    s(`M${BX} ${BY}H${BX + BW}V${BY + BH}H${BX}Z`, 2.4); s(`M${BX} ${GY - GH - 6}V${GY}H${BX + BW}`, 2); s(`M${BX + BW / 2} ${BY}V${GY}`, 1.4, '--fig-soft', '4 6');
    const dots = Array.from({ length: N }, (_, i) => K.s('circle', { r: 4, fill: `var(${i < N / 2 ? '--fig-a' : '--fig-c'})` }, svg));
    const bars = Array.from({ length: NB }, (_, i) => K.s('rect', { x: BX + 1 + i * BW / NB, y: GY, width: BW / NB - 2, height: 0, fill: 'var(--fig-a)', 'fill-opacity': 0.4 }, svg)), th = s('', 3, '--fig-d');
    const lb = K.label(svg, 'lbl-a', 'концентрация левого газа'); lb.setAttribute('x', BX + BW / 2 + 14); lb.setAttribute('y', GY - GH + 2);
    const show = K.readout(read, { t: 'время', left: 'левого газа слева', d: 'разность половин', D: 'D, доля L² в секунду' });
    let seed = 3; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }, gs = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(6.283185 * rnd());
    let P = []; const D = () => 0.0032 * st.l; // доля длины сосуда в квадрате за секунду
    function reset() { st.t = 0; seed = 3; P = Array.from({ length: N }, (_, i) => ({ x: (i < N / 2 ? 0 : 0.5) + rnd() * 0.5, y: rnd() })); draw(); }
    const refl = (x) => { let q = ((x % 2) + 2) % 2; return q > 1 ? 2 - q : q; };
    function step(dt) { const q = Math.sqrt(2 * D() * dt); for (const p of P) { p.x = refl(p.x + gs() * q); p.y = refl(p.y + gs() * q * 3); } st.t += dt; }
    const c = (x) => { let a = 0.5; for (let m = 0; m < 24; m++) { const k = (2 * m + 1) * Math.PI; a += (m % 2 ? -1 : 1) * 2 / k * Math.cos(k * x) * Math.exp(-k * k * D() * st.t); } return Math.max(0, Math.min(1, a)); };
    function draw() {
      const cnt = new Array(NB).fill(0); P.forEach((p, i) => { dots[i].setAttribute('cx', (BX + 6 + p.x * (BW - 12)).toFixed(1)); dots[i].setAttribute('cy', (BY + 6 + p.y * (BH - 12)).toFixed(1)); if (i < N / 2) cnt[Math.min(NB - 1, Math.floor(p.x * NB))]++; });
      cnt.forEach((n, i) => { const h = Math.min(GH, n / (N / NB) * GH * 0.8); bars[i].setAttribute('y', GY - h); bars[i].setAttribute('height', h); });
      let d = ''; for (let i = 0; i <= 110; i++) d += `${i ? 'L' : 'M'}${(BX + i / 110 * BW).toFixed(1)} ${(GY - c(i / 110) * GH * 0.8).toFixed(1)}`; th.setAttribute('d', d);
      const L = P.slice(0, N / 2).filter((p) => p.x < 0.5).length / (N / 2); show({ t: `${K.f(st.t, 1)} с`, left: `${K.f(L * 100, 0)} %`, d: `${K.f((2 * L - 1) * 100, 0)} %`, D: `${K.f(D() * 1000, 1)}·10⁻³` });
    }
    let stop = () => {};
    K.slider(controls, { label: 'пробег λ', min: 1, max: 4, step: 0.5, value: st.l, show: (x) => `×${K.f(x, 1)}` }, (x) => { stop(); st.l = x; reset(); });
    K.button(buttons, 'Убрать перегородку', () => { stop(); reset(); stop = K.animate(30000, (k) => { while (st.t + 0.0399 < k * 30) step(0.04); draw(); }); });
    K.button(buttons, 'Остановить', () => { stop(); });
    reset();
  };
})(window);

// Полярные молекулы: поле поворачивает, тепловое движение сбивает. Кривая Ланжевена.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['dipole-order'] = function (el) {
    const W = 720, H = 400, NX = 9, NY = 9, GX = 430, GY = 320, GW = 260, GH = 250, p = 6.2e-30, kB = 1.38e-23;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Поле против теплового движения',
      note: 'Стрелки — молекулы с дипольным моментом воды, поле направлено вправо. Поля в сотни мегавольт на метр встречаются, например, рядом с ионами, зато эффект виден глазом. Предскажи: что сильнее изменит порядок, вдвое большее поле или вдвое меньшая температура?',
      w: W, h: H, aria: 'Поле стрелок-диполей и график среднего косинуса от отношения энергии диполя к тепловой',
    });
    const st = { E: 1000, T: 300 }; let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const box = K.s('rect', { x: 30, y: 30, width: 340, height: 340, fill: 'var(--fig-b)', 'fill-opacity': 0.05, stroke: 'var(--fig-soft)', 'stroke-width': 1.5 }, svg); box.setAttribute('aria-hidden', 'true');
    const ds = Array.from({ length: NX * NY }, (_, i) => { const o = K.s('g', {}, svg); K.s('path', { d: 'M-13 0H7', stroke: 'var(--fig-d)', 'stroke-width': 3.4, 'stroke-linecap': 'round' }, o); K.s('path', { d: 'M15 0L4 6V-6Z', fill: 'var(--fig-d)' }, o); return { o, x: 48 + (i % NX) * 38, y: 48 + Math.floor(i / NX) * 38, u: rnd(), f: rnd() * 2 * Math.PI, a: 0 }; });
    const put = (t, x, y, a = 'middle') => { const l = K.label(svg, 'lbl-m', t); l.setAttribute('x', x); l.setAttribute('y', y); l.setAttribute('text-anchor', a); return l; };
    K.s('path', { d: `M${GX} ${GY - GH - 12}V${GY}H${GX + GW + 10}`, fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 2 }, svg); put('порядок', GX + 8, GY - GH - 14, 'start'); put('pE/kT', GX + GW, GY + 26, 'end'); put('1', GX - 10, GY - GH + 6, 'end'); K.s('path', { d: `M${GX} ${GY - GH}H${GX + GW}`, stroke: 'var(--fig-soft)', 'stroke-width': 1.5, 'stroke-dasharray': '5 6' }, svg);
    const Lf = (x) => (x < 1e-3 ? x / 3 : 1 / Math.tanh(x) - 1 / x), XM = 8, X = (x) => GX + x * GW / XM, Y = (v) => GY - v * GH;
    let d = ''; for (let x = 0; x <= XM; x += 0.1) d += `${d ? 'L' : 'M'}${X(x).toFixed(1)} ${Y(Lf(x)).toFixed(1)}`; K.s('path', { d: `M${X(0)} ${Y(0)}L${X(3)} ${Y(1)}`, stroke: 'var(--fig-c)', 'stroke-width': 2, 'stroke-dasharray': '7 6' }, svg); K.s('path', { d, fill: 'none', stroke: 'var(--fig-a)', 'stroke-width': 3.4 }, svg); put('x/3', X(2.2), Y(0.93), 'end');
    const dt = K.s('circle', { r: 8, fill: 'var(--fig-ink)' }, svg), show = K.readout(read, { x: 'pE/kT', c: 'средний косинус по теории', m: 'у этих молекул сейчас' });
    const xx = () => p * st.E * 1e6 / kB / st.T;
    // косинус угла по распределению Больцмана: обратная функция от случайного числа u
    const cosOf = (u, x) => (x < 1e-4 ? 2 * u - 1 : Math.max(-1, Math.min(1, Math.log(Math.exp(-x) + u * (Math.exp(x) - Math.exp(-x))) / x)));
    function draw() {
      const x = xx(); let s = 0; ds.forEach((m) => { const c = cosOf(m.u, x), sn = Math.sqrt(1 - c * c); s += c; const py = sn * Math.sin(m.f), l = Math.max(0.35, Math.hypot(c, py)); m.a = Math.atan2(py, c); m.o.setAttribute('transform', `translate(${m.x} ${m.y}) rotate(${(m.a * 57.2958).toFixed(1)}) scale(${l.toFixed(2)} 1)`); });
      dt.setAttribute('cx', X(Math.min(XM, x))); dt.setAttribute('cy', Y(Lf(x))); show({ x: K.f(x, 2), c: K.f(Lf(x), 2), m: K.f(s / ds.length, 2) });
    }
    let stop = () => {};
    function shake() { stop(); const a = ds.map((m) => [m.u, m.f]), b = ds.map(() => Array.from({ length: 5 }, () => [rnd(), rnd() * 2 * Math.PI])); stop = K.animate(3000, (k) => { const z = Math.min(4.999, k * 5), i = Math.floor(z), q = z - i, w = q * q * (3 - 2 * q); ds.forEach((m, n) => { const f = i ? b[n][i - 1] : a[n], t = b[n][i]; m.u = f[0] + (t[0] - f[0]) * w; m.f = f[1] + (t[1] - f[1]) * w; }); draw(); }); }
    const sE = K.slider(controls, { label: 'поле', min: 0, max: 3000, step: 50, value: st.E, show: (x) => `${K.f(x, 0)} МВ/м` }, (x) => { st.E = x; draw(); });
    const sT = K.slider(controls, { label: 'температура', min: 150, max: 600, step: 10, value: st.T, show: (x) => `${K.f(x, 0)} К` }, (x) => { st.T = x; draw(); });
    K.button(buttons, 'Встряхнуть', shake); K.button(buttons, 'Поле вдвое больше', () => { st.E = Math.min(3000, st.E * 2); sE.set(st.E); draw(); }); K.button(buttons, 'Температура вдвое меньше', () => { st.T = Math.max(150, st.T / 2); sT.set(st.T); draw(); }); K.button(buttons, 'Сначала', () => { st.E = 1000; st.T = 300; sE.set(1000); sT.set(300); draw(); });
    draw();
  };
})(window);

// Колеблющийся диполь: диаграмма направленности, наблюдатель на своём угле и расстоянии, сигнал, который он принимает.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['dipole-pattern'] = function (el) {
    const W = 720, H = 440, CX = 216, CY = 214, U = 88, GX = 460, GW = 236, GY = 214, P2 = 2 * Math.PI;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Обойди антенну',
      note: 'Найди угол, при котором интенсивность вдвое меньше наибольшей. Потом встань на ось и попробуй поймать хоть что-нибудь. Во сколько раз изменится сигнал, если отойти вдвое дальше? А если удвоить частоту при том же размахе зарядов?',
      w: W, h: H, aria: 'Диполь, диаграмма направленности, наблюдатель и принятый сигнал',
    });
    const st = { a: 60, r: 1.5, f: 1, t: 0 }, put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; };
    const wire = (d, c = 'ink', w = 3, o = 1) => K.s('path', { d, fill: 'none', stroke: `var(--fig-${c})`, 'stroke-width': w, 'stroke-opacity': o }, svg);
    wire(`M${CX} 24V404`, 'soft', 1.6).setAttribute('stroke-dasharray', '6 6'); const rings = [0, 1, 2, 3, 4, 5].map(() => [0, 1, 2, 3].map((j) => wire('', 'b', 2.4, [0.9, 0.55, 0.28, 0.1][j])));
    let lob = ''; for (let i = 0; i <= 160; i++) { const t = P2 * i / 160, s = Math.sin(t) ** 2; lob += `${i ? 'L' : 'M'}${(CX + U * s * Math.sin(t)).toFixed(1)} ${(CY - U * s * Math.cos(t)).toFixed(1)}`; } K.s('path', { d: lob + 'Z', fill: 'var(--fig-a)', 'fill-opacity': 0.22, stroke: 'var(--fig-a)', 'stroke-width': 3 }, svg);
    const ray = wire('', 'd', 2.4), dip = wire('', 'c', 7), ob = K.s('circle', { r: 9, fill: 'var(--fig-d)' }, svg); put('ось диполя', CX + 12, 34, 'start'); put('диаграмма', 20, 430, 'start', 'lbl-a'); put('волна', 176, 430, 'start', 'lbl-b'); put('наблюдатель', 266, 430, 'start', 'lbl-d');
    wire(`M${GX} ${GY - 128}V${GY + 128}M${GX} ${GY}H${GX + GW}`, 'soft', 2); put('что он принимает', GX + GW / 2, GY - 142, 'middle', 'lbl-d'); put('время', GX + GW - 4, GY + 150, 'end'); const sig = wire('', 'd', 3.2), show = K.readout(read, { e: 'амплитуда поля, усл. ед.', i: 'интенсивность, усл. ед.', m: 'доля от наибольшей на этом расстоянии' });
    const arc = (R, a, b) => [1, -1].map((s) => { const p = (t) => `${(CX + s * R * Math.sin(t)).toFixed(1)} ${(CY - R * Math.cos(t)).toFixed(1)}`; return `M${p(a)}A${R.toFixed(1)} ${R.toFixed(1)} 0 0 ${s > 0 ? 1 : 0} ${p(b)}`; }).join('');
    function draw() {
      const th = st.a * Math.PI / 180, R = st.r * U, x = CX + R * Math.sin(th), y = CY - R * Math.cos(th), E = st.f ** 2 * Math.sin(th) / st.r, lam = 84 / st.f; ray.setAttribute('d', `M${CX} ${CY}L${x} ${y}`); ob.setAttribute('cx', x); ob.setAttribute('cy', y); const h = 20 + 12 * Math.cos(P2 * st.t); dip.setAttribute('d', `M${CX} ${CY - h}V${CY + h}`);
      const Z = [[1.05, 1.5708], [0.7, 1.05], [0.42, 0.7], [0.2, 0.42]]; rings.forEach((v, n) => { const q = (n + (st.t % 1)) * lam; v.forEach((o, j) => { if (q < 14 || q > 186) { o.setAttribute('d', ''); return; } const [a, b] = Z[j]; o.setAttribute('d', arc(q, a, b) + arc(q, Math.PI - b, Math.PI - a)); }); });
      const A = Math.min(118, 40 * E); let d = ''; for (let i = 0; i <= 200; i++) { const t = i / 200 * 3; d += `${i ? 'L' : 'M'}${(GX + GW * i / 200).toFixed(1)} ${(GY - A * Math.cos(P2 * (st.f * t + st.t - R / lam))).toFixed(1)}`; } sig.setAttribute('d', d);
      const zero = st.a === 0 || st.a === 180; show({ e: zero ? '0' : K.f(E, 2), i: zero ? '0' : K.f(E * E, 2), m: `${K.f(Math.sin(th) ** 2 * 100, 0)} %` });
    }
    let stop = () => {}; const S = (o, k) => K.slider(controls, o, (x) => { stop(); st[k] = x; draw(); });
    S({ label: 'угол от оси', min: 0, max: 180, step: 5, value: st.a, show: (x) => `${K.f(x, 0)}°` }, 'a'); S({ label: 'расстояние', min: 1, max: 2, step: 0.1, value: st.r, show: (x) => K.f(x, 1) }, 'r'); S({ label: 'частота', min: 0.5, max: 1.7, step: 0.1, value: st.f, show: (x) => K.f(x, 1) }, 'f');
    K.button(buttons, 'Пустить волны', () => { stop(); stop = K.animate(9000, (k) => { st.t = 6 * st.f * k; draw(); }); }); draw();
  };
})(window);

// Эффект Доплера для света: гребни вокруг движущегося источника и сдвиг линий водорода.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['doppler-light'] = function (el) {
    const W = 720, H = 420, LN = [656, 486, 434], X = (l) => 30 + (l - 380) * 660 / 400; // линии водорода, нм
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Разгони звезду',
      note: 'Наблюдатель справа. Звезда летит к нему, от него или под углом. Верхний спектр снят в лаборатории, нижний — свет звезды. Поставь угол 90° и посмотри, исчезнет ли сдвиг.',
      w: W, h: H, aria: 'Гребни волн вокруг летящей звезды и два спектра с линиями водорода',
    });
    const st = { b: 0.1, a: 180 };
    const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; };
    const rings = Array.from({ length: 7 }, () => K.s('circle', { fill: 'none', stroke: 'var(--fig-a)', 'stroke-width': 2.2 }, svg)), star = K.s('circle', { cx: 330, cy: 110, r: 9, fill: 'var(--fig-d)' }, svg), vel = K.arrow(svg, 'vec-u', 4); K.s('circle', { cx: 690, cy: 110, r: 8, fill: 'var(--fig-ink)' }, svg); put('ты', 690, 144);
    [[236, 'лаборатория'], [330, 'звезда']].forEach(([y, t]) => { for (let i = 0; i < 100; i++) K.s('rect', { x: 30 + i * 6.6, y, width: 7, height: 42, fill: K.css(K.rgb(382 + i * 4), 0.55) }, svg); put(t, 30, y + 66, 'start'); });
    const mk = (y) => LN.map(() => K.s('rect', { y, width: 5, height: 42, fill: 'var(--fig-ink)' }, svg)), top = mk(236), low = mk(330); LN.forEach((l, i) => top[i].setAttribute('x', X(l) - 2.5)); const out = put('', 690, 396, 'end', 'lbl-c');
    const show = K.readout(read, { q: 'частота изменилась', l: 'красная линия 656 нм', s: 'простая формула дала бы' });
    function draw() {
      const c = Math.cos(st.a * Math.PI / 180), s = Math.sin(st.a * Math.PI / 180), q = Math.sqrt(1 - st.b * st.b) / (1 - st.b * c), D = 11; rings.forEach((o, i) => { const k = i + 1; o.setAttribute('cx', 330 - k * D * st.b * c); o.setAttribute('cy', 110 + k * D * st.b * s); o.setAttribute('r', k * D); });
      if (st.b > 0.004) vel.set(330, 110, 330 + (24 + 90 * st.b) * c, 110 - (24 + 90 * st.b) * s); else vel.set(330, 110, 330, 109); let n = 0; LN.forEach((l, i) => { const x = l / q, ok = x >= 380 && x <= 780; low[i].setAttribute('x', ok ? X(x) - 2.5 : -50); if (!ok) n++; }); out.textContent = n ? `ушли из видимого света: ${n}` : '';
      show({ q: `в ${K.f(q, 3)} раза`, l: `${K.f(656 / q, 0)} нм`, s: `${K.f(656 * (1 - st.b * c), 0)} нм` });
    }
    K.slider(controls, { label: 'скорость', min: 0, max: 0.6, step: 0.01, value: st.b, show: (x) => `${K.f(x, 2)} c` }, (x) => { st.b = x; draw(); });
    const s2 = K.slider(controls, { label: 'угол к лучу зрения', min: 0, max: 180, step: 5, value: st.a, show: (x) => `${K.f(x, 0)}°` }, (x) => { st.a = x; draw(); });
    [['К тебе', 0], ['Поперёк', 90], ['От тебя', 180]].forEach(([t, a]) => K.button(buttons, t, () => { st.a = a; s2.set(a); draw(); }));
    draw();
  };
})(window);

// Движущийся источник: гребни впереди теснее, позади реже; быстрее звука появляется конус.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS.doppler = function (el) {
    const W = 720, H = 380, Y0 = 212, C = 56, T0 = 0.6, TM = 7, XS = 110;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Источник догоняет свои гребни',
      note: 'Жми «Пуск» и смотри на расстояние между кругами впереди и позади. Прибавляй скорость до звуковой и дальше. Частоты указаны для уха прямо на пути источника и для уха позади него.',
      w: W, h: H, aria: 'Источник звука движется вправо и испускает круги гребней',
    });
    const st = { m: 0.5, t: 4 };
    const cid = `dop${Math.random().toString(36).slice(2, 7)}`, cp = K.s('clipPath', { id: cid }, svg); K.s('rect', { x: 0, y: 48, width: W, height: H - 56 }, cp); const G = K.s('g', { 'clip-path': `url(#${cid})` }, svg);
    const s = (d, w, c = '--fig-ink', dash = '') => K.s('path', { d, fill: 'none', stroke: `var(${c})`, 'stroke-width': w, 'stroke-dasharray': dash }, G);
    s(`M0 ${Y0}H${W}`, 1.2, '--fig-soft', '4 6'); const cone = s('', 3.2, '--fig-c'); const rs = Array.from({ length: 14 }, () => K.s('circle', { fill: 'none', stroke: 'var(--fig-a)', 'stroke-width': 2.2, r: 0 }, G)), src = K.s('circle', { r: 9, fill: 'var(--fig-b)', cy: Y0 }, G);
    const va = K.arrow(svg, 'vec-t'); const lb = K.label(svg, 'lbl-m', ''); lb.setAttribute('x', 20); lb.setAttribute('y', 34);
    const show = K.readout(read, { a: 'впереди слышно', b: 'позади слышно', c: 'угол конуса α' });
    function draw() {
      const v = st.m * C, xs = XS + v * st.t; src.setAttribute('cx', xs);
      rs.forEach((o, i) => { const t = i * T0, q = C * (st.t - t); const ok = q > 0; o.setAttribute('cx', XS + v * t); o.setAttribute('cy', Y0); o.setAttribute('r', ok ? q : 0); o.setAttribute('opacity', ok ? 1 : 0); });
      if (st.m > 0.02) va.set(xs, Y0, xs + 24 + 44 * st.m, Y0); else va.set(xs, Y0, xs, Y0);
      if (st.m > 1.01) { const al = Math.asin(1 / st.m), len = v * st.t * Math.cos(al); cone.setAttribute('d', `M${xs - len * Math.cos(al)} ${Y0 - len * Math.sin(al)}L${xs} ${Y0}L${xs - len * Math.cos(al)} ${Y0 + len * Math.sin(al)}`); } else cone.setAttribute('d', '');
      lb.textContent = st.m < 0.02 ? 'источник стоит' : st.m < 0.99 ? 'медленнее звука' : st.m < 1.01 ? 'гребни копятся на носу' : 'быстрее звука: ударная волна';
      show({ a: st.m < 0.99 ? `${K.f(1 / (1 - st.m), 2)} ν₀` : 'тишина до прихода источника', b: `${K.f(1 / (1 + st.m), 2)} ν₀`, c: st.m > 1.01 ? `${K.f(Math.asin(1 / st.m) * 180 / Math.PI, 0)}°` : 'конуса нет' });
    }
    let stop = () => {};
    K.slider(controls, { label: 'скорость источника w/υ', min: 0, max: 1.6, step: 0.1, value: st.m, show: (x) => K.f(x, 1) }, (x) => { stop(); st.m = Math.round(x * 10) / 10; st.t = 4; draw(); });
    K.button(buttons, 'Пуск', () => { stop(); stop = K.animate(TM * 1000, (k) => { st.t = TM * k; draw(); }); });
    K.button(buttons, 'Сначала', () => { stop(); st.t = 4; draw(); });
    draw();
  };
})(window);

// Верхний конец пружины качает мотор: частота силы, резонансная кривая, раскачка.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['driven-osc'] = function (el) {
    const W = 720, H = 470, OX = 130, YA = 60, YB = 270, a = 9, X0 = 300, XQ = 190, Y1 = 220, HQ = 17, YT = 360, TM = 16, XT = 400 / TM, w0 = 2 * Math.PI, HT = 8.4;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Ищем резонанс',
      note: 'Мотор качает верхний конец пружины. Для груза это то же, что сила с амплитудой F₀ = ka, где a — амплитуда опоры. Меняй частоту мотора и жми «Пуск». Начни с медленной, потом подойди к собственной. Обрати внимание, в какую сторону идёт груз, когда опора идёт вверх.',
      w: W, h: H, aria: 'Груз на пружине с подвижной опорой, справа резонансная кривая и запись раскачки',
    });
    const st = { q: 0.5, Q: 8, t: 0 };
    const s = (d, w, c = '--fig-ink', dash = '') => K.s('path', { d, fill: 'none', stroke: `var(${c})`, 'stroke-width': w, 'stroke-dasharray': dash, 'stroke-linejoin': 'round' }, svg);
    s(`M${X0} ${Y1 + 6}V28M${X0} ${Y1}H708`, 1.6); s(`M${X0 + XQ} ${Y1}V40`, 1.3, '--fig-soft', '4 6'); s(`M${X0} ${YT + 92}V${YT - 92}M${X0} ${YT}H708`, 1.6); s(`M40 ${YB}H230`, 1.2, '--fig-soft', '4 6');
    const cur = s('', 3, '--fig-a'), pt = K.s('circle', { r: 8, fill: 'var(--fig-b)', stroke: 'var(--fig-ink)', 'stroke-width': 1.8 }, svg), tr = s('', 2.4, '--fig-a'), td = s('', 1.6, '--fig-c');
    const beam = s('', 6, '--fig-c'), spr = s('', 2.2), bx = K.s('rect', { x: OX - 28, width: 56, height: 44, rx: 4, fill: 'var(--fig-soft)', stroke: 'var(--fig-ink)', 'stroke-width': 2.2 }, svg);
    const put = (cls, t, x, y) => { const l = K.label(svg, cls, t); l.setAttribute('x', x); l.setAttribute('y', y); return l; };
    put('', 'A', X0 + 10, 40); put('lbl-m', 'Ω', 690, Y1 + 24); put('lbl-m', 'ω₀', X0 + XQ - 8, Y1 + 24); put('lbl-m', 't', 694, YT + 24); put('lbl-c', 'мотор', 24, 40); put('', 'x', X0 + 10, YT - 78);
    const show = K.readout(read, { r: 'амплитуда груза / опоры', f: 'отставание фазы', c: 'режим' });
    const A = (q) => 1 / Math.sqrt((1 - q * q) ** 2 + (q / st.Q) ** 2);
    let tab = [0];
    function solve() { let x = 0, v = 0; const h = 0.004, O = st.q * w0, b2 = w0 / st.Q, acc = (t, X, V) => w0 * w0 * (Math.sin(O * t) - X) - b2 * V; tab = [0]; for (let i = 0; i < TM / h; i++) { const t = i * h, k1 = v, l1 = acc(t, x, v), k2 = v + h / 2 * l1, l2 = acc(t + h / 2, x + h / 2 * k1, k2), k3 = v + h / 2 * l2, l3 = acc(t + h / 2, x + h / 2 * k2, k3), k4 = v + h * l3, l4 = acc(t + h, x + h * k3, k4); x += h / 6 * (k1 + 2 * k2 + 2 * k3 + k4); v += h / 6 * (l1 + 2 * l2 + 2 * l3 + l4); tab.push(x); } }
    const X = (t) => tab[Math.min(tab.length - 1, Math.round(t / 0.004))];
    function draw() {
      const up = Math.sin(st.q * w0 * st.t), ya = YA - a * up, y = YB - a * X(st.t), top = y - 22;
      beam.setAttribute('d', `M70 ${ya}H190`); let d = `M${OX} ${ya}V${ya + 12}`; const n = 11, h = (top - ya - 22) / (2 * n); for (let i = 0; i < 2 * n; i++) d += `L${OX + (i % 2 ? -14 : 14)} ${(ya + 12 + h * (i + .5)).toFixed(1)}`; spr.setAttribute('d', `${d}L${OX} ${top - 10}V${top}`); bx.setAttribute('y', top);
      d = ''; for (let i = 0; i <= 200; i++) { const q = 2.1 * i / 200; d += `${i ? 'L' : 'M'}${(X0 + q * XQ).toFixed(1)} ${(Y1 - HQ * A(q)).toFixed(1)}`; } cur.setAttribute('d', d); pt.setAttribute('cx', X0 + st.q * XQ); pt.setAttribute('cy', Y1 - HQ * A(st.q));
      let e = '', u = ''; const N = Math.ceil(st.t * 40); for (let i = 0; i <= N; i++) { const t = N ? st.t * i / N : 0, x = (X0 + t * XT).toFixed(1); e += `${i ? 'L' : 'M'}${x} ${(YT - HT * X(t)).toFixed(1)}`; u += `${i ? 'L' : 'M'}${x} ${(YT - HT * Math.sin(st.q * w0 * t)).toFixed(1)}`; } tr.setAttribute('d', N ? e : ''); td.setAttribute('d', N ? u : '');
      const f = Math.atan2(st.q / st.Q, 1 - st.q * st.q) * 180 / Math.PI;
      show({ r: K.f(A(st.q), 2), f: `${K.f(f, 0)}°`, c: st.q < 0.75 ? 'груз идёт за опорой' : st.q > 1.3 ? 'груз идёт навстречу' : 'около резонанса' });
    }
    let stop = () => {};
    const go = (k) => (x) => { stop(); st[k] = x; st.t = 0; solve(); draw(); };
    K.slider(controls, { label: 'частота мотора Ω/ω₀', min: 0.1, max: 2, step: 0.05, value: st.q, show: (x) => K.f(x, 2) }, go('q'));
    K.slider(controls, { label: 'добротность Q', min: 1, max: 10, step: 1, value: st.Q, show: (x) => String(x) }, go('Q'));
    K.button(buttons, 'Пуск', () => { stop(); stop = K.animate(TM * 1000, (k) => { st.t = TM * k; draw(); }); });
    K.button(buttons, 'Сначала', () => { stop(); st.t = 0; draw(); });
    solve(); draw();
  };
})(window);

// Электрон на пружинке в поле волны: размах, сдвиг фазы, показатель преломления и поглощение.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['electron-dispersion'] = function (el) {
    const W = 720, H = 440, GX = (w) => 70 + w * 240, N1 = (v) => 150 - v * 62, AB = (v) => 402 - v * 34, F = 0.35; // F — сила связи с полем (плотность электронов)
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Раскачай электрон светом',
      note: 'Пройди частотой света через собственную частоту электрона. Следи за тремя вещами сразу: размахом, показателем преломления и поглощением. Потом уменьши трение.',
      w: W, h: H, aria: 'Кривые показателя преломления и поглощения, рядом колеблется электрон',
    });
    const st = { w: 0.6, g: 0.18 };
    const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; };
    const ln = (c, w, da) => K.s('path', Object.assign({ fill: 'none', stroke: `var(--fig-${c})`, 'stroke-width': w, 'stroke-linejoin': 'round' }, da ? { 'stroke-dasharray': da } : {}), svg);
    const zone = K.s('rect', { y: 20, height: 384, fill: 'var(--fig-c)', 'fill-opacity': 0.12 }, svg); ln('ink', 2).setAttribute('d', `M70 20V262M70 292V404H${GX(2) + 6}`); ln('soft', 1.6, '7 6').setAttribute('d', `M70 ${N1(0)}H${GX(2)}`); put('n = 1', 62, N1(0) + 6, 'end'); put('n', 84, 38, 'start', 'lbl-a'); put('поглощение', GX(2), 308, 'end', 'lbl-c'); put('частота света', GX(2) + 6, 434, 'end'); put('ω₀', GX(1), 434);
    const cn = ln('a', 3), ca = ln('c', 3), cur = ln('d', 2, '6 5'), d1 = K.s('circle', { r: 7, fill: 'var(--fig-a)' }, svg), d2 = K.s('circle', { r: 7, fill: 'var(--fig-c)' }, svg);
    ln('soft', 1.6, '7 6').setAttribute('d', 'M570 220H710'); const EV = K.arrow(svg, 'vec-u', 4), spr = ln('ink', 2.4), atom = K.s('circle', { cx: 670, cy: 60, r: 14, fill: 'var(--fig-c)' }, svg), ele = K.s('circle', { cx: 670, r: 12, fill: 'var(--fig-b)' }, svg); put('сила', 600, 380); put('электрон', 658, 410); atom.setAttribute('cy', 70);
    const show = K.readout(read, { n: 'показатель преломления', a: 'поглощение', p: 'электрон отстаёт на' });
    const R = (w) => { const a = 1 - w * w, b = st.g * w, d = a * a + b * b; return { re: a / d, im: b / d, A: 1 / Math.sqrt(d), f: Math.atan2(b, a) }; }, N = (w) => { const { re, im } = R(w), x = 1 + F * re * 0.6, y = F * im * 0.6, m = Math.hypot(x, y); return { n: Math.sqrt((m + x) / 2), k: Math.sqrt((m - x) / 2) }; };
    let ph = 0;
    function mot() { const r = R(st.w), A = Math.min(80, 24 * r.A), e = Math.cos(ph), x = Math.cos(ph - r.f), y = 220 - A * x; EV.set(600, 220, 600, 220 - 70 * e || 219); ele.setAttribute('cy', y); let d = 'M670 86'; const n = 9; for (let i = 1; i < n; i++) d += `L${670 + (i % 2 ? 9 : -9)} ${(86 + (y - 98) * i / n).toFixed(1)}`; spr.setAttribute('d', `${d}L670 ${(y - 12).toFixed(1)}`); }
    function draw() {
      let a = '', b = ''; for (let i = 0; i <= 260; i++) { const w = i / 130, q = N(w); a += `${i ? 'L' : 'M'}${GX(w).toFixed(1)} ${Math.min(262, Math.max(22, N1((q.n - 1) * 3))).toFixed(1)}`; b += `${i ? 'L' : 'M'}${GX(w).toFixed(1)} ${Math.max(296, AB(q.k * 3.6)).toFixed(1)}`; } cn.setAttribute('d', a); ca.setAttribute('d', b);
      const h = Math.max(0.03, st.g / 2); zone.setAttribute('x', GX(1 - h)); zone.setAttribute('width', 480 * h); const q = N(st.w), r = R(st.w); cur.setAttribute('d', `M${GX(st.w)} 20V404`); d1.setAttribute('cx', GX(st.w)); d1.setAttribute('cy', Math.min(262, Math.max(22, N1((q.n - 1) * 3)))); d2.setAttribute('cx', GX(st.w)); d2.setAttribute('cy', Math.max(296, AB(q.k * 3.6)));
      show({ n: K.f(q.n, 3), a: q.k > 0.12 ? 'сильное' : q.k > 0.015 ? 'слабое' : 'почти нет', p: `${K.f(r.f * 180 / Math.PI, 0)}°` }); mot();
    }
    const s1 = K.slider(controls, { label: 'частота света', min: 0.1, max: 2, step: 0.01, value: st.w, show: (x) => `${K.f(x, 2)} ω₀` }, (x) => { st.w = x; draw(); });
    K.slider(controls, { label: 'трение', min: 0.05, max: 0.5, step: 0.01, value: st.g, show: (x) => K.f(x, 2) }, (x) => { st.g = x; draw(); });
    let stop = () => {}; const go = (sweep) => { stop(); const p0 = ph, T = 14000; let last = 0; stop = K.animate(T, (k) => { ph += (k - last) * T / 1000 * 2.2 * Math.PI * (0.35 + st.w * 0.65); last = k; if (sweep) { st.w = 0.1 + 1.9 * k; s1.set(st.w); draw(); } else mot(); }); return p0; };
    K.button(buttons, 'Пустить волну', () => go(false)); K.button(buttons, 'Пройти по частоте', () => go(true));
    draw();
  };
})(window);

// Электроны по одному через две щели: точки копятся в полосы; закрытая щель и датчик полосы стирают.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['electron-slits'] = function (el) {
    const W = 720, H = 430, SX = 270, SW = 430, SY = 24, SH = 230, HY = 370, UM = SW / 320, MAX = 4000; // UM пикселей экрана на 1 мкм
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Пускай электроны по одному',
      note: 'Сначала пусти несколько штук и попробуй угадать, куда ляжет следующий. Потом пусти тысячу. Закрой одну щель или поставь датчик у щелей и повтори.',
      w: W, h: H, aria: 'Две щели, экран с точками и гистограмма попаданий',
    });
    const st = { U: 600, d: 270, mode: 0, n: 0 }, L = 0.25; let pts = [], bins = [], seed = 1;
    const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; };
    const ln = (c, w, da) => K.s('path', Object.assign({ fill: 'none', stroke: `var(--fig-${c})`, 'stroke-width': w, 'stroke-linecap': 'round' }, da ? { 'stroke-dasharray': da } : {}), svg);
    K.s('rect', { x: SX, y: SY, width: SW, height: SH, fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 2 }, svg); put('экран, вид спереди', SX + SW, SY + SH + 24, 'end');
    const MY = SY + SH / 2, wall = ln('ink', 6), plug = ln('c', 6), eye = K.s('circle', { cx: 168, cy: MY, r: 9, fill: 'none', stroke: 'var(--fig-c)', 'stroke-width': 3 }, svg), eT = put('датчик', 178, MY + 30, 'start', 'lbl-c'), arcs = [0, 1, 2, 3].map(() => ln('b', 1.6)), e = K.s('circle', { r: 6, fill: 'var(--fig-b)' }, svg); wall.setAttribute('d', `M140 ${SY}V${MY - 34}M140 ${MY - 22}V${MY + 22}M140 ${MY + 34}V${SY + SH}`); plug.setAttribute('d', `M140 ${MY + 24}V${MY + 32}`); put('щели', 140, SY + SH + 24);
    const dots = ln('a', 3.4), last = K.s('circle', { r: 5, fill: 'none', stroke: 'var(--fig-d)', 'stroke-width': 2.4 }, svg), hist = K.s('path', { fill: 'var(--fig-a)', 'fill-opacity': 0.4, stroke: 'none' }, svg), th = ln('d', 2.4); ln('ink', 2).setAttribute('d', `M${SX} ${HY}H${SX + SW}`); put('сколько попало', 28, HY - 30, 'start'); put('жёлтая линия: вероятность', 28, HY - 6, 'start', 'lbl-d'); [-100, 0, 100].forEach((x) => put(`${K.f(x, 0)} мкм`, SX + SW / 2 + x * UM, HY + 24));
    const lam = () => 1.2264 / Math.sqrt(st.U), P = (x) => { const s = x / (L * 1e6), a = Math.PI * s * 60 / lam(), env = a ? (Math.sin(a) / a) ** 2 : 1; return st.mode ? env : env * Math.cos(Math.PI * s * st.d / lam()) ** 2; };
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; const NB = 86;
    function shoot() { let x; do x = (rnd() - 0.5) * 320; while (rnd() > P(x)); const p = [SX + SW / 2 + x * UM, SY + 8 + rnd() * (SH - 16)]; pts.push(p); const b = Math.min(NB - 1, Math.floor((x + 160) / 320 * NB)); bins[b] = (bins[b] || 0) + 1; return p; }
    const show = K.readout(read, { n: 'электронов', l: 'длина волны', y: 'между полосами', m: 'что видно' });
    function draw() {
      dots.setAttribute('d', pts.map(([x, y]) => `M${x.toFixed(1)} ${y.toFixed(1)}h.1`).join('')); last.setAttribute('visibility', pts.length ? 'visible' : 'hidden'); if (pts.length) { const p = pts[pts.length - 1]; last.setAttribute('cx', p[0]); last.setAttribute('cy', p[1]); }
      let sum = 0; for (let i = 0; i < NB; i++) sum += P((i + 0.5) / NB * 320 - 160); const top = Math.max(4, 1.25 * pts.length / sum, ...Array.from(bins, (b) => b || 0)), k = 78 / top; let d = `M${SX} ${HY}`; for (let i = 0; i < NB; i++) d += `V${(HY - k * (bins[i] || 0)).toFixed(1)}H${(SX + (i + 1) * SW / NB).toFixed(1)}`; hist.setAttribute('d', d + `V${HY}Z`); let q = ''; for (let i = 0; i <= 320; i++) q += `${i ? 'L' : 'M'}${(SX + i * SW / 320).toFixed(1)} ${(HY - 78 / 1.25 * P(i - 160)).toFixed(1)}`; th.setAttribute('d', q);
      plug.setAttribute('visibility', st.mode === 1 ? 'visible' : 'hidden'); [eye, eT].forEach((o) => o.setAttribute('visibility', st.mode === 2 ? 'visible' : 'hidden')); show({ n: String(pts.length), l: `${K.f(lam() * 1000, 0)} пм`, y: st.mode ? 'полос нет' : `${K.f(lam() / st.d * L * 1e6, 0)} мкм`, m: pts.length < 30 ? 'отдельные точки' : pts.length < 300 ? 'что-то проступает' : st.mode ? 'одно пятно' : 'полосы' });
    }
    const fly = (k) => { const a = Math.min(1, k / 0.4), b = Math.max(0, (k - 0.4) / 0.6); e.setAttribute('cx', 24 + 108 * a); e.setAttribute('cy', MY); e.setAttribute('visibility', k < 0.4 ? 'visible' : 'hidden'); arcs.forEach((o, i) => { const up = i % 2 ? 1 : -1, r = 116 * b - (i > 1 ? 16 : 0); o.setAttribute('d', r > 2 && b < 1 && !(st.mode === 1 && up > 0) ? `M${140 + r * 0.5} ${MY + up * 28 - r * 0.87}A${r} ${r} 0 0 1 ${140 + r * 0.5} ${MY + up * 28 + r * 0.87}` : ''); }); };
    let stop = null; const halt = () => { if (stop) stop(); stop = null; fly(0); }, clear = () => { halt(); pts = []; bins = []; draw(); };
    K.slider(controls, { label: 'напряжение', min: 200, max: 2000, step: 50, value: st.U, show: (x) => `${K.f(x, 0)} В` }, (x) => { st.U = x; clear(); }); K.slider(controls, { label: 'между щелями', min: 150, max: 500, step: 10, value: st.d, show: (x) => `${K.f(x, 0)} нм` }, (x) => { st.d = x; clear(); });
    K.button(buttons, 'Один электрон', () => { halt(); stop = K.animate(900, fly, () => { if (pts.length < MAX) shoot(); fly(0); draw(); }); }); K.button(buttons, 'Ещё тысячу', () => { halt(); const n0 = pts.length, n1 = Math.min(MAX, n0 + 1000); stop = K.animate(5000, (k) => { const n = n0 + Math.round((n1 - n0) * k * k); while (pts.length < n) shoot(); fly((k * 12) % 1); draw(); }, () => fly(0)); });
    const T = ['Закрыть одну щель', 'Поставить датчик', 'Вернуть обе щели'], bm = K.button(buttons, T[0], () => { st.mode = (st.mode + 1) % 3; bm.textContent = T[st.mode]; clear(); }); K.button(buttons, 'Стереть', clear); clear();
  };
})(window);

// Плоская электромагнитная волна: E вверх и вниз, B поперёк, обе в фазе. Можно менять амплитуду, частоту и среду.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['em-wave'] = function (el) {
    const W = 720, H = 420, X0 = 56, Y0 = 214, GW = 600, M = GW / 3, ZX = -0.5, ZY = 0.4; // окно 3 м
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Настрой волну',
      note: 'Окно длиной 3 метра. Пусти волну и следи за одной чёрточкой: E и B в ней проходят ноль вместе. Потом удвой амплитуду и посмотри на интенсивность. Потом смени среду: что останется прежним?',
      w: W, h: H, aria: 'Бегущая волна: электрическое поле вертикально, магнитное горизонтально',
    });
    const st = { E: 300, f: 200, e: 1, t: 0 }, put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; };
    const wire = (d, c = 'ink', w = 3) => K.s('path', { d, fill: 'none', stroke: `var(--fig-${c})`, 'stroke-width': w }, svg);
    const med = K.s('rect', { x: X0, y: 40, width: GW, height: 326, fill: 'var(--fig-b)', 'fill-opacity': 0 }, svg); wire(`M${X0} ${Y0}H${X0 + GW + 20}`, 'soft', 2);
    const hB = wire('', 'b', 1.4), hE = wire('', 'c', 1.4), cB = wire('', 'b', 3.2), cE = wire('', 'c', 3.2), mk = [wire('', 'b', 5), wire('', 'c', 5)]; put('E', X0, 28, 'start', 'lbl-c'); put('B', X0 + 34, 28, 'start', 'lbl-b'); put('волна бежит вправо', X0 + GW, 28, 'end'); [0, 1, 2, 3].forEach((m) => { put(`${m} м`, X0 + m * M, 398); wire(`M${X0 + m * M} 372V380`, 'soft', 2); });
    const show = K.readout(read, { l: 'длина волны', v: 'скорость', b: 'амплитуда B', i: 'интенсивность', p: 'давление на чёрную стенку' });
    function draw() {
      const n = Math.sqrt(st.e), v = 3e8 / n, lam = v / (st.f * 1e6), Bm = st.E / v, A = 30 + 110 * st.E / 1000, k = 2 * Math.PI / lam, f = (x) => Math.cos(k * x - 2 * Math.PI * st.t), pE = (x, c) => `${(X0 + x * M).toFixed(1)} ${(Y0 - A * c).toFixed(1)}`, pB = (x, c) => `${(X0 + x * M + ZX * A * c).toFixed(1)} ${(Y0 + ZY * A * c).toFixed(1)}`;
      let a = '', b = '', c = '', d = ''; for (let i = 0; i <= 400; i++) { const x = 3 * i / 400, q = f(x); a += `${i ? 'L' : 'M'}${pE(x, q)}`; b += `${i ? 'L' : 'M'}${pB(x, q)}`; if (i % 8 === 0) { c += `M${(X0 + x * M).toFixed(1)} ${Y0}L${pE(x, q)}`; d += `M${(X0 + x * M).toFixed(1)} ${Y0}L${pB(x, q)}`; } } cE.setAttribute('d', a); cB.setAttribute('d', b); hE.setAttribute('d', c); hB.setAttribute('d', d);
      const q = f(1.8); mk[1].setAttribute('d', `M${X0 + 1.8 * M} ${Y0}L${pE(1.8, q)}`); mk[0].setAttribute('d', `M${X0 + 1.8 * M} ${Y0}L${pB(1.8, q)}`); med.setAttribute('fill-opacity', (0.022 * (st.e - 1)).toFixed(3));
      const I = n * st.E * st.E / 2 / 377; show({ l: `${K.f(lam, 2)} м`, v: `${K.f(v / 1e6, 0)} тыс. км/с`, b: `${K.f(Bm * 1e6, 2)} мкТл`, i: `${K.f(I, I < 100 ? 1 : 0)} Вт/м²`, p: st.e > 1 ? 'считаем только в вакууме' : `${K.f(I / 3e8 * 1e6, 2)} мкПа` });
    }
    let stop = () => {}; const S = (o, k) => K.slider(controls, o, (x) => { stop(); st[k] = x; draw(); });
    S({ label: 'амплитуда E', min: 50, max: 1000, step: 50, value: st.E, show: (x) => `${K.f(x, 0)} В/м` }, 'E'); S({ label: 'частота', min: 100, max: 500, step: 10, value: st.f, show: (x) => `${K.f(x, 0)} МГц` }, 'f'); S({ label: 'ε среды', min: 1, max: 9, step: 0.5, value: st.e, show: (x) => x === 1 ? '1, вакуум' : K.f(x, 1) }, 'e');
    K.button(buttons, 'Пустить', () => { stop(); const n = st.f / 60; stop = K.animate(9000, (k) => { st.t = k * n; draw(); }); }); draw();
  };
})(window);

// Источник с внутренним сопротивлением и нагрузка: ток, напряжение на зажимах, полезная мощность и КПД.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['emf-load'] = function (el) {
    const W = 720, H = 430, GX = 390, GY = 250, GW = 300, GH = 200, RM = 20;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Сколько отдаёт источник',
      note: 'Точки в проводе показывают ток. Предскажи: при каком сопротивлении нагрузка получит больше всего мощности? А что тогда с КПД? Полоса внизу показывает, куда ушла энергия.',
      w: W, h: H, aria: 'Источник с внутренним сопротивлением и нагрузка, рядом графики полезной мощности и коэффициента полезного действия от сопротивления нагрузки',
    });
    const st = { e: 12, r: 2, R: 8 }, put = (t, x, y, a = 'middle', c = 'lbl-m') => { const l = K.label(svg, c, t); l.setAttribute('x', x); l.setAttribute('y', y); l.setAttribute('text-anchor', a); return l; };
    // контур: прямоугольник 60..300 на 50..270
    const X = [60, 300], Y = [50, 270], per = 2 * (X[1] - X[0] + Y[1] - Y[0]), pos = (s) => { s = ((s % per) + per) % per; const a = X[1] - X[0], b = Y[1] - Y[0]; return s < a ? [X[0] + s, Y[0]] : s < a + b ? [X[1], Y[0] + s - a] : s < 2 * a + b ? [X[1] - (s - a - b), Y[1]] : [X[0], Y[1] - (s - 2 * a - b)]; };
    K.s('path', { d: `M60 130V50H300V122M300 198V270H60V176`, fill: 'none', stroke: 'var(--fig-ink)', 'stroke-width': 2.4 }, svg); const src = K.s('rect', { x: 26, y: 122, width: 68, height: 66, rx: 8, fill: 'var(--fig-d)', stroke: 'var(--fig-soft)', 'stroke-width': 1.6, 'stroke-dasharray': '6 5' }, svg); K.s('path', { d: 'M40 146H80', stroke: 'var(--fig-c)', 'stroke-width': 4 }, svg); K.s('path', { d: 'M48 160H72', stroke: 'var(--fig-b)', 'stroke-width': 7 }, svg); K.s('path', { d: 'M60 130V146M60 160V176', stroke: 'var(--fig-ink)', 'stroke-width': 2.4 }, svg); const load = K.s('rect', { x: 284, y: 122, width: 32, height: 76, rx: 3, stroke: 'var(--fig-b)', 'stroke-width': 2.4, fill: 'var(--fig-d)' }, svg); put('ℰ, r', 112, 160, 'start'); put('R', 262, 166, 'middle');
    const dots = Array.from({ length: 24 }, () => K.s('circle', { r: 5, fill: 'var(--fig-c)' }, svg)), vI = put('', 180, 40), vU = put('', 180, 296);
    K.s('path', { d: `M${GX} ${GY - GH - 14}V${GY}H${GX + GW + 14}`, fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 2 }, svg); put('R', GX + GW + 8, GY + 48, 'end'); [10, 20].forEach((v) => { K.s('path', { d: `M${GX + v / RM * GW} ${GY - 5}V${GY + 5}`, stroke: 'var(--fig-soft)', 'stroke-width': 2 }, svg); put(v + ' Ом', GX + v / RM * GW - (v > 15 ? 12 : 0), GY + 24); }); const rl = K.s('path', { stroke: 'var(--fig-soft)', 'stroke-width': 1.6, 'stroke-dasharray': '5 6' }, svg), rt = put('R = r', 0, GY + 26), gp = K.s('path', { fill: 'none', stroke: 'var(--fig-a)', 'stroke-width': 3.4 }, svg), ge = K.s('path', { fill: 'none', stroke: 'var(--fig-b)', 'stroke-width': 3, 'stroke-dasharray': '9 6' }, svg), dp = K.s('circle', { r: 7, fill: 'var(--fig-a)' }, svg), de = K.s('circle', { r: 7, fill: 'var(--fig-b)' }, svg), lp = put('мощность (доля)', GX + 14, GY - GH - 20, 'start'), le = put('КПД', GX + GW, GY - GH - 20, 'end'); lp.style.fill = 'var(--fig-a)'; le.style.fill = 'var(--fig-b)';
    const bar = [K.s('rect', { x: 60, y: 340, height: 30, fill: 'var(--fig-a)' }, svg), K.s('rect', { y: 340, height: 30, fill: 'var(--fig-d)' }, svg)], tb = [put('', 60, 396, 'start'), put('', 690, 396, 'end')], show = K.readout(read, { i: 'ток', u: 'на зажимах', p: 'нагрузке', n: 'КПД' });
    let ph = 0; const place = () => dots.forEach((d, i) => { const p = pos(ph + i * per / 24); d.setAttribute('cx', p[0].toFixed(1)); d.setAttribute('cy', p[1].toFixed(1)); });
    function draw() {
      const I = st.e / (st.R + st.r), U = I * st.R, P = I * U, p = I * I * st.r, n = st.R / (st.R + st.r), xx = (R) => GX + R / RM * GW, pm = st.e ** 2 / 4 / st.r; let a = '', b = ''; for (let i = 0; i <= 120; i++) { const R = i / 120 * RM; a += `${i ? 'L' : 'M'}${xx(R).toFixed(1)} ${(GY - st.e ** 2 * R / (R + st.r) ** 2 / pm * GH * 0.92).toFixed(1)}`; b += `${i ? 'L' : 'M'}${xx(R).toFixed(1)} ${(GY - R / (R + st.r) * GH).toFixed(1)}`; }
      gp.setAttribute('d', a); ge.setAttribute('d', b); dp.setAttribute('cx', xx(st.R)); dp.setAttribute('cy', GY - P / pm * GH * 0.92); de.setAttribute('cx', xx(st.R)); de.setAttribute('cy', GY - n * GH); rl.setAttribute('d', `M${xx(st.r)} ${GY}V${GY - GH}`); rt.setAttribute('x', xx(st.r) + 10);
      src.setAttribute('fill-opacity', Math.min(0.75, p / 60).toFixed(2)); load.setAttribute('fill-opacity', Math.min(0.75, P / 60).toFixed(2)); vI.textContent = `I = ${K.f(I, 2)} А`; vU.textContent = `U = ${K.f(U, 1)} В`;
      const w = 630 * n; bar[0].setAttribute('width', w); bar[1].setAttribute('x', 60 + w); bar[1].setAttribute('width', 630 - w); tb[0].textContent = `нагрузке ${K.f(P, 1)} Вт`; tb[1].textContent = `источнику ${K.f(p, 1)} Вт`; show({ i: `${K.f(I, 2)} А`, u: `${K.f(U, 1)} В`, p: `${K.f(P, 1)} Вт`, n: `${K.f(n * 100, 0)} %` }); place();
    }
    let stop = () => {}; const run = () => { stop(); const p0 = ph, v = Math.min(900, st.e / (st.R + st.r) * 60); stop = K.animate(6000, (k) => { ph = p0 + v * 6 * k; place(); }); };
    K.slider(controls, { label: 'ЭДС', min: 3, max: 24, step: 1, value: st.e, show: (x) => `${K.f(x, 0)} В` }, (x) => { st.e = x; draw(); });
    K.slider(controls, { label: 'внутреннее r', min: 0.5, max: 6, step: 0.5, value: st.r, show: (x) => `${K.f(x, 1)} Ом` }, (x) => { st.r = x; draw(); });
    const sR = K.slider(controls, { label: 'нагрузка R', min: 0, max: RM, step: 0.5, value: st.R, show: (x) => `${K.f(x, 1)} Ом` }, (x) => { st.R = x; draw(); });
    const set = (f) => () => { st.R = f(); sR.set(st.R); draw(); run(); };
    K.button(buttons, 'Пустить ток', run); K.button(buttons, 'Замыкание', set(() => 0)); K.button(buttons, 'R = r', set(() => st.r));
    draw();
  };
})(window);

// Карта поля двух зарядов: линии, пробная точка, сложение полей, поиск нуля.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['field-map'] = function (el) {
    const W = 720, H = 420, M = 100, R = 15;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Поле двух зарядов',
      note: 'Таскай белую точку мышью или пальцем и смотри, как складываются стрелки. Предскажи: где поле обратится в ноль у двух плюсов? А у +4 и −1? Одна клетка — полметра. Заряды тоже можно двигать.',
      w: W, h: H, aria: 'Карта линий поля двух зарядов и пробная точка со стрелками полей',
    });
    const st = { q: [2, -2], c: [[260, 210], [460, 210]], p: [360, 110] };
    const grid = K.s('path', { fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 1, opacity: 0.22 }, svg);
    let d = ''; for (let x = 60; x < W; x += 50) d += `M${x} 0V${H}`; for (let y = 10; y < H; y += 50) d += `M0 ${y}H${W}`; grid.setAttribute('d', d);
    const lines = K.s('path', { fill: 'none', stroke: 'var(--fig-a)', 'stroke-width': 1.5, opacity: 0.6 }, svg), heads = K.s('path', { fill: 'var(--fig-a)', opacity: 0.8 }, svg);
    const para = K.s('path', { fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 1.6, 'stroke-dasharray': '5 5' }, svg);
    const mk = (r) => { const grp = K.s('g', { tabindex: 0, style: 'cursor:grab;touch-action:none' }, svg); K.s('circle', { r: 26, fill: 'transparent' }, grp); return { grp, c: K.s('circle', { r }, grp) }; };
    const ch = [0, 1].map(() => { const o = mk(R); o.s = K.s('path', { stroke: '#101010', 'stroke-width': 3 }, o.grp); return o; });
    const vec = ['--fig-c', '--fig-b', '--fig-ink'].map((c, i) => { const a = K.arrow(svg, '', i === 2 ? 4 : 3); a.el.style.stroke = `var(${c})`; a.el.style.fill = `var(${c})`; return a; });
    const pr = mk(7); pr.c.setAttribute('fill', 'var(--fig-ink)');
    const msg = K.label(svg, 'lbl-m', ''); msg.setAttribute('x', 14); msg.setAttribute('y', H - 14);
    const show = K.readout(read, { a: 'поле первого', b: 'поле второго', e: 'сумма', f: 'сила на +1 нКл' });
    const one = (i, x, y) => { const dx = x - st.c[i][0], dy = y - st.c[i][1], r = Math.max(Math.hypot(dx, dy), 4) / M, k = 9 * st.q[i] / r / r / r / M; return [k * dx, k * dy]; };
    const sum = (x, y) => { const a = one(0, x, y), b = one(1, x, y); return [a[0] + b[0], a[1] + b[1]]; };
    function trace(i, f, dir) {
      let x = st.c[i][0] + R * Math.cos(f), y = st.c[i][1] + R * Math.sin(f), s = `M${x.toFixed(1)} ${y.toFixed(1)}`, h = '', far = false, hit = false;
      for (let n = 0; n < 700; n++) {
        const a = sum(x, y), l = Math.hypot(a[0], a[1]); if (l < 1e-6) break;
        const mx = x + 2 * dir * a[0] / l, my = y + 2 * dir * a[1] / l, b = sum(mx, my), m = Math.hypot(b[0], b[1]); if (m < 1e-6) break;
        const ux = dir * b[0] / m, uy = dir * b[1] / m; x += 4 * ux; y += 4 * uy; if (n % 2) s += `L${x.toFixed(1)} ${y.toFixed(1)}`;
        if (n === 11) { const vx = ux * dir, vy = uy * dir; h = `M${x + 7 * vx} ${y + 7 * vy}L${x - 5 * vx - 5 * vy} ${y - 5 * vy + 5 * vx}L${x - 5 * vx + 5 * vy} ${y - 5 * vy - 5 * vx}Z`; }
        if (Math.hypot(x - st.c[1 - i][0], y - st.c[1 - i][1]) < R) { hit = true; break; }
        far = x < -300 || x > W + 300 || y < -300 || y > H + 300; if (far) break;
      }
      return [s, h, hit];
    }
    function map() {
      let s = '', h = ''; const [a, b] = st.q, opp = a * b < 0, use = opp ? [Math.abs(a) >= Math.abs(b) ? 0 : 1] : [0, 1];
      use.forEach((i) => { const n = Math.round(Math.abs(st.q[i]) * 5) || 0; const base = Math.atan2(st.c[1 - i][1] - st.c[i][1], st.c[1 - i][0] - st.c[i][0]); for (let k = 0; k < n; k++) { const [u, v] = trace(i, base + 2 * Math.PI * (k + 0.5) / n, Math.sign(st.q[i])); s += u; h += v; } });
      /* линии, которые ушли за край и приходят к другому заряду издалека */
      if (opp) { const i = 1 - use[0], n = Math.round(Math.abs(st.q[i]) * 5), base = Math.atan2(st.c[1 - i][1] - st.c[i][1], st.c[1 - i][0] - st.c[i][0]); for (let k = 0; k < n; k++) { const [u, v, hit] = trace(i, base + 2 * Math.PI * (k + 0.5) / n, Math.sign(st.q[i])); if (!hit) { s += u; h += v; } } }
      lines.setAttribute('d', s); heads.setAttribute('d', h);
    }
    function draw() {
      ch.forEach((o, i) => { const q = st.q[i], [x, y] = st.c[i]; o.grp.setAttribute('transform', `translate(${x} ${y})`); o.grp.setAttribute('aria-label', `Заряд ${i + 1}: ${K.f(q, 1)} нКл. Двигается стрелками`); o.c.setAttribute('fill', q > 0 ? 'var(--fig-c)' : q < 0 ? 'var(--fig-b)' : 'var(--fig-soft)'); o.s.setAttribute('d', q > 0 ? 'M-7 0H7M0 -7V7' : q < 0 ? 'M-7 0H7' : ''); });
      const [x, y] = st.p, a = one(0, x, y), b = one(1, x, y), e = [a[0] + b[0], a[1] + b[1]], L = (v) => Math.hypot(v[0], v[1]), k = 95 / Math.max(L(a), L(b), L(e), 1e-9);
      pr.grp.setAttribute('transform', `translate(${x} ${y})`); pr.grp.setAttribute('aria-label', 'Пробная точка. Двигается стрелками');
      [a, b, e].forEach((v, i) => { if (L(v) * k < 3) vec[i].hide(); else vec[i].set(x, y, x + v[0] * k, y + v[1] * k); });
      para.setAttribute('d', L(a) * L(b) > 0 ? `M${x + a[0] * k} ${y + a[1] * k}L${x + e[0] * k} ${y + e[1] * k}L${x + b[0] * k} ${y + b[1] * k}` : '');
      const u = (v) => `${K.f(L(v), L(v) < 10 ? 2 : 0)} В/м`; show({ a: u(a), b: u(b), e: u(e), f: `${K.f(L(e), L(e) < 10 ? 2 : 0)} нН` });
    }
    const clampP = (x, y) => [Math.max(10, Math.min(W - 10, x)), Math.max(10, Math.min(H - 10, y))];
    let stop = () => {};
    const move = (k, x, y) => { const p = clampP(x, y); if (k === 2) st.p = p; else { if (Math.hypot(p[0] - st.c[1 - k][0], p[1] - st.c[1 - k][1]) < 60) return; st.c[k] = p; map(); } msg.textContent = ''; draw(); };
    [ch[0], ch[1], pr].forEach((o, k) => {
      let on = false;
      o.grp.addEventListener('pointerdown', (e) => { stop(); on = true; o.grp.setPointerCapture(e.pointerId); e.preventDefault(); });
      o.grp.addEventListener('pointermove', (e) => { if (!on) return; const b = svg.getBoundingClientRect(); move(k, (e.clientX - b.left) * W / b.width, (e.clientY - b.top) * H / b.height); });
      ['pointerup', 'pointercancel'].forEach((n) => o.grp.addEventListener(n, () => { on = false; }));
      o.grp.addEventListener('keydown', (e) => { const v = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }[e.key]; if (!v) return; e.preventDefault(); stop(); const p = k === 2 ? st.p : st.c[k]; move(k, p[0] + v[0], p[1] + v[1]); });
    });
    const sl = [0, 1].map((i) => K.slider(controls, { label: `${i ? 'второй' : 'первый'} заряд`, min: -4, max: 4, step: 0.5, value: st.q[i], show: (x) => `${x > 0 ? '+' : ''}${K.f(x, 1)} нКл` }, (x) => { st.q[i] = x; msg.textContent = ''; map(); draw(); }));
    const preset = (a, b) => () => { stop(); st.q = [a, b]; sl[0].set(a); sl[1].set(b); st.c = [[260, 210], [460, 210]]; st.p = [360, 110]; msg.textContent = ''; map(); draw(); };
    K.button(buttons, 'Диполь', preset(2, -2)); K.button(buttons, 'Два плюса', preset(2, 2)); K.button(buttons, '+4 и −1', preset(4, -1));
    K.button(buttons, 'Где поле ноль?', () => {
      const [a, b] = st.q, [A, B] = st.c, r = Math.sqrt(Math.abs(b / a)); let s = null;
      if (a === 0 || b === 0) msg.textContent = 'Нужны два заряда.'; else if (a * b > 0) s = 1 / (1 + r); else if (a === -b) msg.textContent = 'Такой точки нет: заряды равны и противоположны.'; else s = 1 / (1 - r);
      if (s === null) return; const to = [A[0] + s * (B[0] - A[0]), A[1] + s * (B[1] - A[1])], fr = st.p.slice();
      if (to[0] < 12 || to[0] > W - 12 || to[1] < 12 || to[1] > H - 12) { msg.textContent = 'Точка есть, но за краем рисунка. Сдвинь заряды ближе.'; return; }
      stop(); stop = K.animate(1100, (k) => { const u = k * k * (3 - 2 * k); st.p = [fr[0] + (to[0] - fr[0]) * u, fr[1] + (to[1] - fr[1]) * u]; draw(); }, () => { msg.textContent = 'Стрелки равны и противоположны, сумма ноль.'; });
    });
    map(); draw();
  };
})(window);

// Одно и то же тепло в трёх процессах: куда оно ушло, в нагрев или в работу.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['first-law'] = function (el) {
    const W = 720, H = 400, BX = 30, BY = 60, BH = 190, SC = 52, NU = 0.1, R = 8.31, V0 = 2, T0 = 300, N = 26, PX = 0.7, GX = 400, TM = 12;
    const NAMES = ['объём постоянен', 'давление постоянно', 'температура постоянна'];
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Куда ушло тепло',
      note: 'В цилиндре 0,1 моля газа, 2 л, 300 К. Дай ему 200 Дж в каждом из трёх процессов. Перед каждым предскажи: какой столбик окажется пустым? Потом смени газ и посмотри, что стало с долей работы.',
      w: W, h: H, aria: 'Слева цилиндр с газом и поршнем, справа три столбика: теплота, изменение внутренней энергии, работа',
    });
    const st = { Q: 100, m: 1, i: 5, t: 0 };
    const s = (d, w, c = '--fig-ink', dash = '') => K.s('path', { d, fill: 'none', stroke: `var(${c})`, 'stroke-width': w, 'stroke-dasharray': dash, 'stroke-linejoin': 'round' }, svg);
    const put = (cls, t, x, y, a = 'start') => { const l = K.label(svg, cls, t); l.setAttribute('x', x); l.setAttribute('y', y); l.setAttribute('text-anchor', a); return l; };
    s(`M${BX + 6 * SC} ${BY}H${BX}V${BY + BH}H${BX + 6 * SC}`, 4);
    const gas = K.s('rect', { x: BX + 2, y: BY + 2, height: BH - 4, fill: 'var(--fig-c)', 'fill-opacity': 0 }, svg), mols = Array.from({ length: N }, () => K.s('circle', { r: 6, fill: 'var(--fig-a)' }, svg)), piston = K.s('rect', { y: BY + 3, width: 14, height: BH - 6, fill: 'var(--fig-soft)', stroke: 'var(--fig-ink)', 'stroke-width': 2.4 }, svg);
    const heat = [0, 1, 2].map(() => K.arrow(svg, 'vec-f', 4)), title = put('lbl-m', '', BX, BY - 22);
    const base = 330, k = 0.94, cols = [['Q', '--fig-c', 'теплота'], ['ΔU', '--fig-d', 'в нагрев'], ['A', '--fig-b', 'в работу']].map(([n, c, u], i) => { const x = GX + 40 + i * 92; put('lbl-m', n, x + 26, base + 26, 'middle'); put('lbl-m', u, x + 26, base + 50, 'middle').style.fontSize = '20px'; return { bar: K.s('rect', { x, width: 52, fill: `var(${c})`, 'fill-opacity': 0.75 }, svg), num: put('lbl-m', '', x + 26, 0, 'middle') }; }); s(`M${GX + 20} ${base}H${GX + 300}`, 2);
    const seed = mols.map((_, i) => ({ x: (i * 0.7549 + 0.1) % 1, y: (i * 0.5698 + 0.13) % 1, a: (i * 2.399) % 6.283, q: 0.7 + 0.6 * ((i * 0.29) % 1) })), tri = (u, L) => { const m = ((u % (2 * L)) + 2 * L) % (2 * L); return m < L ? m : 2 * L - m; };
    const show = K.readout(read, { T: 'температура', V: 'объём', p: 'давление', a: 'доля работы' });
    function calc() {
      const cv = st.i / 2 * NU * R;
      if (st.m === 0) return { T: T0 + st.Q / cv, V: V0, A: 0 };
      if (st.m === 1) { const d = st.Q / (cv + NU * R); return { T: T0 + d, V: V0 * (T0 + d) / T0, A: NU * R * d }; }
      return { T: T0, V: V0 * Math.exp(st.Q / (NU * R * T0)), A: st.Q };
    }
    function draw() {
      const c = calc(), w = c.V * SC, sp = 95 * Math.sqrt(c.T / 300), vals = [st.Q, st.Q - c.A, c.A];
      mols.forEach((o, i) => { const q = seed[i], u = sp * q.q * st.t; o.setAttribute('cx', (BX + 9 + tri(q.x * (w - 18) + Math.cos(q.a) * u, w - 18)).toFixed(1)); o.setAttribute('cy', (BY + 9 + tri(q.y * (BH - 18) + Math.sin(q.a) * u, BH - 18)).toFixed(1)); });
      gas.setAttribute('width', w - 2); gas.setAttribute('fill-opacity', (0.4 * (c.T - T0) / 200).toFixed(3)); piston.setAttribute('x', BX + w); title.textContent = NAMES[st.m];
      heat.forEach((a, i) => { const x = BX + 26 + i * 34, L = 4 + st.Q * 0.15; a.set(x, BY + BH + 14 + L, x, BY + BH + 12); });
      cols.forEach((o, i) => { const h = Math.max(0, vals[i] * k); o.bar.setAttribute('y', base - h); o.bar.setAttribute('height', h); o.num.setAttribute('y', base - h - 10); o.num.textContent = `${K.f(vals[i], 0)} Дж`; });
      show({ T: `${K.f(c.T, 0)} К`, V: `${K.f(c.V, 1)} л`, p: `${K.f(NU * R * c.T / c.V, 0)} кПа`, a: st.Q ? `${K.f(c.A / st.Q * 100, 0)} %` : '—' });
    }
    let stop = () => {};
    K.slider(controls, { label: 'теплота', min: 0, max: 250, step: 10, value: 100, show: (x) => `${K.f(x, 0)} Дж` }, (x) => { stop(); st.Q = x; draw(); });
    K.slider(controls, { label: 'газ', min: 0, max: 2, step: 1, value: 1, show: (x) => ['гелий, i = 3', 'воздух, i = 5', 'водяной пар, i = 6'][x] }, (x) => { st.i = [3, 5, 6][x]; draw(); });
    ['V постоянен', 'p постоянно', 'T постоянна'].forEach((n, m) => K.button(buttons, n, () => { stop(); st.m = m; const Q1 = 200, t0 = st.t; stop = K.animate(TM * 1000, (q) => { st.t = t0 + TM * q; st.Q = Q1 * Math.min(1, q * 2.4); draw(); }); }));
    draw();
  };
})(window);

// Вспышка посередине вагона: из вагона свет доходит до стенок вместе, с перрона нет.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS.flash = function (el) {
    const W = 720, H = 400, L0 = 320, HW = 84, YA = 40, YB = 226, XC = 220, C = 80;       // L0 — собственная длина вагона, C — пикселей света за секунду
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Вместе или по очереди',
      note: 'Лампа посередине вагона вспыхнула один раз. Сверху то, что происходит для пассажира, снизу то же самое для человека на перроне. Скорость света на обоих рисунках одна. Собственная длина вагона 30 м, для пассажира свет приходит к обеим стенкам через 50 нс.',
      w: W, h: H, aria: 'Вагон со вспышкой посередине: сверху вид из вагона, снизу с перрона, где вагон короче и движется вправо',
    });
    const st = { b: 0.5, t: 0 };
    const row = (y) => ({ box: K.s('rect', { y, height: HW, rx: 6, fill: 'var(--fig-soft)', 'fill-opacity': .16, stroke: 'var(--fig-ink)', 'stroke-width': 2.4 }, svg), beam: K.s('path', { fill: 'none', stroke: 'var(--fig-b)', 'stroke-width': 4 }, svg), lamp: K.s('line', { y1: y + 8, y2: y + HW - 8, stroke: 'var(--fig-soft)', 'stroke-width': 1.6, 'stroke-dasharray': '4 5' }, svg), hit: [0, 1].map(() => K.s('circle', { cy: y + HW / 2, r: 13, fill: 'var(--fig-c)', stroke: 'var(--fig-ink)', 'stroke-width': 1.8 }, svg)), y });
    const A = row(YA), B = row(YB), aV = K.arrow(svg, 'vec-u', 3.4), lV = K.label(svg, 'lbl-a', 'υ');
    K.s('line', { x1: 20, x2: 700, y1: YB + HW + 6, y2: YB + HW + 6, stroke: 'var(--fig-ink)', 'stroke-width': 1.8 }, svg);
    const cap = (y, s) => { const l = K.label(svg, 'lbl-m', s); l.setAttribute('x', 24); l.setAttribute('y', y); }; cap(YA + HW + 30, 'в вагоне'); cap(YB + HW + 34, 'с перрона');
    const show = K.readout(read, { g: 'лоренц-фактор γ', r: 'перрон: свет у задней стенки', f: 'перрон: у передней', d: 'перрон: разница' });
    function draw() {
      const G = 1 / Math.sqrt(1 - st.b ** 2), L = L0 / G, tA = L0 / 2 / C, tr = L / 2 / C / (1 + st.b), tf = L / 2 / C / (1 - st.b), T = Math.max(tA, tf) * 1.06, t = st.t * T;
      const put = (R, half, x, xs, t1, t2) => { // xs — где была вспышка; луч останавливается у стенки
        R.box.setAttribute('x', x - half); R.box.setAttribute('width', 2 * half); R.lamp.setAttribute('x1', x); R.lamp.setAttribute('x2', x);
        const y = R.y + HW / 2, a = xs - C * Math.min(t, t1), b = xs + C * Math.min(t, t2), l = t >= t1 ? x - half : a, rr = t >= t2 ? x + half : b;
        R.beam.setAttribute('d', t > 0 ? `M${l} ${y}H${rr}` : ''); R.hit[0].setAttribute('cx', x - half); R.hit[1].setAttribute('cx', x + half); R.hit[0].setAttribute('opacity', t >= t1 ? 1 : 0); R.hit[1].setAttribute('opacity', t >= t2 ? 1 : 0);
      };
      put(A, L0 / 2, XC, XC, tA, tA); const x = XC + st.b * C * t; put(B, L / 2, x, XC, tr, tf);
      if (st.b > .05) { aV.set(x + L / 2 + 14, YB + 18, x + L / 2 + 14 + 70 * st.b, YB + 18); lV.setAttribute('x', x + L / 2 + 22 + 70 * st.b); lV.setAttribute('y', YB + 24); lV.setAttribute('opacity', 1); } else { aV.hide(); lV.setAttribute('opacity', 0); }
      const ns = (q) => `${K.f(q / (L0 / C) * 100, 0)} нс`; // вагон длиной 30 м: свет проходит его за 100 нс
      show({ g: K.f(G, 2), r: ns(tr), f: ns(tf), d: ns(tf - tr) });
    }
    let stop = () => {};
    K.slider(controls, { label: 'скорость вагона', min: 0, max: 0.7, step: 0.05, value: st.b, show: (x) => `${K.f(x, 2)} c` }, (x) => { stop(); st.b = x; st.t = 0; draw(); });
    K.button(buttons, 'Вспышка', () => { stop(); stop = K.animate(6500, (k) => { st.t = k; draw(); }); });
    K.button(buttons, 'Сначала', () => { stop(); st.t = 0; draw(); });
    draw();
  };
})(window);

// Маятник Фуко: как поворачивается плоскость качаний на разных широтах.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  const DAY = 23.934, SW = 36;                                          // звёздные сутки, ч; качаний за сутки на рисунке

  g.DEMOS.foucault = function (el) {
    const W = 720, H = 400, GX = 170, GY = 200, GR = 118, CX = 520, CY = 190, CR = 150;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Маятник Фуко',
      note: 'Слева Земля и место, где подвешен маятник. Справа его след на полу, вид сверху. Поставь полюс, экватор, свою широту и пусти сутки. Настоящий маятник за сутки качнётся тысячи раз, здесь показано 36.',
      w: W, h: H, aria: 'Земля с отмеченной широтой и след маятника Фуко на полу',
    });
    const st = { f: 60, k: 0 };
    K.s('circle', { cx: GX, cy: GY, r: GR, fill: 'var(--fig-soft)', 'fill-opacity': .25, stroke: 'var(--fig-ink)', 'stroke-width': 2.2 }, svg);
    K.s('line', { x1: GX, y1: GY - GR - 40, x2: GX, y2: GY + GR + 40, stroke: 'var(--fig-d)', 'stroke-width': 1.8, 'stroke-dasharray': '7 5' }, svg);
    K.s('ellipse', { cx: GX, cy: GY, rx: GR, ry: 16, fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 1.4 }, svg);
    const par = K.s('ellipse', { cx: GX, fill: 'none', stroke: 'var(--fig-a)', 'stroke-width': 1.8, 'stroke-dasharray': '4 5' }, svg), spot = K.s('circle', { r: 7, fill: 'var(--fig-a)', stroke: 'var(--fig-ink)', 'stroke-width': 1.6 }, svg);
    const aW = K.arrow(svg, 'vec-n', 2.6), aZ = K.arrow(svg, 'vec-n', 4), lW = K.label(svg, 'lbl-d', 'ω'), lZ = K.label(svg, 'lbl-d', 'ω sin φ');
    K.s('circle', { cx: CX, cy: CY, r: CR, fill: 'var(--fig-soft)', 'fill-opacity': .12, stroke: 'var(--fig-ink)', 'stroke-width': 2 }, svg);
    for (let i = 0; i < 24; i++) { const a = (i * Math.PI) / 12; K.s('line', { x1: CX + CR * Math.cos(a), y1: CY + CR * Math.sin(a), x2: CX + (CR + 9) * Math.cos(a), y2: CY + (CR + 9) * Math.sin(a), stroke: 'var(--fig-soft)', 'stroke-width': 2 }, svg); }
    const first = K.s('line', { x1: CX - CR, y1: CY, x2: CX + CR, y2: CY, stroke: 'var(--fig-soft)', 'stroke-width': 1.6, 'stroke-dasharray': '5 6' }, svg);
    const trace = K.s('path', { fill: 'none', stroke: 'var(--fig-a)', 'stroke-width': 2, 'stroke-opacity': .8 }, svg), now = K.s('line', { stroke: 'var(--fig-d)', 'stroke-width': 3 }, svg), bob = K.s('circle', { r: 10, fill: 'var(--fig-a)', stroke: 'var(--fig-ink)', 'stroke-width': 1.8 }, svg);
    const c1 = K.label(svg, 'lbl-m', 'пол под маятником'); c1.setAttribute('x', CX); c1.setAttribute('y', H - 14); c1.setAttribute('text-anchor', 'middle');
    const show = K.readout(read, { t: 'прошло', a: 'плоскость повернулась', s: 'за час', T: 'полный оборот' });
    const S = () => Math.sin((st.f * Math.PI) / 180);
    const ang = (k) => -2 * Math.PI * S() * k;                          // по часовой стрелке в Северном полушарии
    const at = (k) => { const q = CR * 0.94 * Math.cos(2 * Math.PI * SW * k), a = ang(k); return [CX + q * Math.cos(a), CY - q * Math.sin(a)]; };
    function draw() {
      const f = (st.f * Math.PI) / 180, x = GX + GR * Math.cos(f), y = GY - GR * Math.sin(f);
      par.setAttribute('cy', y); par.setAttribute('rx', Math.max(0.1, GR * Math.cos(f))); par.setAttribute('ry', Math.max(0.1, 16 * Math.cos(f))); spot.setAttribute('cx', x); spot.setAttribute('cy', y);
      aW.set(x, y, x, y - 62); lW.setAttribute('x', x - 20); lW.setAttribute('y', y - 46); const z = 62 * Math.sin(f);
      if (z > 9) { aZ.set(x, y, x + z * Math.cos(f), y - z * Math.sin(f)); lZ.setAttribute('opacity', 1); lZ.setAttribute('x', x + z * Math.cos(f) + 10); lZ.setAttribute('y', y - z * Math.sin(f) + 10); } else { aZ.hide(); lZ.setAttribute('opacity', 0); }
      const n = Math.max(1, Math.round(st.k * SW * 24)); let d = ''; for (let i = 0; i <= n; i++) { const p = at((st.k * i) / n); d += `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`; } trace.setAttribute('d', d);
      const a = ang(st.k), p = at(st.k); now.setAttribute('x1', CX - CR * Math.cos(a)); now.setAttribute('y1', CY + CR * Math.sin(a)); now.setAttribute('x2', CX + CR * Math.cos(a)); now.setAttribute('y2', CY - CR * Math.sin(a)); bob.setAttribute('cx', p[0]); bob.setAttribute('cy', p[1]);
      show({ t: `${K.f(st.k * DAY, 1)} ч`, a: `${K.f(360 * S() * st.k, 0)}°`, s: `${K.f((360 * S()) / DAY, 1)}°`, T: S() < 0.01 ? 'никогда' : `${K.f(DAY / S(), 1)} ч` });
    }
    let stop = () => {};
    K.slider(controls, { label: 'северная широта φ', min: 0, max: 90, step: 1, value: st.f, show: (x) => `${K.f(x, 0)}°` }, (x) => { stop(); st.f = x; st.k = 0; draw(); });
    K.button(buttons, 'Пустить сутки', () => { stop(); stop = K.animate(12000, (k) => { st.k = k; draw(); }); });
    K.button(buttons, 'Сначала', () => { stop(); st.k = 0; draw(); });
    draw();
  };
})(window);

// Одна молекула среди неподвижных: путь, удары и средний пробег. Плоская модель.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['free-path'] = function (el) {
    const W = 720, H = 400, BX = 20, BY = 20, BW = 680, BH = 300;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Путь от удара до удара',
      note: 'Яркая молекула летит среди остальных (для простоты они стоят и всё плоское). Предскажи: что сильнее укоротит пробег — вдвое больше молекул или вдвое больший диаметр? А если ускорить молекулу? На плоскости молекула заметает полосу шириной 2d, поэтому оба способа укорачивают пробег одинаково. В объёме вместо полосы труба сечением πd², и двойной диаметр сократит пробег вчетверо.',
      w: W, h: H, aria: 'Молекула движется ломаным путём между неподвижными молекулами',
    });
    const st = { n: 40, d: 16, v: 1 };
    K.s('rect', { x: BX, y: BY, width: BW, height: BH, fill: 'none', stroke: 'var(--fig-ink)', 'stroke-width': 2.4 }, svg);
    const field = K.s('g', {}, svg), trail = K.s('path', { d: '', fill: 'none', stroke: 'var(--fig-a)', 'stroke-width': 2, 'stroke-opacity': 0.7 }, svg), me = K.s('circle', { r: 8, fill: 'var(--fig-a)' }, svg), marks = K.s('g', {}, svg);
    const l = K.label(svg, 'lbl-m', 'красные точки — места ударов'); l.setAttribute('x', BX); l.setAttribute('y', BY + BH + 34);
    const show = K.readout(read, { z: 'ударов', s: 'пройдено', m: 'средний пробег', f: 'по формуле' });
    let S = [], p, pts, hits, len;
    let seed = 9; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    function reset() {
      seed = 9; S = []; let guard = 0;
      while (S.length < st.n && guard++ < 6000) { const x = BX + 20 + rnd() * (BW - 40), y = BY + 20 + rnd() * (BH - 40); if (Math.hypot(x - 60, y - 60) < st.d + 6 || S.some((q) => Math.hypot(q[0] - x, q[1] - y) < st.d + 2)) continue; S.push([x, y]); }
      field.replaceChildren(); marks.replaceChildren(); S.forEach(([x, y]) => K.s('circle', { cx: x, cy: y, r: st.d / 2, fill: 'var(--fig-soft)', 'fill-opacity': 0.55 }, field));
      me.setAttribute('r', st.d / 2); p = { x: 60, y: 60, a: 0.6 }; pts = [[60, 60]]; hits = 0; len = 0; draw();
    }
    function step(ds) {
      p.x += Math.cos(p.a) * ds; p.y += Math.sin(p.a) * ds; len += ds;
      const r = st.d / 2; let wall = false; if (p.x < BX + r || p.x > BX + BW - r) { p.a = Math.PI - p.a; p.x = Math.max(BX + r, Math.min(BX + BW - r, p.x)); wall = true; } if (p.y < BY + r || p.y > BY + BH - r) { p.a = -p.a; p.y = Math.max(BY + r, Math.min(BY + BH - r, p.y)); wall = true; } if (wall) pts.push([p.x, p.y]);
      for (const [x, y] of S) { const dx = p.x - x, dy = p.y - y, q = Math.hypot(dx, dy); if (q < st.d) { const nx = dx / q, ny = dy / q, c = Math.cos(p.a) * nx + Math.sin(p.a) * ny; if (c < 0) { const vx = Math.cos(p.a) - 2 * c * nx, vy = Math.sin(p.a) - 2 * c * ny; p.a = Math.atan2(vy, vx); p.x = x + nx * st.d; p.y = y + ny * st.d; hits++; pts.push([p.x, p.y]); if (hits < 160) K.s('circle', { cx: p.x, cy: p.y, r: 3, fill: 'var(--fig-c)' }, marks); } } }
    }
    function draw() {
      trail.setAttribute('d', pts.slice(-60).concat([[p.x, p.y]]).map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('')); me.setAttribute('cx', p.x); me.setAttribute('cy', p.y);
      const free = (BW - st.d) * (BH - st.d); // площадь, доступная центру молекулы; формула для разреженного газа
      show({ z: String(hits), s: `${K.f(len, 0)} точек`, m: hits > 4 ? `${K.f(len / hits, 0)} точек` : '—', f: `${K.f(free / (2 * st.d * S.length), 0)} точек` });
    }
    let stop = () => {};
    K.slider(controls, { label: 'молекул', min: 10, max: 80, step: 10, value: st.n, show: (x) => K.f(x, 0) }, (x) => { stop(); st.n = x; reset(); });
    K.slider(controls, { label: 'диаметр', min: 8, max: 24, step: 4, value: st.d, show: (x) => K.f(x, 0) }, (x) => { stop(); st.d = x; reset(); });
    K.slider(controls, { label: 'скорость', min: 0.5, max: 3, step: 0.5, value: st.v, show: (x) => `×${K.f(x, 1)}` }, (x) => { stop(); st.v = x; reset(); });
    K.button(buttons, 'Пуск', () => { stop(); reset(); const all = 9000 * st.v; stop = K.animate(20000, (k) => { while (len + 2 < k * all) step(2); draw(); }); });
    K.button(buttons, 'Остановить', () => { stop(); });
    reset();
  };
})(window);

// Круглое отверстие и плоская волна: зоны Френеля в отверстии, сумма векторов, рассчитанная картина на экране.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  const J = Array.from({ length: 1301 }, (_, i) => { let s = 0; for (let k = 0; k < 90; k++) s += Math.cos(i / 10 * Math.sin(Math.PI * (k + 0.5) / 90)); return s / 90; }); // J0(x) с шагом 0,1
  const J0 = (x) => { const u = Math.min(1299, x * 10), i = Math.floor(u); return J[i] + (J[i + 1] - J[i]) * (u - i); };
  g.DEMOS['fresnel-zones'] = function (el) {
    const W = 720, H = 440, CY = 122, MM = 50, EPS = 0.05, NR = 50, G0 = 408, GH = 26; // MM пикселей на миллиметр
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Открывай зоны по одной',
      note: 'Медленно увеличивай отверстие и смотри на центр экрана. Останови, когда он почернеет, и сосчитай открытые зоны. Потом оставь отверстие и двигай экран.',
      w: W, h: H, aria: 'Зоны Френеля в отверстии, векторная диаграмма и картина на экране',
    });
    const st = { r: 1, b: 2, l: 550 };
    const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; };
    const ln = (c, w, da) => K.s('path', Object.assign({ fill: 'none', stroke: `var(--fig-${c})`, 'stroke-width': w, 'stroke-linecap': 'round' }, da ? { 'stroke-dasharray': da } : {}), svg);
    const rings = Array.from({ length: 26 }, () => K.s('circle', { cx: 120, cy: CY }, svg)), rim = K.s('circle', { cx: 120, cy: CY, fill: 'none', stroke: 'var(--fig-ink)', 'stroke-width': 3 }, svg), arc = ln('a', 2.6), vec = K.arrow(svg, 'vec-u', 4), pat = Array.from({ length: NR }, (_, i) => K.s('circle', { cx: 600, cy: CY, r: (i + 0.5) * 2.1, fill: 'none', 'stroke-width': 2.6 }, svg));
    ['отверстие', 'векторы', 'экран'].forEach((t, i) => put(t, 120 + i * 240, 252)); ln('ink', 2).setAttribute('d', `M40 ${G0}H700M40 ${G0}V286`); ln('c', 1.8, '7 6').setAttribute('d', `M40 ${G0 - GH}H700`); const gr = ln('a', 3), pt = K.s('circle', { r: 7, fill: 'var(--fig-c)' }, svg); put('в центре', 50, 296, 'start'); [2, 4, 6].forEach((m) => put(String(m), 40 + m * 90, 434));
    const show = K.readout(read, { m: 'открыто зон', i: 'в центре против открытой волны', r: 'радиус первой зоны' });
    const z = (m) => { const e = Math.exp(-EPS * m); return [1 - e * Math.cos(Math.PI * m), -e * Math.sin(Math.PI * m)]; }, I = (m) => { const [a, b] = z(m); return a * a + b * b; };
    function draw() {
      const r1 = Math.sqrt(st.l * 1e-6 * st.b * 1e3), m = (st.r / r1) ** 2;
      rings.forEach((c, i) => { const k = 26 - i, a = Math.sqrt(k - 1) * r1; c.setAttribute('r', a < st.r ? Math.min(st.r, Math.sqrt(k) * r1) * MM : 0); c.setAttribute('fill', k % 2 ? 'var(--fig-a)' : 'var(--fig-b)'); c.setAttribute('fill-opacity', 1); }); rim.setAttribute('r', st.r * MM);
      let d = ''; const n = Math.max(8, Math.ceil(m * 40)), Q = 44, O = [360, CY + 44], p = (u) => { const [a, b] = z(u); return [O[0] - Q * b, O[1] - Q * a]; }; for (let i = 0; i <= n; i++) { const [x, y] = p(m * i / n); d += `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`; } arc.setAttribute('d', d); vec.set(O[0], O[1], ...p(m));
      const c = K.rgb(st.l), N = 70; pat.forEach((e, i) => { const q = (i + 0.5) * 2.1 / MM / st.r; let a = 0, b = 0; for (let k = 0; k < N; k++) { const s = (k + 0.5) / N, w = J0(2 * Math.PI * m * q * s) * s / N, f = Math.PI * m * s * s; a += w * Math.cos(f); b += w * Math.sin(f); } const v = 4 * Math.PI * Math.PI * m * m * (a * a + b * b); e.setAttribute('stroke', K.css(c.map((u) => u * v / 4))); });
      d = ''; for (let i = 0; i <= 330; i++) { const u = i / 45; d += `${i ? 'L' : 'M'}${(40 + u * 90).toFixed(1)} ${(G0 - GH * I(u)).toFixed(1)}`; } gr.setAttribute('d', d); pt.setAttribute('cx', 40 + Math.min(7.3, m) * 90); pt.setAttribute('cy', G0 - GH * I(m)); show({ m: K.f(m, 2), i: `в ${K.f(I(m), 2)} раза`, r: `${K.f(r1, 2)} мм` });
    }
    let stop = () => {}; const s1 = K.slider(controls, { label: 'радиус отверстия', min: 0.1, max: 2, step: 0.01, value: st.r, show: (x) => `${K.f(x, 2)} мм` }, (x) => { stop(); st.r = x; draw(); });
    K.slider(controls, { label: 'до экрана', min: 1, max: 6, step: 0.05, value: st.b, show: (x) => `${K.f(x, 2)} м` }, (x) => { stop(); st.b = x; draw(); });
    K.slider(controls, { label: 'длина волны', min: 420, max: 680, step: 5, value: st.l, show: (x) => `${K.f(x, 0)} нм` }, (x) => { stop(); st.l = x; draw(); });
    K.button(buttons, 'Раскрыть отверстие', () => { stop(); stop = K.animate(11000, (k) => { st.r = 0.1 + 1.9 * k; s1.set(st.r); draw(); }); });
    draw();
  };
})(window);

// Ящик тянут по полу: трение покоя подстраивается под тягу, потом срыв и трение скольжения.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  const G = 9.81, FMAX = 40, TPULL = 6;       // наибольшая тяга, Н, и время плавного нарастания, с

  g.DEMOS['friction-pull'] = function (el) {
    const W = 720, H = 520, FLOOR = 178, CX = 330;
    const X0 = 96, Y0 = 470, KX = 14.4, KY = 5;   // график: начало и пиксели на ньютон
    const KF = 4.2;                               // стрелки сил: пикселей на ньютон
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Ящик на полу: когда трение сдаётся',
      note: 'Двигай ползунок тяги и следи за трением: пока ящик стоит, оно ровно такое же. Каждое положение ползунка показывает новый опыт с неподвижного ящика. Потом нажми «Тянуть всё сильнее» и поймай момент срыва. Положи в ящик груз и посмотри, что станет с пределом.',
      w: W, h: H, aria: 'Ящик на полу тянут горизонтальной силой, показаны тяга и трение, внизу график силы трения от тяги',
    });
    const st = { F: 10, m: 4, mu0: 0.5, mu: 0.4, x: 0 };

    K.s('line', { x1: 0, y1: FLOOR, x2: W, y2: FLOOR, stroke: 'var(--fig-ink)', 'stroke-width': 2 }, svg);
    const floor = K.s('g', { stroke: 'var(--fig-soft)', 'stroke-width': 1.6 }, svg);
    for (let i = -1; i < 20; i++) K.s('line', { x1: i * 40, y1: FLOOR + 14, x2: i * 40 + 12, y2: FLOOR + 2 }, floor);
    const crate = K.s('rect', { rx: 4, fill: 'var(--fig-soft)', 'fill-opacity': .4, stroke: 'var(--fig-ink)', 'stroke-width': 2 }, svg);
    const mass = K.label(svg, '', ''); mass.setAttribute('x', CX); mass.setAttribute('text-anchor', 'middle');
    const aF = K.arrow(svg, 'vec-t', 3.4), aT = K.arrow(svg, 'vec-u', 3.4), aA = K.arrow(svg, 'vec-a', 2.8);
    const L = { F: K.label(svg, 'lbl-b', 'F'), T: K.label(svg, 'lbl-a', 'трение'), a: K.label(svg, 'lbl-c', 'a') };
    const verdict = K.label(svg, 'lbl-m', ''); verdict.setAttribute('x', 20); verdict.setAttribute('y', 30);

    // график трения от тяги
    const axis = { stroke: 'var(--fig-soft)', 'stroke-width': 1.4 };
    K.s('line', { x1: X0, y1: Y0, x2: X0 + FMAX * KX + 14, y2: Y0, ...axis }, svg);
    K.s('line', { x1: X0, y1: Y0, x2: X0, y2: Y0 - 212, ...axis }, svg);
    for (const n of [10, 20, 30, 40]) {
      K.s('line', { x1: X0 + n * KX, y1: Y0 - 4, x2: X0 + n * KX, y2: Y0 + 4, ...axis }, svg);
      K.s('line', { x1: X0 - 4, y1: Y0 - n * KY, x2: X0 + 4, y2: Y0 - n * KY, ...axis }, svg);
      const lx = K.label(svg, 'lbl-m', String(n)); lx.setAttribute('x', X0 + n * KX); lx.setAttribute('y', Y0 + 26); lx.setAttribute('text-anchor', 'middle');
      const ly = K.label(svg, 'lbl-m', String(n)); ly.setAttribute('x', X0 - 12); ly.setAttribute('y', Y0 - n * KY + 6); ly.setAttribute('text-anchor', 'end');
    }
    const gy = K.label(svg, 'lbl-a', 'трение, Н'); gy.setAttribute('x', X0 + 10); gy.setAttribute('y', Y0 - 214);
    const gx = K.label(svg, 'lbl-b', 'тяга F, Н'); gx.setAttribute('x', X0 + FMAX * KX); gx.setAttribute('y', Y0 - 12); gx.setAttribute('text-anchor', 'end');
    const law = K.s('path', { fill: 'none', stroke: 'var(--fig-a)', 'stroke-width': 3 }, svg);
    const drop = K.s('line', { stroke: 'var(--fig-a)', 'stroke-width': 1.6, 'stroke-dasharray': '4 4' }, svg);
    const guide = K.s('path', { fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 1, 'stroke-dasharray': '4 4' }, svg);
    const point = K.s('circle', { r: 7, fill: 'var(--fig-ink)' }, svg);
    const show = K.readout(read, { T: 'трение =', lim: 'предел μ₀N =', sl: 'скольжение μN =', a: 'a =' });

    function state(F) {
      const N = st.m * G, lim = st.mu0 * N, sl = st.mu * N, slip = F > lim;
      return { lim, sl, slip, T: slip ? sl : F, a: slip ? (F - sl) / st.m : 0 };
    }

    function draw() {
      const r = state(st.F), half = 34 + st.m * 5, h = 44 + st.m * 7, top = FLOOR - h;
      crate.setAttribute('x', CX - half); crate.setAttribute('y', top); crate.setAttribute('width', 2 * half); crate.setAttribute('height', h);
      mass.textContent = `${K.f(st.m, 1)} кг`; mass.setAttribute('y', FLOOR - h / 2 + 6);
      floor.setAttribute('transform', `translate(${-((st.x * 40) % 40)} 0)`);     // пол уезжает назад, ящик остаётся в кадре
      const y = FLOOR - h / 2, fEnd = CX + half + st.F * KF, tEnd = CX - half - r.T * KF;
      aF.set(CX + half, y, fEnd, y); aT.set(CX - half, FLOOR - 7, tEnd, FLOOR - 7);
      L.F.setAttribute('x', Math.max(CX + half + 6, fEnd - 16)); L.F.setAttribute('y', y - 12); L.F.setAttribute('visibility', st.F > 0 ? 'visible' : 'hidden');
      L.T.setAttribute('x', CX - half - 8); L.T.setAttribute('y', FLOOR - 20); L.T.setAttribute('text-anchor', 'end'); L.T.setAttribute('visibility', r.T > 0 ? 'visible' : 'hidden');
      const al = r.slip ? 16 + r.a * 7 : 0;
      aA.set(CX - al / 2, top - 16, CX + al / 2, top - 16);
      L.a.setAttribute('x', CX + al / 2 + 8); L.a.setAttribute('y', top - 10); L.a.setAttribute('visibility', r.slip ? 'visible' : 'hidden');
      verdict.textContent = r.slip ? 'скользит: трение больше не растёт' : st.F > 0 ? 'стоит: трение равно тяге' : 'не тянут: трения нет';

      const px = (F) => X0 + F * KX, py = (T) => Y0 - T * KY, lim = Math.min(r.lim, FMAX);
      law.setAttribute('d', `M${px(0)} ${py(0)} L${px(lim)} ${py(lim)}${r.lim < FMAX ? ` M${px(r.lim)} ${py(r.sl)} L${px(FMAX)} ${py(r.sl)}` : ''}`);
      if (r.lim < FMAX) { drop.setAttribute('visibility', 'visible'); drop.setAttribute('x1', px(lim)); drop.setAttribute('x2', px(lim)); drop.setAttribute('y1', py(lim)); drop.setAttribute('y2', py(r.sl)); }
      else drop.setAttribute('visibility', 'hidden');
      guide.setAttribute('d', `M${px(st.F)} ${Y0} V${py(r.T)} H${X0}`);
      point.setAttribute('cx', px(st.F)); point.setAttribute('cy', py(r.T));
      show({ T: `${K.f(r.T, 1)} Н`, lim: `${K.f(r.lim, 1)} Н`, sl: `${K.f(r.sl, 1)} Н`, a: `${K.f(r.a)} м/с²` });
    }

    let stop = () => {};
    const on = (key) => (x) => { stop(); st[key] = x; draw(); };
    const sF = K.slider(controls, { label: 'тяга F', min: 0, max: FMAX, step: 0.5, value: st.F, show: (x) => `${K.f(x, 1)} Н` }, on('F'));
    K.slider(controls, { label: 'масса ящика m', min: 1, max: 6, step: 0.5, value: st.m, show: (x) => `${K.f(x, 1)} кг` }, on('m'));
    const s0 = K.slider(controls, { label: 'трение покоя μ₀', min: 0.1, max: 0.6, step: 0.05, value: st.mu0, show: (x) => K.f(x) },
      (x) => { stop(); st.mu0 = x; if (st.mu > x) { st.mu = x; s1.set(x); } draw(); });
    const s1 = K.slider(controls, { label: 'трение скольжения μ', min: 0.1, max: 0.6, step: 0.05, value: st.mu, show: (x) => K.f(x) },
      (x) => { stop(); st.mu = x; if (st.mu0 < x) { st.mu0 = x; s0.set(x); } draw(); });
    K.button(buttons, 'Тянуть всё сильнее', () => {
      stop();
      const c = FMAX / TPULL, r = state(0), t1 = r.lim / c;            // тяга F = ct, срыв в момент t1
      const tEnd = Math.min(TPULL, t1 + 2.2);                          // после срыва показываем ещё пару секунд
      stop = K.animate(tEnd * 1000, (k) => {
        const t = k * tEnd, u = Math.max(0, t - t1);
        st.F = c * t; sF.set(st.F);
        // после срыва m dv/dt = ct − μN; интегрируем дважды
        st.x = u ? ((c * t1 - r.sl) * u * u / 2 + c * u * u * u / 6) / st.m : 0;
        draw();
      });
    });
    K.button(buttons, 'Отпустить', () => { stop(); st.F = 0; st.x = 0; sF.set(0); draw(); });
    draw();
  };
})(window);

// Лавина в воздухе и условие самостоятельного разряда. Коэффициент ионизации по формуле Таунсенда для воздуха. Ниже 80 Па кривая качественная: там формула уже неточна.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['gas-avalanche'] = function (el) {
    const W = 720, H = 440, X0 = 60, X1 = 660, Y0 = 40, Y1 = 170, GX = 90, GY = 390, GW = 560, GH = 150, PS = [30, 50, 80, 110, 150, 200, 300, 500, 800, 1200, 2000], UM = 1500, S = 0.01;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Загорится или погаснет',
      note: 'Зазор 1 см, в нём воздух. Пусти один электрон и посмотри, вернут ли ионы на катод замену. Предскажи: при каком давлении газ пробить легче всего? Почему в сильно разрежённом газе лавина есть, а разряд не зажигается? Обратный путь ионов показан ускоренно, на деле он дольше в сотни раз.',
      w: W, h: H, aria: 'Лавина электронов между катодом и анодом, внизу кривая напряжения зажигания в зависимости от давления',
    });
    const st = { U: 500, i: 4 }, put = (t, x, y, a = 'middle', c = 'lbl-m') => { const l = K.label(svg, c, t); l.setAttribute('x', x); l.setAttribute('y', y); l.setAttribute('text-anchor', a); return l; };
    const D = 0.01, alpha = (p, U) => 11.25 * p * Math.exp(-273.8 * p * D / U), gain = (p, U) => Math.exp(Math.min(18, alpha(p, U) * D)), Ub = (p) => { const q = Math.log(11.25 * p * D / Math.log(1 + 1 / S)); return q > 0 ? 273.8 * p * D / q : Infinity; };
    const glow = K.s('rect', { x: X0, y: Y0, width: X1 - X0, height: Y1 - Y0, rx: 10, fill: 'var(--fig-a)', 'fill-opacity': 0 }, svg); K.s('rect', { x: X0 - 10, y: Y0, width: 10, height: Y1 - Y0, rx: 3, fill: 'var(--fig-b)' }, svg); K.s('rect', { x: X1, y: Y0, width: 10, height: Y1 - Y0, rx: 3, fill: 'var(--fig-c)' }, svg); put('катод', X0 - 10, Y0 - 12, 'start'); put('анод', X1 + 10, Y0 - 12, 'end');
    const MAX = 48, ys = (i) => (i ? Y0 + 10 + ((i * 0.618) % 1) * (Y1 - Y0 - 20) : (Y0 + Y1) / 2), ions = Array.from({ length: MAX }, () => K.s('circle', { r: 5, fill: 'var(--fig-c)', visibility: 'hidden' }, svg)), els = Array.from({ length: MAX }, () => K.s('circle', { r: 4.5, fill: 'var(--fig-b)', visibility: 'hidden' }, svg));
    const lx = (p) => GX + Math.log(p / 30) / Math.log(2000 / 30) * GW, uy = (U) => GY - U / UM * GH;
    K.s('path', { d: `M${GX} ${GY - GH - 12}V${GY}H${GX + GW + 10}`, fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 2 }, svg); put('U, В', GX + 10, GY - GH - 8, 'start'); [500, 1000].forEach((v) => { K.s('path', { d: `M${GX - 5} ${uy(v)}H${GX + 5}`, stroke: 'var(--fig-soft)', 'stroke-width': 2 }, svg); put(v, GX - 10, uy(v) + 6, 'end'); }); [[100, '100'], [1000, '1000 Па']].forEach(([v, t]) => { K.s('path', { d: `M${lx(v)} ${GY - 5}V${GY + 5}`, stroke: 'var(--fig-soft)', 'stroke-width': 2 }, svg); put(t, lx(v), GY + 24); });
    let d = '', first = 1; for (let i = 0; i <= 240; i++) { const p = 30 * (2000 / 30) ** (i / 240), U = Ub(p); if (U > UM) continue; d += `${first ? 'M' : 'L'}${lx(p).toFixed(1)} ${uy(U).toFixed(1)}`; first = 0; } K.s('path', { d, fill: 'none', stroke: 'var(--fig-d)', 'stroke-width': 3.2 }, svg); const a1 = put('горит сам', lx(260), uy(1120)), a2 = put('гаснет', lx(700), uy(180)); a1.style.fill = 'var(--fig-a)'; a2.style.fill = 'var(--fig-b)';
    const dot = K.s('circle', { r: 8, fill: 'var(--fig-ink)' }, svg), show = K.readout(read, { n: 'придёт к аноду', s: 'новых с катода', b: 'напряжение зажигания', r: 'разряд' });
    const big = (x) => (x > 9999 ? 'больше 10 000' : K.f(x, x < 10 ? 1 : 0)), hide = () => { els.concat(ions).forEach((c) => c.setAttribute('visibility', 'hidden')); };
    function draw() {
      const p = PS[st.i], M = gain(p, st.U), q = S * (M - 1), b = Ub(p); dot.setAttribute('cx', lx(p)); dot.setAttribute('cy', uy(st.U)); hide(); glow.setAttribute('fill-opacity', 0);
      show({ n: big(M), s: q > 99 ? 'больше 100' : K.f(q, 2), b: b > 1e5 ? 'не зажжётся' : `${K.f(b, 0)} В`, r: q >= 1 ? 'горит сам' : 'погаснет' });
    }
    let stop = () => {};
    function run() { // один круг: лавина летит вправо, ионы едут влево; при q ≥ 1 круг повторяется
      stop(); hide(); const p = PS[st.i], M = gain(p, st.U), al = Math.log(M), q = S * (M - 1), n = Math.min(MAX, Math.round(M)), born = (i) => (M > MAX ? Math.log(1 + i * (M - 1) / MAX) : Math.log(1 + i)) / Math.max(0.001, al), rounds = q >= 1 ? 3 : 1;
      stop = K.animate(3000 * rounds, (k) => {
        const s = Math.min(rounds - 1e-6, k * rounds), r = Math.floor(s), u = s - r, a = Math.min(1, u / 0.45), v = Math.max(0, (u - 0.45) / 0.55), L = X1 - X0;
        if (k >= 1) { hide(); glow.setAttribute('fill-opacity', q >= 1 ? 0.3 : 0); return; }
        els.forEach((c, i) => { const vis = i < n && a >= Math.min(1, born(i)) && a < 1; c.setAttribute('visibility', vis ? 'visible' : 'hidden'); if (vis) { const x0 = Math.min(1, born(i)), y = i ? ys(i) : ys(0), back = Math.min(1, (a - x0) * 5); c.setAttribute('cx', (X0 + L * a).toFixed(1)); c.setAttribute('cy', ((Y0 + Y1) / 2 + (y - (Y0 + Y1) / 2) * back).toFixed(1)); } });
        ions.forEach((c, i) => { const x0 = Math.min(1, born(i)), x = x0 - v * 1.02, vis = i > 0 && i < n && a >= x0 && x > 0; c.setAttribute('visibility', vis ? 'visible' : 'hidden'); if (vis) { c.setAttribute('cx', (X0 + L * x).toFixed(1)); c.setAttribute('cy', ys(i).toFixed(1)); } });
        glow.setAttribute('fill-opacity', q >= 1 ? (0.1 * (r + 1) * Math.min(1, u * 3 + (r ? 1 : 0))).toFixed(2) : (0.1 * a * (1 - v)).toFixed(2));
      });
    }
    const sU = K.slider(controls, { label: 'напряжение', min: 100, max: UM, step: 20, value: st.U, show: (x) => `${K.f(x, 0)} В` }, (x) => { stop(); st.U = x; draw(); });
    const sP = K.slider(controls, { label: 'давление', min: 0, max: PS.length - 1, step: 1, value: st.i, show: (x) => `${K.f(PS[x], 0)} Па` }, (x) => { stop(); st.i = x; draw(); });
    const set = (U, i) => () => { stop(); st.U = U; st.i = i; sU.set(U); sP.set(i); draw(); run(); };
    K.button(buttons, 'Пустить электрон', run); K.button(buttons, 'Разрежённый газ', set(1500, 0)); K.button(buttons, 'Мало вольт', set(300, 6));
    draw();
  };
})(window);

// Процесс — прямая на диаграмме p–V. Справа температура газа вдоль этой прямой.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['gas-graphs'] = function (el) {
    const W = 720, H = 360, V1 = 10, V2 = 40, AX = 60, BX = 430, Y0 = 290, SV = 6.4, SP = 0.56, ST = 0.21, SV2 = 6.2;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Греется или остывает?',
      note: 'Моль газа расширяется от 10 до 40 литров по прямой. Сначала угадай, где он горячее всего, потом нажми «Пуск». Сделай начальное давление вчетверо больше конечного: газ вернётся к исходной температуре.',
      w: W, h: H, aria: 'Слева процесс на диаграмме давление — объём с изотермами, справа график температуры от объёма',
    });
    const st = { a: 320, b: 80, k: 0 };
    const s = (d, w, c = '--fig-ink', dash = '') => K.s('path', { d, fill: 'none', stroke: `var(${c})`, 'stroke-width': w, 'stroke-dasharray': dash, 'stroke-linejoin': 'round' }, svg);
    s(`M${AX} 40V${Y0}H${AX + 300}`, 2); s(`M${BX} 40V${Y0}H${BX + 270}`, 2);
    const put = (cls, t, x, y, a = 'start') => { const l = K.label(svg, cls, t); l.setAttribute('x', x); l.setAttribute('y', y); l.setAttribute('text-anchor', a); return l; };
    put('lbl-m', 'p, кПа', AX + 8, 34); put('lbl-m', 'V, л', AX + 300, Y0 + 44, 'end'); put('lbl-m', 'T, К', BX + 8, 34); put('lbl-m', 'V, л', BX + 270, Y0 + 44, 'end');
    for (const v of [10, 20, 30, 40]) { s(`M${AX + v * SV} ${Y0 - 4}v8M${BX + v * SV2} ${Y0 - 4}v8`, 2); put('lbl-m', String(v), AX + v * SV, Y0 + 24, 'middle'); put('lbl-m', String(v), BX + v * SV2, Y0 + 24, 'middle'); }
    for (const q of [200, 400]) { s(`M${AX - 4} ${Y0 - q * SP}h8`, 2); put('lbl-m', String(q), AX - 8, Y0 - q * SP + 6, 'end'); }
    for (const q of [500, 1000]) { s(`M${BX - 4} ${Y0 - q * ST}h8`, 2); put('lbl-m', String(q), BX - 8, Y0 - q * ST + 6, 'end'); }
    const X = (v) => AX + v * SV, Y = (p) => Y0 - p * SP, X2 = (v) => BX + v * SV2, Y2 = (T) => Y0 - T * ST;
    const isoD = (T) => { const c = 8.31 * T, a = Math.max(4, c / 430); let d = ''; for (let i = 0; i <= 60; i++) { const v = a + (45 - a) * i / 60; d += `${i ? 'L' : 'M'}${X(v).toFixed(1)} ${Y(c / v).toFixed(1)}`; } return d; };
    for (const T of [200, 400, 600, 800]) s(isoD(T), 1.3, '--fig-soft'); const iso = s('', 2.4, '--fig-c'), pr = s('', 4, '--fig-a'), tv = s('', 3, '--fig-a'), top = s('', 1.6, '--fig-d', '5 5');
    const p1 = K.s('circle', { r: 8, fill: 'var(--fig-c)' }, svg), p2 = K.s('circle', { r: 8, fill: 'var(--fig-c)' }, svg);
    const show = K.readout(read, { V: 'объём', p: 'давление', T: 'температура', w: 'сейчас газ', m: 'горячее всего при' });
    function draw() {
      const q = (st.b - st.a) / (V2 - V1), P = (v) => st.a + q * (v - V1), T = (v) => P(v) * v / 8.31, v = V1 + (V2 - V1) * st.k, vm0 = q < 0 ? (st.a - q * V1) / (-2 * q) : Infinity, vm = Math.min(V2, Math.max(V1, vm0)), dT = P(v) + q * v;
      pr.setAttribute('d', `M${X(V1)} ${Y(st.a)}L${X(V2)} ${Y(st.b)}`); iso.setAttribute('d', isoD(T(v)));
      let d = ''; for (let i = 0; i <= 60; i++) { const u = V1 + (V2 - V1) * i / 60; d += `${i ? 'L' : 'M'}${X2(u).toFixed(1)} ${Y2(T(u)).toFixed(1)}`; } tv.setAttribute('d', d); top.setAttribute('d', `M${X2(vm)} ${Y2(T(vm))}V${Y0}M${X(vm)} ${Y(P(vm))}V${Y0}`);
      p1.setAttribute('cx', X(v)); p1.setAttribute('cy', Y(P(v))); p2.setAttribute('cx', X2(v)); p2.setAttribute('cy', Y2(T(v)));
      show({ V: `${K.f(v, 1)} л`, p: `${K.f(P(v), 0)} кПа`, T: `${K.f(T(v), 0)} К`, w: Math.abs(dT) < 3 ? 'на вершине' : dT > 0 ? 'нагревается' : 'остывает', m: `${K.f(vm, 1)} л` });
    }
    let stop = () => {};
    K.slider(controls, { label: 'начальное давление', min: 100, max: 400, step: 10, value: st.a, show: (x) => `${K.f(x, 0)} кПа` }, (x) => { stop(); st.a = x; draw(); });
    K.slider(controls, { label: 'конечное давление', min: 20, max: 200, step: 10, value: st.b, show: (x) => `${K.f(x, 0)} кПа` }, (x) => { stop(); st.b = x; draw(); });
    K.button(buttons, 'Пуск', () => { stop(); stop = K.animate(7000, (k) => { st.k = k; draw(); }); });
    K.button(buttons, 'Сначала', () => { stop(); st.k = 0; draw(); });
    draw();
  };
})(window);

// Газ под поршнем: объём и температура ползунками, рядом точка на диаграмме p–V и её изотерма.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['gas-piston'] = function (el) {
    const W = 720, H = 380, BX = 40, BY = 70, BH = 200, SC = 56, GX = 440, GY = 300, GW = 250, GH = 240, NU = 0.1, TM = 14, N = 26;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Газ под поршнем',
      note: 'В цилиндре 0,1 моля газа. Уменьши объём вдвое при той же температуре и посмотри на давление. Потом верни объём и подними температуру. Число pV/T внизу не меняется, что бы ты ни делал.',
      w: W, h: H, aria: 'Слева цилиндр с молекулами и подвижным поршнем, справа диаграмма давление — объём с изотермой и точкой состояния',
    });
    const st = { V: 4, T: 300, t: 0 };
    const p = (V, T) => NU * 8.31 * T / V; // кПа при объёме в литрах
    const s = (d, w, c = '--fig-ink', dash = '') => K.s('path', { d, fill: 'none', stroke: `var(${c})`, 'stroke-width': w, 'stroke-dasharray': dash, 'stroke-linejoin': 'round' }, svg);
    s(`M${BX + 5.6 * SC} ${BY}H${BX}V${BY + BH}H${BX + 5.6 * SC}`, 4);
    const mols = Array.from({ length: N }, () => K.s('circle', { r: 6, fill: 'var(--fig-a)' }, svg));
    const seed = mols.map((_, i) => ({ x: (i * 0.7549 + 0.1) % 1, y: (i * 0.5698 + 0.13) % 1, a: (i * 2.399) % 6.283, q: 0.7 + 0.6 * ((i * 0.29) % 1) }));
    const piston = K.s('rect', { y: BY + 3, width: 14, height: BH - 6, fill: 'var(--fig-soft)', stroke: 'var(--fig-ink)', 'stroke-width': 2.4 }, svg), rod = s('', 6, '--fig-soft'), push = K.arrow(svg, 'vec-f', 4);
    s(`M${GX} ${GY - GH}V${GY}H${GX + GW}`, 2); const isoK = s('', 1.6, '--fig-soft', '5 5'), iso = s('', 3, '--fig-a'), dl = s('', 1.6, '--fig-d', '5 5'), pt = K.s('circle', { r: 8, fill: 'var(--fig-c)' }, svg);
    const put = (cls, t, x, y, a = 'start') => { const l = K.label(svg, cls, t); l.setAttribute('x', x); l.setAttribute('y', y); l.setAttribute('text-anchor', a); return l; };
    put('lbl-m', 'p, кПа', GX + 10, GY - GH + 14); put('lbl-m', 'V, л', GX + GW, GY + 40, 'end'); put('lbl-m', 'изотерма 300 К пунктиром', GX + GW, 364, 'end');
    for (let v = 1; v <= 5; v++) { s(`M${GX + v * 46} ${GY - 4}v8`, 2); put('lbl-m', String(v), GX + v * 46, GY + 22, 'middle'); }
    for (const q of [100, 300]) { s(`M${GX - 4} ${GY - q * 0.46}h8`, 2); put('lbl-m', String(q), GX - 10, GY - q * 0.46 + 6, 'end'); }
    const show = K.readout(read, { p: 'давление', V: 'объём', T: 'температура', c: 'pV/T' });
    const X = (v) => GX + v * 46, Y = (q) => GY - q * 0.46, tri = (u, L) => { const m = ((u % (2 * L)) + 2 * L) % (2 * L); return m < L ? m : 2 * L - m; };
    const curve = (T) => { let d = ''; for (let i = 0; i <= 60; i++) { const v = Math.max(1, p(1, T) / 510) + i * (5.2 - Math.max(1, p(1, T) / 510)) / 60; d += `${i ? 'L' : 'M'}${X(v).toFixed(1)} ${Y(p(v, T)).toFixed(1)}`; } return d; };
    function draw() {
      const w = st.V * SC, sp = 95 * Math.sqrt(st.T / 300), P = p(st.V, st.T);
      mols.forEach((o, i) => { const q = seed[i], u = sp * q.q * st.t; o.setAttribute('cx', (BX + 9 + tri(q.x * (w - 18) + Math.cos(q.a) * u, w - 18)).toFixed(1)); o.setAttribute('cy', (BY + 9 + tri(q.y * (BH - 18) + Math.sin(q.a) * u, BH - 18)).toFixed(1)); });
      piston.setAttribute('x', BX + w); rod.setAttribute('d', `M${BX + w + 14} ${BY + BH / 2}h36`); const L = 16 + P * 0.16; push.set(BX + w + 7 + L, BY - 22, BX + w + 7, BY - 22);
      iso.setAttribute('d', curve(st.T)); isoK.setAttribute('d', curve(300)); dl.setAttribute('d', `M${GX} ${Y(P)}H${X(st.V)}V${GY}`); pt.setAttribute('cx', X(st.V)); pt.setAttribute('cy', Y(P));
      show({ p: `${K.f(P, 0)} кПа`, V: `${K.f(st.V, 1)} л`, T: `${K.f(st.T, 0)} К`, c: `${K.f(P * st.V / st.T, 3)} Дж/К` });
    }
    let stop = () => {};
    K.slider(controls, { label: 'объём', min: 1, max: 5, step: 0.1, value: st.V, show: (x) => `${K.f(x, 1)} л` }, (x) => { st.V = x; draw(); });
    K.slider(controls, { label: 'температура', min: 150, max: 600, step: 10, value: st.T, show: (x) => `${K.f(x, 0)} К` }, (x) => { st.T = x; draw(); });
    K.button(buttons, 'Пуск', () => { stop(); const t0 = st.t; stop = K.animate(TM * 1000, (k) => { st.t = t0 + TM * k; draw(); }); });
    K.button(buttons, 'Остановить', () => { stop(); });
    draw();
  };
})(window);

// Поле сферы, шара, трубы и цилиндра: поверхность Гаусса растёт, график рисуется сам.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['gauss-bodies'] = function (el) {
    const W = 720, H = 400, C = [180, 195], R = 80, GX = 420, GY = 320, GW = 260, GH = 240, k9 = 9;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Поверхность растёт, поле меняется',
      note: 'Радиус тела 10 см. Веди ползунок от центра наружу. Предскажи, где поле самое сильное у сферы, у сплошного шара и у цилиндра. Что общего у графиков снаружи?',
      w: W, h: H, aria: 'Слева заряженное тело в разрезе и поверхность Гаусса, справа график поля от расстояния',
    });
    // показатель: шар 2, цилиндр 1; внутри: 0 — пусто, 1 — линейно
    const B = [['Сфера', 2, 0, 'шара радиусом r', 'Q = 10 нКл'], ['Шар', 2, 1, 'шара радиусом r', 'Q = 10 нКл'], ['Труба', 1, 0, 'цилиндра радиусом r', 'τ = 50 нКл/м'], ['Цилиндр', 1, 1, 'цилиндра радиусом r', 'τ = 50 нКл/м']], st = { b: 0, r: 5 };
    const Es = () => (B[st.b][1] === 2 ? k9 * 10 / 0.01 : 2 * k9 * 50 / 0.1); // поле у поверхности, В/м: у обоих 9 кВ/м
    const Ef = (r) => (r < 10 ? (B[st.b][2] ? Es() * r / 10 : 0) : Es() * (10 / r) ** B[st.b][1]);
    const put = (t, x, y, a = 'middle') => { const l = K.label(svg, 'lbl-m', t); l.setAttribute('x', x); l.setAttribute('y', y); l.setAttribute('text-anchor', a); return l; };
    const body = K.s('circle', { cx: C[0], cy: C[1], r: R, stroke: 'var(--fig-c)' }, svg), inn = K.s('circle', { cx: C[0], cy: C[1], fill: 'var(--fig-d)', 'fill-opacity': 0.35 }, svg), sf = K.s('circle', { cx: C[0], cy: C[1], fill: 'none', stroke: 'var(--fig-b)', 'stroke-width': 3, 'stroke-dasharray': '9 7' }, svg);
    const ar = Array.from({ length: 12 }, () => K.arrow(svg, 'vec-a', 3)), nm = put('', C[0], 386), ax = K.s('path', { fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 2, d: `M${GX} ${GY - GH - 20}V${GY}H${GX + GW + 14}` }, svg);
    const rr = K.s('path', { fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 1.6, 'stroke-dasharray': '5 6', d: `M${GX + 10 * GW / 24} ${GY}V${GY - GH}` }, svg), cv = K.s('path', { fill: 'none', stroke: 'var(--fig-a)', 'stroke-width': 3.4, 'stroke-linejoin': 'round' }, svg), dt = K.s('circle', { r: 8, fill: 'var(--fig-ink)' }, svg);
    put('R', GX + 10 * GW / 24, GY + 24); put('расстояние r', GX + GW, GY + 46, 'end'); put('E', GX - 12, GY - GH - 8, 'end'); ax.setAttribute('aria-hidden', 'true'); rr.setAttribute('aria-hidden', 'true');
    const show = K.readout(read, { r: 'радиус поверхности', q: 'доля заряда внутри', e: 'поле' });
    const X = (r) => GX + r * GW / 24, Y = (e) => GY - e / Es() * GH * 0.9;
    function draw() {
      const [n, , full, , ql] = B[st.b], r = st.r, e = Ef(r), px = r * 8;
      body.setAttribute('fill', 'var(--fig-c)'); body.setAttribute('fill-opacity', full ? 0.3 : 0); body.setAttribute('stroke-width', full ? 2 : 7); inn.setAttribute('r', full ? Math.min(px, R) : 0); sf.setAttribute('r', px);
      ar.forEach((a, i) => { const f = 2 * Math.PI * i / ar.length, L = 56 * e / Es(); if (L < 3) a.hide(); else a.set(C[0] + px * Math.cos(f), C[1] + px * Math.sin(f), C[0] + (px + L) * Math.cos(f), C[1] + (px + L) * Math.sin(f)); });
      nm.textContent = `${n.toLowerCase()}, ${ql}`;
      let d = `M${X(0)} ${Y(0)}`; if (full) d += `L${X(10)} ${Y(Es())}`; else d += `H${X(10)}M${X(10)} ${Y(Es())}`; for (let q = 10; q <= 24; q += 0.25) d += `L${X(q).toFixed(1)} ${Y(Ef(q)).toFixed(1)}`; cv.setAttribute('d', d);
      dt.setAttribute('cx', X(r)); dt.setAttribute('cy', Y(e));
      const part = r >= 10 ? 1 : full ? (r / 10) ** (B[st.b][1] + 1) : 0; show({ r: `${K.f(r, 1)} см`, q: `${K.f(part * 100, part < 0.1 && part > 0 ? 1 : 0)} %`, e: `${K.f(e / 1000, 2)} кВ/м` });
    }
    let stop = () => {};
    const sl = K.slider(controls, { label: 'радиус поверхности Гаусса', min: 0.5, max: 21, step: 0.5, value: st.r, show: (x) => `${K.f(x, 1)} см` }, (x) => { stop(); st.r = x; draw(); });
    B.forEach(([n], i) => K.button(buttons, n, () => { st.b = i; draw(); }));
    K.button(buttons, 'Провести от центра', () => { stop(); stop = K.animate(4200, (k) => { st.r = 0.5 + 20.5 * k; sl.set(st.r); draw(); }); });
    draw();
  };
})(window);

// Поток через замкнутую поверхность: двигаем заряд, меняем радиус, смотрим, сколько вошло и вышло.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['gauss-flux'] = function (el) {
    const W = 720, H = 420, M = 100, C = [330, 210], R0 = 15, E0 = 8.854e-12;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Что вошло и что вышло',
      note: 'Двигай заряды внутрь сферы и наружу. Предскажи: изменится ли полный поток, если сдвинуть заряд внутри? А если увеличить радиус с 0,8 до 1,6 м? Стрелки на поверхности показывают поле: зелёные выходят, красные входят. Длина стрелок растёт медленнее поля, как корень из него.',
      w: W, h: H, aria: 'Сфера в разрезе и два заряда, которые можно двигать; стрелки поля на поверхности',
    });
    const st = { q: [2, 1], c: [[300, 190], [600, 210]], R: 1.2 };
    const lines = K.s('path', { fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 1.3, opacity: 0.55 }, svg);
    const sph = K.s('circle', { cx: C[0], cy: C[1], fill: 'var(--fig-b)', 'fill-opacity': 0.1, stroke: 'var(--fig-b)', 'stroke-width': 3 }, svg);
    const ar = Array.from({ length: 28 }, () => K.arrow(svg, '', 2.6));
    const ch = [0, 1].map(() => { const grp = K.s('g', { tabindex: 0, style: 'cursor:grab;touch-action:none' }, svg); K.s('circle', { r: 26, fill: 'transparent' }, grp); return { grp, c: K.s('circle', { r: R0 }, grp), s: K.s('path', { stroke: '#101010', 'stroke-width': 3 }, grp) }; });
    const show = K.readout(read, { o: 'вышло', i: 'вошло', f: 'полный поток', q: 'заряд внутри' });
    const fld = (x, y, z = 0) => { let u = 0, v = 0, w = 0; st.q.forEach((q, k) => { const dx = (x - st.c[k][0]) / M, dy = (y - st.c[k][1]) / M, dz = z / M, d = Math.max(Math.sqrt(dx * dx + dy * dy + dz * dz), 0.05) ** 3; u += 9 * q * dx / d; v += 9 * q * dy / d; w += 9 * q * dz / d; }); return [u, v, w]; };
    function flux() { // интеграл по сфере, сетка по высоте и углу
      let o = 0, i = 0; const r = st.R * M, N = 60, L = 120, dS = 4 * Math.PI * st.R ** 2 / N / L;
      for (let a = 0; a < N; a++) { const z = -1 + 2 * (a + 0.5) / N, p = Math.sqrt(1 - z * z); for (let b = 0; b < L; b++) { const f = 2 * Math.PI * (b + 0.5) / L, n = [p * Math.cos(f), p * Math.sin(f), z], e = fld(C[0] + r * n[0], C[1] + r * n[1], r * z), En = e[0] * n[0] + e[1] * n[1] + e[2] * n[2]; if (En > 0) o += En * dS; else i -= En * dS; } }
      return [o, i];
    }
    function trace() {
      let s = ''; st.q.forEach((q, k) => { const n = Math.round(Math.abs(q) * 5), dir = Math.sign(q); for (let j = 0; j < n; j++) { const f = 2 * Math.PI * (j + 0.5) / n; let x = st.c[k][0] + R0 * Math.cos(f), y = st.c[k][1] + R0 * Math.sin(f); s += `M${x.toFixed(0)} ${y.toFixed(0)}`; for (let i = 0; i < 260; i++) { const [u, v] = fld(x, y), l = Math.hypot(u, v); if (l < 1e-6) break; x += 5 * dir * u / l; y += 5 * dir * v / l; if (i % 2) s += `L${x.toFixed(0)} ${y.toFixed(0)}`; if (Math.hypot(x - st.c[1 - k][0], y - st.c[1 - k][1]) < R0 || x < -60 || x > W + 60 || y < -60 || y > H + 60) break; } } });
      lines.setAttribute('d', s);
    }
    function draw() {
      const r = st.R * M; sph.setAttribute('r', r);
      const es = ar.map((_, i) => { const f = 2 * Math.PI * i / ar.length, n = [Math.cos(f), Math.sin(f)], p = [C[0] + r * n[0], C[1] + r * n[1]], e = fld(...p); return { p, e, En: e[0] * n[0] + e[1] * n[1], l: Math.hypot(e[0], e[1]) }; }), mx = Math.max(...es.map((e) => e.l), 1e-9);
      es.forEach(({ p, e, En, l }, i) => { const L = 46 * Math.sqrt(l / mx), a = ar[i]; if (L < 4) { a.hide(); return; } a.el.style.stroke = a.el.style.fill = `var(${En > 0 ? '--fig-a' : '--fig-c'})`; a.set(p[0] - (En > 0 ? 0 : L * e[0] / l), p[1] - (En > 0 ? 0 : L * e[1] / l), p[0] + (En > 0 ? L * e[0] / l : 0), p[1] + (En > 0 ? L * e[1] / l : 0)); });
      ch.forEach((o, i) => { const q = st.q[i]; o.grp.setAttribute('transform', `translate(${st.c[i][0]} ${st.c[i][1]})`); o.grp.setAttribute('aria-label', `Заряд ${i + 1}: ${K.f(q, 1)} нКл. Двигается стрелками`); o.c.setAttribute('fill', q > 0 ? 'var(--fig-c)' : q < 0 ? 'var(--fig-b)' : 'var(--fig-soft)'); o.s.setAttribute('d', q > 0 ? 'M-7 0H7M0 -7V7' : q < 0 ? 'M-7 0H7' : ''); });
      const on = st.c.some(([x, y]) => Math.abs(Math.hypot(x - C[0], y - C[1]) - r) < 9), Q = st.q.reduce((a, q, i) => a + (Math.hypot(st.c[i][0] - C[0], st.c[i][1] - C[1]) < r ? q : 0), 0), F = Q * 1e-9 / E0;
      if (on) { show({ o: '—', i: '—', f: 'заряд прямо на поверхности', q: 'сдвинь его' }); return; }
      const [o, i] = flux(), a = Math.min(o, i), v = (x) => `${K.f(x, 0)} В·м`; // малую часть берём из интеграла, большую из теоремы: так сумма точная
      show({ o: v(F >= 0 ? a + F : a), i: v(F >= 0 ? a : a - F), f: v(F), q: `${Q > 0 ? '+' : ''}${K.f(Q, 1)} нКл` });
    }
    const move = (k, x, y) => { const p = [Math.max(16, Math.min(W - 16, x)), Math.max(16, Math.min(H - 16, y))]; if (Math.hypot(p[0] - st.c[1 - k][0], p[1] - st.c[1 - k][1]) < 40) return; st.c[k] = p; trace(); draw(); };
    ch.forEach((o, k) => {
      let on = false;
      o.grp.addEventListener('pointerdown', (e) => { on = true; o.grp.setPointerCapture(e.pointerId); e.preventDefault(); });
      o.grp.addEventListener('pointermove', (e) => { if (!on) return; const b = svg.getBoundingClientRect(); move(k, (e.clientX - b.left) * W / b.width, (e.clientY - b.top) * H / b.height); });
      ['pointerup', 'pointercancel'].forEach((n) => o.grp.addEventListener(n, () => { on = false; }));
      o.grp.addEventListener('keydown', (e) => { const v = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }[e.key]; if (!v) return; e.preventDefault(); move(k, st.c[k][0] + v[0], st.c[k][1] + v[1]); });
    });
    const sl = [0, 1].map((i) => K.slider(controls, { label: `${i ? 'второй' : 'первый'} заряд`, min: -4, max: 4, step: 1, value: st.q[i], show: (x) => `${x > 0 ? '+' : ''}${K.f(x, 0)} нКл` }, (x) => { st.q[i] = x; trace(); draw(); }));
    K.slider(controls, { label: 'радиус поверхности', min: 0.5, max: 1.9, step: 0.05, value: st.R, show: (x) => `${K.f(x, 2)} м` }, (x) => { st.R = x; draw(); });
    const set = (a, b, c) => () => { st.q = a.slice(); a.forEach((q, i) => sl[i].set(q)); st.c = [b.slice(), c.slice()]; trace(); draw(); };
    K.button(buttons, 'Один внутри', set([2, 0], [300, 190], [600, 210])); K.button(buttons, 'Оба снаружи', set([2, 1], [90, 120], [620, 230])); K.button(buttons, 'Плюс и минус внутри', set([2, -2], [285, 210], [375, 210]));
    trace(); draw();
  };
})(window);

// Три связанных графика равноускоренного движения: x(t), υ(t), a(t).
// Наклон касательной к x(t) — это υ; площадь под υ(t) — это Δx; площадь под a(t) — это Δυ.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  const T_MAX = 6;

  g.DEMOS['graphs'] = function (el) {
    const W = 720, PH = 128, GAP = 26, TOP = 14, L = 64, R = 700;
    const H = TOP + 3 * PH + 2 * GAP + 30;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Один и тот же разгон на трёх графиках',
      note: 'Поставь отрицательную начальную скорость и положительное ускорение: тело сначала едет назад, останавливается и разворачивается. Смотри, где касательная к x(t) становится горизонтальной и почему путь не равен |Δx|.',
      w: W, h: H, aria: 'Графики координаты, скорости и ускорения от времени',
    });
    const st = { v0: -4, a: 2, t: 4.5 };

    const X = (t) => L + (t / T_MAX) * (R - L);
    const panels = ['x', 'v', 'a'].map((key, i) => {
      const y0 = TOP + i * (PH + GAP);
      const grp = K.s('g', {}, svg);
      K.s('rect', { x: L, y: y0, width: R - L, height: PH, fill: 'none', stroke: 'var(--line)' }, grp);
      const zero = K.s('line', { x1: L, x2: R, stroke: 'var(--fig-soft)', 'stroke-width': 1 }, grp);
      const areaPos = K.s('path', { fill: 'var(--fig-a)', opacity: .22 }, grp);
      const areaNeg = K.s('path', { fill: 'var(--fig-c)', opacity: .22 }, grp);
      const curve = K.s('path', { fill: 'none', stroke: 'var(--fig-ink)', 'stroke-width': 2.4 }, grp);
      const name = K.label(grp, 'lbl-m', { x: 'x, м', v: 'υ, м/с', a: 'a, м/с²' }[key]);
      name.setAttribute('x', L + 8); name.setAttribute('y', y0 + 18);
      const top = K.label(grp, 'lbl-m', ''); top.setAttribute('x', L - 6); top.setAttribute('y', y0 + 12); top.setAttribute('text-anchor', 'end');
      const bot = K.label(grp, 'lbl-m', ''); bot.setAttribute('x', L - 6); bot.setAttribute('y', y0 + PH); bot.setAttribute('text-anchor', 'end');
      return { key, y0, zero, areaPos, areaNeg, curve, top, bot, lo: 0, hi: 1 };
    });
    // ось времени
    for (let t = 0; t <= T_MAX; t++) {
      const lbl = K.label(svg, 'lbl-m', String(t)); lbl.setAttribute('x', X(t)); lbl.setAttribute('y', H - 8); lbl.setAttribute('text-anchor', 'middle');
    }
    const tl = K.label(svg, 'lbl-m', 't, с'); tl.setAttribute('x', L - 14); tl.setAttribute('y', H - 8); tl.setAttribute('text-anchor', 'end');

    const cursor = K.s('line', { y1: TOP, y2: TOP + 3 * PH + 2 * GAP, stroke: 'var(--fig-b)', 'stroke-width': 1.2, 'stroke-dasharray': '4 4' }, svg);
    const tangent = K.s('line', { stroke: 'var(--fig-b)', 'stroke-width': 2 }, svg);
    const dots = [0, 1, 2].map(() => K.s('circle', { r: 5, fill: 'var(--fig-b)' }, svg));

    const fx = (t) => st.v0 * t + (st.a * t * t) / 2;
    const fv = (t) => st.v0 + st.a * t;
    const fa = () => st.a;
    const fn = { x: fx, v: fv, a: fa };

    function scale(p) {
      if (p.key === 'a') { p.lo = -3.5; p.hi = 3.5; } else {
        let lo = 0, hi = 0;
        for (let i = 0; i <= 60; i++) { const y = fn[p.key]((T_MAX * i) / 60); lo = Math.min(lo, y); hi = Math.max(hi, y); }
        const pad = Math.max(1, (hi - lo) * 0.1);
        p.lo = lo - (lo < 0 ? pad : 0); p.hi = hi + pad;
      }
      p.Y = (y) => p.y0 + PH - ((y - p.lo) / (p.hi - p.lo)) * PH;
      p.top.textContent = K.f(p.hi, 1); p.bot.textContent = K.f(p.lo, 1);
      p.zero.setAttribute('y1', p.Y(0)); p.zero.setAttribute('y2', p.Y(0));
      let d = '';
      for (let i = 0; i <= 120; i++) { const t = (T_MAX * i) / 120; d += (i ? ' L ' : 'M ') + X(t).toFixed(1) + ' ' + p.Y(fn[p.key](t)).toFixed(1); }
      p.curve.setAttribute('d', d);
    }

    // Закраска площади под графиком от 0 до t: выше оси — одним цветом, ниже — другим.
    function area(p, t) {
      const f = fn[p.key];
      const pos = [], neg = [];
      const n = 80;
      for (let i = 0; i <= n; i++) {
        const tt = (t * i) / n, y = f(tt);
        pos.push(`${X(tt).toFixed(1)} ${p.Y(Math.max(0, y)).toFixed(1)}`);
        neg.push(`${X(tt).toFixed(1)} ${p.Y(Math.min(0, y)).toFixed(1)}`);
      }
      const close = ` L ${X(t).toFixed(1)} ${p.Y(0).toFixed(1)} L ${X(0).toFixed(1)} ${p.Y(0).toFixed(1)} Z`;
      p.areaPos.setAttribute('d', 'M ' + pos.join(' L ') + close);
      p.areaNeg.setAttribute('d', 'M ' + neg.join(' L ') + close);
    }

    function pathLen(t) {
      const ts = st.a !== 0 ? -st.v0 / st.a : -1; // момент разворота
      if (ts > 0 && ts < t) return Math.abs(fx(ts)) + Math.abs(fx(t) - fx(ts));
      return Math.abs(fx(t));
    }

    const show = K.readout(read, {
      x: 'x(t) =', v: 'υ(t) =', a: 'a =', dx: 'площадь под υ(t) = Δx =', s: 'путь s =', turn: 'разворот',
    });

    function draw(rescale) {
      if (rescale) panels.forEach(scale);
      const [px, pv, pa] = panels;
      area(pv, st.t); area(pa, st.t);
      px.areaPos.setAttribute('d', ''); px.areaNeg.setAttribute('d', '');
      cursor.setAttribute('x1', X(st.t)); cursor.setAttribute('x2', X(st.t));
      panels.forEach((p, i) => { dots[i].setAttribute('cx', X(st.t)); dots[i].setAttribute('cy', p.Y(fn[p.key](st.t))); });
      // касательная к x(t): её наклон равен υ(t)
      const dt = 0.9, v = fv(st.t), x = fx(st.t);
      tangent.setAttribute('x1', X(st.t - dt)); tangent.setAttribute('y1', px.Y(x - v * dt));
      tangent.setAttribute('x2', X(st.t + dt)); tangent.setAttribute('y2', px.Y(x + v * dt));
      const ts = st.a !== 0 ? -st.v0 / st.a : NaN;
      show({
        x: `${K.f(x, 2)} м`, v: `${K.f(v, 2)} м/с`, a: `${K.f(st.a, 1)} м/с²`,
        dx: `${K.f(x, 2)} м`, s: `${K.f(pathLen(st.t), 2)} м`,
        turn: ts > 0 && ts < T_MAX ? `при t = ${K.f(ts, 2)} с` : 'нет',
      });
    }

    K.slider(controls, { label: 'начальная скорость υ₀', min: -6, max: 8, step: 0.5, value: st.v0, show: (x) => `${K.f(x, 1)} м/с` }, (x) => { st.v0 = x; draw(true); });
    K.slider(controls, { label: 'ускорение a', min: -3, max: 3, step: 0.25, value: st.a, show: (x) => `${K.f(x, 2)} м/с²` }, (x) => { st.a = x; draw(true); });
    const sT = K.slider(controls, { label: 'время t', min: 0, max: T_MAX, step: 0.05, value: st.t, show: (x) => `${K.f(x, 2)} с` }, (x) => { stop(); st.t = x; draw(false); });
    let stop = () => {};
    K.button(buttons, 'Пустить время', () => {
      stop();
      stop = K.animate(5000, (k) => { st.t = k * T_MAX; sT.set(st.t.toFixed(2)); draw(false); });
    });
    draw(true);
  };
})(window);

// Решётка: число щелей, период и ширина щели задают линии; источник белый, одна линия или пара близких.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['grating-spectrum'] = function (el) {
    const W = 720, H = 400, X = 360, N = 320, SM = 0.62, BW = Array.from({ length: 31 }, (_, i) => 400 + i * 10); // SM — наибольший синус на экране
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Собери решётку',
      note: 'Начни с двух щелей и добавляй. Следи за местами линий и за их толщиной. Потом меняй ширину щели, пока не пропадёт какой-нибудь порядок. Для пары близких линий найди число щелей, при котором они разделились.',
      w: W, h: H, aria: 'Полоса с линиями решётки и график освещённости',
    });
    const st = { n: 6, d: 3, b: 1, src: 0 };
    const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; };
    const ln = (c, w, da) => K.s('path', Object.assign({ fill: 'none', stroke: `var(--fig-${c})`, 'stroke-width': w, 'stroke-linejoin': 'round' }, da ? { 'stroke-dasharray': da } : {}), svg);
    const bars = Array.from({ length: N }, (_, i) => K.s('rect', { x: 20 + i * 680 / N, y: 20, width: 680 / N + 0.5, height: 80 }, svg)); ln('ink', 2).setAttribute('d', 'M20 330H700');
    const env = ln('d', 2, '7 6'), gr = ln('a', 2.6), tick = Array.from({ length: 13 }, (_, i) => put(String(i - 6).replace('-', '−'), 0, 360)); put('порядок', 360, 392);
    const show = K.readout(read, { d: 'штрихов на миллиметр', r: 'разрешение в первом порядке', l: 'пропавшие порядки' });
    const comb = (x) => { const a = Math.sin(Math.PI * x); return Math.abs(a) < 1e-5 ? 1 : (Math.sin(st.n * Math.PI * x) / a / st.n) ** 2; }, one = (s, l) => { const u = Math.PI * st.b * s / l; return Math.abs(u) < 1e-6 ? 1 : (Math.sin(u) / u) ** 2; };
    const lines = () => (st.src === 0 ? [550] : st.src === 1 ? [550, 590] : BW), I = (s, l) => comb(st.d * s / l * 1000) * one(s, l / 1000);
    function draw() {
      const L = lines(), sum = L.map(K.rgb).reduce((a, c) => a.map((v, i) => v + c[i]), [0, 0, 0]);
      bars.forEach((b, i) => { const q = [0, 0, 0]; for (let j = 0; j < 3; j++) { const s = ((i + (j + 0.5) / 3) / N * 2 - 1) * SM; L.forEach((l) => { const c = K.rgb(l), v = I(s, l) / 3; for (let k = 0; k < 3; k++) q[k] += c[k] * v; }); } const m = st.src === 2 ? sum : [1, 1, 1]; b.setAttribute('fill', K.css(q.map((v, k) => Math.min(1, 1.6 * v / m[k])))); });
      let d = '', e = ''; for (let i = 0; i <= 1360; i++) { const s = (i / 680 - 1) * SM; let v = 0; L.forEach((l) => { v += I(s, l); }); d += `${i ? 'L' : 'M'}${(20 + i / 2).toFixed(1)} ${(328 - 200 * v / L.length).toFixed(1)}`; if (i % 8 === 0) e += `${i ? 'L' : 'M'}${(20 + i / 2).toFixed(1)} ${(328 - 200 * one(s, 0.55)).toFixed(1)}`; } gr.setAttribute('d', d); env.setAttribute('d', st.src === 2 ? '' : e);
      tick.forEach((t, i) => { const m = i - 6, x = X + m * 0.55 / st.d / SM * 340, ok = Math.abs(m * 0.55 / st.d) <= SM - 0.02; t.setAttribute('x', x); t.setAttribute('opacity', ok ? 1 : 0); });
      const lost = []; for (let m = 1; m <= 6; m++) if (Math.abs(m * st.b / st.d - Math.round(m * st.b / st.d)) < 0.012 && m * 0.55 / st.d <= SM) lost.push(m); show({ d: K.f(1000 / st.d, 0), r: K.f(st.n, 0), l: lost.length ? lost.join(', ') : 'нет' });
    }
    K.slider(controls, { label: 'число щелей', min: 1, max: 40, step: 1, value: st.n, show: (x) => K.f(x, 0) }, (x) => { st.n = x; draw(); });
    const sb = { set() {} }; K.slider(controls, { label: 'период', min: 1.5, max: 6, step: 0.1, value: st.d, show: (x) => `${K.f(x, 1)} мкм` }, (x) => { st.d = x; if (st.b > x) { st.b = x; sb.set(x); } draw(); });
    Object.assign(sb, K.slider(controls, { label: 'ширина щели', min: 0.2, max: 6, step: 0.1, value: st.b, show: (x) => `${K.f(x, 1)} мкм` }, (x) => { st.b = Math.min(x, st.d); if (x > st.d) sb.set(st.d); draw(); }));
    const names = ['Одна линия', 'Пара линий', 'Белый свет'], bt = names.map((t, i) => K.button(buttons, t, () => { st.src = i; bt.forEach((q, k) => q.setAttribute('aria-pressed', String(k === i))); draw(); })); bt[0].setAttribute('aria-pressed', 'true');
    draw();
  };
})(window);

// Молекулы, отскакивающие от тёплого пола: сами собой выстраиваются в экспоненту.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['gravity-gas'] = function (el) {
    const W = 720, H = 420, BX = 40, BW = 230, Y0 = 380, BH = 340, GX = 340, NB = 12, N = 240;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Атмосфера из тёплого пола',
      note: 'Пол подбрасывает молекулы с разной скоростью, дальше на них действует только тяжесть. Справа — сколько их на каждой высоте, пунктир — формула Больцмана. Предскажи: если взять молекулы вдвое тяжелее, станут ли верхние медленнее нижних?',
      w: W, h: H, aria: 'Слева молекулы в поле тяжести, справа число молекул на разных высотах и экспонента',
    });
    const st = { T: 300, m: 1 };
    const s = (d, w, c = '--fig-ink', dash = '') => K.s('path', { d, fill: 'none', stroke: `var(${c})`, 'stroke-width': w, 'stroke-dasharray': dash }, svg);
    s(`M${BX} ${Y0 - BH}V${Y0}H${BX + BW}V${Y0 - BH}`, 2.4); s(`M${BX} ${Y0 + 4}H${BX + BW}`, 7, '--fig-c'); s(`M${GX} ${Y0 - BH}V${Y0}H${GX + 330}`, 2);
    const dots = Array.from({ length: N }, () => K.s('circle', { r: 3.6, fill: 'var(--fig-a)' }, svg));
    const bars = Array.from({ length: NB }, (_, i) => K.s('rect', { x: GX + 2, y: Y0 - (i + 1) * BH / NB + 2, width: 0, height: BH / NB - 4, fill: 'var(--fig-a)', 'fill-opacity': 0.45 }, svg)), th = s('', 3, '--fig-d', '7 6');
    const put = (cls, t, x, y, a = 'start') => { const l = K.label(svg, cls, t); l.setAttribute('x', x); l.setAttribute('y', y); l.setAttribute('text-anchor', a); return l; };
    put('lbl-m', 'высота', GX + 8, Y0 - BH + 6); put('lbl-m', 'число молекул', GX + 330, Y0 + 26, 'end'); put('lbl-c', 'тёплый пол', BX + BW / 2, Y0 + 28, 'middle');
    const show = K.readout(read, { H: 'высота, где молекул меньше в e раз', lo: 'квадратичная проекция скорости внизу', hi: 'наверху' });
    let seed = 5; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }, gs = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(6.283185 * rnd());
    const G = 260, HS = () => 95 * st.T / 300 / st.m, sv = () => Math.sqrt(G * HS()); // высота H в пикселях и разброс проекции
    let P = [], acc = [], v2 = [0, 0, 0, 0];
    function reset() { P = Array.from({ length: N }, () => ({ x: rnd(), h: -Math.log(rnd() + 1e-9) * HS(), v: gs() * sv(), u: gs() * 0.12 })); acc = new Array(NB).fill(0); v2 = [0, 0, 0, 0]; tally(); draw(); }
    function tally() { P.forEach((p) => { const i = Math.floor(p.h / (BH / NB)); if (i < NB) acc[i]++; const up = p.h > HS() ? 2 : 0; v2[up] += p.v * p.v; v2[up + 1]++; }); }
    function step(dt) {
      for (const p of P) {
        p.h += p.v * dt - G * dt * dt / 2; p.v -= G * dt; p.x += p.u * dt; if (p.x > 1) { p.x = 2 - p.x; p.u = -p.u; } if (p.x < 0) { p.x = -p.x; p.u = -p.u; }
        // тёплый пол: скорость вылета распределена как у потока, v exp(-v²/2s²)
        if (p.h < 0) { p.h = 0; p.v = sv() * Math.sqrt(-2 * Math.log(rnd() + 1e-9)); }
      }
    }
    function draw() {
      const tot = acc.reduce((a, b) => a + b, 0) || 1, frames = (v2[1] + v2[3]) / N || 1, k = 300 / (N * (1 - Math.exp(-(BH / NB) / 60)));
      dots.forEach((o, i) => { const p = P[i]; o.setAttribute('cx', (BX + 8 + p.x * (BW - 16)).toFixed(1)); o.setAttribute('cy', (Y0 - 5 - p.h).toFixed(1)); o.setAttribute('opacity', p.h < BH - 6 ? 1 : 0); });
      bars.forEach((b, i) => b.setAttribute('width', Math.min(326, acc[i] / frames * k).toFixed(1)));
      let d = ''; const w = BH / NB; for (let y = 0; y <= BH; y += 5) { const n = N * w / HS() * Math.exp(-y / HS()); d += `${y ? 'L' : 'M'}${(GX + Math.min(326, n * k)).toFixed(1)} ${Y0 - y}`; } th.setAttribute('d', d);
      const c = 297 * Math.sqrt(st.T / 300 / st.m) / sv(), f = (a, n) => (n > 3000 ? `${K.f(Math.sqrt(a / n) * c, 0)} м/с` : '—');
      show({ H: `${K.f(9.07 * st.T / 300 / st.m, 1)} км`, lo: f(v2[0], v2[1]), hi: f(v2[2], v2[3]) });
    }
    let stop = () => {};
    K.slider(controls, { label: 'температура', min: 150, max: 600, step: 50, value: st.T, show: (x) => `${K.f(x, 0)} К` }, (x) => { stop(); st.T = x; reset(); });
    K.slider(controls, { label: 'масса молекулы, в азотных', min: 0.5, max: 3, step: 0.5, value: st.m, show: (x) => K.f(x, 1) }, (x) => { stop(); st.m = x; reset(); });
    K.button(buttons, 'Пуск', () => { stop(); reset(); let done = 0; stop = K.animate(20000, (k) => { const goal = k * 20; while (done + 0.0199 < goal) { step(0.02); done += 0.02; tally(); } draw(); }); });
    K.button(buttons, 'Остановить', () => { stop(); });
    reset();
  };
})(window);

// Гироскоп: колесо подвешено за конец оси. Прецессия Ω = mgl/(Jω), рисуем в косой проекции и сверху.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  const G = 9.81, R = 0.3, M = 2;                                       // м/с², радиус колеса (обруч), масса, кг

  g.DEMOS.gyro = function (el) {
    const W = 720, H = 430, CX = 220, CY = 190, KR = 330, TX = 580, TY = 200;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Колесо на верёвке',
      note: 'Запусти и посмотри, как ось ходит по кругу. Раскрути колесо быстрее: оно станет ходить медленнее. Потом закрути его в другую сторону. Само вращение колеса показано в пять раз медленнее, прецессия в настоящем темпе.',
      w: W, h: H, aria: 'Колесо подвешено за конец оси и прецессирует; рядом вид сверху на вектор момента импульса',
    });
    const st = { w: 25, l: 0.15, dir: 1, t: 0 };
    const pr = (x, y, z) => [CX + x * KR, CY - y * KR + z * KR * 0.42];
    K.s('line', { x1: CX - 50, y1: 20, x2: CX + 50, y2: 20, stroke: 'var(--fig-ink)', 'stroke-width': 3 }, svg); K.s('line', { x1: CX, y1: 20, x2: CX, y2: CY, stroke: 'var(--fig-ink)', 'stroke-width': 2 }, svg);
    const orbit = K.s('path', { fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 1.5, 'stroke-dasharray': '4 7' }, svg);
    const spokes = K.s('path', { fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 2 }, svg), tyre = K.s('path', { fill: 'var(--fig-soft)', 'fill-opacity': .18, stroke: 'var(--fig-ink)', 'stroke-width': 5 }, svg), mark = K.s('circle', { r: 7, fill: 'var(--fig-a)' }, svg);
    const axle = K.s('line', { stroke: 'var(--fig-ink)', 'stroke-width': 5, 'stroke-linecap': 'round' }, svg); K.s('circle', { cx: CX, cy: CY, r: 6, fill: 'var(--fig-ink)' }, svg);
    const aG = K.arrow(svg, 'vec-t', 3.4), aL = K.arrow(svg, 'vec-n', 4), lG = K.label(svg, 'lbl-b', 'mg'), lL = K.label(svg, 'lbl-d', 'L');
    const cap = K.label(svg, 'lbl-m', 'сверху'); cap.setAttribute('x', TX); cap.setAttribute('y', 350); cap.setAttribute('text-anchor', 'middle');
    K.s('circle', { cx: TX, cy: TY, r: 88, fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 1.5, 'stroke-dasharray': '4 7' }, svg); K.s('circle', { cx: TX, cy: TY, r: 5, fill: 'var(--fig-ink)' }, svg);
    const tL = K.arrow(svg, 'vec-n', 4), tM = K.arrow(svg, 'vec-t', 3.4), lM = K.label(svg, 'lbl-b', 'M'), l2 = K.label(svg, 'lbl-d', 'L');
    const show = K.readout(read, { L: 'L =', M: 'M =', O: 'Ω =', T: 'оборот за' });
    const om = () => (G * st.l) / (R * R * st.w);
    function draw() {
      const O = om() * st.dir, f = O * st.t + 0.5, c = Math.cos(f), s = Math.sin(f), n = [c, 0, -s], e2 = [s, 0, c], l = st.l, q = st.w * 0.2 * st.dir * st.t;
      const pt = (a, k = 1) => pr(n[0] * l + (e2[0] * Math.sin(a)) * R * k, Math.cos(a) * R * k, n[2] * l + (e2[2] * Math.sin(a)) * R * k);
      let d = ''; for (let i = 0; i <= 48; i++) { const p = pt((i / 48) * 2 * Math.PI); d += `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`; } tyre.setAttribute('d', `${d}Z`);
      let sp = ''; for (let i = 0; i < 4; i++) { const a = pt(q + (i * Math.PI) / 4), b = pt(q + (i * Math.PI) / 4 + Math.PI); sp += `M${a[0]} ${a[1]}L${b[0]} ${b[1]}`; } spokes.setAttribute('d', sp);
      const mk = pt(q); mark.setAttribute('cx', mk[0]); mark.setAttribute('cy', mk[1]);
      let o = ''; for (let i = 0; i <= 60; i++) { const a = (i / 60) * 2 * Math.PI, p = pr(Math.cos(a) * l, 0, -Math.sin(a) * l); o += `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`; } orbit.setAttribute('d', o);
      const C = pr(n[0] * l, 0, n[2] * l), end = pr(n[0] * (l + .08), 0, n[2] * (l + .08)), a0 = st.dir > 0 ? l + .08 : -.02, a1 = st.dir > 0 ? l + .34 : -.28, A = pr(n[0] * a0, 0, n[2] * a0), B = pr(n[0] * a1, 0, n[2] * a1);
      axle.setAttribute('x1', CX); axle.setAttribute('y1', CY); axle.setAttribute('x2', end[0]); axle.setAttribute('y2', end[1]);
      aG.set(C[0], C[1], C[0], C[1] + 130); lG.setAttribute('x', C[0] + 10); lG.setAttribute('y', C[1] + 140); aL.set(A[0], A[1], B[0], B[1]); lL.setAttribute('x', B[0] + 6); lL.setAttribute('y', B[1] - 12);
      const u = [c * st.dir, -s * st.dir], v = [-s, -c], Tx = TX + u[0] * 84, Ty = TY + u[1] * 84; tL.set(TX, TY, Tx, Ty); tM.set(Tx, Ty, Tx + v[0] * 50, Ty + v[1] * 50); lM.setAttribute('x', Tx + v[0] * 66 - 6); lM.setAttribute('y', Ty + v[1] * 66 + 6); l2.setAttribute('x', TX + u[0] * 44 + v[0] * -20 - 5); l2.setAttribute('y', TY + u[1] * 44 + v[1] * -20 + 6);
      show({ L: `${K.f(M * R * R * st.w, 2)} кг·м²/с`, M: `${K.f(M * G * st.l, 2)} Н·м`, O: `${K.f(om(), 2)} рад/с`, T: `${K.f((2 * Math.PI) / om(), 1)} с` });
    }
    let stop = () => {};
    const on = (key) => (x) => { stop(); st[key] = x; st.t = 0; draw(); };
    K.slider(controls, { label: 'вращение колеса ω', min: 12, max: 50, step: 1, value: st.w, show: (x) => `${x} рад/с` }, on('w'));
    K.slider(controls, { label: 'от подвеса до колеса', min: 0.1, max: 0.25, step: 0.01, value: st.l, show: (x) => `${K.f(x * 100, 0)} см` }, on('l'));
    K.button(buttons, 'Запустить', () => { stop(); stop = K.animate(16000, (k) => { st.t = k * 16; draw(); }); });
    K.button(buttons, 'Другая сторона', () => { stop(); st.dir = -st.dir; st.t = 0; draw(); });
    draw();
  };
})(window);

// Два тела соединили: температуры сходятся, энтропия растёт. Столбики считаются по логарифмам.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['heat-flow'] = function (el) {
    const W = 720, H = 380, C = 1000, B = 210, MX = 560;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Кто потерял, кто получил',
      note: 'Два одинаковых бруска, теплоёмкость каждого 1 кДж/К. Предскажи: столбик «всего» может оказаться ниже нуля? А при каких температурах он почти исчезнет? Соедини бруски и проверь. Потерянная работа здесь — та, что дала бы обратимая машина между брусками. Формула T₀ΔS не подходит: оба бруска меняют температуру. Как её считают, смотри в задаче «Выжать из двух брусков всё».',
      w: W, h: H, aria: 'Слева два бруска обмениваются теплом, справа столбики изменения энтропии каждого и суммы',
    });
    const st = { a: 500, b: 300, k: 0, w: 0.5 };
    const put = (cls, t, x, y, a = 'middle') => { const l = K.label(svg, cls, t); l.setAttribute('x', x); l.setAttribute('y', y); l.setAttribute('text-anchor', a); return l; };
    const box = [40, 180].map((x) => K.s('rect', { x, y: 110, width: 126, height: 130, fill: 'var(--fig-c)', stroke: 'var(--fig-ink)', 'stroke-width': 3 }, svg)), Tl = [103, 243].map((x) => put('lbl', '', x, 182)), ar = K.arrow(svg, 'vec-a', 6);
    K.s('path', { d: `M350 ${B}H690`, stroke: 'var(--fig-ink)', 'stroke-width': 2 }, svg);
    const bars = [['--fig-c', 380, 'первый'], ['--fig-b', 490, 'второй'], ['--fig-d', 600, 'всего']].map(([c, x, t]) => { const l = put('lbl-m', t, x + 30, H - 12); return { x, r: K.s('rect', { x, width: 60, fill: `var(${c})`, 'fill-opacity': 0.7 }, svg), v: put('lbl-m', '', x + 30, 0), l }; });
    put('lbl-m', 'изменение энтропии, Дж/К', 520, 26);
    const show = K.readout(read, { q: 'перешло тепла', s: 'энтропии прибавилось', l: 'потеряно работы' });
    function draw() {
      const m = (st.a + st.b) / 2, d = (st.a - st.b) / 2 * (1 - st.k), T = [m + d, m - d], s1 = C * Math.log(T[0] / st.a), s2 = C * Math.log(T[1] / st.b), S = [s1, s2, s1 + s2], z = 150 / MX;
      box.forEach((r, i) => { r.setAttribute('fill-opacity', ((T[i] - 220) / 420).toFixed(3)); Tl[i].textContent = `${K.f(T[i], 0)} К`; });
      if (st.k > 0 && st.k < 1 && Math.abs(d) > 2) { const up = Math.sign(d), q = 14 + 26 * Math.abs(d) / 150; ar.set(173 - up * q, 90, 173 + up * q, 90); } else ar.hide();
      bars.forEach((b, i) => { const v = S[i], h = Math.abs(v) * z; b.r.setAttribute('y', v > 0 ? B - h : B); b.r.setAttribute('height', Math.max(0.01, h)); b.v.setAttribute('y', v > 0 ? B - h - 8 : B + h + 20); b.v.textContent = st.k ? K.f(v, Math.abs(v) < 10 ? 1 : 0) : ''; });
      /* работа, которую мог бы дать этот перепад: обратимое выравнивание до корня из произведения */
      const lost = C * (Math.sqrt(st.a) - Math.sqrt(st.b)) ** 2; show({ q: `${K.f(C * Math.abs(st.a - T[0]) / 1000, 1)} кДж`, s: `${K.f(S[2], 1)} Дж/К`, l: st.k >= 1 ? `${K.f(lost / 1000, 1)} кДж` : '…' });
    }
    let stop = () => {}; const off = () => { stop(); st.k = 0; };
    K.slider(controls, { label: 'первый брусок', min: 250, max: 600, step: 10, value: st.a, show: (x) => `${K.f(x, 0)} К` }, (x) => { off(); st.a = x; draw(); });
    K.slider(controls, { label: 'второй брусок', min: 250, max: 600, step: 10, value: st.b, show: (x) => `${K.f(x, 0)} К` }, (x) => { off(); st.b = x; draw(); });
    K.button(buttons, 'Соединить', () => { off(); stop = K.animate(5000, (u) => { st.k = u >= 1 ? 1 : (1 - Math.exp(-5 * u)); draw(); }); });
    draw();
  };
})(window);

// Гистерезис: набор «люфтов» с разной шириной (модель Прандтля–Ишлинского), на выходе насыщение. След пути, размагничивание затухающим полем.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['hysteresis-loop'] = function (el) {
    const W = 720, H = 440, CX = 360, CY = 210, SX = 30, SY = 88, HM = 10, NP = 24; // 10 кА/м → 300, 2 Тл → 176
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Железо помнит',
      note: 'Двигай ползунок: он задаёт поле катушки. Предскажи: каким будет поле в сердечнике, когда ты вернёшь ползунок в ноль? Сравни сталь и мягкое железо. Попробуй размагнитить сталь сам, двигая ползунок туда и обратно всё слабее.',
      w: W, h: H, aria: 'График индукции от напряжённости с петлёй гистерезиса',
    });
    const MAT = { steel: { n: 'сталь', c: 3, a: 2.6, b: 1.6 }, soft: { n: 'мягкое железо', c: 0.1, a: 1.3, b: 1.9 } }, st = { m: MAT.steel, h: 0, p: [], tr: [] };
    const put = (t, x, y, a = 'middle') => { const q = K.label(svg, 'lbl-m', t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; }, pth = (c, w, d) => K.s('path', { d: d || '', fill: 'none', stroke: `var(--fig-${c})`, 'stroke-width': w, 'stroke-linejoin': 'round' }, svg);
    pth('soft', 2, `M${CX - 316} ${CY}H${CX + 316}M${CX} ${CY - 190}V${CY + 190}`); [-10, -5, 5, 10].forEach((q) => { pth('soft', 2, `M${CX + SX * q} ${CY - 5}V${CY + 5}`); put(String(q).replace('-', '−'), CX + SX * q, CY + 26); }); [-2, -1, 1, 2].forEach((q) => { pth('soft', 2, `M${CX - 5} ${CY - SY * q}H${CX + 5}`); put(String(q).replace('-', '−'), CX - 12, CY - SY * q + 6, 'end'); }); put('B, Тл', CX + 14, CY - 180, 'start'); put('H, кА/м', CX + 316, CY - 14, 'end');
    const nm = put('', 60, 420, 'start'), trace = pth('a', 3.4), pt = K.s('circle', { r: 9, fill: 'var(--fig-ink)' }, svg), show = K.readout(read, { h: 'поле катушки H', b: 'поле в сердечнике B', q: 'петля за цикл' });
    const B = (p, h) => st.m.b * Math.tanh(p.reduce((s, x) => s + x, 0) / NP / st.m.a) + 4e-4 * Math.PI * h, move = (p, h) => p.map((x, i) => { const r = 2 * st.m.c * (i + 0.5) / NP; return Math.max(h - r, Math.min(h + r, x)); }), zero = () => Array(NP).fill(0);
    const area = () => { let p = zero(), s = 0, b0 = 0; [HM, -HM, HM].forEach((to, leg) => { const from = leg ? -to : 0; for (let i = 1; i <= 400; i++) { const h = from + (to - from) * i / 400; p = move(p, h); const b = B(p, h); if (leg) s += h * (b - b0); b0 = b; } }); return s; }; let loss = 0;
    const go = (h) => { const n = Math.max(1, Math.ceil(Math.abs(h - st.h) / 0.05)), h0 = st.h; for (let i = 1; i <= n; i++) { st.h = h0 + (h - h0) * i / n; st.p = move(st.p, st.h); st.tr.push([st.h, B(st.p, st.h)]); } if (st.tr.length > 5000) st.tr.splice(0, st.tr.length - 5000); };
    function draw() { const X = (q) => (CX + SX * q).toFixed(1), Y = (q) => (CY - SY * q).toFixed(1), b = B(st.p, st.h); trace.setAttribute('d', st.tr.map(([h, q], i) => `${i ? 'L' : 'M'}${X(h)} ${Y(q)}`).join('')); pt.setAttribute('cx', X(st.h)); pt.setAttribute('cy', Y(b)); nm.textContent = st.m.n; const z = (v) => (Math.abs(v) < 0.005 ? 0 : v); show({ h: `${K.f(z(st.h), 1)} кА/м`, b: `${K.f(z(b), 2)} Тл`, q: `${K.f(loss, 1)} кДж/м³` }); }
    let stop = () => {}, last = 0; const s = K.slider(controls, { label: 'поле катушки', min: -HM, max: HM, step: 0.1, value: 0, show: (x) => `${K.f(x, 1)} кА/м` }, (x) => { stop(); go(x); draw(); });
    const run = (ms, f) => { stop(); const from = st.h; last = 0; stop = K.animate(ms, (k) => { const n = Math.max(1, Math.ceil((k - last) * 400)); for (let i = 1; i <= n; i++) go(f(last + (k - last) * i / n, from)); last = k; s.set(st.h); draw(); }); }, fresh = (m) => { stop(); st.m = m; st.h = 0; st.p = zero(); st.tr = [[0, 0]]; loss = area(); s.set(0); draw(); };
    K.button(buttons, 'Два цикла', () => run(8000, (k, a) => (k < 0.06 ? a * (1 - k / 0.06) : HM * Math.sin(4 * Math.PI * (k - 0.06) / 0.94)))); K.button(buttons, 'Размагнитить', () => run(8000, (k, a) => (k < 0.06 ? a * (1 - k / 0.06) : HM * (Math.exp(-6 * (k - 0.06) / 0.94) - Math.exp(-6)) / (1 - Math.exp(-6)) * Math.sin(24 * Math.PI * (k - 0.06) / 0.94)))); K.button(buttons, 'Сталь', () => fresh(MAT.steel)); K.button(buttons, 'Мягкое железо', () => fresh(MAT.soft)); fresh(MAT.steel); go(HM); s.set(HM); draw();
  };
})(window);

// Лобовой удар двух тележек с любым коэффициентом восстановления: импульс не меняется, энергия встречного движения теряется.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  const T_BEFORE = 1.1, T_AFTER = 1.6, KX = 62;                        // с, с, пикселей на метр

  g.DEMOS.impact = function (el) {
    const W = 720, H = 400, FLOOR = 128, MIDX = 340, BX = 205;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Удар: от пластилина до стали',
      note: 'Сначала поставь e = 1 и равные массы. Потом сделай первую тележку тяжёлой. Уменьшай e до нуля и смотри, какая часть энергии уходит в тепло. Полоска импульса при ударе не изменится ни разу.',
      w: W, h: H, aria: 'Две тележки сталкиваются, внизу полоски импульса и энергии до и после удара',
    });
    const st = { m1: 2, m2: 2, v1: 3, v2: 0, e: 1, t: -T_BEFORE };
    K.s('line', { x1: 0, y1: FLOOR, x2: W, y2: FLOOR, stroke: 'var(--fig-ink)', 'stroke-width': 2 }, svg);
    const cart = (c) => { const gr = K.s('g', {}, svg), b = K.s('rect', { y: -46, height: 34, rx: 4, fill: `var(--fig-${c})`, 'fill-opacity': .35, stroke: 'var(--fig-ink)', 'stroke-width': 2.2 }, gr), w = [0, 1].map(() => K.s('circle', { cy: -7, r: 7, fill: 'var(--fig-soft)', stroke: 'var(--fig-ink)', 'stroke-width': 2 }, gr)), l = K.label(gr, '', ''); l.setAttribute('text-anchor', 'middle'); l.setAttribute('y', -23); return { gr, b, w, l }; };
    const c1 = cart('a'), c2 = cart('b'), a1 = K.arrow(svg, 'vec-u', 3.4), a2 = K.arrow(svg, 'vec-t', 3.4), l1 = K.label(svg, 'lbl-a', ''), l2 = K.label(svg, 'lbl-b', '');
    l1.setAttribute('text-anchor', 'middle'); l2.setAttribute('text-anchor', 'middle');
    const cap = (t, x, y, c, a) => { const l = K.label(svg, c, t); l.setAttribute('x', x); l.setAttribute('y', y); if (a) l.setAttribute('text-anchor', a); return l; };
    const ZP = 420;
    cap('импульс', 16, 190, ''); K.s('line', { x1: ZP, y1: 152, x2: ZP, y2: 226, stroke: 'var(--fig-soft)', 'stroke-width': 1.6 }, svg);
    const pr = ['a', 'b'].map((c) => K.s('rect', { height: 22, fill: `var(--fig-${c})`, 'fill-opacity': .72 }, svg)), pSum = K.s('line', { y1: 152, y2: 226, stroke: 'var(--fig-ink)', 'stroke-width': 3 }, svg), pLab = cap('сумма', 0, 246, 'lbl-m', 'middle');
    cap('энергия до', 16, 290, ''); cap('энергия сейчас', 16, 338, '');
    const rows = [270, 318].map((y) => ({ y, r: ['d', 'a', 'c'].map((c) => K.s('rect', { y, height: 30, fill: `var(--fig-${c})`, 'fill-opacity': c === 'c' ? .3 : .72 }, svg)) }));
    cap('вместе с центром масс', 16, 382, 'lbl-d'); cap('друг относительно друга', 314, 382, 'lbl-a'); cap('ушло', 640, 382, 'lbl-c');
    const show = K.readout(read, { u1: 'u₁ =', u2: 'u₂ =', p: 'импульс =', q: 'потеряно' });
    const w = (m) => 34 + m * 9;

    function model() {
      const S = st.m1 + st.m2, vc = (st.m1 * st.v1 + st.m2 * st.v2) / S, rel = st.v1 - st.v2, mu = (st.m1 * st.m2) / S;
      return { S, vc, rel, u1: vc - (st.e * rel * st.m2) / S, u2: vc + (st.e * rel * st.m1) / S, Tc: (S * vc * vc) / 2, Tr: (mu * rel * rel) / 2, P: S * vc };
    }
    function draw() {
      const r = model(), hit = r.rel > 0, after = hit && st.t > 0, v1 = after ? r.u1 : st.v1, v2 = after ? r.u2 : st.v2;
      const x1 = MIDX + v1 * st.t * KX, x2 = MIDX + v2 * st.t * KX, w1 = w(st.m1), w2 = w(st.m2);
      [[c1, x1 - w1, w1, st.m1], [c2, x2, w2, st.m2]].forEach(([c, x, ww, m]) => { c.gr.setAttribute('transform', `translate(${x} ${FLOOR})`); c.b.setAttribute('width', ww); c.w[0].setAttribute('cx', 12); c.w[1].setAttribute('cx', ww - 12); c.l.setAttribute('x', ww / 2); c.l.textContent = `${m} кг`; });
      const arrow = (a, l, x, v, name, y) => { if (Math.abs(v) > 0.05) a.set(x, y, x + v * 18, y); else a.hide(); l.textContent = `${name} ${K.f(v, 1)}`; l.setAttribute('x', x + v * 9); l.setAttribute('y', y - 12); };
      arrow(a1, l1, x1 - w1 / 2, v1, after ? 'u₁' : 'υ₁', 62); arrow(a2, l2, x2 + w2 / 2, v2, after ? 'u₂' : 'υ₂', 36);
      const KP = 7, p = [st.m1 * v1, st.m2 * v2]; p.forEach((q, i) => { const from = i ? p[0] : 0, a = ZP + Math.min(from, from + q) * KP; pr[i].setAttribute('x', a); pr[i].setAttribute('width', Math.max(.1, Math.abs(q) * KP)); pr[i].setAttribute('y', 156 + i * 34); });
      pSum.setAttribute('x1', ZP + r.P * KP); pSum.setAttribute('x2', ZP + r.P * KP); pLab.setAttribute('x', ZP + r.P * KP);
      const all = r.Tc + r.Tr, KE = 485 / Math.max(all, 1e-6), left = after ? r.Tr * st.e * st.e : r.Tr;
      [[r.Tc, r.Tr, 0], [r.Tc, left, r.Tr - left]].forEach((parts, i) => { let x = BX + 10; parts.forEach((q, j) => { const ww = q * KE; rows[i].r[j].setAttribute('x', x); rows[i].r[j].setAttribute('width', Math.max(.1, ww)); x += ww; }); });
      show({ u1: hit ? `${K.f(r.u1)} м/с` : 'не догонит', u2: hit ? `${K.f(r.u2)} м/с` : 'удара нет', p: `${K.f(r.P, 1)} кг·м/с`, q: hit ? `${K.f(r.Tr * (1 - st.e ** 2), 1)} из ${K.f(all, 1)} Дж` : '0 Дж' });
    }
    let stop = () => {};
    const on = (key) => (x) => { stop(); st[key] = x; st.t = -T_BEFORE; draw(); };
    K.slider(controls, { label: 'масса m₁', min: 1, max: 8, step: 1, value: st.m1, show: (x) => `${x} кг` }, on('m1'));
    K.slider(controls, { label: 'масса m₂', min: 1, max: 8, step: 1, value: st.m2, show: (x) => `${x} кг` }, on('m2'));
    K.slider(controls, { label: 'скорость υ₁', min: 1, max: 4, step: 0.5, value: st.v1, show: (x) => `${K.f(x, 1)} м/с` }, on('v1'));
    K.slider(controls, { label: 'скорость υ₂', min: -3, max: 0.5, step: 0.5, value: st.v2, show: (x) => `${K.f(x, 1)} м/с` }, on('v2'));
    K.slider(controls, { label: 'восстановление e', min: 0, max: 1, step: 0.1, value: st.e, show: (x) => K.f(x, 1) }, on('e'));
    K.button(buttons, 'Столкнуть', () => { stop(); stop = K.animate((T_BEFORE + T_AFTER) * 1400, (k) => { st.t = -T_BEFORE + k * (T_BEFORE + T_AFTER); draw(); }); });
    K.button(buttons, 'Сначала', () => { stop(); st.t = -T_BEFORE; draw(); });
    draw();
  };
})(window);

// Планета на эллипсе: равные площади за равные времена и третий закон Кеплера.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  const N = 12;                                                         // на сколько равных промежутков делим период

  g.DEMOS.kepler = function (el) {
    const W = 720, H = 430, KX = 100, CY = 206;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Равные площади',
      note: 'Период разбит на двенадцать равных промежутков, у всех секторов одна площадь. Вытяни орбиту и посмотри, где планета спешит. Потом меняй размер орбиты и следи за последним числом.',
      w: W, h: H, aria: 'Планета движется по эллипсу вокруг Солнца, сектора за равные времена',
    });
    const st = { a: 2, e: 0.5, k: 0 };
    const secs = Array.from({ length: N }, (_, i) => K.s('path', { fill: `var(--fig-${i % 2 ? 'a' : 'd'})`, 'fill-opacity': .22, stroke: 'none' }, svg));
    const orb = K.s('ellipse', { fill: 'none', stroke: 'var(--fig-ink)', 'stroke-width': 2 }, svg), ray = K.s('line', { stroke: 'var(--fig-ink)', 'stroke-width': 1.8 }, svg), sun = K.s('circle', { r: 13, fill: 'var(--fig-d)' }, svg);
    const pl = K.s('circle', { r: 9, fill: 'var(--fig-a)', stroke: 'var(--fig-ink)', 'stroke-width': 1.8 }, svg), aV = K.arrow(svg, 'vec-u', 3.4);
    const show = K.readout(read, { r: 'до Солнца', v: 'скорость', T: 'период', q: 'T²/a³ =' });
    const ecc = (M) => { let x = M + st.e * Math.sin(M); for (let i = 0; i < 30; i++) x -= (x - st.e * Math.sin(x) - M) / (1 - st.e * Math.cos(x)); return x; };
    const pos = (M) => { const x = ecc(M); return [st.a * (Math.cos(x) - st.e), st.a * Math.sqrt(1 - st.e ** 2) * Math.sin(x)]; };
    const sx = () => W / 2 + st.a * st.e * KX, X = (p) => sx() + p[0] * KX, Y = (p) => CY - p[1] * KX;
    function frame() {
      orb.setAttribute('cx', W / 2); orb.setAttribute('cy', CY); orb.setAttribute('rx', st.a * KX); orb.setAttribute('ry', st.a * Math.sqrt(1 - st.e ** 2) * KX); sun.setAttribute('cx', sx()); sun.setAttribute('cy', CY);
      secs.forEach((s, i) => { let d = `M${sx()} ${CY}`; for (let j = 0; j <= 16; j++) { const p = pos((2 * Math.PI * (i + j / 16)) / N); d += `L${X(p).toFixed(1)} ${Y(p).toFixed(1)}`; } s.setAttribute('d', `${d}Z`); });
    }
    function draw() {
      const M = 2 * Math.PI * st.k, p = pos(M), q = pos(M + 1e-4), T = Math.pow(st.a, 1.5), r = Math.hypot(p[0], p[1]), v = 29.78 * Math.sqrt(2 / r - 1 / st.a), d = Math.hypot(q[0] - p[0], q[1] - p[1]);
      secs.forEach((s, i) => s.setAttribute('fill-opacity', i < st.k * N ? .5 : .2));
      ray.setAttribute('x1', sx()); ray.setAttribute('y1', CY); ray.setAttribute('x2', X(p)); ray.setAttribute('y2', Y(p)); pl.setAttribute('cx', X(p)); pl.setAttribute('cy', Y(p));
      aV.set(X(p), Y(p), X(p) + ((q[0] - p[0]) / d) * v * 1.7, Y(p) - ((q[1] - p[1]) / d) * v * 1.7);
      show({ r: `${K.f(r, 2)} а. е.`, v: `${K.f(v, 1)} км/с`, T: `${K.f(T, 2)} года`, q: K.f((T * T) / st.a ** 3, 2) });
    }
    let stop = () => {};
    const on = (key) => (x) => { stop(); st[key] = x; st.k = 0; frame(); draw(); };
    K.slider(controls, { label: 'вытянутость орбиты', min: 0, max: 0.75, step: 0.05, value: st.e, show: (x) => K.f(x) }, on('e'));
    K.slider(controls, { label: 'большая полуось', min: 1, max: 2, step: 0.1, value: st.a, show: (x) => `${K.f(x, 1)} а. е.` }, on('a'));
    K.button(buttons, 'Один оборот', () => { stop(); stop = K.animate(3500 * Math.pow(st.a, 1.5), (k) => { st.k = k; draw(); }); });
    K.button(buttons, 'Сначала', () => { stop(); st.k = 0; draw(); });
    frame(); draw();
  };
})(window);

// Два источника на общую нагрузку: токи по правилам Кирхгофа, один источник может заряжать другой.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['kirchhoff-net'] = function (el) {
    const W = 720, H = 370, X = [90, 360, 630], Y = [60, 300];
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Два источника, одна нагрузка',
      note: 'Точки движутся туда, куда течёт ток. Уменьшай вторую ЭДС. Предскажи, при какой его ток станет нулевым. Уменьши ещё, и он превратится из источника в потребителя. В уравнении для верхнего узла сумма всегда сходится.',
      w: W, h: H, aria: 'Схема из двух источников с резисторами и общей нагрузкой, точки показывают направления токов',
    });
    const st = { a: 14, b: 14, R: 5 }, R1 = 2, R2 = 2, put = (t, x, y, a = 'middle') => { const l = K.label(svg, 'lbl-m', t); l.setAttribute('x', x); l.setAttribute('y', y); l.setAttribute('text-anchor', a); return l; };
    const wire = (d) => K.s('path', { d, fill: 'none', stroke: 'var(--fig-ink)', 'stroke-width': 2.4 }, svg), res = (x, y) => K.s('rect', { x: x - 14, y: y - 32, width: 28, height: 64, rx: 3, fill: 'var(--fig-b)', 'fill-opacity': 0.2, stroke: 'var(--fig-b)', 'stroke-width': 2.2 }, svg), bat = (x) => { K.s('path', { d: `M${x - 22} 216H${x + 22}`, stroke: 'var(--fig-c)', 'stroke-width': 4 }, svg); K.s('path', { d: `M${x - 12} 231H${x + 12}`, stroke: 'var(--fig-b)', 'stroke-width': 7 }, svg); };
    [X[0], X[2]].forEach((x) => { wire(`M${X[1]} 60H${x}V92M${x} 156V216M${x} 231V300H${X[1]}`); res(x, 124); bat(x); }); wire(`M${X[1]} 60V148M${X[1]} 212V300`); const load = res(X[1], 180); [Y[0], Y[1]].forEach((y) => K.s('circle', { cx: X[1], cy: y, r: 7, fill: 'var(--fig-ink)' }, svg));
    put('2 Ом', X[0] - 24, 130, 'end'); put('2 Ом', X[2] + 24, 130, 'start'); const tE = [put('', X[0] - 28, 231, 'end'), put('', X[2] + 28, 231, 'start')], tR = put('', X[1] + 26, 187, 'start'), tI = [put('', 225, 40), put('', 495, 40), put('', X[1] - 26, 187, 'end')], eq = put('', 360, 352);
    // ветви: путь от нижнего узла к верхнему (для источников) и от верхнего к нижнему (для нагрузки)
    const LB = 270 + 240 + 270, way = [(s) => (s < 270 ? [X[1] - s, 300] : s < 510 ? [X[0], 300 - (s - 270)] : [X[0] + s - 510, 60]), (s) => (s < 270 ? [X[1] + s, 300] : s < 510 ? [X[2], 300 - (s - 270)] : [X[2] - (s - 510), 60]), (s) => [X[1], 60 + s]], LEN = [LB, LB, 240], N = [18, 18, 6], ds = N.map((n) => Array.from({ length: n }, () => K.s('circle', { r: 5, fill: 'var(--fig-a)' }, svg))), ph = [0, 0, 0];
    const cur = () => { const f = (st.a / R1 + st.b / R2) / (1 / R1 + 1 / R2 + 1 / st.R); return [(st.a - f) / R1, (st.b - f) / R2, f / st.R, f]; }, place = () => ds.forEach((d, k) => d.forEach((c, i) => { const s = (((ph[k] + i * LEN[k] / N[k]) % LEN[k]) + LEN[k]) % LEN[k], p = way[k](s); c.setAttribute('cx', p[0].toFixed(1)); c.setAttribute('cy', p[1].toFixed(1)); })), show = K.readout(read, { f: 'на нагрузке', p: 'мощность нагрузки', s: 'второй источник' });
    const n2 = (v) => K.f(Math.abs(v) < 0.005 ? 0 : v, 2);
    function draw() { const [a, b, c, f] = cur(); tE[0].textContent = `${K.f(st.a, 0)} В`; tE[1].textContent = `${K.f(st.b, 0)} В`; tR.textContent = `${K.f(st.R, 0)} Ом`; tI[0].textContent = `${n2(Math.abs(a))} А ${a < -0.005 ? '←' : '→'}`; tI[1].textContent = `${n2(Math.abs(b))} А ${b < -0.005 ? '→' : '←'}`; tI[2].textContent = `${n2(c)} А ↓`; load.setAttribute('fill-opacity', Math.min(0.8, 0.12 + c * c * st.R / 60).toFixed(2)); eq.textContent = `узел: ${n2(a)} ${b < -0.005 ? '−' : '+'} ${n2(Math.abs(b))} = ${n2(c)}`; show({ f: `${K.f(f, 2)} В`, p: `${K.f(f * c, 1)} Вт`, s: Math.abs(b) < 0.005 ? 'тока нет' : b > 0 ? 'отдаёт энергию' : 'заряжается' }); place(); }
    let stop = () => {}; const run = () => { stop(); const p0 = ph.slice(), v = cur(); stop = K.animate(7000, (k) => { [0, 1, 2].forEach((i) => { ph[i] = p0[i] + v[i] * 26 * 7 * k; }); place(); }); };
    K.slider(controls, { label: 'первая ЭДС', min: 2, max: 20, step: 1, value: st.a, show: (x) => `${K.f(x, 0)} В` }, (x) => { st.a = x; draw(); });
    const sb = K.slider(controls, { label: 'вторая ЭДС', min: 2, max: 20, step: 1, value: st.b, show: (x) => `${K.f(x, 0)} В` }, (x) => { st.b = x; draw(); });
    K.slider(controls, { label: 'нагрузка', min: 1, max: 20, step: 1, value: st.R, show: (x) => `${K.f(x, 0)} Ом` }, (x) => { st.R = x; draw(); });
    K.button(buttons, 'Пустить ток', run); K.button(buttons, 'Одинаковые источники', () => { st.b = st.a; sb.set(st.b); draw(); run(); });
    draw();
  };
})(window);

// Лазер: атомы между зеркалами, накачка, поглощение, спонтанное и вынужденное излучение. Игрушечная модель на отдельных фотонах.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['laser-cavity'] = function (el) {
    const W = 720, H = 400, X1 = 80, X2 = 590, Y1 = 70, Y2 = 230, NC = 20, NR = 5, N = NC * NR;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Собери лазер',
      note: 'Жёлтые атомы возбуждены, серые внизу. Прибавляй накачку понемногу и следи за числом возбуждённых. Луч появляется скачком, когда их становится больше половины с запасом. Потом убери зеркало.',
      w: W, h: H, aria: 'Активная среда между двумя зеркалами, фотоны и график выходящего света',
    });
    const st = { p: 0.25, mir: 1 };
    const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; };
    const ln = (c, w, da) => K.s('path', Object.assign({ fill: 'none', stroke: `var(--fig-${c})`, 'stroke-width': w, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, da ? { 'stroke-dasharray': da } : {}), svg);
    K.s('rect', { x: X1 + 14, y: Y1, width: X2 - X1 - 28, height: Y2 - Y1, rx: 8, fill: 'var(--fig-c)', 'fill-opacity': 0.08, stroke: 'var(--fig-soft)', 'stroke-width': 1.4 }, svg);
    const m1 = ln('ink', 10), m2 = ln('ink', 5); m1.setAttribute('d', `M${X1 - 6} ${Y1 - 6}V${Y2 + 6}`); m2.setAttribute('d', `M${X2 + 3} ${Y1 - 6}V${Y2 + 6}`); put('зеркало', X1 - 6, Y1 - 20); const t2 = put('пропускает 10 %', X2, Y1 - 20); put('луч', 660, Y1 + 20);
    const at = Array.from({ length: N }, (_, i) => ({ x: X1 + 36 + (i % NC) * (X2 - X1 - 72) / (NC - 1), y: Y1 + 18 + Math.floor(i / NC) * (Y2 - Y1 - 36) / (NR - 1), e: 0 })); const lo = ln('soft', 9), hi = ln('d', 11), ph = ln('a', 3.4), side = ln('b', 2.6), gr = ln('a', 2.6), gi = ln('d', 2, '5 5'), hf = ln('soft', 1.4, '3 6');
    ln('ink', 2).setAttribute('d', 'M80 290V378H690'); put('выходит света', 86, 300, 'start', 'lbl-a'); put('возбуждено атомов', 290, 300, 'start', 'lbl-d'); hf.setAttribute('d', 'M80 340H690'); put('половина', 684, 334, 'end');
    let seed = 9, P = [], S = [], out = 0, hO = [], hN = [], tick = 0, stop = null; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const show = K.readout(read, { n: 'возбуждено', i: 'инверсия', f: 'фотонов вдоль оси', o: 'что видно' });
    function step() {
      const row = (y) => Math.max(0, Math.min(NR - 1, Math.round((y - Y1 - 18) / ((Y2 - Y1 - 36) / (NR - 1)))));
      at.forEach((a) => { if (!a.e) { if (rnd() < st.p * 0.05) a.e = 1; } else if (rnd() < 0.012) { a.e = 0; const f = rnd() * 2 * Math.PI, ax = Math.abs(Math.sin(f)) < 0.05; if (ax) P.push({ x: a.x, y: a.y, d: Math.cos(f) > 0 ? 1 : -1 }); else S.push({ x: a.x, y: a.y, c: Math.cos(f), s: Math.sin(f) }); } });
      let o = 0; const add = []; P = P.filter((p) => {
        const x0 = p.x; p.x += 26 * p.d; if (p.x < X2 && p.x > X1) { const r = row(p.y), a = at.slice(r * NC, r * NC + NC).find((q) => (q.x - x0) * p.d > 0 && (p.x - q.x) * p.d >= 0); if (a && rnd() < 0.6) { if (a.e) { a.e = 0; if (P.length + add.length < 260) add.push({ x: p.x, y: p.y, d: p.d }); } else { a.e = 1; return false; } } }
        if (p.x <= X1) { p.x = X1 + 1; p.d = 1; } else if (p.x >= X2 && p.d > 0) { if (p.x < X2 + 26) { if (st.mir && rnd() > 0.1) { p.x = X2 - 1; p.d = -1; } else o++; } } return p.x < 712; }); P.push(...add);
      S.forEach((p) => { p.x += 14 * p.c; p.y += 14 * p.s; }); S = S.filter((p) => p.x > 20 && p.x < X2 - 4 && p.y > 26 && p.y < 268); out = 0.94 * out + 0.06 * o; tick++; if (tick % 3 === 0) { hO.push(out); hN.push(at.reduce((s, a) => s + a.e, 0) / N); if (hO.length > 200) { hO.shift(); hN.shift(); } }
    }
    function draw() {
      const D = (q) => q.map((a) => `M${a.x.toFixed(1)} ${a.y.toFixed(1)}h.1`).join('') || 'M0 0', n = at.reduce((s, a) => s + a.e, 0), L = (h, k) => h.map((v, i) => `${i ? 'L' : 'M'}${80 + i * 3.05} ${(378 - Math.min(76, k * v)).toFixed(1)}`).join('') || 'M0 0'; lo.setAttribute('d', D(at.filter((a) => !a.e))); hi.setAttribute('d', D(at.filter((a) => a.e))); ph.setAttribute('d', P.map((p) => `M${p.x.toFixed(1)} ${p.y.toFixed(1)}h${-13 * p.d}`).join('') || 'M0 0'); side.setAttribute('d', S.map((p) => `M${p.x.toFixed(1)} ${p.y.toFixed(1)}l${(-10 * p.c).toFixed(1)} ${(-10 * p.s).toFixed(1)}`).join('') || 'M0 0'); gr.setAttribute('d', L(hO, 60)); gi.setAttribute('d', L(hN, 76)); m2.setAttribute('visibility', st.mir ? 'visible' : 'hidden'); t2.textContent = st.mir ? 'пропускает 10 %' : 'зеркала нет';
      show({ n: `${n} из ${N}`, i: n > N / 2 ? `есть, +${2 * n - N}` : 'нет', f: String(P.filter((p) => p.x < X2).length), o: out > 0.22 ? 'луч' : n ? 'слабое свечение' : 'темно' });
    }
    const run = () => { if (stop) stop(); let last = 0; stop = K.animate(30000, (k) => { const n = Math.floor(k * 900); while (last < n) { step(); last++; } draw(); }); };
    const reset = () => { at.forEach((a) => { a.e = 0; }); P = []; S = []; hO = []; hN = []; out = 0; draw(); };
    K.slider(controls, { label: 'накачка', min: 0, max: 1, step: 0.05, value: st.p, show: (x) => K.f(x, 2) }, (x) => { st.p = x; }); K.button(buttons, 'Включить накачку', run); const b = K.button(buttons, 'Убрать зеркало', () => { st.mir = 1 - st.mir; b.textContent = st.mir ? 'Убрать зеркало' : 'Вернуть зеркало'; draw(); }); K.button(buttons, 'Всё сначала', () => { if (stop) stop(); stop = null; reset(); }); reset();
    el.__laser = { st, step, get: () => ({ n: at.reduce((s, a) => s + a.e, 0), out, P: P.length }) };
  };
})(window);

// Контур и груз на пружине качаются вместе: заряд, ток, энергии и тепло. Меняются L, C и R.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['lc-swing'] = function (el) {
    const W = 720, H = 460, GX = 350, GW = 330, GY = 128, GA = 84, TM = 200, U0 = 10; // окно графика 200 мкс
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Контур и пружина в такт',
      note: 'Сначала предскажи, потом проверь. Ёмкость увеличили в четыре раза: сколько колебаний останется на графике? Что будет с суммой энергий, если добавить сопротивление? При каком R конденсатор перестанет перезаряжаться?',
      w: W, h: H, aria: 'Колебательный контур, груз на пружине, графики заряда и тока, столбики энергии',
    });
    const st = { L: 2, C: 20, R: 0, t: 0 };
    const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; };
    const wire = (d, c = 'ink', w = 3) => K.s('path', { d, fill: 'none', stroke: `var(--fig-${c})`, 'stroke-width': w }, svg);
    wire('M70 116V46H250V72M70 136V206H250V180'); wire('M34 116H106M34 136H106', 'c', 5); wire('M250 72a18 13 0 0 1 0 27a18 13 0 0 1 0 27a18 13 0 0 1 0 27a18 13 0 0 1 0 27', 'a', 4);
    const halo = K.s('ellipse', { cx: 256, cy: 126, rx: 36, ry: 68, fill: 'var(--fig-a)' }, svg), aI = K.arrow(svg, '', 3.6); aI.el.querySelector('line').style.stroke = 'var(--fig-a)'; aI.el.querySelector('polygon').style.fill = 'var(--fig-a)';
    const qs = [-24, 0, 24].map((d) => [wire('', 'c', 3), wire('', 'c', 3), d]), res = K.s('rect', { x: 126, y: 195, width: 68, height: 22, fill: 'var(--fig-bg, #111)', stroke: 'var(--fig-d)', 'stroke-width': 2.4 }, svg), rl = put('R', 160, 242);
    put('C', 22, 132, 'end'); put('L', 292, 132, 'start');
    wire('M30 278V346H300', 'soft', 2.4); wire('M30 278V346', 'ink', 5); const sp = wire('', 'ink', 2.6), m = K.s('rect', { y: 288, width: 44, height: 56, rx: 4, fill: 'var(--fig-soft)', stroke: 'var(--fig-ink)', 'stroke-width': 2.4 }, svg); wire('M190 270V352', 'soft', 1.6).setAttribute('stroke-dasharray', '6 6');
    wire(`M${GX} ${GY - GA - 14}V${GY + GA + 12}M${GX} ${GY}H${GX + GW + 14}`, 'soft', 2); put('заряд', GX + 14, GY - GA - 14, 'start', 'lbl-c'); put('ток', GX + 108, GY - GA - 14, 'start', 'lbl-a'); [50, 100, 150, 200].forEach((v) => put(String(v), GX + v / TM * GW, GY + GA + 28)); put('t, мкс', GX + GW + 12, GY + GA + 50, 'end');
    const c1 = wire('', 'c', 3.4), c2 = wire('', 'a', 3.4), p1 = K.s('circle', { r: 7, fill: 'var(--fig-ink)' }, svg), p2 = K.s('circle', { r: 7, fill: 'var(--fig-ink)' }, svg);
    const bars = [['конденсатор', 'c'], ['катушка', 'a'], ['тепло', 'd']].map(([t, c], i) => { const y = 318 + i * 44; put(t, GX + 112, y + 18, 'end'); wire(`M${GX + 124} ${y}V${y + 26}`, 'soft', 2); return K.s('rect', { x: GX + 124, y, height: 26, fill: `var(--fig-${c})` }, svg); }); put('энергия', GX + 124, 304, 'start');
    const show = K.readout(read, { T: 'период', n: 'колебаний за 200 мкс', u: 'напряжение', i: 'ток', q: 'добротность' });
    const at = (t) => { // t в мкс → доли: заряд, ток
      const L = st.L * 1e-3, C = st.C * 1e-9, w0 = 1 / Math.sqrt(L * C), b = st.R / 2 / L, s = t * 1e-6, d = w0 * w0 - b * b, e = Math.exp(-b * s);
      if (Math.abs(d) < w0 * w0 * 1e-6) return [e * (1 + b * s), -w0 * s * e];
      if (d > 0) { const w = Math.sqrt(d); return [e * (Math.cos(w * s) + b / w * Math.sin(w * s)), -w0 / w * e * Math.sin(w * s)]; }
      const w = Math.sqrt(-d), p = Math.exp((w - b) * s), n = Math.exp((-w - b) * s); return [(p + n) / 2 + b / w * (p - n) / 2, -w0 / w * (p - n) / 2];
    };
    function draw(t) {
      st.t = t; const L = st.L * 1e-3, C = st.C * 1e-9, rho = Math.sqrt(L / C), [q, i] = at(t), X = (z) => GX + z / TM * GW, osc = st.R < 2 * rho * 0.9999, T = osc ? 2 * Math.PI / Math.sqrt(1 / (L * C) - (st.R / 2 / L) ** 2) * 1e6 : 0;
      qs.forEach(([a, b, d]) => { const k = 9 * Math.sqrt(Math.abs(q)), x = 70 + d, pl = (y) => `M${x - k} ${y}h${2 * k}M${x} ${y - k}v${2 * k}`, mi = (y) => `M${x - k} ${y}h${2 * k}`; a.setAttribute('d', q > 0 ? pl(100) : mi(100)); b.setAttribute('d', q > 0 ? mi(153) : pl(153)); a.style.stroke = `var(--fig-${q > 0 ? 'c' : 'b'})`; b.style.stroke = `var(--fig-${q > 0 ? 'b' : 'c'})`; });
      if (Math.abs(i) > 0.04) aI.set(160 + 60 * i, 26, 160 - 60 * i, 26); else aI.hide(); halo.setAttribute('fill-opacity', (0.42 * i * i).toFixed(3));
      res.setAttribute('visibility', st.R ? 'visible' : 'hidden'); rl.setAttribute('visibility', st.R ? 'visible' : 'hidden');
      const mx = 190 + 62 * q; m.setAttribute('x', mx - 22); let z = 'M32 316H42'; const w = (mx - 22 - 52) / 14; for (let k = 0; k < 14; k++) z += `L${(42 + w * (k + 0.5)).toFixed(1)} ${k % 2 ? 304 : 328}`; sp.setAttribute('d', `${z}L${(mx - 32).toFixed(1)} 316H${(mx - 22).toFixed(1)}`);
      let a = '', b = ''; for (let n = 0; n <= 400; n++) { const s = TM * n / 400, [u, v] = at(s); a += `${n ? 'L' : 'M'}${X(s).toFixed(1)} ${(GY - GA * u).toFixed(1)}`; b += `${n ? 'L' : 'M'}${X(s).toFixed(1)} ${(GY - GA * v).toFixed(1)}`; } c1.setAttribute('d', a); c2.setAttribute('d', b); p1.setAttribute('cx', X(t)); p1.setAttribute('cy', GY - GA * q); p2.setAttribute('cx', X(t)); p2.setAttribute('cy', GY - GA * i);
      [q * q, i * i, Math.max(0, 1 - q * q - i * i)].forEach((v, k) => bars[k].setAttribute('width', (v * 210).toFixed(1)));
      show({ T: osc ? `${K.f(T, 1)} мкс` : 'колебаний нет', n: osc ? K.f(TM / T, 1) : '0', u: `${K.f(U0 * q, 1)} В`, i: `${K.f(U0 / rho * i * 1000, 1)} мА`, q: st.R ? K.f(rho / st.R, 1) : 'бесконечна' });
    }
    let stop = () => {}; const S = (o, k) => K.slider(controls, o, (x) => { stop(); st[k] = x; draw(st.t); });
    S({ label: 'ёмкость', min: 10, max: 90, step: 5, value: st.C, show: (x) => `${K.f(x, 0)} нФ` }, 'C'); S({ label: 'индуктивность', min: 1, max: 9, step: 0.5, value: st.L, show: (x) => `${K.f(x, 1)} мГн` }, 'L'); S({ label: 'сопротивление', min: 0, max: 700, step: 10, value: st.R, show: (x) => `${K.f(x, 0)} Ом` }, 'R');
    const s = K.slider(controls, { label: 'время', min: 0, max: TM, step: 0.5, value: 0, show: (x) => `${K.f(x, 1)} мкс` }, (x) => { stop(); draw(x); }); K.button(buttons, 'Замкнуть ключ', () => { stop(); stop = K.animate(12000, (k) => { s.set(TM * k); draw(TM * k); }); }); draw(0);
  };
})(window);

// Струя из бака: скорость по Торричелли, дальность и вытекание.
(function (g) {
  'use strict';
  const K = g.DemoKit, G = 9.81;
  g.DEMOS.leak = function (el) {
    const W = 720, H = 400, FL = 356, TX = 50, TW = 170, M = 300;                       // M — пикселей на метр
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Откуда бьёт дальше',
      note: 'Двигай дырку вверх и вниз и найди место, откуда струя летит дальше всего. Кнопка «Запомнить» оставит прежнюю струю на рисунке. Потом дай воде вытечь и следи, как слабеет струя.',
      w: W, h: H, aria: 'Бак с водой и струя из отверстия в стенке, которая падает на пол',
    });
    const st = { z: 1, y: 0.25, t: 0, ghosts: [] }, RAT = 2500;                          // RAT — во сколько раз бак шире дырки
    const gh = K.s('path', { fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 2.4, 'stroke-dasharray': '6 5' }, svg);
    const wat = K.s('rect', { x: TX, width: TW, fill: 'var(--fig-a)', 'fill-opacity': .28 }, svg), wall = K.s('path', { fill: 'none', stroke: 'var(--fig-ink)', 'stroke-width': 3.4 }, svg);
    K.s('line', { x1: 20, x2: 700, y1: FL, y2: FL, stroke: 'var(--fig-ink)', 'stroke-width': 2 }, svg);
    const jet = K.s('path', { fill: 'none', stroke: 'var(--fig-a)', 'stroke-width': 4.4, 'stroke-linecap': 'round' }, svg), aV = K.arrow(svg, 'vec-u', 3.4), lV = K.label(svg, 'lbl-a', 'υ');
    const dim = K.s('path', { fill: 'none', stroke: 'var(--fig-d)', 'stroke-width': 2 }, svg), lH = K.label(svg, 'lbl-d', 'H'), lX = K.label(svg, 'lbl-d', 'x');
    const show = K.readout(read, { h: 'глубина дырки H', v: 'скорость струи', x: 'дальность', t: 'прошло' });
    const dep = () => Math.max(0, st.z - st.y), T = () => RAT * Math.sqrt(2 * dep() / G);
    const curve = (h, y) => { const v = Math.sqrt(2 * G * h), tf = Math.sqrt(2 * y / G); let d = ''; for (let i = 0; i <= 40; i++) { const t = tf * i / 40; d += `${i ? 'L' : 'M'}${(TX + TW + v * t * M).toFixed(1)} ${(FL - (y - G * t * t / 2) * M).toFixed(1)}`; } return d; };
    function draw() {
      const h0 = dep(), h = h0 * (1 - st.t) ** 2, lvl = h0 > 0 ? st.y + h : st.z, v = Math.sqrt(2 * G * h), x = 2 * Math.sqrt(h * st.y), hy = FL - st.y * M, xr = TX + TW;
      wat.setAttribute('y', FL - lvl * M); wat.setAttribute('height', lvl * M);
      wall.setAttribute('d', `M${TX} ${FL - 1.08 * M}V${FL}H${xr}V${hy + 5}M${xr} ${hy - 5}V${FL - 1.08 * M}`);
      jet.setAttribute('d', h > 1e-4 ? curve(h, st.y) : ''); gh.setAttribute('d', st.ghosts.map((q) => curve(q[0], q[1])).join(''));
      if (v > .3) { aV.set(xr + 4, hy, xr + 4 + v * 16, hy); lV.setAttribute('opacity', 1); lV.setAttribute('x', xr + 12 + v * 16); lV.setAttribute('y', hy - 6); } else { aV.hide(); lV.setAttribute('opacity', 0); }
      const X = xr + x * M; dim.setAttribute('d', `M${xr - 26} ${FL - lvl * M}V${hy}M${xr - 33} ${hy}h14M${xr} ${FL + 16}H${X.toFixed(1)}M${xr} ${FL + 9}v14M${X.toFixed(1)} ${FL + 9}v14`);
      lH.setAttribute('x', xr - 52); lH.setAttribute('y', (FL - lvl * M + hy) / 2 + 6); lH.setAttribute('opacity', h > .08 ? 1 : 0); lX.setAttribute('x', (xr + X) / 2 - 4); lX.setAttribute('y', FL + 38); lX.setAttribute('opacity', x > .1 ? 1 : 0);
      show({ h: `${K.f(h, 2)} м`, v: `${K.f(v, 2)} м/с`, x: `${K.f(x, 2)} м`, t: `${K.f(st.t * T() / 60, 1)} из ${K.f(T() / 60, 1)} мин` });
    }
    let stop = () => {};
    const on = (key) => (x) => { stop(); st[key] = x; st.t = 0; draw(); };
    K.slider(controls, { label: 'высота дырки над полом', min: 0.05, max: 0.95, step: 0.05, value: st.y, show: (x) => `${K.f(x, 2)} м` }, on('y'));
    K.slider(controls, { label: 'уровень воды', min: 0.5, max: 1, step: 0.05, value: st.z, show: (x) => `${K.f(x, 2)} м` }, (x) => { st.ghosts = []; on('z')(x); });
    K.button(buttons, 'Запомнить', () => { stop(); st.t = 0; if (dep() > 0) { st.ghosts.push([dep(), st.y]); if (st.ghosts.length > 5) st.ghosts.shift(); } draw(); });
    K.button(buttons, 'Дать вытечь', () => { stop(); if (dep() > 0) stop = K.animate(7000, (k) => { st.t = k; draw(); }); });
    draw();
  };
})(window);

// Оптическая скамья: предмет, тонкая линза, изображение. Два луча строят его на глазах.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['lens-bench'] = function (el) {
    const W = 720, H = 440, X = 360, Y = 230, M = 5.6, HO = 9; // пикселей на сантиметр, высота предмета в см
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Оптическая скамья',
      note: 'Подвигай предмет от дальнего края к линзе. Заметь, где изображение убегает с экрана и с какой стороны возвращается. Потом поставь рассеивающую линзу.',
      w: W, h: H, aria: 'Предмет, линза и изображение на оптической оси',
    });
    const st = { a: 45, F: 15, s: 1 };
    const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; };
    const ln = (c, w, da) => K.s('path', Object.assign({ fill: 'none', stroke: `var(--fig-${c})`, 'stroke-width': w, 'stroke-linecap': 'round' }, da ? { 'stroke-dasharray': da } : {}), svg);
    ln('soft', 1.6, '7 6').setAttribute('d', `M0 ${Y}H${W}`);
    const lens = K.s('path', { fill: 'var(--fig-b)', 'fill-opacity': 0.2, stroke: 'var(--fig-b)', 'stroke-width': 2.4 }, svg), v1 = ln('d', 2, '7 7'), v2 = ln('a', 2, '7 7'), r1 = ln('d', 3), r2 = ln('a', 3), ob = ln('ink', 6), im = ln('c', 6);
    const f1 = K.s('circle', { cy: Y, r: 6, fill: 'var(--fig-c)' }, svg), f2 = K.s('circle', { cy: Y, r: 6, fill: 'var(--fig-c)' }, svg), t1 = put('F', 0, Y + 30, 'middle', 'lbl-c'), t2 = put('F', 0, Y + 30, 'middle', 'lbl-c'), far = put('изображение за краем', W - 12, 34, 'end', 'lbl-c');
    const show = K.readout(read, { b: 'до изображения', g: 'увеличение', k: 'какое оно' });
    const arrow = (x, h) => { const y = Y - h * M, s = Math.sign(h), q = Math.min(12, Math.abs(h) * M * 0.5); return `M${x} ${Y}V${y}M${x - q * 0.6} ${y + s * q}L${x} ${y}L${x + q * 0.6} ${y + s * q}`; };
    function draw() {
      const F = st.F * st.s, a = st.a, xo = X - a * M, yo = Y - HO * M, d = a - F, inf = Math.abs(d) < 1e-6, b = inf ? Infinity : F * a / d, h = inf ? 0 : -HO * b / a, xi = X + b * M, R = (W - X) / M;
      lens.setAttribute('d', st.s > 0 ? `M${X} ${Y - 150}Q${X + 34} ${Y} ${X} ${Y + 150}Q${X - 34} ${Y} ${X} ${Y - 150}Z` : `M${X - 13} ${Y - 150}H${X + 13}Q${X - 5} ${Y} ${X + 13} ${Y + 150}H${X - 13}Q${X + 5} ${Y} ${X - 13} ${Y - 150}Z`);
      [[f1, t1, -1], [f2, t2, 1]].forEach(([c, t, s]) => { const x = X + s * st.F * M; c.setAttribute('cx', x); t.setAttribute('x', x); });
      ob.setAttribute('d', arrow(xo, HO)); const seen = !inf && xi > 6 && xi < W - 6 && Math.abs(h) * M < 205; im.setAttribute('d', seen ? arrow(xi, h) : ''); far.setAttribute('opacity', seen ? 0 : 1);
      // луч 1: параллельно оси, потом через фокус; луч 2: через центр линзы
      r1.setAttribute('d', `M${xo} ${yo}H${X}L${W} ${yo + R * M * HO / F}`); r2.setAttribute('d', `M${xo} ${yo}L${W} ${Y + R * M * HO / a}`);
      if (b < 0) { v1.setAttribute('d', `M${X} ${yo}L${xi} ${Y - h * M}`); v2.setAttribute('d', `M${xo} ${yo}L${xi} ${Y - h * M}`); } else { v1.setAttribute('d', ''); v2.setAttribute('d', ''); }
      const G = Math.abs(b / a); show(inf ? { b: 'бесконечность', g: 'нет', k: 'лучи вышли параллельными' } : { b: `${K.f(b, 1)} см`, g: K.f(G, 2), k: `${b > 0 ? 'действительное, перевёрнутое' : 'мнимое, прямое'}, ${Math.abs(G - 1) < 0.005 ? 'равное' : G > 1 ? 'увеличенное' : 'уменьшенное'}` });
    }
    K.slider(controls, { label: 'до предмета', min: 4, max: 60, step: 0.5, value: st.a, show: (x) => `${K.f(x, 1)} см` }, (x) => { st.a = x; draw(); });
    K.slider(controls, { label: 'фокусное расстояние', min: 8, max: 25, step: 0.5, value: st.F, show: (x) => `${K.f(x, 1)} см` }, (x) => { st.F = x; draw(); });
    const bt = K.button(buttons, 'Поставить рассеивающую', () => { st.s = -st.s; bt.textContent = st.s > 0 ? 'Поставить рассеивающую' : 'Поставить собирающую'; draw(); });
    draw();
  };
})(window);

// Световые часы: одни стоят, другие летят. Луч у обоих движется с одной скоростью.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS.lightclock = function (el) {
    const W = 720, H = 400, L = 110, YA = 36, YB = 226, X0 = 70, C = 110;               // C — пикселей света за секунду, тик стоящих часов 2 с
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Часы из света',
      note: 'Сверху часы на Земле, снизу такие же на корабле. Лучи летят с одинаковой скоростью, но нижнему приходится идти наискосок. Прибавь скорость корабля и сравни число тиков.',
      w: W, h: H, aria: 'Двое световых часов: верхние стоят, нижние летят вправо, луч нижних рисует зигзаг',
    });
    const st = { b: 0.6, t: 0 };
    const mir = () => K.s('path', { fill: 'none', stroke: 'var(--fig-ink)', 'stroke-width': 5, 'stroke-linecap': 'round' }, svg), mA = mir(), mB = mir();
    const zA = K.s('path', { fill: 'none', stroke: 'var(--fig-b)', 'stroke-width': 2.6, 'stroke-opacity': .7 }, svg), zB = K.s('path', { fill: 'none', stroke: 'var(--fig-b)', 'stroke-width': 2.6, 'stroke-opacity': .7 }, svg);
    const ph = [0, 1].map(() => K.s('circle', { r: 8, fill: 'var(--fig-b)', stroke: 'var(--fig-ink)', 'stroke-width': 1.6 }, svg)), aV = K.arrow(svg, 'vec-u', 3.4), lV = K.label(svg, 'lbl-a', 'υ');
    const cap = (y, s) => { const l = K.label(svg, 'lbl-m', s); l.setAttribute('x', 690); l.setAttribute('y', y); l.setAttribute('text-anchor', 'end'); return l; }; cap(YA + 6, 'на Земле'); cap(YB + L + 44, 'на корабле');
    const show = K.readout(read, { g: 'лоренц-фактор γ', a: 'тиков на Земле', b: 'тиков на корабле' });
    const gam = () => 1 / Math.sqrt(1 - st.b ** 2), TE = () => Math.min(12, (W - X0 - 60) / (C * Math.max(st.b, .01)));      // пока корабль не долетит до края
    const tri = (q) => { const f = q - Math.floor(q); return f < .5 ? 2 * f : 2 - 2 * f; };
    function draw() {
      const T = TE(), t = st.t * T, P = (2 * L) / C, G = gam(), x = X0 + st.b * C * t;
      mA.setAttribute('d', `M${X0 - 34} ${YA}h68M${X0 - 34} ${YA + L}h68`); mB.setAttribute('d', `M${x - 34} ${YB}h68M${x - 34} ${YB + L}h68`);
      const qa = t / P, qb = t / P / G; zA.setAttribute('d', `M${X0} ${YA + L}V${YA + L - L * Math.min(1, 2 * qa)}`);
      let d = `M${X0} ${YB + L}`; for (let i = 1; i * .5 < qb; i++) d += `L${X0 + st.b * C * P * G * i * .5} ${YB + (i % 2 ? 0 : L)}`; d += `L${x} ${YB + L - L * tri(qb)}`; zB.setAttribute('d', d);
      ph[0].setAttribute('cx', X0); ph[0].setAttribute('cy', YA + L - L * tri(qa)); ph[1].setAttribute('cx', x); ph[1].setAttribute('cy', YB + L - L * tri(qb));
      if (st.b > .05) { aV.set(x - 20, YB + L + 24, x - 20 + 70 * st.b, YB + L + 24); lV.setAttribute('x', x - 12 + 70 * st.b); lV.setAttribute('y', YB + L + 30); lV.setAttribute('opacity', 1); } else { aV.hide(); lV.setAttribute('opacity', 0); }
      show({ g: K.f(G, 2), a: K.f(qa, 1), b: K.f(qb, 1) });
    }
    let stop = () => {};
    K.slider(controls, { label: 'скорость корабля', min: 0, max: 0.95, step: 0.05, value: st.b, show: (x) => `${K.f(x, 2)} c` }, (x) => { stop(); st.b = x; st.t = 0; draw(); });
    K.button(buttons, 'Пустить', () => { stop(); stop = K.animate(TE() * 1000, (k) => { st.t = k; draw(); }); });
    K.button(buttons, 'Сначала', () => { stop(); st.t = 0; draw(); });
    draw();
  };
})(window);

// Фигуры Лиссажу: частоты по осям, сдвиг фаз, медленный уход фазы.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS.lissajous = function (el) {
    const W = 720, H = 440, CX = 250, CY = 246, A = 150;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Рисуем фигуры Лиссажу',
      note: 'Точка колеблется сразу по двум осям, ползунки по краям показывают каждое колебание отдельно. Поставь 1 : 1 и меняй сдвиг фаз: прямая, эллипс, круг. Потом поменяй частоты и сосчитай касания сторон. Кнопка «Сбить частоту» добавит по y одну десятую от общей частоты.',
      w: W, h: H, aria: 'Точка рисует фигуру Лиссажу внутри квадрата, рядом с квадратом показаны колебания по каждой оси',
    });
    const st = { m: 2, n: 3, f: 45, t: 0, e: 0, tr: [] };
    const s = (d, w, c = '--fig-ink', dash = '') => K.s('path', { d, fill: 'none', stroke: `var(${c})`, 'stroke-width': w, 'stroke-dasharray': dash, 'stroke-linejoin': 'round' }, svg);
    K.s('rect', { x: CX - A, y: CY - A, width: 2 * A, height: 2 * A, fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 1.6, 'stroke-dasharray': '4 6' }, svg);
    s(`M${CX - A} ${CY - A - 34}H${CX + A}M${CX + A + 34} ${CY - A}V${CY + A}`, 1.6, '--fig-soft');
    const ghost = s('', 1.6, '--fig-soft'), tr = s('', 3, '--fig-a'), gd = s('', 1.4, '--fig-soft', '4 5');
    const px = K.s('circle', { r: 9, cy: CY - A - 34, fill: 'var(--fig-c)' }, svg), py = K.s('circle', { r: 9, cx: CX + A + 34, fill: 'var(--fig-b)' }, svg), p = K.s('circle', { r: 9, fill: 'var(--fig-a)', stroke: 'var(--fig-ink)', 'stroke-width': 2 }, svg);
    const put = (cls, t, x, y) => { const l = K.label(svg, cls, t); l.setAttribute('x', x); l.setAttribute('y', y); return l; };
    put('lbl-c', 'x', CX + A + 14, CY - A - 28); put('lbl-b', 'y', CX + A + 28, CY + A + 28);
    const q = put('', '', 480, 190), q2 = put('lbl-m', '', 480, 226), show = K.readout(read, { r: 'отношение частот', x: 'касаний правой стороны', y: 'касаний верхней стороны' });
    const gcd = (a, b) => (b ? gcd(b, a % b) : a);
    const P = (t, ph) => [CX + A * Math.cos(st.m * t), CY - A * Math.cos(st.n * t + ph)];
    function draw() {
      const f0 = (st.f * Math.PI) / 180, k = gcd(st.m, st.n), ph = (t) => f0 + st.e * t, pt = P(st.t, ph(st.t));
      let d = ''; for (let i = 0; i <= 400; i++) { const c = P((2 * Math.PI * i) / 400, st.e ? ph(st.t) : f0); d += `${i ? 'L' : 'M'}${c[0].toFixed(1)} ${c[1].toFixed(1)}`; } ghost.setAttribute('d', d);
      const from = Math.max(0, st.t - 2 * Math.PI); d = ''; const n = Math.ceil((st.t - from) * 64); for (let i = 0; i <= n; i++) { const t = n ? from + ((st.t - from) * i) / n : 0, c = P(t, ph(t)); d += `${i ? 'L' : 'M'}${c[0].toFixed(1)} ${c[1].toFixed(1)}`; } tr.setAttribute('d', st.t ? d : '');
      p.setAttribute('cx', pt[0]); p.setAttribute('cy', pt[1]); px.setAttribute('cx', pt[0]); py.setAttribute('cy', pt[1]); gd.setAttribute('d', `M${pt[0]} ${CY - A - 34}V${pt[1]}H${CX + A + 34}`);
      const flat = !st.e && (() => { const s0 = Math.sin((st.m / k) * f0); return Math.abs(s0) < 1e-6; })();
      q.textContent = `частоты ${st.m} : ${st.n}`; q2.textContent = st.e ? 'фаза уходит' : flat ? 'линия: туда и обратно' : 'кривая замкнута';
      show({ r: `${st.m / k} : ${st.n / k}`, x: flat ? 'не считать' : String(st.m / k), y: flat ? 'не считать' : String(st.n / k) });
    }
    let stop = () => {};
    const run = (T, e) => { stop(); st.e = e; st.t = 0; stop = K.animate((T / (2 * Math.PI)) * 5000, (k) => { st.t = T * k; draw(); }); };
    const go = (k) => (x) => { stop(); st[k] = x; st.t = 0; st.e = 0; draw(); };
    K.slider(controls, { label: 'частота по x', min: 1, max: 5, step: 1, value: st.m, show: (x) => String(x) }, go('m'));
    K.slider(controls, { label: 'частота по y', min: 1, max: 5, step: 1, value: st.n, show: (x) => String(x) }, go('n'));
    K.slider(controls, { label: 'сдвиг фаз φ', min: 0, max: 180, step: 15, value: st.f, show: (x) => `${x}°` }, go('f'));
    K.button(buttons, 'Рисовать', () => run(2 * Math.PI, 0));
    K.button(buttons, 'Сбить частоту', () => run(10 * Math.PI, 0.1));
    K.button(buttons, 'Сначала', () => { stop(); st.t = 0; st.e = 0; draw(); });
    draw();
  };
})(window);

// Магнит (точечный диполь на оси) пролетает сквозь катушку с постоянной скоростью: поток, ЭДС и направление тока.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['magnet-coil'] = function (el) {
    const W = 720, H = 430, CX = 250, CY = 96, PX = 20, GX = 60, GW = 600, G1 = 262, G2 = 376, A = 40; // 20 точек на см; графики
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Магнит летит сквозь катушку',
      note: 'Верхний график: потокосцепление, нижний: ЭДС. Полёт показан замедленно, скорость магнита держим постоянной. Предскажи до запуска: сколько раз ЭДС обратится в ноль? Что станет с графиками, если лететь вдвое быстрее? А если перевернуть магнит?',
      w: W, h: H, aria: 'Магнит движется сквозь катушку, ниже графики потока и ЭДС',
    });
    const st = { v: 1, N: 200, s: 1, k: 1 }, R = 2.5, M = 1.5e-2, L = 9; // радиус катушки, см; поток в центре на виток, мВб; магнит идёт от −9 до 9 см
    const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const l = K.label(svg, c, t); l.setAttribute('x', x); l.setAttribute('y', y); l.setAttribute('text-anchor', a); return l; };
    const coil = Array.from({ length: 5 }, (_, i) => K.s('ellipse', { cx: CX - 24 + i * 12, cy: CY, rx: 12, ry: R * PX, fill: 'none', stroke: 'var(--fig-c)', 'stroke-width': 3 }, svg));
    const mag = K.s('g', {}, svg), pN = K.s('rect', { y: -15, width: 34, height: 30 }, mag), pS = K.s('rect', { y: -15, width: 34, height: 30 }, mag), tN = K.label(mag, 'lbl-m', 'N'), tS = K.label(mag, 'lbl-m', 'S'); [tN, tS].forEach((t) => { t.setAttribute('y', 6); t.setAttribute('text-anchor', 'middle'); });
    pN.setAttribute('fill', 'var(--fig-c)'); pS.setAttribute('fill', 'var(--fig-b)'); [pN, pS].forEach((p) => p.setAttribute('fill-opacity', 0.55));
    K.s('circle', { cx: 590, cy: 98, r: 62, fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 2.4 }, svg); [-1, 0, 1].forEach((q) => K.s('path', { d: `M${590 + 52 * Math.sin(q * 0.9)} ${128 - 78 * Math.cos(q * 0.9)}L${590 + 58 * Math.sin(q * 0.9)} ${128 - 87 * Math.cos(q * 0.9)}`, stroke: 'var(--fig-soft)', 'stroke-width': 2.4 }, svg)); const needle = K.arrow(svg, '', 3.4); needle.el.querySelector('line').style.stroke = 'var(--fig-a)'; needle.el.querySelector('polygon').style.fill = 'var(--fig-a)'; put('гальванометр', 590, 184);
    [G1, G2].forEach((y) => K.s('path', { d: `M${GX} ${y}H${GX + GW}M${GX} ${y - A - 8}V${y + A + 8}`, fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 1.8 }, svg)); put('поток', GX + GW, G1 - 30, 'end', 'lbl-m'); put('ЭДС', GX + GW, G2 - 30, 'end', 'lbl-m'); put('время', GX + GW, H - 4, 'end');
    const g1 = K.s('path', { fill: 'none', stroke: 'var(--fig-b)', 'stroke-width': 3 }, svg), g2 = K.s('path', { fill: 'none', stroke: 'var(--fig-a)', 'stroke-width': 3 }, svg), d1 = K.s('circle', { r: 6, fill: 'var(--fig-ink)' }, svg), d2 = K.s('circle', { r: 6, fill: 'var(--fig-ink)' }, svg);
    const show = K.readout(read, { x: 'магнит', f: 'потокосцепление', e: 'ЭДС' });
    const flux = (x) => st.s * st.N * M * R ** 3 / (R * R + x * x) ** 1.5, emf = (x) => 3 * st.s * st.N * M * R ** 3 * x / (R * R + x * x) ** 2.5 * st.v * 100 / 1000; // мВб; В при x в см и v в м/с
    const TT = 2 * L / 100 / 0.5; // шкала времени: самый медленный полёт 0,5 м/с занимает весь график
    const FM = 400 * M, EM = 3 * 400 * M / R * 0.2862 * 2 * 100 / 1000;
    function draw(k) {
      st.k = k; const x = -L + 2 * L * k, T = 2 * L / 100 / st.v, X = (q) => GX + q * T / TT * GW, p1 = (q) => G1 - flux(-L + 2 * L * q) / FM * A, p2 = (q) => G2 - emf(-L + 2 * L * q) / EM * A; let a = '', b = ''; const n = Math.max(2, Math.round(200 * k));
      for (let i = 0; i <= n; i++) { const q = k * i / n; a += `${i ? 'L' : 'M'}${X(q).toFixed(1)} ${p1(q).toFixed(1)}`; b += `${i ? 'L' : 'M'}${X(q).toFixed(1)} ${p2(q).toFixed(1)}`; } g1.setAttribute('d', a); g2.setAttribute('d', b); d1.setAttribute('cx', X(k)); d1.setAttribute('cy', p1(k)); d2.setAttribute('cx', X(k)); d2.setAttribute('cy', p2(k));
      mag.setAttribute('transform', `translate(${CX + x * PX} ${CY})`); const r = st.s > 0; pN.setAttribute('x', r ? 0 : -34); pS.setAttribute('x', r ? -34 : 0); tN.setAttribute('x', r ? 17 : -17); tS.setAttribute('x', r ? -17 : 17);
      const e = emf(x), f = Math.max(-1.1, Math.min(1.1, e / EM * 1.1)); needle.set(590, 146, 590 + 82 * Math.sin(f), 146 - 82 * Math.cos(f)); coil.forEach((c) => c.setAttribute('stroke-opacity', (0.45 + 0.55 * Math.min(1, Math.abs(e) / EM * 2)).toFixed(2)));
      show({ x: Math.abs(x) < 0.25 ? 'в центре катушки' : `${K.f(Math.abs(x), 1)} см ${x < 0 ? 'до центра' : 'за центром'}`, f: `${K.f(flux(x), 2)} мВб`, e: `${K.f(Math.abs(e) < 0.0005 ? 0 : e, 3)} В` });
    }
    let stop = () => {}; const go = () => { stop(); stop = K.animate(5000 / st.v, draw); };
    K.slider(controls, { label: 'скорость', min: 0.5, max: 2, step: 0.1, value: st.v, show: (x) => `${K.f(x, 1)} м/с` }, (x) => { stop(); st.v = x; draw(st.k); }); K.slider(controls, { label: 'витков', min: 50, max: 400, step: 50, value: st.N, show: (x) => K.f(x, 0) }, (x) => { stop(); st.N = x; draw(st.k); });
    const sp = K.slider(controls, { label: 'положение магнита', min: 0, max: 1, step: 0.01, value: 1, show: (x) => `${K.f(-L + 2 * L * x, 1)} см` }, (x) => { stop(); draw(x); });
    K.button(buttons, 'Пустить магнит', () => { sp.set(1); go(); }); K.button(buttons, 'Перевернуть магнит', () => { st.s = -st.s; sp.set(1); go(); });
    draw(1);
  };
})(window);

// Кривая Максвелла: температура, молярная масса и порог скорости.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['maxwell-curve'] = function (el) {
    const W = 720, H = 380, X0 = 50, Y0 = 320, GW = 630, GH = 280, VM = 2500;
    const { svg, controls, read } = K.frame(el, {
      title: 'Кривая и порог',
      note: 'Закрашена доля молекул быстрее порога. Поставь порог 1500 м/с и нагревай азот от 300 К: вершина едет медленно, а доля за порогом взлетает. Потом поменяй газ на гелий при той же температуре.',
      w: W, h: H, aria: 'Кривая распределения молекул по скоростям с закрашенным хвостом правее порога',
    });
    const st = { T: 300, M: 28, u: 1000 };
    const s = (d, w, c = '--fig-ink', dash = '') => K.s('path', { d, fill: 'none', stroke: `var(${c})`, 'stroke-width': w, 'stroke-dasharray': dash, 'stroke-linejoin': 'round' }, svg);
    s(`M${X0} ${Y0 - GH}V${Y0}H${X0 + GW}`, 2);
    const tail = K.s('path', { d: '', fill: 'var(--fig-c)', 'fill-opacity': 0.5 }, svg), cv = s('', 3.4, '--fig-a'), marks = [s('', 2, '--fig-a', '5 5'), s('', 2, '--fig-b', '5 5')], thr = s('', 2.6, '--fig-c');
    const put = (cls, t, x, y, a = 'start') => { const l = K.label(svg, cls, t); l.setAttribute('x', x); l.setAttribute('y', y); l.setAttribute('text-anchor', a); return l; };
    for (const v of [500, 1000, 1500, 2000, 2500]) { s(`M${X0 + v / VM * GW} ${Y0}v6`, 1.6); put('lbl-m', String(v), X0 + v / VM * GW, Y0 + 26, 'middle'); }
    put('lbl-m', 'f', X0 + 10, Y0 - GH + 10); put('lbl-m', 'м/с', X0 + GW, Y0 + 48, 'end'); const lt = put('lbl-c', 'порог', 0, Y0 - GH + 14, 'middle');
    const show = K.readout(read, { a: 'наиболее вероятная', b: 'средняя', c: 'квадратичная', d: 'быстрее порога' });
    const erfc = (x) => { const n = 400, h = 7 / n; let a = 0; for (let i = 0; i < n; i++) { const t = x + (i + 0.5) * h; a += Math.exp(-t * t) * h; } return 2 / Math.sqrt(Math.PI) * a; };
    const X = (v) => X0 + v / VM * GW;
    function pct(q) { if (q >= 0.01) return `${K.f(q * 100, q >= 0.1 ? 0 : 1)} %`; if (q < 1e-30) return 'практически ноль'; const e = Math.floor(Math.log10(q)); return `${K.f(q / 10 ** e, 1)}·10${String(e).replace('-', '⁻').replace(/\d/g, (c) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[c])}`; }
    function draw() {
      const vb = Math.sqrt(2 * 8.31 * st.T / (st.M / 1000)), f = (v) => { const x = v / vb; return 4 / Math.sqrt(Math.PI) * x * x * Math.exp(-x * x) / vb; }, k = GH / 0.0031;
      let d = '', a = ''; for (let v = 0; v <= VM; v += 10) { const y = (Y0 - Math.min(GH, f(v) * k)).toFixed(1); d += `${v ? 'L' : 'M'}${X(v).toFixed(1)} ${y}`; if (v >= st.u) a += `L${X(v).toFixed(1)} ${y}`; }
      cv.setAttribute('d', d); tail.setAttribute('d', `M${X(st.u)} ${Y0}${a}L${X(VM)} ${Y0}Z`); thr.setAttribute('d', `M${X(st.u)} ${Y0}V${Y0 - GH + 26}`); lt.setAttribute('x', X(st.u));
      const kv = vb * Math.sqrt(1.5); marks[0].setAttribute('d', vb < VM ? `M${X(vb)} ${Y0}V${Y0 - Math.min(GH, f(vb) * k)}` : ''); marks[1].setAttribute('d', kv < VM ? `M${X(kv)} ${Y0}V${Y0 - Math.min(GH, f(kv) * k)}` : '');
      const x = st.u / vb; show({ a: `${K.f(vb, 0)} м/с`, b: `${K.f(vb * 1.12838, 0)} м/с`, c: `${K.f(kv, 0)} м/с`, d: pct(2 * x / Math.sqrt(Math.PI) * Math.exp(-x * x) + erfc(x)) });
    }
    const names = { 4: 'гелий', 18: 'водяной пар', 28: 'азот', 32: 'кислород', 44: 'CO₂' }, Ms = [4, 18, 28, 32, 44];
    K.slider(controls, { label: 'температура', min: 100, max: 1500, step: 50, value: st.T, show: (x) => `${K.f(x, 0)} К` }, (x) => { st.T = x; draw(); });
    K.slider(controls, { label: 'газ', min: 0, max: 4, step: 1, value: 2, show: (i) => names[Ms[i]] }, (i) => { st.M = Ms[i]; draw(); });
    K.slider(controls, { label: 'порог', min: 200, max: 2400, step: 50, value: st.u, show: (x) => `${K.f(x, 0)} м/с` }, (x) => { st.u = x; draw(); });
    draw();
  };
})(window);

// Рамка с током в однородном поле, вид с торца. Поле вправо. Пара сил, момент M = p B sin α, колебания с трением и вращение с коллектором.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['motor-frame'] = function (el) {
    const W = 720, H = 400, CX = 210, CY = 196, L = 104, GX = 440, GW = 250, GY = 200, GH = 110;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Рамка, которая хочет повернуться',
      note: 'Рамка видна с ребра, поле направлено вправо. Синяя стрелка: магнитный момент рамки. Предскажи: где она остановится, если её отпустить? Что изменит коллектор, который меняет ток каждые пол-оборота?',
      w: W, h: H, aria: 'Рамка с током с торца в магнитном поле и график момента сил от угла',
    });
    const st = { a: 70, I: 2, w: 0, on: 0 }, B = 0.5, P1 = 0.02, put = (t, x, y, a = 'middle', c = 'lbl-m') => { const l = K.label(svg, c, t); l.setAttribute('x', x); l.setAttribute('y', y); l.setAttribute('text-anchor', a); [['paint-order', 'stroke'], ['stroke', 'var(--fig-bg)'], ['stroke-width', 5], ['stroke-linejoin', 'round']].forEach(([k, v]) => l.setAttribute(k, v)); return l; };
    const paint = (c, w) => { const a = K.arrow(svg, '', w); a.el.querySelector('line').style.stroke = `var(--fig-${c})`; a.el.querySelector('polygon').style.fill = `var(--fig-${c})`; return a; };
    [40, 92, 300, 352].forEach((y) => { const a = paint('soft', 2); a.set(20, y, 390, y); a.el.setAttribute('opacity', 0.55); }); put('B', 392, 34, 'end');
    const bar = K.s('path', { stroke: 'var(--fig-ink)', 'stroke-width': 6, 'stroke-linecap': 'round' }, svg), pm = paint('b', 4), f1 = paint('a', 4), f2 = paint('a', 4);
    const wire = [0, 1].map(() => { const G = K.s('g', {}, svg); K.s('circle', { r: 15, fill: 'var(--fig-bg, #111)', stroke: 'var(--fig-c)', 'stroke-width': 3 }, G); return { G, d: K.s('circle', { r: 5, fill: 'var(--fig-c)' }, G), x: K.s('path', { d: 'M-8 -8L8 8M-8 8L8 -8', stroke: 'var(--fig-c)', 'stroke-width': 3 }, G) }; });
    const gx = (a) => GX + (a + 180) / 360 * GW, gy = (m) => GY - m * GH; K.s('path', { d: `M${GX} ${GY}H${GX + GW}M${gx(0)} ${GY - GH - 16}V${GY + GH + 16}`, stroke: 'var(--fig-soft)', 'stroke-width': 1.8, fill: 'none' }, svg); put('момент сил', gx(0) + 8, GY - GH - 20, 'start'); put('−180°', GX, GY + 22, 'start'); put('180°', GX + GW, GY - 10, 'end'); put('0', gx(0) - 8, GY + 22, 'end');
    const curve = K.s('path', { fill: 'none', stroke: 'var(--fig-a)', 'stroke-width': 3 }, svg), dot = K.s('circle', { r: 8, fill: 'var(--fig-ink)' }, svg), show = K.readout(read, { m: 'момент сил', a: 'угол α', s: 'куда крутит' });
    const wrap = (a) => ((a + 180) % 360 + 360) % 360 - 180, sgI = () => (st.on ? (wrap(st.a) > 0 ? 1 : -1) : 1); // коллектор: момент всегда крутит в сторону убывания α
    const rad = (a) => a * Math.PI / 180, torque = () => -P1 * st.I * sgI() * B * Math.sin(rad(st.a)); // + увеличивает α (против часовой)
    function draw() {
      const s = sgI() * Math.sign(st.I || 1), a = rad(st.a), nx = Math.cos(a), ny = -Math.sin(a), px = -ny * L, py = nx * L, A = [CX - px, CY - py], C = [CX + px, CY + py], F = st.I * sgI() * 17;
      bar.setAttribute('d', `M${A[0]} ${A[1]}L${C[0]} ${C[1]}`); if (st.I) pm.set(CX, CY, CX + nx * 92 * s, CY + ny * 92 * s); else pm.hide();
      [[wire[0], A, s], [wire[1], C, -s]].forEach(([w, q, z]) => { w.G.setAttribute('transform', `translate(${q[0].toFixed(1)} ${q[1].toFixed(1)})`); w.d.setAttribute('visibility', st.I && z > 0 ? 'visible' : 'hidden'); w.x.setAttribute('visibility', st.I && z < 0 ? 'visible' : 'hidden'); });
      const e = Math.sign(F) * 18; if (Math.abs(F) < 2) { f1.hide(); f2.hide(); } else { f1.set(A[0], A[1] - e, A[0], A[1] - e - F); f2.set(C[0], C[1] + e, C[0], C[1] + e + F); }
      const mm = (d) => { const z = st.on ? (d > 0 ? 1 : -1) : 1; return -st.I * z * Math.sin(rad(d)) / 4; }; let d = ''; for (let i = 0; i <= 120; i++) { const q = -180 + 3 * i + (i === 60 ? 0.001 : 0); d += `${i ? 'L' : 'M'}${gx(q).toFixed(1)} ${gy(mm(q)).toFixed(1)}`; } curve.setAttribute('d', d);
      const t = torque(), w = wrap(st.a); dot.setAttribute('cx', gx(w)); dot.setAttribute('cy', gy(mm(w))); show({ m: `${K.f(Math.abs(t) * 1000, 1)} мН·м`, a: `${K.f(w, 0)}°`, s: Math.abs(t) < 2e-4 ? 'никуда' : t > 0 ? 'против часовой' : 'по часовой' });
    }
    let stop = () => {};
    function run(T) { stop(); let last = 0; stop = K.animate(T, (k) => { const now = k * T / 1000; while (last < now) { const h = 0.004; st.w += (torque() * 1000 * 0.9 - st.w * 0.7) * h; st.a += st.w * h * 57.3; last += h; } if (k >= 1 && !st.on) st.w = 0; st.a = wrap(st.a); sa.set(Math.round(st.a)); draw(); }); }
    const sa = K.slider(controls, { label: 'угол нормали к полю', min: -180, max: 180, step: 1, value: st.a, show: (x) => `${K.f(x, 0)}°` }, (x) => { stop(); st.w = 0; st.a = x; draw(); });
    const si = K.slider(controls, { label: 'ток', min: -4, max: 4, step: 0.5, value: st.I, show: (x) => `${K.f(x, 1)} А` }, (x) => { st.I = x; draw(); });
    const go = (on, a) => () => { st.on = on; st.w = 0; if (a !== undefined) st.a = a; if (!st.I) { st.I = 2; si.set(2); } if (Math.abs(Math.sin(rad(st.a))) < 0.05) st.a = 120; draw(); run(on ? 9000 : 12000); };
    K.button(buttons, 'Отпустить рамку', go(0)); K.button(buttons, 'Включить коллектор', go(1)); K.button(buttons, 'Сначала', () => { stop(); Object.assign(st, { a: 70, I: 2, w: 0, on: 0 }); sa.set(70); si.set(2); draw(); });
    draw();
  };
})(window);

// Замедление нейтрона: случайные упругие столкновения с ядрами, энергия на логарифмической шкале.
(function (g) {
  'use strict';
  const K = g.DemoKit, M = [['водород', 1, 'H'], ['дейтерий', 2, 'D'], ['бериллий', 9, 'Be'], ['углерод', 12, 'C'], ['железо', 56, 'Fe'], ['уран', 238, 'U']];
  g.DEMOS['neutron-moderator'] = function (el) {
    const W = 720, H = 380, BX = 20, BY = 20, BS = 320, GX = 416, GY = 326, GW = 280, GH = 290;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Замедли нейтрон',
      note: 'Угол каждого удара случайный. Сделай несколько ударов в водороде и посмотри, как резко падает энергия. Потом возьми уран. Пунктир показывает, как энергия убывает в среднем. Поглощение здесь не учтено.',
      w: W, h: H, aria: 'Путь нейтрона среди ядер и график его энергии',
    });
    const st = { m: 0, E: 2e6 }; const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; };
    const id = `nm${Math.random().toString(36).slice(2, 8)}`, cp = K.s('clipPath', { id }, K.s('defs', {}, svg)); K.s('rect', { x: BX, y: BY, width: BS, height: BS, rx: 6 }, cp); K.s('rect', { x: BX, y: BY, width: BS, height: BS, rx: 6, fill: 'var(--fig-soft)', 'fill-opacity': 0.07, stroke: 'var(--fig-ink)', 'stroke-width': 1.8 }, svg); const box = K.s('g', { 'clip-path': `url(#${id})` }, svg);
    const ln = (c, w, da, p = svg) => K.s('path', Object.assign({ fill: 'none', stroke: `var(--fig-${c})`, 'stroke-width': w, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', d: 'M-9 -9' }, da ? { 'stroke-dasharray': da } : {}), p); const nu = ln('c', 20, null, box), tr = ln('b', 2.8, null, box), dt = ln('b', 11, null, box); nu.setAttribute('stroke-opacity', 0.65);
    ln('ink', 1.8).setAttribute('d', `M${GX} ${GY - GH - 6}V${GY}H${GX + GW}`); const Y = (E) => GY - GH * (Math.log10(E) + 2.5) / 9.7; [['1 МэВ', 1e6], ['1 кэВ', 1e3], ['1 эВ', 1]].forEach(([t, E]) => { put(t, GX - 8, Y(E) + 5, 'end'); ln('soft', 1, '3 6').setAttribute('d', `M${GX} ${Y(E)}H${GX + GW}`); }); ln('a', 1.8, '8 6').setAttribute('d', `M${GX} ${Y(0.025)}H${GX + GW}`); put('тепловая энергия', GX + GW, Y(0.025) + 18, 'end', 'lbl-a'); const xm = put('', GX + GW, GY + 24, 'end'); put('ударов', GX + 60, GY + 24); const av = ln('d', 2, '6 6'), re = ln('b', 3);
    const show = K.readout(read, { e: 'энергия', n: 'ударов', a: 'в среднем нужно', l: 'лобовой удар оставит' }); let E = [], P = [], f = 0, stop = null, A = 1, xi = 1, nm = 30;
    const seed = () => { A = M[st.m][1]; const a = ((A - 1) / (A + 1)) ** 2; xi = A === 1 ? 1 : 1 + a * Math.log(a) / (1 - a); nm = Math.ceil(Math.log(st.E / 0.025) / xi * 1.6 / 10) * 10; E = [st.E]; f = -0.3; P = [[-60 * Math.cos(f), -60 * Math.sin(f)], [0, 0]]; }, ev = (x) => (x >= 1e6 ? `${K.f(x / 1e6, 2)} МэВ` : x >= 1e3 ? `${K.f(x / 1e3, 1)} кэВ` : `${K.f(x, x < 1 ? 3 : 1)} эВ`), done = () => E[E.length - 1] <= 0.025;
    function hit() { if (done()) return; const m = 2 * Math.random() - 1, q = A * A + 2 * A * m + 1, th = Math.acos(Math.max(-1, Math.min(1, (1 + A * m) / Math.sqrt(Math.max(q, 1e-9))))); E.push(Math.max(E[E.length - 1] * Math.max(q, 1e-9) / (A + 1) ** 2, 3.2e-3)); f += th * (Math.random() < 0.5 ? -1 : 1); const p = P[P.length - 1], l = 45 + 35 * Math.random(); P.push([p[0] + l * Math.cos(f), p[1] + l * Math.sin(f)]); if (P.length > 16) P.shift(); }
    function draw() {
      const c = P[P.length - 1], X = (p) => `${(BX + BS / 2 + p[0] - c[0]).toFixed(1)} ${(BY + BS / 2 + p[1] - c[1]).toFixed(1)}`; nu.setAttribute('stroke-width', 9 + 4.2 * Math.cbrt(A)); nu.setAttribute('d', P.slice(1, -1).map((p) => `M${X(p)}h.1`).join('') || 'M-60 -60'); tr.setAttribute('d', P.map((p, i) => `${i ? 'L' : 'M'}${X(p)}`).join('')); dt.setAttribute('d', `M${X(c)}h.1`);
      const x = (i) => GX + GW * Math.min(1, i / nm), sk = Math.max(1, Math.floor(E.length / 300)); re.setAttribute('d', E.filter((_, i) => i % sk === 0 || i === E.length - 1).map((e, i, L) => { const k = i === L.length - 1 ? E.length - 1 : i * sk; return `${i ? `H${x(k).toFixed(1)}V` : `M${x(k).toFixed(1)} `}${Y(e).toFixed(1)}`; }).join('')); const na = Math.log(st.E / 0.025) / xi; av.setAttribute('d', `M${GX} ${Y(st.E)}L${x(na)} ${Y(0.025)}`); xm.textContent = String(nm); show({ e: ev(E[E.length - 1]), n: String(E.length - 1), a: K.f(na, 0), l: `${K.f(((A - 1) / (A + 1)) ** 2 * 100, 0)} %` });
    }
    const halt = () => { if (stop) stop(); stop = null; }, reset = () => { halt(); seed(); draw(); };
    K.slider(controls, { label: 'замедлитель', min: 0, max: 5, step: 1, value: 0, show: (x) => `${M[x][0]}, A = ${M[x][1]}` }, (x) => { st.m = x; reset(); }); K.slider(controls, { label: 'начальная энергия', min: 0.5, max: 5, step: 0.1, value: 2, show: (x) => `${K.f(x, 1)} МэВ` }, (x) => { st.E = x * 1e6; reset(); });
    K.button(buttons, 'Один удар', () => { halt(); hit(); draw(); }); K.button(buttons, 'До тепловой', () => { halt(); if (done()) seed(); const n0 = E.length, tot = nm * 1.3; stop = K.animate(9000, (k) => { while (!done() && E.length - n0 < k * tot) hit(); draw(); if (done()) halt(); }, () => { while (!done()) hit(); draw(); stop = null; }); }); K.button(buttons, 'Новый нейтрон', reset); reset();
  };
})(window);

// Брусок на гладкой плоскости и груз на нити через блок. Угол 0° — стол, 90° — машина Атвуда.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  const G = 9.81;

  g.DEMOS['newton-bodies'] = function (el) {
    const W = 720, H = 545, BASE = 500;
    const C = { x: 440, y: 140 }, RP = 34;   // блок
    const HB = 20;                          // половина высоты бруска
    const D0 = 190, H0 = 130;               // от блока до бруска и до груза в начале, пиксели
    const PXM = 60, SMAX = 80;              // пикселей на метр и наибольший сдвиг
    const KF = 2.5;                         // пикселей на ньютон
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Два тела на одной нити',
      note: 'Поверни плоскость от 0° (стол) до 90° (два груза на блоке), меняй массы и нажимай «Отпустить». Сравни натяжение T с силой тяжести груза m₂g: они равны только тогда, когда связка не ускоряется. Трения нет.',
      w: W, h: H, aria: 'Брусок на наклонной плоскости связан нитью через блок с висящим грузом, показаны силы на каждом теле',
    });
    const st = { m1: 3, m2: 2, a: 30, s: 0 };

    const wedge = K.s('polygon', { fill: 'var(--fig-soft)', 'fill-opacity': .14, stroke: 'var(--fig-soft)', 'stroke-width': 1.6 }, svg);
    const arc = K.s('path', { fill: 'none', stroke: 'var(--fig-ink)', 'stroke-width': 1.3 }, svg);
    const la = K.label(svg, '', 'α');
    const rope1 = K.s('line', { stroke: 'var(--fig-ink)', 'stroke-width': 1.6 }, svg), rope2 = K.s('line', { stroke: 'var(--fig-ink)', 'stroke-width': 1.6 }, svg);
    K.s('circle', { cx: C.x, cy: C.y, r: RP, fill: 'var(--fig-soft)', 'fill-opacity': .35, stroke: 'var(--fig-ink)', 'stroke-width': 2 }, svg);
    const spoke = K.s('line', { stroke: 'var(--fig-ink)', 'stroke-width': 2 }, svg);
    K.s('circle', { cx: C.x, cy: C.y, r: 4, fill: 'var(--fig-ink)' }, svg);
    const box = () => K.s('rect', { rx: 3, fill: 'var(--fig-soft)', 'fill-opacity': .45, stroke: 'var(--fig-ink)', 'stroke-width': 2 }, svg);
    const b1 = box(), b2 = box();
    const comp = K.s('polyline', { fill: 'none', stroke: 'var(--fig-b)', 'stroke-width': 1.2, 'stroke-dasharray': '4 4' }, svg);
    const along = K.arrow(svg, 'vec-t', 1.8);
    const g1 = K.arrow(svg, 'vec-t', 3), n1 = K.arrow(svg, 'vec-n', 3), t1 = K.arrow(svg, 'vec-u', 3);
    const g2 = K.arrow(svg, 'vec-t', 3), t2 = K.arrow(svg, 'vec-u', 3);
    const a1 = K.arrow(svg, 'vec-a', 2.6), a2 = K.arrow(svg, 'vec-a', 2.6);
    const L = {
      g1: K.label(svg, 'lbl-b', 'm₁g'), n1: K.label(svg, 'lbl-d', 'N'), t1: K.label(svg, 'lbl-a', 'T'),
      g2: K.label(svg, 'lbl-b', 'm₂g'), t2: K.label(svg, 'lbl-a', 'T'), a1: K.label(svg, 'lbl-c', 'a'), a2: K.label(svg, 'lbl-c', 'a'),
    };
    const verdict = K.label(svg, 'lbl-m', ''); verdict.setAttribute('x', 20); verdict.setAttribute('y', 28);
    const show = K.readout(read, { a: 'a =', T: 'T =', w: 'm₂g =', c: 'm₁g·sin α =', N: 'N =' });

    function solve() {
      const al = (st.a * Math.PI) / 180;
      const pull = st.m2 * G, back = st.m1 * G * Math.sin(al);
      let a = (pull - back) / (st.m1 + st.m2);
      if (Math.abs(a) < 1e-6) a = 0;
      return { al, a, T: st.m2 * (G - a), pull, back, N: st.m1 * G * Math.cos(al) };
    }

    const place = (l, x, y, anchor) => { l.setAttribute('x', x); l.setAttribute('y', y); l.setAttribute('text-anchor', anchor || 'start'); };

    function draw() {
      const r = solve();
      const dir = { x: -Math.cos(r.al), y: Math.sin(r.al) };   // вниз вдоль плоскости
      const n = { x: -Math.sin(r.al), y: -Math.cos(r.al) };    // наружу от плоскости
      const P = (d, o) => ({ x: C.x + n.x * o + dir.x * d, y: C.y + n.y * o + dir.y * d });
      const top = P(0, RP - HB);
      const len = Math.min(400, r.al > 0.01 ? (BASE - top.y) / Math.sin(r.al) : 400);
      const end = P(len, RP - HB);
      wedge.setAttribute('points', `${top.x},${top.y} ${end.x},${end.y} ${end.x},${BASE} ${top.x},${BASE}`);
      // дуга угла у бруска: между силой тяжести и нормалью
      const shift = st.s * PXM;
      const p1 = P(D0 - shift, RP), p2 = { x: C.x + RP, y: C.y + H0 + shift };
      const tan = P(0, RP);
      rope1.setAttribute('x1', p1.x); rope1.setAttribute('y1', p1.y); rope1.setAttribute('x2', tan.x); rope1.setAttribute('y2', tan.y);
      rope2.setAttribute('x1', p2.x); rope2.setAttribute('y1', C.y); rope2.setAttribute('x2', p2.x); rope2.setAttribute('y2', p2.y);
      const turn = shift / RP - 0.8;
      spoke.setAttribute('x1', C.x - RP * Math.cos(turn)); spoke.setAttribute('y1', C.y - RP * Math.sin(turn));
      spoke.setAttribute('x2', C.x + RP * Math.cos(turn)); spoke.setAttribute('y2', C.y + RP * Math.sin(turn));
      const w1 = 40 + 6 * st.m1, w2 = 30 + 5 * st.m2;
      b1.setAttribute('x', -w1 / 2); b1.setAttribute('y', -HB); b1.setAttribute('width', w1); b1.setAttribute('height', 2 * HB);
      b1.setAttribute('transform', `translate(${p1.x} ${p1.y}) rotate(${-st.a})`);
      b2.setAttribute('x', p2.x - w2 / 2); b2.setAttribute('y', p2.y - HB); b2.setAttribute('width', w2); b2.setAttribute('height', 2 * HB);

      const G1 = st.m1 * G * KF, back = r.back * KF, N = r.N * KF, T = r.T * KF, G2 = r.pull * KF;
      g1.set(p1.x, p1.y, p1.x, p1.y + G1);
      place(L.g1, p1.x, p1.y + G1 + 18, 'middle');
      if (N > 3) { n1.set(p1.x, p1.y, p1.x + n.x * N, p1.y + n.y * N); place(L.n1, p1.x + n.x * N - 20, Math.max(20, p1.y + n.y * N + 4)); } else n1.hide();
      L.n1.setAttribute('visibility', N > 3 ? 'visible' : 'hidden');
      t1.set(p1.x, p1.y, p1.x - dir.x * T, p1.y - dir.y * T);
      place(L.t1, p1.x - dir.x * (T - 8) + n.x * 18, p1.y - dir.y * (T - 8) + n.y * 18 + 5, 'middle');
      const split = st.a > 4 && st.a < 86;
      along.el.setAttribute('visibility', 'hidden'); comp.setAttribute('visibility', split ? 'visible' : 'hidden');
      if (split) {
        along.set(p1.x, p1.y, p1.x + dir.x * back, p1.y + dir.y * back);
        const q = { x: p1.x - n.x * N, y: p1.y - n.y * N };
        comp.setAttribute('points', `${p1.x + dir.x * back},${p1.y + dir.y * back} ${p1.x},${p1.y + G1} ${q.x},${q.y} ${p1.x},${p1.y}`);
        const ra = 26;
        arc.setAttribute('d', `M${p1.x} ${p1.y + ra} A${ra} ${ra} 0 0 0 ${p1.x - n.x * ra} ${p1.y - n.y * ra}`);
        place(la, p1.x - Math.sin(-r.al / 2) * 38, p1.y + Math.cos(r.al / 2) * 38 + 5, 'middle');
      }
      arc.setAttribute('visibility', split ? 'visible' : 'hidden'); la.setAttribute('visibility', split ? 'visible' : 'hidden');

      g2.set(p2.x, p2.y, p2.x, p2.y + G2); t2.set(p2.x, p2.y, p2.x, p2.y - T);
      place(L.g2, p2.x + 9, p2.y + G2 + 2); place(L.t2, p2.x + 12, p2.y - Math.max(T, 34) + 10);

      // длина стрелки ускорения растёт с |a|, но не меньше 18 пикселей: иначе малое ускорение не видно
      const vis = Math.abs(r.a) > 0.005;
      const al = Math.sign(r.a) * (14 + 4.6 * Math.abs(r.a));
      for (const x of [L.a1, L.a2]) x.setAttribute('visibility', vis ? 'visible' : 'hidden');
      if (vis) {
        const gap = p2.x + w2 / 2 + 34;
        a2.set(gap, p2.y - al / 2, gap, p2.y + al / 2); place(L.a2, gap + 10, p2.y + 5);
        const o = { x: p1.x + n.x * 50 + dir.x * 62, y: p1.y + n.y * 50 + dir.y * 62 };
        a1.set(o.x + dir.x * al / 2, o.y + dir.y * al / 2, o.x - dir.x * al / 2, o.y - dir.y * al / 2);
        place(L.a1, o.x + n.x * 16, o.y + n.y * 16 + 5, 'middle');
      } else { a1.hide(); a2.hide(); }

      verdict.textContent = r.a > 0.005 ? 'груз идёт вниз, T меньше m₂g' : r.a < -0.005 ? 'груз идёт вверх, T больше m₂g' : 'равновесие, T = m₂g';
      show({ a: `${K.f(r.a)} м/с²`, T: `${K.f(r.T, 1)} Н`, w: `${K.f(r.pull, 1)} Н`, c: `${K.f(r.back, 1)} Н`, N: `${K.f(r.N, 1)} Н` });
    }

    let stop = () => {};
    const on = (key) => (x) => { stop(); st[key] = x; st.s = 0; draw(); };
    const kg = (x) => `${K.f(x, 1)} кг`;
    K.slider(controls, { label: 'масса бруска m₁', min: 0.5, max: 4, step: 0.5, value: st.m1, show: kg }, on('m1'));
    K.slider(controls, { label: 'масса груза m₂', min: 0.5, max: 4, step: 0.5, value: st.m2, show: kg }, on('m2'));
    K.slider(controls, { label: 'угол α', min: 0, max: 90, step: 1, value: st.a, show: (x) => `${x}°` }, on('a'));
    K.button(buttons, 'Отпустить', () => {
      stop();
      st.s = 0;
      const { a } = solve();
      if (Math.abs(a) < 0.005) { draw(); return; }
      const T = Math.min(4, Math.sqrt((2 * SMAX) / PXM / Math.abs(a)));  // до упора или 4 секунды
      stop = K.animate(T * 1000, (k) => { const t = k * T; st.s = (a * t * t) / 2; draw(); });
    });
    K.button(buttons, 'Вернуть', () => { stop(); st.s = 0; draw(); });
    draw();
  };
})(window);

// Тележка без трения: сила действует 0–2 с, вторая сила 2–4 с, потом сил нет.
// Видно, что сила задаёт ускорение, а без силы скорость сохраняется.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  const T1 = 2, T2 = 4, TEND = 6;

  // Точное решение по участкам с постоянным ускорением.
  function state(st, t) {
    const a1 = st.f1 / st.m, a2 = st.f2 / st.m;
    const v1 = a1 * T1, x1 = (a1 * T1 * T1) / 2;
    const d2 = T2 - T1, v2 = v1 + a2 * d2, x2 = x1 + v1 * d2 + (a2 * d2 * d2) / 2;
    if (t <= T1) return { F: st.f1, a: a1, v: a1 * t, x: (a1 * t * t) / 2 };
    if (t <= T2) { const s = t - T1; return { F: st.f2, a: a2, v: v1 + a2 * s, x: x1 + v1 * s + (a2 * s * s) / 2 }; }
    return { F: 0, a: 0, v: v2, x: x2 + v2 * (t - T2) };
  }

  const niceStep = (range) => {
    const raw = range / 6, p = 10 ** Math.floor(Math.log10(raw));
    return [1, 2, 5, 10].map((k) => k * p).find((s) => s >= raw);
  };

  g.DEMOS['newton-cart'] = function (el) {
    const W = 720, H = 460, L = 60, R = 690;
    const TY = 120;                       // высота дороги
    const FY = 225, FH = 34;              // ноль графика силы и полувысота
    const VY = 365, VH = 62;              // ноль графика скорости и полувысота
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Тележка: что делает сила и что бывает без неё',
      note: 'Первая сила действует с 0 до 2 с, вторая с 2 до 4 с, дальше сил нет. Трения нет совсем. Метки под тележкой ставятся каждые полсекунды. Попробуй сделать вторую силу равной нулю, потом противоположной первой.',
      w: W, h: H, aria: 'Тележка на дороге без трения и графики силы и скорости от времени',
    });
    const st = { f1: 4, f2: 0, m: 2, t: 3 };

    // дорога
    K.s('line', { x1: 20, x2: W - 20, y1: TY, y2: TY, stroke: 'var(--fig-soft)', 'stroke-width': 1.6 }, svg);
    const ticks = K.s('g', {}, svg), marks = K.s('g', {}, svg);
    const cart = K.s('g', {}, svg);
    K.s('rect', { x: -26, y: -34, width: 52, height: 24, rx: 4, fill: 'var(--fig-soft)', 'fill-opacity': .45, stroke: 'var(--fig-ink)', 'stroke-width': 2 }, cart);
    K.s('circle', { cx: -14, cy: -6, r: 6, fill: 'var(--fig-ink)' }, cart);
    K.s('circle', { cx: 14, cy: -6, r: 6, fill: 'var(--fig-ink)' }, cart);
    const load = K.label(cart, '', ''); load.setAttribute('y', -16); load.setAttribute('text-anchor', 'middle');
    const vA = K.arrow(svg, 'vec-u', 3), fA = K.arrow(svg, 'vec-t', 3);
    const lv = K.label(svg, 'lbl-a', 'υ'), lf = K.label(svg, 'lbl-b', 'F');
    const noF = K.label(svg, 'lbl-m', 'сил нет');

    // графики
    const X = (t) => L + (t / TEND) * (R - L);
    const area = K.s('path', { fill: 'var(--fig-b)', 'fill-opacity': .22 }, svg);
    const fLine = K.s('path', { fill: 'none', stroke: 'var(--fig-b)', 'stroke-width': 2.6 }, svg);
    const vLine = K.s('path', { fill: 'none', stroke: 'var(--fig-a)', 'stroke-width': 2.8 }, svg);
    for (const y of [FY, VY]) K.s('line', { x1: L, x2: R, y1: y, y2: y, stroke: 'var(--fig-soft)', 'stroke-width': 1.2 }, svg);
    for (const t of [T1, T2]) K.s('line', { x1: X(t), x2: X(t), y1: FY - FH - 8, y2: VY + VH, stroke: 'var(--fig-soft)', 'stroke-width': 1, 'stroke-dasharray': '3 5' }, svg);
    for (let t = 1; t <= TEND; t++) {
      const l = K.label(svg, 'lbl-m', `${t}${t === TEND ? ' с' : ''}`);
      l.setAttribute('x', X(t)); l.setAttribute('y', VY + VH + 20); l.setAttribute('text-anchor', t === TEND ? 'end' : 'middle');
    }
    const put = (cls, text, x, y) => { const l = K.label(svg, cls, text); l.setAttribute('x', x); l.setAttribute('y', y); return l; };
    put('lbl-b', 'F, Н', 14, FY - FH - 14); put('lbl-a', 'υ, м/с', 6, VY - VH - 16);
    const cursor = K.s('line', { y1: FY - FH - 8, y2: VY + VH, stroke: 'var(--fig-ink)', 'stroke-width': 1.4 }, svg);
    const fDot = K.s('circle', { r: 5, fill: 'var(--fig-b)' }, svg), vDot = K.s('circle', { r: 5, fill: 'var(--fig-a)' }, svg);
    const vMaxL = put('lbl-m', '', L - 8, 0); vMaxL.setAttribute('text-anchor', 'end');

    const show = K.readout(read, { t: 't =', F: 'F =', a: 'a = F/m =', v: 'υ =', x: 'x =' });
    let sT;

    function draw() {
      // границы движения: крайние точки могут быть и внутри участка, поэтому берём густую сетку
      let lo = 0, hi = 0, vm = 0;
      for (let i = 0; i <= 120; i++) { const s = state(st, (TEND * i) / 120); lo = Math.min(lo, s.x); hi = Math.max(hi, s.x); vm = Math.max(vm, Math.abs(s.v)); }
      const range = Math.max(hi - lo, 4);
      const PX = (x) => 115 + ((x - lo) / range) * (W - 250);

      ticks.innerHTML = '';
      const step = niceStep(range);
      for (let x = Math.ceil(lo / step) * step; x <= lo + range + 1e-6; x += step) {
        K.s('line', { x1: PX(x), x2: PX(x), y1: TY, y2: TY + 7, stroke: 'var(--fig-soft)', 'stroke-width': 1.2 }, ticks);
        const l = K.label(ticks, 'lbl-m', `${K.f(x, step < 1 ? 1 : 0)} м`); l.setAttribute('x', PX(x)); l.setAttribute('y', TY + 38); l.setAttribute('text-anchor', 'middle');
      }
      marks.innerHTML = '';
      for (let t = 0; t <= st.t + 1e-9; t += 0.5) K.s('circle', { cx: PX(state(st, t).x), cy: TY + 15, r: 4, fill: 'var(--fig-a)', opacity: .85 }, marks);

      const s = state(st, st.t);
      const cx = PX(s.x);
      cart.setAttribute('transform', `translate(${cx} ${TY})`);
      load.textContent = `${K.f(st.m, st.m % 1 ? 1 : 0)} кг`;
      const vl = vm ? (s.v / vm) * 80 : 0;
      vA.set(cx, TY - 50, cx + vl, TY - 50);
      lv.setAttribute('x', cx + vl + (vl >= 0 ? 8 : -18)); lv.setAttribute('y', TY - 44); lv.setAttribute('visibility', Math.abs(vl) > 2 ? 'visible' : 'hidden');
      const fl = s.F * 11;
      fA.set(cx, TY - 78, cx + fl, TY - 78);
      lf.setAttribute('x', cx + fl + (fl >= 0 ? 8 : -20)); lf.setAttribute('y', TY - 72); lf.setAttribute('visibility', s.F ? 'visible' : 'hidden');
      noF.setAttribute('visibility', s.F ? 'hidden' : 'visible'); noF.setAttribute('x', cx); noF.setAttribute('y', TY - 72); noF.setAttribute('text-anchor', 'middle');

      const fy = (f) => FY - (f / 6) * FH;
      fLine.setAttribute('d', `M${X(0)} ${fy(st.f1)} H${X(T1)} V${fy(st.f2)} H${X(T2)} V${FY} H${X(TEND)}`);
      // закрашенная площадь — импульс силы, накопленный к моменту t
      const e1 = Math.min(st.t, T1), e2 = Math.min(Math.max(st.t, T1), T2);
      area.setAttribute('d', `M${X(0)} ${FY} V${fy(st.f1)} H${X(e1)} V${FY} Z M${X(T1)} ${FY} V${fy(st.f2)} H${X(e2)} V${FY} Z`);
      const vs = Math.max(vm, 1), vy = (v) => VY - (v / vs) * VH;
      vLine.setAttribute('d', [0, T1, T2, TEND].map((t, i) => `${i ? 'L' : 'M'}${X(t)} ${vy(state(st, t).v)}`).join(' '));
      cursor.setAttribute('x1', X(st.t)); cursor.setAttribute('x2', X(st.t));
      fDot.setAttribute('cx', X(st.t)); fDot.setAttribute('cy', fy(s.F));
      vDot.setAttribute('cx', X(st.t)); vDot.setAttribute('cy', vy(s.v));
      const vEdge = [state(st, T1).v, state(st, T2).v].sort((p, q) => Math.abs(q) - Math.abs(p))[0];
      vMaxL.textContent = Math.abs(vEdge) > 0.01 ? K.f(vEdge, 1) : ''; vMaxL.setAttribute('y', vy(vEdge) + (vEdge > 0 ? 14 : 5));

      show({ t: `${K.f(st.t)} с`, F: `${K.f(s.F, 1)} Н`, a: `${K.f(s.a)} м/с²`, v: `${K.f(s.v)} м/с`, x: `${K.f(s.x)} м` });
    }

    let stop = () => {};
    const N = (x) => `${K.f(x, 1)} Н`;
    const s1 = K.slider(controls, { label: 'сила с 0 до 2 с', min: -6, max: 6, step: 0.5, value: st.f1, show: N }, (x) => { stop(); st.f1 = x; draw(); });
    const s2 = K.slider(controls, { label: 'сила с 2 до 4 с', min: -6, max: 6, step: 0.5, value: st.f2, show: N }, (x) => { stop(); st.f2 = x; draw(); });
    K.slider(controls, { label: 'масса m', min: 1, max: 4, step: 0.5, value: st.m, show: (x) => `${K.f(x, 1)} кг` }, (x) => { stop(); st.m = x; draw(); });
    sT = K.slider(controls, { label: 'время t', min: 0, max: TEND, step: 0.02, value: st.t, show: (x) => `${K.f(x)} с` }, (x) => { stop(); st.t = x; draw(); });

    const run = () => { stop(); stop = K.animate(TEND * 1000, (k) => { st.t = k * TEND; sT.set(st.t.toFixed(2)); draw(); }); };
    const preset = (f1, f2) => () => { st.f1 = f1; st.f2 = f2; s1.set(f1); s2.set(f2); run(); };
    K.button(buttons, 'Пустить', run);
    K.button(buttons, 'Толкнуть и отпустить', preset(4, 0));
    K.button(buttons, 'Разогнать и затормозить', preset(4, -4));
    K.button(buttons, 'Развернуть назад', preset(3, -6));
    draw();
  };
})(window);

// Кольца Ньютона: линза над пластинкой, зазор можно менять, свет одноцветный или белый, отражённый или проходящий.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['newton-rings'] = function (el) {
    const W = 720, H = 440, CX = 500, CY = 214, N = 150, Q = 1.33, MM = 40, BW = Array.from({ length: 25 }, (_, i) => 400 + i * 12.5); // MM пикселей на миллиметр
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Приподними линзу',
      note: 'Слева зазор, увеличенный по высоте в тысячи раз, справа вид сверху. Подними линзу и проследи за одним кольцом. Потом включи белый свет.',
      w: W, h: H, aria: 'Линза над стеклянной пластинкой и кольца Ньютона',
    });
    const st = { R: 5, g: 0, l: 590, w: false, tr: false };
    const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; };
    const cs = Array.from({ length: N }, (_, i) => K.s('circle', { cx: CX, cy: CY, r: (i + 0.5) * Q, fill: 'none', 'stroke-width': Q + 0.5 }, svg));
    K.s('rect', { x: 16, y: 330, width: 240, height: 34, fill: 'var(--fig-b)', 'fill-opacity': 0.25, stroke: 'var(--fig-b)', 'stroke-width': 2 }, svg); const lens = K.s('path', { fill: 'var(--fig-b)', 'fill-opacity': 0.25, stroke: 'var(--fig-b)', 'stroke-width': 2.4 }, svg), marks = K.s('path', { fill: 'none', stroke: 'var(--fig-c)', 'stroke-width': 3 }, svg); put('зазор', 136, 398); K.s('path', { d: `M${CX} ${CY + 210}H${CX + 2 * MM}M${CX} ${CY + 204}v12M${CX + 2 * MM} ${CY + 204}v12`, stroke: 'var(--fig-d)', 'stroke-width': 2.4, fill: 'none' }, svg); put('2 мм', CX - 12, CY + 218, 'end');
    const show = K.readout(read, { r1: 'первое тёмное кольцо', r5: 'пятое тёмное кольцо', c: 'в центре' });
    const sum = BW.map(K.rgb).reduce((a, c) => a.map((v, i) => v + c[i]), [0, 0, 0]), gap = (r) => st.g * 1000 + r * r / (2 * st.R) * 1000; // нм, r в мм
    const I = (d, l) => { const s = Math.sin(2 * Math.PI * d / l) ** 2; return st.tr ? 1 - 0.15 * s : s; };
    function draw() {
      const one = K.rgb(st.l); cs.forEach((c, i) => { const d = gap((i + 0.5) * Q / MM); let v; if (st.w) { const q = [0, 0, 0]; BW.forEach((l) => { const u = I(d, l), r = K.rgb(l); for (let k = 0; k < 3; k++) q[k] += r[k] * u; }); v = q.map((u, k) => u / sum[k]); } else { const u = I(d, st.l); v = one.map((z) => z * u); } c.setAttribute('stroke', K.css(v)); });
      const sc = 0.036, y = (x) => 330 - Math.min(300, gap(Math.abs(x) / 24) * sc); let a = ''; for (let x = -120; x <= 120; x += 4) a += `${x === -120 ? 'M' : 'L'}${136 + x} ${y(x).toFixed(1)}`; const top = Math.max(16, y(120) - 40); lens.setAttribute('d', `${a}V${top.toFixed(1)}H16Z`);
      let m = ''; const rad = []; for (let k = 0; k < 60; k++) { const v = (k * st.l / 2 - st.g * 1000) / 1000 * 2 * st.R; if (v >= 0) { const r = Math.sqrt(v); rad.push([k, r]); if (r * 24 < 118 && k) m += `M${136 + r * 24} 330V${y(r * 24).toFixed(1)}M${136 - r * 24} 330V${y(r * 24).toFixed(1)}`; } } marks.setAttribute('d', st.w || st.tr ? '' : m);
      const e = I(st.g * 1000, st.l), dark = rad.filter((q) => q[1] > 0.02); show(st.w || st.tr ? { r1: st.w ? 'у каждого цвета своё' : 'на просвет это светлое', r5: 'смотри на картину', c: st.w ? (st.g ? 'цвет зазора' : st.tr ? 'светло' : 'темно для всех цветов') : e > 0.93 ? 'светло' : 'чуть темнее' } : { r1: `${K.f(dark[0][1], 2)} мм`, r5: `${K.f(dark[4][1], 2)} мм`, c: e < 0.1 ? 'темно' : e > 0.9 ? 'светло' : 'средне' });
    }
    K.slider(controls, { label: 'радиус линзы', min: 2, max: 12, step: 0.5, value: st.R, show: (x) => `${K.f(x, 1)} м` }, (x) => { st.R = x; draw(); });
    K.slider(controls, { label: 'подъём линзы', min: 0, max: 1.5, step: 0.01, value: st.g, show: (x) => `${K.f(x, 2)} мкм` }, (x) => { st.g = x; draw(); });
    K.slider(controls, { label: 'длина волны', min: 420, max: 680, step: 5, value: st.l, show: (x) => `${K.f(x, 0)} нм` }, (x) => { st.l = x; st.w = false; bw.textContent = 'Белый свет'; draw(); });
    const bw = K.button(buttons, 'Белый свет', () => { st.w = !st.w; bw.textContent = st.w ? 'Один цвет' : 'Белый свет'; draw(); }), bt = K.button(buttons, 'Смотреть на просвет', () => { st.tr = !st.tr; bt.textContent = st.tr ? 'Смотреть в отражении' : 'Смотреть на просвет'; draw(); });
    draw();
  };
})(window);

// Собери ядро: протоны и нейтроны, вклады капельной модели, карта ядер с долиной устойчивости.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  const EL = 'H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm'.split(' ');
  g.DEMOS['nucleus-builder'] = function (el) {
    const W = 720, H = 440;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Собери ядро',
      note: 'Меняй число протонов и нейтронов. Столбики показывают, сколько мегаэлектронвольт на нуклон даёт или отнимает каждая причина. Попробуй собрать самое прочное ядро, потом тяжёлое с равным числом протонов и нейтронов. Считает формула капельной модели, для ядер легче кислорода она заметно ошибается. В «итог» входит ещё небольшая добавка за спаривание. Точно сказать, стабильно ли ядро, эта модель не может.',
      w: W, h: H, aria: 'Ядро из шариков, карта ядер и столбики вкладов в энергию связи',
    });
    const st = { Z: 26, N: 30 };
    const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; };
    const ln = (c, w, da) => K.s('path', Object.assign({ fill: 'none', stroke: `var(--fig-${c})`, 'stroke-width': w, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, da ? { 'stroke-dasharray': da } : {}), svg);
    const grp = K.s('g', {}, svg), CX = 170, CY = 124, name = put('', CX, 256, 'middle', 'lbl-ink');
    const GX = 400, GY = 226, SX = 1.75, SZ = 1.95; ln('ink', 1.8).setAttribute('d', `M${GX} ${GY - 206}V${GY}H${GX + 290}`); put('протоны', GX + 8, 24, 'start', 'lbl-c'); put('нейтроны', GX + 290, GY + 24, 'end', 'lbl-b');
    const zb = (A) => A / (2 + 0.015 * Math.cbrt(A) ** 2); { let d = ''; for (let A = 2; A <= 252; A += 2) d += `${d ? 'L' : 'M'}${(GX + (A - zb(A)) * SX).toFixed(1)} ${(GY - zb(A) * SZ).toFixed(1)}`; const v = ln('a', 13); v.setAttribute('d', d); v.setAttribute('stroke-opacity', 0.32); ln('soft', 1.4, '4 6').setAttribute('d', `M${GX} ${GY}L${GX + 100 * SX} ${GY - 100 * SZ}`); } put('поровну', GX + 66 * SX - 8, GY - 66 * SZ + 2, 'end'); const dt = K.s('circle', { r: 7, fill: 'var(--fig-d)' }, svg), tv = put('', 0, 0, 'start', 'lbl-d');
    const BY = 292, PX = 7.6, bars = [['объём', 'a'], ['поверхность', 'b'], ['отталкивание', 'c'], ['симметрия', 'd'], ['итог', 'a']].map(([t, c], i) => { const x = 74 + i * 134; put(t, x + 40, BY + 142 - 4, 'middle').style.fontSize = '18px'; return { r: K.s('rect', { x, width: 80, rx: 2, fill: `var(--fig-${c})`, 'fill-opacity': i === 4 ? 0.9 : 0.5 }, svg), t: put('', x + 40, 0, 'middle', 'lbl-ink') }; }); ln('ink', 1.6).setAttribute('d', `M50 ${BY + 120}H${W - 30}`);
    const show = K.readout(read, { e: 'энергия связи', p: 'на нуклон', r: 'радиус', s: 'устойчивость' });
    function draw() {
      const { Z, N } = st, A = Z + N, c = Math.cbrt(A), q = Math.min(15, 104 / (1.02 * Math.sqrt(A) + 0.5)), t = [15.75, -17.8 / c, -0.711 * Z * Z / c / A, -23.7 * (N - Z) ** 2 / A / A], pr = A < 2 ? 0 : (Z % 2 === 0 && N % 2 === 0 ? 1 : Z % 2 && N % 2 ? -1 : 0) * 11.2 / Math.sqrt(A) / A, e = A < 2 ? 0 : Z === 1 && N === 1 ? 1.11 : t[0] + t[1] + t[2] + t[3] + pr;
      const hh = Array.from({ length: A }, (_, k) => { const s = Math.sin(k * 12.9898 + 4.1) * 43758.5453; return s - Math.floor(s); }), pr_ = []; hh.map((v, k) => [v, k]).sort((m, n) => m[0] - n[0]).forEach(([, k], j) => { pr_[k] = j; }); const b = []; for (let i = 0; i < A; i++) { const R = A === 1 ? 0 : q * 1.02 * Math.sqrt(i + 0.3), f = i * 2.39996 + 0.6, p = pr_[i] < Z; b.push([(i * 7) % A, `<circle cx="${(CX + R * Math.cos(f)).toFixed(1)}" cy="${(CY + R * Math.sin(f)).toFixed(1)}" r="${q.toFixed(1)}" fill="var(--fig-${p ? 'c' : 'b'})" stroke="var(--fig-bg, #050805)" stroke-width="${Math.max(0.8, q * 0.16).toFixed(1)}"/>`]); } grp.innerHTML = b.sort((m, n) => m[0] - n[0]).map((m) => m[1]).join(''); name.textContent = `${EL[Z - 1]}-${A}`;
      const x = GX + N * SX, y = GY - Z * SZ; dt.setAttribute('cx', x); dt.setAttribute('cy', y); tv.setAttribute('x', x + 12); tv.setAttribute('y', y + 20); tv.textContent = N * SX > 230 ? '' : EL[Z - 1];
      let h = 0; [...t, 0].forEach((v, i) => { const o = bars[i]; let a, z; if (A < 2) { a = z = 0; } else if (i === 4) { a = 0; z = e; } else { a = h; h += v; z = h; } const lo = Math.max(0, Math.min(a, z)), hi = Math.max(lo + 0.1, Math.max(a, z)); o.r.setAttribute('y', BY + 120 - hi * PX); o.r.setAttribute('height', Math.max(1.5, (hi - lo) * PX)); o.t.setAttribute('y', i === 0 || i === 4 ? BY + 120 - hi * PX - 8 : BY + 120 - lo * PX + 18 > BY + 116 ? BY + 120 - hi * PX - 8 : BY + 120 - lo * PX + 18); o.t.textContent = A < 2 ? '' : i === 4 ? K.f(e, 2) : `${v > 0 ? '+' : ''}${K.f(v, 1)}`; });
      const d = Z - zb(A), w = 1.4 + 0.012 * A; show({ e: A < 2 ? 'связывать нечего' : e > 0 ? `${K.f(e * A, 0)} МэВ` : 'не держится', p: A < 2 ? '0' : `${K.f(e, 2)} МэВ`, r: `${K.f(1.2 * c, 1)} фм`, s: A < 2 ? 'протон стабилен' : A === 2 && Z === 1 ? 'дейтерий стабилен' : e <= 0 ? 'развалится сразу' : Z > 83 ? 'радиоактивно' : d < -w ? 'лишние нейтроны' : d > w ? 'лишние протоны' : 'у дна долины, может быть стабильным' });
    }
    const sz = K.slider(controls, { label: 'протоны', min: 1, max: 100, step: 1, value: st.Z, show: (x) => K.f(x, 0) }, (x) => { st.Z = x; draw(); }), sn = K.slider(controls, { label: 'нейтроны', min: 0, max: 160, step: 1, value: st.N, show: (x) => K.f(x, 0) }, (x) => { st.N = x; draw(); });
    const go = (z, n) => { st.Z = z; st.N = n; sz.set(z); sn.set(n); draw(); };
    K.button(buttons, 'Железо-56', () => go(26, 30)); K.button(buttons, 'Уран-238', () => go(92, 146)); K.button(buttons, 'Превратить лишние', () => { const A = st.Z + st.N; if (A < 2) return; const be = (q) => -0.711 * q * q / Math.cbrt(A) - 23.7 * (A - 2 * q) ** 2 / A + (A % 2 ? 0 : q % 2 ? -1 : 1) * 11.2 / Math.sqrt(A), z = A === 3 ? 2 : [-1, 0, 1].map((j) => Math.round(zb(A)) + j).filter((q) => q > 0 && q <= Math.min(A, 100)).sort((p, q) => be(q) - be(p))[0]; go(z, Math.min(160, A - z)); }); draw();
  };
})(window);

// Маятник Обербека: крестовина с четырьмя грузами, которую раскручивает падающая гиря. Меняем момент инерции, не меняя массы.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  const G = 9.81, M0 = 0.2, J0 = 0.002, DROP = 1;                       // м/с², масса одного груза, крестовина без грузов, высота падения

  g.DEMOS.oberbeck = function (el) {
    const W = 720, H = 430, CX = 210, CY = 200, KR = 620, KH = 124;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Те же грузы, другой момент инерции',
      note: 'Гиря на нитке раскручивает крестовину. Засеки время падения, потом раздвинь грузы вдвое дальше и сравни. Масса прибора при этом не изменилась. Затем возьми шкив побольше.',
      w: W, h: H, aria: 'Крестовина с четырьмя грузами на шкиве, нить с гирей, столбики энергии',
    });
    const st = { r: 0.12, R: 0.04, m: 0.2, t: 0 };
    const cap = (t, x, y, c, a) => { const l = K.label(svg, c, t); l.setAttribute('x', x); l.setAttribute('y', y); if (a) l.setAttribute('text-anchor', a); return l; };
    const cross = K.s('g', { stroke: 'var(--fig-ink)', 'stroke-width': 2.4, 'stroke-linecap': 'round' }, svg);
    K.s('path', { d: `M-${0.27 * KR} 0H${0.27 * KR}M0 -${0.27 * KR}V${0.27 * KR}` }, cross);
    const loads = [0, 90, 180, 270].map((a) => K.s('rect', { x: -13, y: -17, width: 26, height: 34, rx: 4, fill: 'var(--fig-d)', 'fill-opacity': .7, transform: '' }, K.s('g', { transform: `rotate(${a})` }, cross)));
    const pulley = K.s('circle', { cx: CX, cy: CY, fill: 'var(--fig-soft)', 'fill-opacity': .9, stroke: 'var(--fig-ink)', 'stroke-width': 2.4 }, svg);
    const thread = K.s('line', { stroke: 'var(--fig-ink)', 'stroke-width': 1.8 }, svg), wt = K.s('rect', { width: 34, height: 30, rx: 3, fill: 'var(--fig-soft)', 'fill-opacity': .6, stroke: 'var(--fig-ink)', 'stroke-width': 2.2 }, svg);
    const aT = K.arrow(svg, 'vec-t', 3.4), lT = K.label(svg, 'lbl-b', 'T');
    const BX = 440, BW = 250;
    cap('запас гири', BX, 70, 'lbl-m'); cap('движение гири', BX, 160, 'lbl-a'); cap('вращение', BX, 250, 'lbl-d');
    const bars = [[84, '--fig-soft'], [174, '--fig-a'], [264, '--fig-d']].map(([y, c]) => { K.s('rect', { x: BX, y, width: BW, height: 26, rx: 3, fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 1.4 }, svg); return K.s('rect', { x: BX, y, height: 26, rx: 3, fill: `var(${c})`, 'fill-opacity': .75 }, svg); });
    const verdict = cap('', BX, 340, 'lbl-m');
    const show = K.readout(read, { J: 'J =', a: 'a =', T: 'натяжение =', t: 'время падения =' });
    const model = () => { const J = J0 + 4 * M0 * st.r ** 2, a = G / (1 + J / (st.m * st.R ** 2)); return { J, a, T: st.m * (G - a), t: Math.sqrt((2 * DROP) / a) }; };
    function draw() {
      const q = model(), t = Math.min(st.t, q.t), s = (q.a * t * t) / 2, v = q.a * t, w = v / st.R, rp = 16 + st.R * 450, x = CX + rp, y = CY + 66 + s * KH;
      cross.setAttribute('transform', `translate(${CX} ${CY}) rotate(${((s / st.R) * 57.2958) % 360})`);
      loads.forEach((l) => l.setAttribute('transform', `translate(${st.r * KR} 0)`));
      pulley.setAttribute('r', rp); thread.setAttribute('x1', x); thread.setAttribute('x2', x); thread.setAttribute('y1', CY); thread.setAttribute('y2', y); wt.setAttribute('x', x - 17); wt.setAttribute('y', y);
      aT.set(x, y, x, y - Math.max(12, q.T * 14)); lT.setAttribute('x', x + 10); lT.setAttribute('y', y + 12 - Math.max(24, q.T * 14));
      const E = st.m * G * DROP, k = BW / E, Tg = (st.m * v * v) / 2, Tr = (q.J * w * w) / 2;
      [E - st.m * G * s, Tg, Tr].forEach((e, i) => bars[i].setAttribute('width', Math.max(.1, e * k)));
      verdict.textContent = st.t >= q.t ? `вращению ушло ${K.f((Tr / E) * 100, 1)} % энергии` : '';
      show({ J: `${K.f(q.J * 1000, 1)} г·м²`, a: `${K.f(q.a, 3)} м/с²`, T: `${K.f(q.T, 2)} Н`, t: `${K.f(q.t, 1)} с` });
    }
    let stop = () => {};
    const on = (key) => (x) => { stop(); st[key] = x; st.t = 0; draw(); };
    K.slider(controls, { label: 'грузы до оси', min: 0.06, max: 0.24, step: 0.02, value: st.r, show: (x) => `${K.f(x * 100, 0)} см` }, on('r'));
    K.slider(controls, { label: 'радиус шкива', min: 0.02, max: 0.06, step: 0.01, value: st.R, show: (x) => `${K.f(x * 100, 0)} см` }, on('R'));
    K.slider(controls, { label: 'масса гири', min: 0.1, max: 0.5, step: 0.1, value: st.m, show: (x) => `${K.f(x, 1)} кг` }, on('m'));
    K.button(buttons, 'Отпустить', () => { stop(); const T = model().t; stop = K.animate(T * 1000, (k) => { st.t = k * T; draw(); }); });
    K.button(buttons, 'Сначала', () => { stop(); st.t = 0; draw(); });
    draw();
  };
})(window);

// Электронное облако водорода: точки набираются по |ψ|² в пространстве, рисуем срез вдоль оси z и распределение по r.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  // радиальные функции без нормировки, r в боровских радиусах
  const RF = { 10: (r) => Math.exp(-r), 20: (r) => (1 - r / 2) * Math.exp(-r / 2), 21: (r) => r * Math.exp(-r / 2), 30: (r) => (1 - 2 * r / 3 + 2 * r * r / 27) * Math.exp(-r / 3), 31: (r) => r * (1 - r / 6) * Math.exp(-r / 3), 32: (r) => r * r * Math.exp(-r / 3) };
  const AF = { '00': () => 1, 10: (c) => c * c, 11: (c) => 1 - c * c, 20: (c) => (3 * c * c - 1) ** 2 / 4, 21: (c) => 3 * c * c * (1 - c * c), 22: (c) => 0.75 * (1 - c * c) ** 2 };
  g.DEMOS['orbital-cloud'] = function (el) {
    const W = 720, H = 420, CX = 210, CY = 205, RP = 185, GX = 440, GY = 300, GW = 250, GH = 220;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Электронное облако',
      note: 'Каждая точка — одно «где поймали». Слева срез атома, ось z смотрит вверх. Справа видно, на каком расстоянии от ядра электрон бывает чаще. Посмотри, сколько пустых мест в облаке при разных числах.',
      w: W, h: H, aria: 'Срез электронного облака водорода и распределение по расстоянию',
    });
    const st = { n: 2, l: 1, m: 0 };
    const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; };
    const ln = (c, w, da) => K.s('path', Object.assign({ fill: 'none', stroke: `var(--fig-${c})`, 'stroke-width': w, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, da ? { 'stroke-dasharray': da } : {}), svg);
    K.s('circle', { cx: CX, cy: CY, r: RP + 8, fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 1.4, 'stroke-dasharray': '3 7' }, svg); const ax = ln('soft', 1.4); ax.setAttribute('d', `M${CX} ${CY + RP + 8}V${CY - RP - 4}`); put('z', CX + 14, CY - RP + 12, 'start');
    const pa = ln('a', 2.6), a0 = K.s('circle', { cx: CX, cy: CY, fill: 'none', stroke: 'var(--fig-d)', 'stroke-width': 1.8, 'stroke-dasharray': '5 4' }, svg); K.s('circle', { cx: CX, cy: CY, r: 4, fill: 'var(--fig-c)' }, svg);
    const axg = ln('ink', 2), fill = K.s('path', { fill: 'var(--fig-a)', 'fill-opacity': 0.25 }, svg), cu = ln('a', 3), mk = ln('d', 2, '5 5'), tm = put('', 0, GY + 24, 'middle', 'lbl-d'); axg.setAttribute('d', `M${GX} ${GY - GH}V${GY}H${GX + GW}`); put('как часто', GX + 6, GY - GH - 10, 'start'); const tr = put('', GX + GW, GY + 52, 'end'), name = put('', GX + GW, 40, 'end', 'lbl-ink');
    const show = K.readout(read, { e: 'энергия', L: 'момент импульса', z: 'проекция на ось', r: 'чаще всего на расстоянии' });
    let pts = [], stop = null; const R2 = (r) => RF[st.n * 10 + st.l](r) ** 2, rmax = () => [0, 5, 14, 27][st.n], A2 = (c) => AF[`${st.l}${Math.abs(st.m)}`](c);
    let seed = 3; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    function build() {
      const M = rmax(), N = 400, cum = [0]; let mx = 0, rm = 0, d = `M${GX} ${GY}`; const v = []; for (let i = 0; i <= N; i++) { const r = i / N * M, q = r * r * R2(r); v.push(q); if (i) cum.push(cum[i - 1] + (q + v[i - 1]) / 2); if (q > mx) { mx = q; rm = r; } }
      v.forEach((q, i) => { d += `L${(GX + i / N * GW).toFixed(1)} ${(GY - q / mx * (GH - 14)).toFixed(1)}`; }); cu.setAttribute('d', d); fill.setAttribute('d', `${d}V${GY}Z`); const xm = GX + rm / M * GW; mk.setAttribute('d', `M${xm} ${GY}V${GY - GH + 14}`); tm.setAttribute('x', xm); tm.textContent = `${K.f(rm, 1)} a₀`; tr.textContent = `вся ось: ${M} a₀`; a0.setAttribute('r', RP / M);
      // срез: в плоскости плотность точек ~ |ψ|², поэтому по r берём r·R², по углу — A2
      const c2 = [0]; for (let i = 1; i <= N; i++) { const r = (i - 0.5) / N * M; c2.push(c2[i - 1] + r * R2(r)); } const am = Math.max(...Array.from({ length: 101 }, (_, i) => A2(i / 50 - 1))); pts = []; const T = c2[N]; while (pts.length < 2600) { const u = rnd() * T; let lo = 0, hi = N; while (hi - lo > 1) { const q = (lo + hi) >> 1; if (c2[q] < u) lo = q; else hi = q; } const r = (lo + rnd()) / N * M, f = rnd() * 2 * Math.PI; if (rnd() * am > A2(Math.cos(f))) continue; pts.push([CX + r / M * RP * Math.sin(f), CY - r / M * RP * Math.cos(f)]); }
      name.textContent = `${st.n}${'spd'[st.l]}, m = ${String(st.m).replace('-', '−')}`; show({ e: `${K.f(-13.606 / st.n ** 2, 2)} эВ`, L: st.l ? `${K.f(Math.sqrt(st.l * (st.l + 1)), 2)} ħ` : '0', z: st.m ? `${String(st.m).replace('-', '−')} ħ` : '0', r: `${K.f(rm * 52.9, 0)} пм` });
    }
    const draw = (n) => pa.setAttribute('d', pts.slice(0, n).map(([x, y]) => `M${x.toFixed(1)} ${y.toFixed(1)}h.1`).join('') || 'M0 0'), run = () => { if (stop) stop(); stop = K.animate(5000, (k) => draw(Math.ceil(2600 * k * k))); };
    const all = () => { if (stop) stop(); stop = null; build(); draw(2600); };
    const sn = K.slider(controls, { label: 'главное число n', min: 1, max: 3, step: 1, value: st.n, show: (x) => K.f(x, 0) }, (x) => { st.n = x; if (st.l >= x) { st.l = x - 1; sl.set(st.l); } if (Math.abs(st.m) > st.l) { st.m = 0; sm.set(0); } all(); });
    const sl = K.slider(controls, { label: 'орбитальное число l', min: 0, max: 2, step: 1, value: st.l, show: (x) => K.f(x, 0) }, (x) => { st.l = x; if (st.n <= x) { st.n = x + 1; sn.set(st.n); } if (Math.abs(st.m) > x) { st.m = 0; sm.set(0); } all(); });
    const sm = K.slider(controls, { label: 'магнитное число m', min: -2, max: 2, step: 1, value: st.m, show: (x) => String(x).replace('-', '−') }, (x) => { st.m = x; if (Math.abs(x) > st.l) { st.l = Math.abs(x); sl.set(st.l); if (st.n <= st.l) { st.n = st.l + 1; sn.set(st.n); } } all(); });
    K.button(buttons, 'Ловить заново', run); K.button(buttons, 'Показать всё облако', () => { if (stop) stop(); stop = null; draw(2600); }); all();
  };
})(window);

// Груз на пружине: начальные условия задают амплитуду и фазу, частота от них не зависит.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['osc-start'] = function (el) {
    const W = 720, H = 400, XC = 400, YB = 92, PX = 12, X0 = 60, YG = 280, XT = 210, SY = 8;         // PX — пикселей на сантиметр груза, SY — на сантиметр графика
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Отпустить или толкнуть',
      note: 'Задай начальное отклонение и начальную скорость. График внизу сразу показывает, что получится. Найди два разных запуска с одинаковой амплитудой. Потом следи за периодом: каким запуском его можно изменить? Масса груза 1 кг.',
      w: W, h: H, aria: 'Груз на пружине и график его координаты от времени',
    });
    const st = { x: 6, v: 0, k: 40, t: 0 }, M = 1;                                                    // масса 1 кг, k в Н/м
    const s = (d, w, c = '--fig-ink', dash = '') => K.s('path', { d, fill: 'none', stroke: `var(${c})`, 'stroke-width': w, 'stroke-dasharray': dash }, svg);
    s('M60 52V132H700', 3.4); s(`M${XC} 36V140`, 1.4, '--fig-soft', '5 5'); s(`M${X0} 384V176M${X0} ${YG}H706`, 1.6);
    const spr = s('', 2.4), box = K.s('rect', { y: YB - 34, width: 64, height: 72, rx: 4, fill: 'var(--fig-soft)', 'fill-opacity': .55, stroke: 'var(--fig-ink)', 'stroke-width': 2.4 }, svg), aV = K.arrow(svg, 'vec-u', 3.6), aF = K.arrow(svg, 'vec-t', 3.6);
    const put = (cls, t, x, y) => { const l = K.label(svg, cls, t); l.setAttribute('x', x); l.setAttribute('y', y); return l; };
    const lV = put('lbl-a', 'υ', 0, 0), lF = put('lbl-b', 'F', 0, 0); put('lbl-d', 'x', X0 + 10, 188); put('lbl-m', 't', 692, YG + 26);
    const ampU = s('', 1.4, '--fig-d', '4 5'), ghost = s('', 1.6, '--fig-soft', '4 6'), cur = s('', 3.4, '--fig-d'), dt = K.s('circle', { r: 7, fill: 'var(--fig-d)', stroke: 'var(--fig-ink)', 'stroke-width': 1.6 }, svg);
    const show = K.readout(read, { A: 'амплитуда', f: 'начальная фаза', T: 'период', v: 'скорость сейчас' });
    const TM = (700 - X0) / XT;
    function draw() {
      const w = Math.sqrt(st.k / M), A = Math.hypot(st.x, st.v / w), f0 = A > 1e-9 ? Math.atan2(-st.v / w, st.x) || (st.x < 0 ? Math.PI : 0) : 0, X = (t) => A * Math.cos(w * t + f0), x = X(st.t), v = -A * w * Math.sin(w * st.t + f0), bx = XC + x * PX - 32;
      let d = `M60 ${YB}H76`; const n = 22, st1 = (bx - 16 - 76) / n; for (let i = 0; i < n; i++) d += `L${(76 + st1 * (i + .5)).toFixed(1)} ${YB + (i % 2 ? -13 : 13)}`; spr.setAttribute('d', d + `L${bx - 16} ${YB}H${bx}`); box.setAttribute('x', bx);
      const xc = bx + 32; if (Math.abs(v) > 3) { const L = Math.sign(v) * (12 + Math.abs(v) * .9); aV.set(xc, YB - 46, xc + L, YB - 46); lV.setAttribute('x', xc + L + (v > 0 ? 8 : -20)); lV.setAttribute('y', YB - 40); lV.setAttribute('opacity', 1); } else { aV.hide(); lV.setAttribute('opacity', 0); }
      if (Math.abs(x) > .4) { const L = -Math.sign(x) * (10 + Math.abs(x) * st.k * .13); aF.set(xc, YB + 2, xc + L, YB + 2); lF.setAttribute('x', xc + L + (L > 0 ? 8 : -16)); lF.setAttribute('y', YB + (L > 0 ? 8 : -18)); lF.setAttribute('opacity', 1); } else { aF.hide(); lF.setAttribute('opacity', 0); }
      const P = (t1) => { let q = ''; for (let i = 0; i <= 260; i++) { const t = t1 * i / 260; q += `${i ? 'L' : 'M'}${(X0 + t * XT).toFixed(1)} ${(YG - X(t) * SY).toFixed(1)}`; } return q; };
      ghost.setAttribute('d', P(TM)); cur.setAttribute('d', st.t > 0 ? P(st.t) : ''); ampU.setAttribute('d', `M${X0} ${YG - A * SY}H700M${X0} ${YG + A * SY}H700`); dt.setAttribute('cx', X0 + st.t * XT); dt.setAttribute('cy', YG - x * SY);
      show({ A: `${K.f(A, 1)} см`, f: `${K.f(f0, 2)} рад`, T: `${K.f(2 * Math.PI / w, 2)} с`, v: `${K.f(v, 0)} см/с` });
    }
    let stop = () => {};
    const on = (key) => (x) => { stop(); st[key] = x; st.t = 0; draw(); };
    K.slider(controls, { label: 'отклонение x₀', min: -8, max: 8, step: 1, value: st.x, show: (x) => `${K.f(x, 0)} см` }, on('x'));
    K.slider(controls, { label: 'скорость υ₀', min: -50, max: 50, step: 5, value: st.v, show: (x) => `${K.f(x, 0)} см/с` }, on('v'));
    K.slider(controls, { label: 'жёсткость k', min: 30, max: 100, step: 10, value: st.k, show: (x) => `${x} Н/м` }, on('k'));
    K.button(buttons, 'Пустить', () => { stop(); stop = K.animate(TM * 2400, (k) => { st.t = TM * k; draw(); }); });
    K.button(buttons, 'Сначала', () => { stop(); st.t = 0; draw(); });
    draw();
  };
})(window);

// Цикл Отто: степень сжатия, КПД и детонация.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['otto'] = function (el) {
    const W = 720, H = 420, G = 1.4, CV = 20.8, GX = 300, GY = 350, BX = 50, BW = 120, TOP = 70, T1 = 320, TK = 850;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Мотор: сожми сильнее',
      note: 'Меняй степень сжатия и следи за двумя числами: КПД и температурой перед искрой. Где бензин вспыхнет сам, раньше времени? Меняется ли КПД, если впрыснуть больше топлива?',
      w: W, h: H, aria: 'Слева цилиндр с поршнем, справа цикл Отто на диаграмме давление — объём',
    });
    const st = { e: 9, q: 25, u: 0 };
    const s = (d, w, c = '--fig-ink', dash = '') => K.s('path', { d, fill: 'none', stroke: `var(${c})`, 'stroke-width': w, 'stroke-dasharray': dash, 'stroke-linejoin': 'round' }, svg);
    const put = (cls, t, x, y, a = 'start') => { const l = K.label(svg, cls, t); l.setAttribute('x', x); l.setAttribute('y', y); l.setAttribute('text-anchor', a); return l; };
    s(`M${BX} ${TOP + 270}V${TOP}H${BX + BW}V${TOP + 270}`, 4); const gas = K.s('rect', { x: BX + 2, y: TOP + 2, width: BW - 4, fill: 'var(--fig-c)' }, svg), pis = K.s('rect', { x: BX + 3, width: BW - 6, height: 22, fill: 'var(--fig-soft)', stroke: 'var(--fig-ink)', 'stroke-width': 2 }, svg), rod = s('', 6), say = put('lbl-m', '', BX, 40), knock = put('lbl-c', '', BX + BW / 2, TOP + 316, 'middle');
    s(`M${GX} 50V${GY}H${GX + 390}`, 2); put('lbl-m', 'p', GX - 12, 62, 'end'); put('lbl-m', 'V', GX + 390, GY + 24, 'end');
    const area = K.s('path', { fill: 'var(--fig-b)', 'fill-opacity': 0.2 }, svg), seg = ['--fig-a', '--fig-c', '--fig-a', '--fig-b'].map((c) => s('', 3.6, c)), pt = K.s('circle', { r: 8, fill: 'var(--fig-ink)' }, svg);
    const show = K.readout(read, { t2: 'перед искрой', t3: 'после вспышки', t4: 'выхлоп', A: 'работа', e: 'КПД' }), TXT = ['сжатие', 'вспышка', 'рабочий ход', 'выпуск и свежий воздух'];
    const T = () => { const k = st.e ** (G - 1), a = T1 * k, b = a + st.q * 1000 / CV; return [T1, a, b, b / k]; };
    /* точка цикла: участок i, доля x; объём в долях наибольшего, давление в долях начального */
    function at(i, x) { const t = T(), v2 = 1 / st.e; if (i === 0) { const v = v2 ** x; return [v, v ** -G]; } if (i === 2) { const v = v2 ** (1 - x); return [v, t[3] / T1 * v ** -G]; } const a = i === 1 ? t[1] : t[3], b = i === 1 ? t[2] : t[0], v = i === 1 ? v2 : 1; return [v, (a + (b - a) * x) / T1 / v]; }
    function draw() {
      const t = T(), X = (v) => GX + 20 + 340 * v, Y = (p) => GY - 270 * p / 105, line = (i) => Array.from({ length: 31 }, (_, j) => at(i, j / 30)).map(([v, p]) => `${X(v).toFixed(1)} ${Y(p).toFixed(1)}`);
      const L = [0, 1, 2, 3].map(line); seg.forEach((q, i) => q.setAttribute('d', `M${L[i].join('L')}`)); area.setAttribute('d', `M${L.flat().join('L')}Z`);
      const i = Math.min(3, Math.floor(st.u * 4)), [v, p] = at(i, st.u * 4 - i), h = 230 * v; pt.setAttribute('cx', X(v)); pt.setAttribute('cy', Y(p)); gas.setAttribute('height', h); gas.setAttribute('fill-opacity', Math.min(0.75, 0.06 + (p * v - 1) * 0.07).toFixed(3)); pis.setAttribute('y', TOP + 2 + h); rod.setAttribute('d', `M${BX + BW / 2} ${TOP + 24 + h}V${TOP + 290}`);
      say.textContent = TXT[i]; knock.textContent = t[1] > TK ? 'слишком горячо: смесь взорвётся сама' : ''; show({ t2: `${K.f(t[1], 0)} К`, t3: `${K.f(t[2], 0)} К`, t4: `${K.f(t[3], 0)} К`, A: `${K.f(st.q * (1 - st.e ** (1 - G)), 1)} кДж`, e: `${K.f(100 * (1 - st.e ** (1 - G)), 0)} %` });
    }
    let stop = () => {}; const off = () => { stop(); st.u = 0; };
    K.slider(controls, { label: 'степень сжатия', min: 4, max: 14, step: 1, value: st.e, show: (x) => K.f(x, 0) }, (x) => { off(); st.e = x; draw(); });
    K.slider(controls, { label: 'тепло на моль', min: 10, max: 30, step: 5, value: st.q, show: (x) => `${K.f(x, 0)} кДж` }, (x) => { off(); st.q = x; draw(); });
    K.button(buttons, 'Запустить', () => { off(); stop = K.animate(9000, (k) => { const u = (k * 3) % 1; st.u = k < 1 ? u : 0; draw(); }); });
    draw();
  };
})(window);

// Пара молекул: налетающая катится по кривой потенциальной энергии, может отскочить или прилипнуть.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['pair-force'] = function (el) {
    const W = 720, H = 400, X0 = 70, Y0 = 150, KY = 92, XR = 250, YM = 330;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Отскочит или прилипнет',
      note: 'Смотрим глазами первой молекулы: для неё она сама стоит, а вторая летит к ней. Предскажи: удержит ли их притяжение, если энергию никто не забирает? Потом дай третьей молекуле забрать часть энергии при ударе и найди границу.',
      w: W, h: H, aria: 'Сверху кривая потенциальной энергии пары и точка на ней, снизу сами молекулы',
    });
    const P = (r) => 4 * (r ** -12 - r ** -6), Fr = (r) => 24 * (2 * r ** -13 - r ** -7), X = (r) => X0 + (r - 0.8) * XR, Y = (e) => Y0 - e * KY, R0 = 2 ** (1 / 6), RS = 3.2, DT = 0.0015;
    const st = { E: 0.5, L: 0, r: RS, e: 0.5, v: 0 };
    const ln = (c, w, dash = '') => K.s('path', { fill: 'none', stroke: `var(${c})`, 'stroke-width': w, 'stroke-dasharray': dash }, svg);
    const put = (cls, t, x, y, a = 'start') => { const l = K.label(svg, cls, t); l.setAttribute('x', x); l.setAttribute('y', y); l.setAttribute('text-anchor', a); return l; };
    ln('--fig-ink', 2).setAttribute('d', `M${X0} 14V270M${X0} ${Y0}H690`); put('lbl-m', 'энергия', X0 + 70, 28); put('lbl-m', 'расстояние', 690, Y0 + 24, 'end');
    let d = ''; for (let r = 0.93; r < 3.28; r += 0.01) d += `${d ? 'L' : 'M'}${X(r).toFixed(1)} ${Math.max(14, Y(P(r))).toFixed(1)}`; ln('--fig-a', 3.4).setAttribute('d', d);
    const lev = ln('--fig-c', 2.4, '7 5'), kin = ln('--fig-d', 5), pt = K.s('circle', { r: 8, fill: 'var(--fig-ink)' }, svg);
    const A = K.s('circle', { cx: X0 + 20, cy: YM, r: 46, fill: 'var(--fig-b)', 'fill-opacity': 0.5, stroke: 'var(--fig-b)', 'stroke-width': 2 }, svg), B = K.s('circle', { cy: YM, r: 46, fill: 'var(--fig-a)', 'fill-opacity': 0.5, stroke: 'var(--fig-a)', 'stroke-width': 2 }, svg), ar = K.arrow(svg, 'vec-u', 3);
    const show = K.readout(read, { E: 'энергия пары', k: 'энергия движения', s: 'что вышло' });
    const f = (x) => `${K.f(x, 2)} Π₀`;
    /* расстояние между центрами на нижнем рисунке: в тех же долях, r = 1 — касание */
    const sx = (r) => X0 + 20 + 92 * r;
    function draw(msg) {
      const p = P(st.r), y = Y(p), top = Y(st.e); lev.setAttribute('d', `M${X0} ${top}H690`); kin.setAttribute('d', `M${X(st.r)} ${y}V${top}`); pt.setAttribute('cx', X(st.r)); pt.setAttribute('cy', y); A.setAttribute('cx', sx(0)); B.setAttribute('cx', sx(st.r)); const k = Math.max(0, st.e - p);
      ar.set(sx(st.r), YM, sx(st.r) + Math.sign(st.v || -1) * 46 * Math.sqrt(k), YM); show({ E: f(st.e), k: f(k), s: msg });
    }
    let stop = () => {}; const reset = () => { stop(); st.r = RS; st.e = st.E; st.v = -1; draw('ещё не встретились'); };
    K.slider(controls, { label: 'энергия налёта', min: 0.1, max: 1.5, step: 0.1, value: st.E, show: f }, (x) => { st.E = x; reset(); });
    K.slider(controls, { label: 'забрала третья молекула', min: 0, max: 1, step: 0.1, value: st.L, show: f }, (x) => { st.L = x; reset(); });
    K.button(buttons, 'Запустить', () => {
      reset(); const T = 13; let done = 0, lost = false, r = RS, v = -Math.sqrt(2 * (st.E - P(RS)));
      stop = K.animate(9000, (q) => {
        const n = Math.round(q * T / DT);
        for (; done < n && r < RS + 0.05; done++) { v += Fr(r) * DT / 2; r += v * DT; v += Fr(r) * DT / 2; if (!lost && v > 0 && r >= R0) { lost = true; st.e = Math.max(-0.98, st.E - st.L); v = Math.sqrt(Math.max(0, 2 * (st.e - P(r)))); } }
        st.r = Math.min(r, RS); st.v = v; draw(!lost ? 'сближаются' : st.e < -1e-9 ? 'прилипли и дрожат' : 'разлетаются');
      });
    });
    reset();
  };
})(window);

// Маятник с большим размахом против «правильного», у которого период не зависит от амплитуды.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['pendulum-big'] = function (el) {
    const W = 720, H = 470, OX = 200, OY = 150, LP = 118, X0 = 60, YG = 394, HG = 56, G = 9.81, TM = 10, XT = (700 - X0) / TM;   // нить 1 м
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Опоздание большого размаха',
      note: 'Сплошной шарик движется по точному уравнению. Пунктирный качается так, будто сила пропорциональна углу. Начни с 10°, потом увеличивай размах и следи, когда они разойдутся. Нить длиной 1 м, для углов больше 90° представь лёгкий стержень.',
      w: W, h: H, aria: 'Маятник с большим размахом и график угла от времени',
    });
    const st = { a: 60, t: 0 };
    const s = (d, w, c = '--fig-ink', dash = '') => K.s('path', { d, fill: 'none', stroke: `var(${c})`, 'stroke-width': w, 'stroke-dasharray': dash }, svg);
    s(`M${X0} ${YG + HG + 8}V${YG - HG - 14}M${X0} ${YG}H706`, 1.6); s(`M${OX} ${OY}V${OY + LP + 24}`, 1.4, '--fig-soft', '5 5'); K.s('circle', { cx: OX, cy: OY, r: 6, fill: 'var(--fig-ink)' }, svg);
    const put = (cls, t, x, y) => { const l = K.label(svg, cls, t); l.setAttribute('x', x); l.setAttribute('y', y); return l; };
    put('lbl-a', 'α', X0 + 10, YG - HG - 4); put('lbl-m', 't', 692, YG + 26); put('lbl-a', 'сплошной: точно', 400, 110); put('lbl-m', 'пунктир: малые углы', 400, 142);
    const gl = s('', 2, '--fig-soft', '5 5'), gb = K.s('circle', { r: 14, fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 2.4, 'stroke-dasharray': '4 4' }, svg), ln = s('', 2.6), bb = K.s('circle', { r: 14, fill: 'var(--fig-a)', stroke: 'var(--fig-ink)', 'stroke-width': 2 }, svg);
    const c0 = s('', 1.8, '--fig-soft', '5 5'), c1 = s('', 3.2, '--fig-a'), dt = K.s('circle', { r: 6, fill: 'var(--fig-a)' }, svg);
    const show = K.readout(read, { T0: 'период при малых углах', T: 'настоящий период', q: 'больше на', n: 'отставание за 10 колебаний' });
    let tab = [], W0 = Math.sqrt(G);
    const period = (a) => { let x = 1, y = Math.cos(a / 2); for (let i = 0; i < 20; i++) [x, y] = [(x + y) / 2, Math.sqrt(x * y)]; return 2 * Math.PI / W0 / x; };
    function solve() {                                                                               // Рунге — Кутта, шаг 5 мс
      let a = st.a * Math.PI / 180, w = 0; const h = 0.005, f = (x) => -G * Math.sin(x); tab = [a];
      for (let i = 0; i < TM / h; i++) { const k1 = w, l1 = f(a), k2 = w + h / 2 * l1, l2 = f(a + h / 2 * k1), k3 = w + h / 2 * l2, l3 = f(a + h / 2 * k2), k4 = w + h * l3, l4 = f(a + h * k3); a += h / 6 * (k1 + 2 * k2 + 2 * k3 + k4); w += h / 6 * (l1 + 2 * l2 + 2 * l3 + l4); tab.push(a); }
    }
    const real = (t) => { const q = Math.min(tab.length - 1.001, t / 0.005), i = Math.floor(q); return tab[i] + (tab[i + 1] - tab[i]) * (q - i); };
    const ideal = (t) => st.a * Math.PI / 180 * Math.cos(W0 * t);
    function draw() {
      const put2 = (a, l, b) => { const x = OX + LP * Math.sin(a), y = OY + LP * Math.cos(a); l.setAttribute('d', `M${OX} ${OY}L${x} ${y}`); b.setAttribute('cx', x); b.setAttribute('cy', y); };
      put2(ideal(st.t), gl, gb); put2(real(st.t), ln, bb);
      const A = st.a * Math.PI / 180, P = (f) => { let d = ''; for (let i = 0; i <= 320; i++) { const t = st.t * i / 320; d += `${i ? 'L' : 'M'}${(X0 + t * XT).toFixed(1)} ${(YG - HG * f(t) / A).toFixed(1)}`; } return d; };
      c0.setAttribute('d', st.t > 0 ? P(ideal) : ''); c1.setAttribute('d', st.t > 0 ? P(real) : ''); dt.setAttribute('cx', X0 + st.t * XT); dt.setAttribute('cy', YG - HG * real(st.t) / A);
      const T0 = 2 * Math.PI / W0, T = period(A); show({ T0: `${K.f(T0, 3)} с`, T: `${K.f(T, 3)} с`, q: `${K.f((T / T0 - 1) * 100, 1)} %`, n: `${K.f(10 * (T - T0), 2)} с` });
    }
    let stop = () => {};
    K.slider(controls, { label: 'начальный угол α₀', min: 10, max: 170, step: 5, value: st.a, show: (x) => `${x}°` }, (x) => { stop(); st.a = x; st.t = 0; solve(); draw(); });
    K.button(buttons, 'Отпустить', () => { stop(); stop = K.animate(TM * 1000, (k) => { st.t = TM * k; draw(); }); });
    K.button(buttons, 'Сначала', () => { stop(); st.t = 0; draw(); });
    solve(); draw();
  };
})(window);

// Диаграмма состояния воды: точка на карте и то, что при этом в сосуде. Давление в логарифмическом масштабе.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['phase-map'] = function (el) {
    const W = 720, H = 420, GX = 70, GY = 360, GW = 400, GH = 320, T0 = 220, T1 = 700, L0 = 1, L1 = 8.6, BX = 530, BY = 110, BW = 150, BH = 200, N = 36;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Карта воды',
      note: 'Точка на карте показывает температуру и давление. Предскажи: что станет со льдом при 100 Па, если его греть? А при атмосферном давлении? Попробуй пройти от воды к пару, не пересекая линию. Давление отложено в логарифмическом масштабе. На границе точка в жизни ждала бы, пока подведут теплоту перехода.',
      w: W, h: H, aria: 'Слева диаграмма состояния воды, справа сосуд с молекулами в выбранном состоянии',
    });
    /* линии: кипение и сублимация по Клапейрону — Клаузиусу, теплота кипения линейно падает с нагревом, кривая идёт через тройную точку, 100 °C и критическую; плавление почти вертикально */
    const TT = 273.16, PT = 611, TC = 647, PC = 22.1e6, ks = 6140, boil = (T) => PT * Math.exp(6089.9 * (1 / TT - 1 / T) - 2.7667 * Math.log(T / TT)), sub = (T) => PT * Math.exp(ks * (1 / TT - 1 / T)), melt = (p) => TT - (p - PT) / 13.5e6;
    const X = (T) => GX + (T - T0) / (T1 - T0) * GW, Y = (l) => GY - (l - L0) / (L1 - L0) * GH, st = { T: 293, l: 5, t: 0 };
    const ln = (c, w, dash = '') => K.s('path', { fill: 'none', stroke: `var(${c})`, 'stroke-width': w, 'stroke-dasharray': dash }, svg);
    const put = (t, x, y, a = 'start') => { const l = K.label(svg, 'lbl-m', t); l.setAttribute('x', x); l.setAttribute('y', y); l.setAttribute('text-anchor', a); return l; };
    ln('--fig-ink', 2).setAttribute('d', `M${GX} 30V${GY}H${GX + GW}`); put('давление', GX + 8, 32); put('температура', GX + GW, GY + 26, 'end');
    const run = (f, a, b) => { let d = ''; for (let i = 0; i <= 80; i++) { const T = a + (b - a) * i / 80, l = Math.log10(f(T)); if (l >= L0) d += `${d ? 'L' : 'M'}${X(T).toFixed(1)} ${Y(l).toFixed(1)}`; } return d; };
    ln('--fig-a', 3).setAttribute('d', run(boil, TT, TC)); ln('--fig-b', 3).setAttribute('d', run(sub, T0, TT)); { let d = ''; for (let l = Math.log10(PT); l <= 8.3; l += 0.05) d += `${d ? 'L' : 'M'}${X(melt(10 ** l)).toFixed(1)} ${Y(l).toFixed(1)}`; ln('--fig-d', 3).setAttribute('d', d); }
    K.s('circle', { cx: X(TT), cy: Y(Math.log10(PT)), r: 5, fill: 'var(--fig-ink)' }, svg); K.s('circle', { cx: X(TC), cy: Y(Math.log10(PC)), r: 5, fill: 'var(--fig-c)' }, svg); put('критическая', X(TC) - 10, Y(Math.log10(PC)) - 12, 'end'); put('лёд', GX + 3, Y(4.3)); put('вода', X(380), Y(6.9)); put('пар', X(520), Y(3)); put('1 атм', GX + GW, Y(5.006) - 6, 'end'); ln('--fig-soft', 1.4, '5 5').setAttribute('d', `M${GX} ${Y(5.006)}H${GX + GW}`);
    const pt = K.s('circle', { r: 8, fill: 'var(--fig-ink)', stroke: 'var(--fig-c)', 'stroke-width': 3 }, svg); ln('--fig-ink', 3).setAttribute('d', `M${BX} ${BY}h${BW}v${BH}h${-BW}Z`); const mols = Array.from({ length: N }, () => K.s('circle', { r: 7, fill: 'var(--fig-b)' }, svg)), cap = put('', BX + BW / 2, BY + BH + 30, 'middle');
    const show = K.readout(read, { T: 'температура', p: 'давление', s: 'состояние' }), tri = (u, L) => { const m = ((u % (2 * L)) + 2 * L) % (2 * L); return m < L ? m : 2 * L - m; };
    function state() { const p = 10 ** st.l; if (st.T > TC && p > PC) return 3; if (st.T < TT ? p < sub(st.T) : st.T < TC ? p < boil(st.T) : true) return 2; return st.T < melt(p) ? 0 : 1; }
    const NAME = ['лёд', 'вода', 'пар', 'сверхкритическая жидкость'], pf = (p) => (p >= 1e6 ? `${K.f(p / 1e6, 1)} МПа` : p >= 1000 ? `${K.f(p / 1000, 1)} кПа` : `${K.f(p, 0)} Па`);
    function draw() {
      const s = state(); pt.setAttribute('cx', X(st.T)); pt.setAttribute('cy', Y(st.l));
      mols.forEach((m, i) => {
        const a = (i * 0.7549 + 0.1) % 1, b = (i * 0.5698 + 0.13) % 1, j = i % 6, k = Math.floor(i / 6); let x, y, o = 1;
        if (s === 0) { x = 27 + j * 19 + 1.6 * Math.sin(st.t * 9 + i * 2); y = BH - 14 - k * 19 + 1.6 * Math.cos(st.t * 8 + i * 3); }
        else if (s === 1) { x = 14 + j * 24 + (k % 2) * 6 + 5 * Math.sin(st.t * 2.2 + i * 1.7); y = BH - 14 - k * 17 + 4 * Math.cos(st.t * 2.7 + i * 2.3); }
        else { const n = s === 2 ? 10 : N; o = i < n ? 1 : 0; x = 9 + tri(a * (BW - 18) + 70 * Math.cos(i * 2.4) * st.t, BW - 18); y = 9 + tri(b * (BH - 18) + 70 * Math.sin(i * 2.4) * st.t, BH - 18); }
        m.setAttribute('cx', (BX + x).toFixed(1)); m.setAttribute('cy', (BY + y).toFixed(1)); m.setAttribute('opacity', o);
      });
      cap.textContent = s === 3 ? 'сверхкритическая' : NAME[s]; show({ T: `${K.f(st.T, 0)} К (${K.f(st.T - 273, 0)} °C)`, p: pf(10 ** st.l), s: NAME[s] });
    }
    let stop = () => {}; const live = (ms) => { stop(); let k0 = 0; stop = K.animate(ms, (k) => { st.t += (k - k0) * ms / 1000; k0 = k; draw(); }); };
    const sT = K.slider(controls, { label: 'температура', min: 225, max: 695, step: 1, value: st.T, show: (x) => `${K.f(x - 273, 0)} °C` }, (x) => { st.T = x; live(2500); });
    K.slider(controls, { label: 'давление', min: 1.5, max: 8, step: 0.05, value: st.l, show: (x) => pf(10 ** x) }, (x) => { st.l = x; live(2500); });
    K.button(buttons, 'Греть при этом давлении', () => { stop(); let k0 = 0; stop = K.animate(9000, (k) => { st.T = 230 + 450 * k; st.t += 9 * (k - k0); k0 = k; sT.set(Math.round(st.T)); draw(); }); }); draw();
  };
})(window);

// Сумма двух колебаний на векторах: равные частоты и биения.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['phasor-sum'] = function (el) {
    const W = 720, H = 400, CX = 160, CY = 200, U = 24, X0 = 330, XT = 370 / 8, NU = 1.5, TM = 8;     // 24 пикселя на сантиметр, 8 секунд записи
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Два вектора и их сумма',
      note: 'Слева два вращающихся вектора, цепочкой, и их сумма. Справа запись суммарного колебания. Сначала оставь частоты равными и меняй сдвиг фаз. Потом добавь разность частот и сосчитай, сколько раз за 8 секунд размах падает.',
      w: W, h: H, aria: 'Слева вращаются два вектора и их сумма, справа график суммы двух колебаний',
    });
    const st = { b: 3, f: 60, d: 0, t: 0 }, A1 = 3;
    const s = (d, w, c = '--fig-ink', dash = '') => K.s('path', { d, fill: 'none', stroke: `var(${c})`, 'stroke-width': w, 'stroke-dasharray': dash }, svg);
    s(`M${CX} ${CY + 172}V${CY - 172}`, 1.2, '--fig-soft'); s(`M${X0} ${CY + 172}V${CY - 176}M${X0} ${CY}H712`, 1.6);
    const ring = K.s('circle', { cx: CX, cy: CY, fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 1.4, 'stroke-dasharray': '4 6' }, svg);
    const env = s('', 1.8, '--fig-d', '6 5'), gr = s('', 2.8, '--fig-a'), lev = s('', 1.4, '--fig-soft', '4 5'), dt = K.s('circle', { r: 6, fill: 'var(--fig-a)' }, svg);
    const v1 = K.arrow(svg, 'vec-t'), v2 = K.arrow(svg, 'vec-n'), v = K.arrow(svg, 'vec-u');
    const put = (cls, t, x, y) => { const l = K.label(svg, cls, t); l.setAttribute('x', x); l.setAttribute('y', y); return l; };
    put('', 'x', X0 + 10, 36); put('lbl-m', 't', 700, CY + 26);
    const show = K.readout(read, { A: 'амплитуда суммы сейчас', q: 'разность фаз сейчас', T: 'период биений' });
    const F = (t) => (st.f * Math.PI) / 180 + 2 * Math.PI * st.d * t, amp = (t) => Math.sqrt(A1 * A1 + st.b * st.b + 2 * A1 * st.b * Math.cos(F(t)));
    const sum = (t) => A1 * Math.cos(2 * Math.PI * NU * t) + st.b * Math.cos(2 * Math.PI * NU * t + F(t));
    function draw() {
      const a = 2 * Math.PI * NU * st.t, b = a + F(st.t), x1 = CX - U * A1 * Math.sin(a), y1 = CY - U * A1 * Math.cos(a), x2 = x1 - U * st.b * Math.sin(b), y2 = y1 - U * st.b * Math.cos(b), A = amp(st.t);   // ось x направлена вверх
      v1.set(CX, CY, x1, y1); v2.set(x1, y1, x2, y2); v.set(CX, CY, x2, y2); ring.setAttribute('r', Math.max(0, A * U));
      let d = ''; const n = 420; for (let i = 0; i <= n; i++) { const t = TM * i / n; d += `${i ? 'L' : 'M'}${(X0 + t * XT).toFixed(1)} ${(CY - U * sum(t)).toFixed(1)}`; } gr.setAttribute('d', d);
      let e = ''; for (const k of [1, -1]) for (let i = 0; i <= 160; i++) { const t = TM * i / 160; e += `${i ? 'L' : 'M'}${(X0 + t * XT).toFixed(1)} ${(CY - k * U * amp(t)).toFixed(1)}`; } env.setAttribute('d', e);
      const y = CY - U * sum(st.t); dt.setAttribute('cx', X0 + st.t * XT); dt.setAttribute('cy', y); lev.setAttribute('d', `M${x2} ${y}H${X0 + st.t * XT}`);
      show({ A: `${K.f(A, 1)} см`, q: `${K.f((((F(st.t) * 180) / Math.PI) % 360 + 360) % 360, 0)}°`, T: st.d && st.b ? `${K.f(1 / st.d, 1)} с` : 'биений нет' });
    }
    let stop = () => {};
    const go = (k) => (x) => { stop(); st[k] = x; st.t = 0; draw(); };
    K.slider(controls, { label: 'вторая амплитуда', min: 0, max: 4, step: 0.5, value: st.b, show: (x) => `${K.f(x, 1)} см` }, go('b'));
    K.slider(controls, { label: 'начальный сдвиг фаз', min: 0, max: 360, step: 15, value: st.f, show: (x) => `${x}°` }, go('f'));
    K.slider(controls, { label: 'разность частот', min: 0, max: 0.5, step: 0.125, value: st.d, show: (x) => `${K.f(x, 3)} Гц` }, go('d'));
    K.button(buttons, 'Пуск', () => { stop(); stop = K.animate(TM * 1600, (k) => { st.t = TM * k; draw(); }); });
    K.button(buttons, 'Сначала', () => { stop(); st.t = 0; draw(); });
    draw();
  };
})(window);

// Вращающийся вектор и график его проекции.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS.phasor = function (el) {
    const W = 720, H = 340, CX = 140, CY = 170, X0 = 300, XT = 95;                                  // XT — пикселей на секунду
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Круг и косинус',
      note: 'Вектор слева вращается равномерно. Справа рисуется высота его конца. Поменяй начальную фазу и посмотри, с какого места начнётся график. Потом поменяй амплитуду: ритм останется прежним.',
      w: W, h: H, aria: 'Слева вращающийся вектор, справа график его проекции на вертикальную ось',
    });
    const st = { A: 6, w: 3, ph: 45, t: 0 }, PX = 14;
    const ln = (x1, y1, x2, y2, w = 1.6, d = '') => K.s('line', { x1, y1, x2, y2, stroke: 'var(--fig-ink)', 'stroke-width': w, 'stroke-opacity': .7, 'stroke-dasharray': d }, svg);
    const ring = K.s('circle', { cx: CX, cy: CY, fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 2 }, svg);
    ln(CX, 320, CX, 20); ln(X0, 320, X0, 20); ln(X0, CY, 706, CY);
    const put = (cls, s, x, y) => { const l = K.label(svg, cls, s); l.setAttribute('x', x); l.setAttribute('y', y); return l; };
    put('lbl-d', 'x', CX + 10, 32); put('lbl-d', 'x', X0 + 10, 32); put('lbl-m', 't', 694, CY + 26);
    const ghost = K.s('path', { fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 1.6, 'stroke-dasharray': '4 6' }, svg), cur = K.s('path', { fill: 'none', stroke: 'var(--fig-d)', 'stroke-width': 3.4 }, svg), link = K.s('line', { stroke: 'var(--fig-d)', 'stroke-width': 1.6, 'stroke-dasharray': '5 5' }, svg);
    const arc = K.s('path', { fill: 'none', stroke: 'var(--fig-c)', 'stroke-width': 2.4 }, svg), v = K.arrow(svg, 'vec-n', 4), dt = K.s('circle', { r: 7, fill: 'var(--fig-d)', stroke: 'var(--fig-ink)', 'stroke-width': 1.6 }, svg);
    const show = K.readout(read, { p: 'фаза', x: 'координата x', T: 'период', s: 'время' });
    const TM = (706 - X0 - 10) / XT;
    function draw() {
      const R = st.A * PX, f0 = st.ph * Math.PI / 180, f = f0 + st.w * st.t, tx = CX - R * Math.sin(f), ty = CY - R * Math.cos(f), xg = X0 + st.t * XT;
      const P = (t0, t1) => { let d = ''; const n = 160; for (let i = 0; i <= n; i++) { const t = t0 + (t1 - t0) * i / n; d += `${i ? 'L' : 'M'}${(X0 + t * XT).toFixed(1)} ${(CY - R * Math.cos(f0 + st.w * t)).toFixed(1)}`; } return d; };
      ring.setAttribute('r', R); v.set(CX, CY, tx, ty); ghost.setAttribute('d', P(0, TM)); cur.setAttribute('d', st.t > 0 ? P(0, st.t) : '');
      const m = ((f % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI); let d = ''; for (let i = 0; i <= 40; i++) { const a = m * i / 40; d += `${i ? 'L' : 'M'}${(CX - 28 * Math.sin(a)).toFixed(1)} ${(CY - 28 * Math.cos(a)).toFixed(1)}`; } arc.setAttribute('d', d);
      link.setAttribute('x1', tx); link.setAttribute('y1', ty); link.setAttribute('x2', xg); link.setAttribute('y2', ty); dt.setAttribute('cx', xg); dt.setAttribute('cy', ty);
      show({ p: `${K.f(f, 2)} рад`, x: `${K.f(st.A * Math.cos(f), 1)} см`, T: `${K.f(2 * Math.PI / st.w, 2)} с`, s: `${K.f(st.t, 2)} с` });
    }
    let stop = () => {};
    const on = (key) => (x) => { stop(); st[key] = x; st.t = 0; draw(); };
    K.slider(controls, { label: 'амплитуда A', min: 2, max: 9, step: 1, value: st.A, show: (x) => `${x} см` }, on('A'));
    K.slider(controls, { label: 'циклическая частота ω₀', min: 1, max: 6, step: 0.5, value: st.w, show: (x) => `${K.f(x, 1)} рад/с` }, on('w'));
    K.slider(controls, { label: 'начальная фаза φ₀', min: -180, max: 180, step: 15, value: st.ph, show: (x) => `${K.f(x, 0)}°` }, on('ph'));
    K.button(buttons, 'Вращать', () => { stop(); const t0 = st.t >= TM - .01 ? 0 : st.t; stop = K.animate((TM - t0) * 1600, (k) => { st.t = t0 + (TM - t0) * k; draw(); }); });
    K.button(buttons, 'Сначала', () => { stop(); st.t = 0; draw(); });
    draw();
  };
})(window);

// Фотоэлемент: длина волны, число фотонов, напряжение и металл; рядом вольт-амперная кривая.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['photo-cell'] = function (el) {
    const W = 720, H = 430, CX = 62, AX = 318, T0 = 44, TH = 170, GX = 548, GY = 340, GU = 46, GI = 230, EV = 36; // EV пикселей на 1 эВ
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Собери фотоэлемент',
      note: 'Включи свет и смотри, долетают ли электроны. Найди границу металла по длине волны. Потом поставь отрицательное напряжение и останови даже самые быстрые электроны.',
      w: W, h: H, aria: 'Вакуумная трубка с катодом и анодом, рядом график тока',
    });
    const M = { 'Цезий': 2.1, 'Натрий': 2.3, 'Цинк': 4.2 }, st = { l: 400, n: 60, U: 1, m: 'Натрий' };
    const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; };
    const ln = (c, w, da) => K.s('path', Object.assign({ fill: 'none', stroke: `var(--fig-${c})`, 'stroke-width': w, 'stroke-linecap': 'round' }, da ? { 'stroke-dasharray': da } : {}), svg);
    K.s('rect', { x: 26, y: T0, width: 330, height: TH, rx: 40, fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 2 }, svg);
    ln('c', 7).setAttribute('d', `M${CX} ${T0 + 24}v${TH - 48}`); ln('ink', 7).setAttribute('d', `M${AX} ${T0 + 24}v${TH - 48}`); put('катод', CX, T0 + TH + 22, 'middle', 'lbl-c'); put('анод', AX, T0 + TH + 22);
    const ph = Array.from({ length: 14 }, () => K.s('path', { fill: 'none', 'stroke-width': 2.4 }, svg)), es = Array.from({ length: 30 }, () => K.s('circle', { r: 5, fill: 'var(--fig-b)' }, svg)), msg = put('', 190, 26);
    // полоса энергии фотона
    const bA = K.s('rect', { x: 40, y: 300, height: 26, fill: 'var(--fig-c)', opacity: 0.75 }, svg), bE = K.s('rect', { y: 300, height: 26, fill: 'var(--fig-a)', opacity: 0.85 }, svg), bP = K.s('rect', { x: 40, y: 344, height: 26 }, svg); put('энергия фотона и на что она ушла', 40, 286, 'start'); const tA = put('выход', 0, 319, 'middle', 'lbl-ink'), tE = put('движение', 0, 319, 'start', 'lbl-a'), tP = put('', 0, 363, 'start', 'lbl-m');
    // график
    ln('ink', 2).setAttribute('d', `M${GX - 3.3 * GU} ${GY}H${GX + 3.3 * GU}M${GX} ${GY + 8}V50`); [-3, -2, -1, 1, 2, 3].forEach((u) => { ln('ink', 2).setAttribute('d', `M${GX + u * GU} ${GY}v6`); put(K.f(u, 0), GX + u * GU, GY + 26); }); put('напряжение, В', GX + 3.3 * GU, GY + 52, 'end'); put('ток', GX + 10, 58, 'start');
    const old = ln('ink', 2, '7 7'), cur = ln('a', 3.6), dot = K.s('circle', { r: 7, fill: 'var(--fig-d)' }, svg); old.setAttribute('opacity', 0.6);
    const E = () => 1240 / st.l, Ek = () => E() - M[st.m], I = (u) => { const k = Ek(); return k <= 0 || u <= -k ? 0 : st.n / 100 * (1 - Math.exp(-(((u + k) / 0.9) ** 1.6))); };
    const curve = () => { let d = ''; for (let i = 0; i <= 120; i++) { const u = -3.2 + i * 6.4 / 120; d += `${i ? 'L' : 'M'}${(GX + u * GU).toFixed(1)} ${(GY - GI * I(u)).toFixed(1)}`; } return d; };
    const show = K.readout(read, { e: 'фотон', k: 'самый быстрый электрон', u: 'задерживающее', i: 'ток' }), hide = () => { ph.forEach((o) => o.setAttribute('visibility', 'hidden')); es.forEach((o) => o.setAttribute('visibility', 'hidden')); };
    function draw() {
      const k = Ek(), A = M[st.m], e = E(), col = st.l < 400 ? 'var(--fig-b)' : K.css(K.rgb(st.l)); cur.setAttribute('d', curve()); dot.setAttribute('cx', GX + st.U * GU); dot.setAttribute('cy', GY - GI * I(st.U));
      bA.setAttribute('width', EV * Math.min(A, e)); bE.setAttribute('x', 40 + EV * A); bE.setAttribute('width', EV * Math.max(0, k)); bP.setAttribute('width', EV * e); bP.setAttribute('fill', col); tA.setAttribute('x', 40 + EV * Math.min(A, e) / 2); tE.setAttribute('x', 48 + EV * e); tE.textContent = k > 0 ? 'движение' : 'на выход не хватает'; tP.setAttribute('x', 48 + EV * e); tP.textContent = st.l < 400 ? 'ультрафиолет' : 'видимый свет'; ph.forEach((o) => o.setAttribute('stroke', col));
      msg.textContent = k <= 0 ? 'фотоэффекта нет' : st.U <= -k ? 'все возвращаются на катод' : st.U < 0 ? 'медленные возвращаются' : 'летят к аноду';
      show({ e: `${K.f(e, 2)} эВ`, k: k > 0 ? `${K.f(k, 2)} эВ` : 'нет', u: k > 0 ? `${K.f(k, 2)} В` : 'нет', i: `${K.f(100 * I(st.U), 0)} мкА` });
    }
    let stop = null; const halt = () => { if (stop) stop(); stop = null; hide(); };
    const rnd = (i) => { const v = Math.sin(i * 91.7 + 3.1) * 43758.5453; return v - Math.floor(v); };
    function light() {
      halt(); const nP = Math.max(2, Math.round(14 * st.n / 100)), nE = Math.round(30 * st.n / 100), wl = 8 + (st.l - 200) / 30;
      stop = K.animate(7000, (q) => {
        const t = q * 7, k = Ek(), on = t < 6; ph.forEach((o, i) => { const show2 = i < nP && on; o.setAttribute('visibility', show2 ? 'visible' : 'hidden'); if (!show2) return; const y1 = T0 + 34 + (TH - 68) * rnd(i), p = (t * 0.9 + rnd(i + 40)) % 1, x = CX + 6 + (1 - p) * 210, y = y1 - (1 - p) * 60; let d = ''; for (let j = 0; j <= 24; j++) { const s = j * 1.7, a = 5 * Math.sin(Math.PI * j / 24) * Math.sin(2 * Math.PI * s / wl); d += `${j ? 'L' : 'M'}${(x + s * 0.96 + a * 0.27).toFixed(1)} ${(y - s * 0.27 + a * 0.96).toFixed(1)}`; } o.setAttribute('d', d); });
        es.forEach((o, i) => { const t0 = 0.5 + 5 * i / Math.max(1, nE), dt = (t - t0) / 1.1; if (k <= 0 || i >= nE || dt < 0) { o.setAttribute('visibility', 'hidden'); return; } const x = Math.sqrt(2 * k * (0.08 + 0.92 * rnd(i + 9))) * dt + st.U * dt * dt / 2; o.setAttribute('visibility', x >= 0 && x <= 1 ? 'visible' : 'hidden'); o.setAttribute('cx', CX + 8 + (AX - CX - 16) * x); o.setAttribute('cy', T0 + 34 + (TH - 68) * rnd(i + 70)); });
      }, hide);
    }
    const keep = () => old.setAttribute('d', curve()), ch = (f) => (x) => { f(x); draw(); };
    K.slider(controls, { label: 'длина волны', min: 200, max: 700, step: 10, value: st.l, show: (x) => `${K.f(x, 0)} нм` }, ch((x) => { st.l = x; })); K.slider(controls, { label: 'фотонов', min: 10, max: 100, step: 10, value: st.n, show: (x) => `${K.f(x, 0)} %` }, ch((x) => { st.n = x; })); K.slider(controls, { label: 'напряжение', min: -3, max: 3, step: 0.1, value: st.U, show: (x) => `${K.f(x, 1)} В` }, ch((x) => { st.U = x; }));
    K.button(buttons, 'Включить свет', light); const bm = K.button(buttons, 'Металл: натрий', () => { const n = Object.keys(M); st.m = n[(n.indexOf(st.m) + 1) % 3]; bm.textContent = `Металл: ${st.m.toLowerCase()}`; halt(); draw(); }); K.button(buttons, 'Запомнить кривую', keep);
    hide(); keep(); draw();
  };
})(window);

// Труба с сужением: частицы разгоняются, столбики манометров показывают давление.
(function (g) {
  'use strict';
  const K = g.DemoKit, G = 9.81;
  g.DEMOS.pipe = function (el) {
    const W = 720, H = 400, Y = 312, H1 = 44, X0 = 20, X1 = 700, HM = 350, P0 = 0.62;   // HM — пикселей на метр столба, P0 — столб на входе, м
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Где быстрее, там давление меньше',
      note: 'Столбики над трубой показывают давление воды. Меняй ширину середины и смотри на средний столбик. Потом включи вязкость, она здесь почти как у глицерина: у воды такого уклона в короткой трубе не увидеть. Столбики пойдут вниз даже там, где труба ровная.',
      w: W, h: H, aria: 'Труба с сужением посередине, над ней пять манометрических трубок с разным уровнем воды',
    });
    const st = { v: 0.6, k: 0.6, visc: false, t: 0 };
    const bump = (x) => { const s = (q) => { const c = Math.min(1, Math.max(0, q)); return c * c * (3 - 2 * c); }; return s((x - 230) / 90) - s((x - 400) / 90); };
    const h = (x) => H1 * (1 - (1 - st.k) * bump(x)), vel = (x) => st.v * (H1 / h(x)) ** 2;
    const body = K.s('path', { fill: 'var(--fig-b)', 'fill-opacity': .14, stroke: 'none' }, svg), top = K.s('path', { fill: 'none', stroke: 'var(--fig-ink)', 'stroke-width': 3 }, svg), bot = K.s('path', { fill: 'none', stroke: 'var(--fig-ink)', 'stroke-width': 3 }, svg);
    const TX = [90, 180, 360, 530, 630], tubes = TX.map(() => ({ wat: K.s('rect', { width: 18, fill: 'var(--fig-b)', 'fill-opacity': .55 }, svg), wall: K.s('path', { fill: 'none', stroke: 'var(--fig-ink)', 'stroke-width': 1.8 }, svg) }));
    const lev = K.s('path', { fill: 'none', stroke: 'var(--fig-b)', 'stroke-width': 1.6, 'stroke-dasharray': '5 5' }, svg);
    const N = 42, dots = Array.from({ length: N }, () => K.s('circle', { r: 4.2, fill: 'var(--fig-a)' }, svg));
    const aV = [120, 360, 590].map(() => K.arrow(svg, 'vec-u', 3.4));
    const show = K.readout(read, { v1: 'скорость на входе', v2: 'в узком месте', dp: 'давление там меньше на', q: 'расход' });
    // объём трубы от входа до x: частицы расставлены через равные объёмы, поэтому в узком месте они бегут быстрее
    let vol = [], tot = 0, loss = [];
    function table() {
      vol = [0]; loss = [0];
      for (let x = X0; x < X1; x++) { const a = h(x + .5) / H1; vol.push(vol[vol.length - 1] + a * a); loss.push(loss[loss.length - 1] + (st.visc ? 0.00034 * st.v / a ** 4 : 0)); }
      tot = vol[vol.length - 1];
    }
    const find = (v) => { let a = 0, b = vol.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (vol[m] <= v) a = m; else b = m; } return X0 + a + (v - vol[a]) / (vol[b] - vol[a]); };
    const head = (x) => P0 - (vel(x) ** 2 - st.v ** 2) / (2 * G) - loss[Math.round(x - X0)];
    function draw() {
      table();
      let a = '', b = ''; for (let x = X0; x <= X1; x += 5) { a += `${x > X0 ? 'L' : 'M'}${x} ${(Y - h(x)).toFixed(1)}`; b = `L${x} ${(Y + h(x)).toFixed(1)}` + b; }
      top.setAttribute('d', a); body.setAttribute('d', a + b + 'Z'); bot.setAttribute('d', 'M' + b.slice(1));
      let d = ''; TX.forEach((x, i) => { const yt = Y - h(x), yl = Y - Math.max(0, head(x)) * HM; tubes[i].wall.setAttribute('d', `M${x - 9} ${yt}V60M${x + 9} ${yt}V60`); tubes[i].wat.setAttribute('x', x - 9); tubes[i].wat.setAttribute('y', Math.min(yl, yt)); tubes[i].wat.setAttribute('height', Math.max(0, yt - yl)); });
      for (let x = TX[0]; x <= TX[4]; x += 6) d += `${d ? 'L' : 'M'}${x} ${(Y - Math.max(0, head(x)) * HM).toFixed(1)}`; lev.setAttribute('d', d);
      dots.forEach((c, i) => { const f = ((i * 0.618034) % 1) * 1.7 - .85, x = find(((i + .5) / N * tot + st.t * st.v * 160) % tot); c.setAttribute('cx', x.toFixed(1)); c.setAttribute('cy', (Y + f * h(x)).toFixed(1)); });
      [120, 360, 590].forEach((x, i) => aV[i].set(x - 28, Y, x - 28 + 40 * vel(x), Y));
      const v2 = vel(360), dp = (head(TX[1]) - head(360)) * 1000 * G;
      show({ v1: `${K.f(st.v, 2)} м/с`, v2: `${K.f(v2, 2)} м/с`, dp: `${K.f(dp / 1000, 2)} кПа`, q: `${K.f(Math.PI * 0.05 ** 2 * st.v * 1000, 1)} л/с` });
    }
    let stop = () => {};
    const on = (key) => (x) => { stop(); st[key] = x; draw(); };
    K.slider(controls, { label: 'скорость на входе', min: 0.2, max: 0.8, step: 0.05, value: st.v, show: (x) => `${K.f(x, 2)} м/с` }, on('v'));
    K.slider(controls, { label: 'диаметр сужения', min: 0.6, max: 1, step: 0.05, value: st.k, show: (x) => `${K.f(x * 10, 1)} см из 10` }, on('k'));
    K.button(buttons, 'Пустить воду', () => { stop(); const t0 = st.t; stop = K.animate(12000, (k) => { st.t = t0 + k * 12; draw(); }); });
    K.button(buttons, 'Вязкость: вкл / выкл', () => { stop(); st.visc = !st.visc; draw(); });
    draw();
  };
})(window);

// Кривая излучения чёрного тела: температура, запомненная кривая для сравнения и классический расчёт.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['planck-curve'] = function (el) {
    const W = 720, H = 420, X0 = 60, Y0 = 350, KX = 212, TOP = 290; // KX пикселей на микрометр
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Нагрей чёрное тело',
      note: 'Пунктир — кривая при 4000 К для сравнения. Меняй температуру и следи за вершиной и за цветом круга. Потом покажи классический расчёт и посмотри, где он ещё годится.',
      w: W, h: H, aria: 'Кривая излучения чёрного тела по длинам волн',
    });
    const st = { T: 5000, G: 4000, cl: false };
    const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; };
    for (let i = 0; i < 30; i++) K.s('rect', { x: X0 + (0.4 + i * 0.01) * KX, y: Y0 - TOP, width: 2.4, height: TOP, fill: K.css(K.rgb(405 + i * 10)), opacity: 0.3 }, svg);
    const ln = (c, w, da) => K.s('path', Object.assign({ fill: 'none', stroke: `var(--fig-${c})`, 'stroke-width': w, 'stroke-linejoin': 'round' }, da ? { 'stroke-dasharray': da } : {}), svg);
    ln('ink', 2).setAttribute('d', `M${X0} ${Y0 - TOP - 14}V${Y0}H700`); [0.5, 1, 1.5, 2, 2.5, 3].forEach((l) => { ln('ink', 2).setAttribute('d', `M${X0 + l * KX} ${Y0}v7`); put(K.f(l, l % 1 ? 1 : 0), X0 + l * KX, Y0 + 28); }); put('длина волны, мкм', 700, Y0 + 58, 'end');
    const gh = ln('ink', 2.4, '8 7'), cl = ln('c', 3), gr = ln('a', 4), dot = K.s('circle', { r: 6, fill: 'var(--fig-ink)' }, svg), body = K.s('circle', { cx: 632, cy: 92, r: 42 }, svg); put('цвет тела', 632, 160);
    const tCl = put('классика', 0, 40, 'start', 'lbl-c');
    // цвет: складываем излучение по видимому спектру и делим на самую яркую составляющую
    const r = (l, T) => 1 / (l ** 5 * (Math.exp(Math.min(700, 14388 / (l * T))) - 1)), color = (T) => { const q = [0, 0, 0], w = [0, 0, 0]; for (let l = 400; l <= 700; l += 10) { const c = K.rgb(l), v = r(l / 1000, T) / r(l / 1000, 5800); for (let k = 0; k < 3; k++) { q[k] += c[k] * v; w[k] += c[k]; } } const c = q.map((v, k) => v / w[k]), m = Math.max(...c); return K.css(c.map((v) => v / m)); };
    const line = (f) => { let d = '', up = false; for (let i = 0; i <= 330; i++) { const l = 0.06 + i * 0.0089, y = f(l); if (y > TOP + 12) { up = false; continue; } d += `${up ? 'L' : 'M'}${(X0 + l * KX).toFixed(1)} ${(Y0 - y).toFixed(1)}`; up = true; } return d; };
    const show = K.readout(read, { l: 'вершина на', R: 'светимость', v: 'видимый свет', k: 'против 4000 К' });
    function draw() {
      const top = Math.max(r(2898 / st.T, st.T), r(2898 / st.G, st.G)), k = TOP / top, lm = 2898 / st.T; gr.setAttribute('d', line((l) => k * r(l, st.T))); gh.setAttribute('d', line((l) => k * r(l, st.G))); dot.setAttribute('cx', X0 + lm * KX); dot.setAttribute('cy', Y0 - k * r(lm, st.T));
      const J = (l) => k * st.T / 14388 / l ** 4; cl.setAttribute('d', st.cl ? line(J) : ''); tCl.setAttribute('opacity', st.cl ? 1 : 0); tCl.setAttribute('x', X0 + 12 + KX * (k * st.T / 14388 / TOP) ** 0.25); body.setAttribute('fill', color(st.T));
      let v = 0; for (let l = 0.4025; l < 0.7; l += 0.005) v += r(l, st.T) * 0.005; const all = Math.PI ** 4 / 15 * (st.T / 14388) ** 4;
      const R = 5.67e-8 * st.T ** 4 / 1e6; show({ l: lm < 1 ? `${K.f(lm * 1000, 0)} нм` : `${K.f(lm, 2)} мкм`, R: `${K.f(R, R < 10 ? 2 : 0)} МВт/м²`, v: `${K.f(100 * v / all, 100 * v / all < 1 ? 2 : 0)} % всей энергии`, k: `× ${K.f((st.T / st.G) ** 4, st.T < 6500 ? 2 : 1)}` });
    }
    const s = K.slider(controls, { label: 'температура', min: 1500, max: 10000, step: 100, value: st.T, show: (x) => `${K.f(x, 0)} К` }, (x) => { st.T = x; draw(); });
    let stop = null; K.button(buttons, 'Нагревать', () => { if (stop) stop(); stop = K.animate(6000, (k) => { st.T = Math.round((2500 + 6500 * k) / 100) * 100; s.set(st.T); draw(); }); });
    const b = K.button(buttons, 'Показать классику', () => { st.cl = !st.cl; b.textContent = st.cl ? 'Убрать классику' : 'Показать классику'; draw(); });
    draw();
  };
})(window);

// Ступеньки энергии колебания: заселённость уровней и средняя энергия по Планку против классической.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['planck-ladder'] = function (el) {
    const W = 720, H = 420, Y0 = 350, U = 60, XL = 90, GX = 420, GK = 44, GH = 200; // U пикселей на одну kT слева
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Ступеньки Планка',
      note: 'Слева разрешённые энергии одного колебания. Длина жёлтой полосы показывает, как часто оно стоит на этой ступеньке. Подними частоту и найди место, где средняя энергия стала вдвое меньше классической.',
      w: W, h: H, aria: 'Лестница энергий и средняя энергия колебания',
    });
    const st = { v: 60, T: 3000 };
    const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; };
    const ln = (c, w, da) => K.s('path', Object.assign({ fill: 'none', stroke: `var(--fig-${c})`, 'stroke-width': w }, da ? { 'stroke-dasharray': da } : {}), svg);
    const bars = Array.from({ length: 64 }, () => K.s('rect', { x: XL, height: 7, fill: 'var(--fig-d)' }, svg)), rg = ln('a', 2.4), kt = ln('b', 2.4, '8 7'), av = ln('c', 3.4); ln('ink', 2).setAttribute('d', `M${XL} ${Y0}V36`); kt.setAttribute('d', `M${XL - 20} ${Y0 - U}H340`); put('kT', XL - 28, Y0 - U + 6, 'end', 'lbl-b'); const tA = put('среднее', 340, 0, 'end', 'lbl-c'); put('энергия', XL - 6, 24, 'start');
    ln('ink', 2).setAttribute('d', `M${GX} ${Y0 - GH - 50}V${Y0}H700`); const cl = ln('b', 2.4, '8 7'); cl.setAttribute('d', `M${GX} ${Y0 - GH}H700`); put('классика: kT', 700, Y0 - GH - 14, 'end', 'lbl-b'); put('среднее', GX + 10, Y0 - GH - 40, 'start'); [0, 2, 4, 6].forEach((x) => { ln('ink', 2).setAttribute('d', `M${GX + x * GK} ${Y0}v7`); put(String(x), GX + x * GK, Y0 + 28); }); put('квант в единицах kT', 700, Y0 + 58, 'end');
    const m = (x) => (x < 1e-6 ? 1 : x / (Math.exp(x) - 1)); let d = ''; for (let i = 0; i <= 124; i++) d += `${i ? 'L' : 'M'}${GX + i * 0.05 * GK} ${(Y0 - GH * m(i * 0.05)).toFixed(1)}`; ln('a', 3.4).setAttribute('d', d); const dot = K.s('circle', { r: 8, fill: 'var(--fig-c)' }, svg);
    const show = K.readout(read, { e: 'квант hν', k: 'тепловая kT', m: 'средняя энергия', z: 'стоят на нуле' });
    function draw() {
      const x = 47.992 * st.v / st.T, h = x * U, z = 1 - Math.exp(-x), n = Math.floor(300 / h); let q = '', step = h < 5 ? Math.ceil(5 / h) : 1;
      bars.forEach((b, i) => { const k = i * step, on = k <= n; b.setAttribute('visibility', on ? 'visible' : 'hidden'); if (!on) return; const t = Math.min(7, h * step - 1.5); b.setAttribute('y', (Y0 - k * h - t / 2).toFixed(1)); b.setAttribute('height', Math.max(2, t).toFixed(1)); b.setAttribute('width', Math.max(0.5, 230 * Math.exp(-k * x)).toFixed(1)); q += `M${XL - 14} ${(Y0 - k * h).toFixed(1)}H${XL}`; });
      rg.setAttribute('d', q); const y = Y0 - U * m(x); av.setAttribute('d', `M${XL} ${y.toFixed(1)}H262`); tA.setAttribute('y', (Y0 - U * m(x) + (m(x) > 0.55 ? 24 : -10)).toFixed(1)); dot.setAttribute('cx', GX + Math.min(x, 6.3) * GK); dot.setAttribute('cy', Y0 - GH * m(x));
      const f = (v) => K.f(v, v < 0.1 ? 3 : 2); show({ e: `${f(st.v * 4.1357e-3)} эВ`, k: `${f(st.T * 8.617e-5)} эВ`, m: `${K.f(m(x), m(x) < 0.1 ? 3 : 2)} kT`, z: `${K.f(100 * z, 0)} %` });
    }
    const sv = K.slider(controls, { label: 'частота', min: 5, max: 600, step: 5, value: st.v, show: (x) => `${K.f(x, 0)} ТГц` }, (x) => { st.v = x; draw(); });
    const sT = K.slider(controls, { label: 'температура', min: 300, max: 6000, step: 100, value: st.T, show: (x) => `${K.f(x, 0)} К` }, (x) => { st.T = x; draw(); });
    let stop = null; const run = (k0, k1, set) => { if (stop) stop(); stop = K.animate(5000, (k) => { set(k0 + (k1 - k0) * k); draw(); }); };
    K.button(buttons, 'Поднимать частоту', () => run(5, 400, (v) => { st.v = Math.round(v / 5) * 5; sv.set(st.v); })); K.button(buttons, 'Нагревать', () => run(300, 6000, (v) => { st.T = Math.round(v / 100) * 100; sT.set(st.T); }));
    draw();
  };
})(window);

// Фронт с полем E бежит со скоростью υ. Фарадей требует B = E/υ, Максвелл B = εε₀μ₀υE. Совпадают только при υ = c/√ε.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['plane-front'] = function (el) {
    const W = 720, H = 430, X0 = 30, XW = 660, Y0 = 40, YH = 170, C = 2.998e8, E = 300; // В/м
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'С какой скоростью полю бежать',
      note: 'По пустоте бежит фронт с полем 300 В/м. Каждый закон требует своего B. Предскажи: на какой скорости требования совпадут? Что случится с этой скоростью, если вместо вакуума взять среду с ε = 4? Фронт на экране, конечно, замедлен.',
      w: W, h: H, aria: 'Бегущий фронт и два столбика требуемого магнитного поля',
    });
    const st = { b: 0.6, e: 1, k: 0.45 };
    const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; };
    K.s('rect', { x: X0, y: Y0, width: XW, height: YH, rx: 4, fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 2 }, svg); const zone = K.s('rect', { x: X0, y: Y0, height: YH, fill: 'var(--fig-a)', 'fill-opacity': 0.09 }, svg), fr = K.s('path', { fill: 'none', stroke: 'var(--fig-ink)', 'stroke-width': 4 }, svg);
    const eA = Array.from({ length: 12 }, (_, i) => { const a = K.arrow(svg, '', 3); a.el.querySelector('line').style.stroke = 'var(--fig-a)'; a.el.querySelector('polygon').style.fill = 'var(--fig-a)'; return [a, X0 + 24 + i * 56]; }), bD = Array.from({ length: 24 }, (_, i) => { const x = X0 + 52 + Math.floor(i / 2) * 56, y = Y0 + (i % 2 ? 122 : 48), G = K.s('g', {}, svg); K.s('circle', { cx: x, cy: y, r: 9, fill: 'none', stroke: 'var(--fig-c)', 'stroke-width': 2.4 }, G); K.s('circle', { cx: x, cy: y, r: 3, fill: 'var(--fig-c)' }, G); return [G, x]; }), vA = K.arrow(svg, '', 4), vT = put('', 0, Y0 + 26); vA.el.querySelector('line').style.stroke = vA.el.querySelector('polygon').style.fill = 'var(--fig-ink)'; put('E вверх', X0 + 6, Y0 + YH + 24, 'start', 'lbl-a'); put('B на нас', X0 + 110, Y0 + YH + 24, 'start', 'lbl-c');
    const bars = [['по Фарадею', 'b'], ['по Максвеллу', 'd']].map(([t, c], i) => { const y = 290 + i * 46; put(t, 186, y + 6, 'end'); K.s('path', { d: `M198 ${y - 16}V${y + 16}`, stroke: 'var(--fig-soft)', 'stroke-width': 2 }, svg); const r = K.s('rect', { x: 198, y: y - 13, height: 26, rx: 3, fill: `var(--fig-${c})` }, svg); return [r, put('', 0, y + 6, 'start')]; }), res = put('', 360, 402), show = K.readout(read, { v: 'скорость', a: 'B по Фарадею', m: 'B по Максвеллу', r: 'итог' });
    function draw(k) {
      st.k = k; const v = st.b * C, b1 = E / v * 1e6, b2 = st.e * v * E / (C * C) * 1e6, q = b2 / b1, ok = Math.abs(st.b - 1 / Math.sqrt(st.e)) < 0.0051, x = X0 + Math.min(XW, XW * k * st.b * 1.3); zone.setAttribute('width', (x - X0).toFixed(1)); fr.setAttribute('d', `M${x.toFixed(1)} ${Y0}V${Y0 + YH}`); eA.forEach(([a, ax]) => (ax < x - 4 ? a.set(ax, Y0 + YH - 16, ax, Y0 + 16) : a.hide())); bD.forEach(([G, ax]) => G.setAttribute('visibility', ax < x - 8 ? 'visible' : 'hidden'));
      if (x < X0 + XW - 70) { vA.set(x + 6, Y0 + 46, x + 16 + 40 * st.b, Y0 + 46); vT.setAttribute('x', x + 22); vT.textContent = 'υ'; } else { vA.hide(); vT.textContent = ''; }
      [b1, b2].forEach((b, i) => { const w = b * Math.min(86, 350 / Math.max(b1, b2)); bars[i][0].setAttribute('width', w.toFixed(1)); bars[i][1].setAttribute('x', 208 + w); bars[i][1].textContent = `${K.f(b, 2)} мкТл`; }); res.textContent = ok ? 'законы согласны: такая волна возможна' : q < 1 ? 'слишком медленно, законы спорят' : 'слишком быстро, законы спорят';
      show({ v: `${K.f(st.b, 2)} c`, a: `${K.f(b1, 2)} мкТл`, m: `${K.f(b2, 2)} мкТл`, r: ok ? 'волна бежит' : 'так не бывает' });
    }
    let stop = () => {}; const s = K.slider(controls, { label: 'скорость фронта', min: 0.2, max: 1.5, step: 0.01, value: st.b, show: (x) => `${K.f(x, 2)} c` }, (x) => { st.b = x; draw(st.k); }); K.slider(controls, { label: 'проницаемость ε', min: 1, max: 9, step: 0.25, value: st.e, show: (x) => K.f(x, 2) }, (x) => { st.e = x; draw(st.k); });
    K.button(buttons, 'Пустить фронт', () => { stop(); stop = K.animate(5000, draw); }); K.button(buttons, 'Подобрать скорость', () => { st.b = 1 / Math.sqrt(st.e); s.set(st.b); draw(st.k); }); draw(st.k);
  };
})(window);

// p–n-переход: барьер, электроны с разной тепловой энергией и вольт-амперная характеристика.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['pn-diode'] = function (el) {
    const W = 720, H = 430, XB = 400, XA = 250, Y0 = 220, SC = 118, F0 = 0.7, VT = 0.025852, KT = 0.13;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Барьер внутри диода',
      note: 'Справа n-область, полная электронов. Каждый катится к барьеру со своим запасом тепловой энергии. Меняй напряжение и смотри, сколько из них перевалит. Тепловая энергия в анимации увеличена в пять раз, иначе без напряжения первого пришлось бы ждать больше тысячи лет. Числа внизу настоящие.',
      w: W, h: H, aria: 'Энергетический барьер диода, электроны и график тока от напряжения',
    });
    const st = { U: 0 };
    const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; };
    const ln = (c, w, da) => K.s('path', Object.assign({ fill: 'none', stroke: `var(--fig-${c})`, 'stroke-width': w, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, da ? { 'stroke-dasharray': da } : {}), svg);
    K.s('rect', { x: 40, y: 22, width: XA - 40, height: 224, fill: 'var(--fig-c)', 'fill-opacity': 0.07 }, svg); K.s('rect', { x: XB, y: 22, width: 680 - XB, height: 224, fill: 'var(--fig-b)', 'fill-opacity': 0.07 }, svg); put('p', 56, 44, 'start', 'lbl-c'); put('n', 664, 44, 'end', 'lbl-b');
    const cu = ln('a', 3.2), gp = ln('d', 1.8, '5 5'), tb = put('', 0, 0, 'start', 'lbl-d'), el1 = ln('b', 11), sL = put('', 20, 140, 'middle', 'lbl-ink'), sR = put('', 700, 140, 'middle', 'lbl-ink');
    const GX = 360, GY = 380, SX = 260; ln('ink', 2).setAttribute('d', `M60 ${GY}H680M${GX} 408V266`); put('ток', GX + 10, 280, 'start', 'lbl-a'); put('напряжение', 680, GY + 24, 'end'); put('0', GX - 8, GY + 22, 'end'); put('0,5 В', GX + 0.5 * SX, GY + 22); put('−1 В', GX - SX, GY + 22); [-1, 0.5].forEach((u) => ln('soft', 1.6).setAttribute('d', `M${GX + u * SX} ${GY - 5}v10`)); const iv = ln('a', 3), dt = K.s('circle', { r: 6.5, fill: 'var(--fig-d)' }, svg), I = (u) => Math.exp(u / VT) - 1, gy = (u) => GY - Math.max(-4, Math.min(100, I(u) / 1.5e8 * 4));
    { let d = ''; for (let u = -1.1; u <= 0.6; u += 0.002) { const y = gy(u); d += `${d ? 'L' : 'M'}${(GX + u * SX).toFixed(1)} ${(u < 0 ? GY + 3 : y).toFixed(1)}`; if (y <= GY - 100) break; } iv.setAttribute('d', d); }
    const B = () => F0 - st.U, prof = (x) => { const k = Math.max(0, Math.min(1, (XB - x) / (XB - XA))); return B() * k * k * (3 - 2 * k); }, Y = (x) => Y0 - prof(x) * SC;
    const show = K.readout(read, { b: 'барьер', i: 'ток', r: 'по сравнению с Iₛ', c: 'прошло на рисунке' });
    let P = [], n = 0, ok = 0, seed = 7, stop = null; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const amp = (v) => { const a = Math.abs(v), s = v < 0 ? '−' : ''; return a >= 1e-3 ? `${s}${K.f(a * 1e3, 1)} мА` : a >= 1e-6 ? `${s}${K.f(a * 1e6, 1)} мкА` : `${s}${K.f(a * 1e9, 1)} нА`; };
    function draw() {
      let d = ''; for (let x = 40; x <= 680; x += 5) d += `${d ? 'L' : 'M'}${x} ${Y(x).toFixed(1)}`; cu.setAttribute('d', d); const yt = Y(40); gp.setAttribute('d', `M${XB + 60} ${Y0 - 3}V${yt + 2}M${XA} ${yt}H${XB + 70}`); tb.setAttribute('x', XB + 6); tb.setAttribute('y', yt - 9); tb.textContent = `${K.f(B(), 2)} эВ`; el1.setAttribute('d', P.map((p) => `M${p.x.toFixed(1)} ${(Y(p.x) - 9).toFixed(1)}h.1`).join('') || 'M-20 -20'); sL.textContent = st.U > 0 ? '+' : st.U < 0 ? '−' : ''; sR.textContent = st.U > 0 ? '−' : st.U < 0 ? '+' : ''; dt.setAttribute('cx', GX + st.U * SX); dt.setAttribute('cy', st.U < 0 ? GY + 3 : gy(st.U));
      const v = I(st.U); show({ b: `${K.f(B(), 2)} эВ`, i: amp(v * 1e-9), r: st.U > 0.03 ? `больше в ${v < 1e4 ? K.f(v, 0) : `${K.f(v / 10 ** Math.floor(Math.log10(v)), 1)}·10${String(Math.floor(Math.log10(v))).replace(/\d/g, (c) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[+c])}`} раз` : st.U ? `${K.f(v, 2).replace('-', '−')} Iₛ` : 'токи навстречу гасятся', c: n ? `${ok} из ${n}` : 'запусти' });
    }
    function step(dt_) {
      if (rnd() < dt_ * 14) P.push({ x: 690, d: -1, e: -KT * Math.log(rnd()), m: 0 }); if (rnd() < dt_ * 14 * Math.exp(-F0 / KT)) P.push({ x: 30, d: 1, e: 9, m: 1 });
      P.forEach((p) => { const k = p.m ? 1 : Math.sqrt(Math.max(0.04, 1 - prof(p.x) / Math.max(p.e, 1e-3))); p.x += p.d * 190 * dt_ * (p.x < XB && p.x > XA ? k : 1); if (!p.m && p.d < 0 && p.x < XB && prof(p.x) >= p.e) { p.d = 1; n++; } if (!p.m && p.d < 0 && p.x < XA && !p.o) { p.o = 1; ok++; n++; } }); P = P.filter((p) => p.x > 26 && p.x < 694);
    }
    const run = () => { if (stop) stop(); n = ok = 0; let last = 0; stop = K.animate(30000, (k) => { while (last < k * 1800) { step(1 / 60); last++; } draw(); }, () => { stop = null; }); };
    K.slider(controls, { label: 'напряжение, плюс на p', min: -1, max: 0.5, step: 0.01, value: 0, show: (x) => `${K.f(x, 2).replace('-', '−')} В` }, (x) => { st.U = x; n = ok = 0; draw(); });
    K.button(buttons, 'Запустить электроны', run); K.button(buttons, 'Остановить', () => { if (stop) stop(); stop = null; }); draw();
  };
})(window);

// Два поляроида и третий между ними: направления колебаний и интенсивность после каждого.
(function (g) {
  'use strict';
  const K = g.DemoKit, D = Math.PI / 180;
  g.DEMOS.polaroids = function (el) {
    const W = 720, H = 400, Y = 130, Q = 66;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Поймай свет третьим поляроидом',
      note: 'Сначала поверни последний поляроид на 90°, чтобы за ним стало темно. Потом добавь средний и покрути его. Найди угол, при котором света больше всего.',
      w: W, h: H, aria: 'Поляроиды на пути луча и столбики интенсивности после каждого',
    });
    const st = { a: 45, b: 90, mid: false };
    const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; };
    const ln = (c, w, da) => K.s('path', Object.assign({ fill: 'none', stroke: `var(--fig-${c})`, 'stroke-width': w, 'stroke-linecap': 'round' }, da ? { 'stroke-dasharray': da } : {}), svg);
    const seg = [[20, 160], [160, 350], [350, 540], [540, 700]].map(([a, b]) => { const o = ln('d', 10); o.setAttribute('d', `M${a} ${Y}H${b}`); return o; });
    const disc = [[160, 'b'], [350, 'c'], [540, 'b']].map(([x, c]) => { const G = K.s('g', {}, svg), t = K.s('circle', { cx: x, cy: Y, r: Q, fill: 'var(--fig-ink)', 'fill-opacity': 0.12, stroke: `var(--fig-${c})`, 'stroke-width': 3 }, G), ax = K.s('path', { fill: 'none', stroke: `var(--fig-${c})`, 'stroke-width': 3, 'stroke-dasharray': '9 7' }, G); return { x, G, t, ax }; });
    const osc = [255, 445, 636].map(() => ln('a', 5)), rnd = [0, 30, 60, 90, 120, 150].map(() => ln('a', 2.4)); const E = (x, a, L) => { const c = L * Math.cos(a * D), s = L * Math.sin(a * D); return `M${x - c} ${Y + s}L${x + c} ${Y - s}`; }; rnd.forEach((o, i) => o.setAttribute('d', E(62, i * 30, 40)));
    const BX = [62, 255, 445, 636], bar = BX.map((x) => K.s('rect', { x: x - 34, width: 68, fill: 'var(--fig-d)' }, svg)), val = BX.map((x) => put('', x, 0)); ln('ink', 2).setAttribute('d', 'M20 366H700');
    const show = K.readout(read, { i: 'прошло через всё', m: 'средний поляроид', n: 'темнее исходного' });
    function draw() {
      const c = (x) => Math.cos(x * D) ** 2, i1 = 0.5, i2 = st.mid ? i1 * c(st.a) : i1, i3 = st.mid ? i2 * c(st.b - st.a) : i1 * c(st.b), I = [1, i1, i2, i3], A = [90, 90, st.mid ? 90 - st.a : 90, 90 - st.b];
      [90, 90 - st.a, 90 - st.b].forEach((a, k) => { const x = disc[k].x, cx = (Q - 8) * Math.cos(a * D), s = (Q - 8) * Math.sin(a * D); disc[k].ax.setAttribute('d', `M${x - cx} ${Y + s}L${x + cx} ${Y - s}`); }); disc[1].G.setAttribute('opacity', st.mid ? 1 : 0);
      seg.forEach((o, k) => o.setAttribute('opacity', Math.max(0.03, I[k]))); osc.forEach((o, k) => { const L = 50 * Math.sqrt(I[k + 1] * 2); o.setAttribute('d', E([255, 445, 636][k], A[k + 1], Math.max(0.5, L))); o.setAttribute('opacity', I[k + 1] < 0.0008 ? 0 : 1); });
      bar.forEach((o, k) => { const h = 120 * I[k]; o.setAttribute('y', 365 - h); o.setAttribute('height', h); val[k].setAttribute('y', 356 - h); val[k].textContent = `${K.f(100 * I[k], Math.abs(100 * I[k] - Math.round(100 * I[k])) > 0.04 ? 1 : 0)} %`; });
      show({ i: `${K.f(100 * i3, 1)} %`, m: st.mid ? `стоит под ${K.f(st.a, 0)}°` : 'убран', n: i3 < 0.0008 ? 'темно' : `в ${K.f(1 / i3, i3 > 0.1 ? 1 : 0)} раза`.replace(/(\d+) раза$/, (q, d) => (/,/.test(q) ? q : `${d} раз`)) });
    }
    const s2 = K.slider(controls, { label: 'угол последнего', min: 0, max: 180, step: 1, value: st.b, show: (x) => `${K.f(x, 0)}°` }, (x) => { st.b = x; draw(); });
    K.slider(controls, { label: 'угол среднего', min: 0, max: 180, step: 1, value: st.a, show: (x) => `${K.f(x, 0)}°` }, (x) => { st.a = x; if (!st.mid) { st.mid = true; bm.textContent = 'Убрать средний'; } draw(); });
    const bm = K.button(buttons, 'Добавить средний', () => { st.mid = !st.mid; bm.textContent = st.mid ? 'Убрать средний' : 'Добавить средний'; draw(); }); K.button(buttons, 'Скрестить крайние', () => { st.b = 90; s2.set(90); draw(); });
    draw();
  };
})(window);

// Политропа: меняем показатель n и смотрим на теплоёмкость, вплоть до отрицательной.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['polytrope'] = function (el) {
    const W = 720, H = 400, GX = 70, GY = 340, KX = 72, KY = 1.05, V0 = 2, P0 = 200, V1 = 4, R = 8.31, CV = 2.5 * R, T0 = 300;
    const { svg, controls, read } = K.frame(el, {
      title: 'Крути показатель политропы',
      note: 'Моль воздуха расширяется вдвое из одной точки. Меняй n от 0 до 3. Найди, где теплота обращается в ноль, а где газ получает тепло и при этом остывает.',
      w: W, h: H, aria: 'Слева график процесса, справа столбики теплоты, изменения энергии и работы, вверх плюс, вниз минус',
    });
    const st = { n: 1.2 }, X = (v) => GX + v * KX, Y = (p) => GY - p * KY;
    const s = (d, w, c = '--fig-ink', dash = '') => K.s('path', { d, fill: 'none', stroke: `var(${c})`, 'stroke-width': w, 'stroke-dasharray': dash, 'stroke-linejoin': 'round' }, svg);
    const put = (cls, t, x, y, a = 'start') => { const l = K.label(svg, cls, t); l.setAttribute('x', x); l.setAttribute('y', y); l.setAttribute('text-anchor', a); return l; };
    const area = K.s('path', { d: '', fill: 'var(--fig-b)', 'fill-opacity': 0.22 }, svg), pts = (n) => { let d = ''; for (let i = 0; i <= 50; i++) { const v = V0 + (V1 - V0) * i / 50; d += `L${X(v).toFixed(1)} ${Y(P0 * (V0 / v) ** n).toFixed(1)}`; } return d.slice(1); };
    s(`M${GX} 60V${GY}H${GX + 340}`, 2); put('lbl-m', 'p', GX - 14, 74, 'end'); put('lbl-m', 'V', GX + 340, GY + 26, 'end');
    for (const [n, t] of [[0, 'n = 0'], [1, '1'], [1.4, '1,4']]) { s(`M${pts(n)}`, 1.4, '--fig-soft', '5 6'); put('lbl-m', t, X(V1) + 10, Y(P0 * 0.5 ** n) + (n === 1 ? 0 : n ? 14 : 6)); }
    const way = s('', 4, '--fig-a'); K.s('circle', { cx: X(V0), cy: Y(P0), r: 7, fill: 'var(--fig-c)' }, svg); const end = K.s('circle', { r: 7, fill: 'var(--fig-a)' }, svg);
    const B = 210, k = 0.0155, cols = [['Q', '--fig-c'], ['ΔU', '--fig-d'], ['A', '--fig-b']].map(([n, c], i) => { const x = 462 + i * 84; put('lbl-m', n, x + 25, 386, 'middle'); return { x, bar: K.s('rect', { x, width: 50, fill: `var(${c})`, 'fill-opacity': 0.75 }, svg) }; }); s(`M446 ${B}H706`, 2);
    const show = K.readout(read, { n: 'n', C: 'теплоёмкость', T: 'конечная T', Q: 'теплота' });
    function draw() {
      const n = st.n, T = T0 * 2 ** (1 - n), A = Math.abs(n - 1) < 1e-9 ? R * T0 * Math.log(2) : R * (T0 - T) / (n - 1), U = CV * (T - T0), Q = U + A;
      way.setAttribute('d', `M${pts(n)}`); area.setAttribute('d', `M${X(V0)} ${GY}L${pts(n)}L${X(V1)} ${GY}Z`); end.setAttribute('cx', X(V1)); end.setAttribute('cy', Y(P0 * 0.5 ** n));
      cols.forEach((c, i) => { const v = [Q, U, A][i] * k, h = Math.min(150, Math.abs(v)); c.bar.setAttribute('y', v >= 0 ? B - h : B); c.bar.setAttribute('height', h); });
      const C = Math.abs(n - 1) < 1e-9 ? '∞' : `${K.f(CV - R / (n - 1), 1)} Дж/(моль·К)`; show({ n: K.f(n, 1), C, T: `${K.f(T, 0)} К`, Q: `${K.f(Q / 1000, 2)} кДж` });
    }
    K.slider(controls, { label: 'показатель n', min: 0, max: 3, step: 0.1, value: st.n, show: (x) => K.f(x, 1) }, (x) => { st.n = Math.round(x * 10) / 10; draw(); });
    draw();
  };
})(window);

// Протон летит вдоль оси заряженного кольца: горка или яма потенциальной энергии и запас энергии.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['potential-hill'] = function (el) {
    const W = 720, H = 400, R = 5, X = (z) => 360 + z * 12.6, Y = (w) => 190 - w * 0.3, AX = 352;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Хватит ли разгона',
      note: 'Протон летит слева вдоль оси заряженного кольца радиусом 5 см. Синяя линия — его потенциальная энергия, зелёная прямая — полная. На старте у протона уже есть немного потенциальной энергии, поэтому сравнивай с горкой зелёную прямую. Предскажи до пуска: перевалит он или повернёт? Потом сделай кольцо отрицательным и отпусти протон без скорости.',
      w: W, h: H, aria: 'График потенциальной энергии протона на оси кольца, линия полной энергии и сам протон',
    });
    const st = { Q: 1.5, K: 150, z: -25, run: false }, k9 = 900; // k·1 нКл/1 см = 900 В
    const Wp = (z) => k9 * st.Q / Math.hypot(R, z);
    const put = (t, x, y, a = 'start') => { const l = K.label(svg, 'lbl-m', t); l.setAttribute('x', x); l.setAttribute('y', y); l.setAttribute('text-anchor', a); return l; };
    K.s('path', { d: `M40 ${Y(0)}H690`, stroke: 'var(--fig-soft)', 'stroke-width': 1.6, 'stroke-dasharray': '5 6', fill: 'none' }, svg); K.s('path', { d: `M30 ${AX}H700`, stroke: 'var(--fig-soft)', 'stroke-width': 1.6, fill: 'none' }, svg); put('0', 32, Y(0) + 6, 'end');
    const fill = K.s('path', { fill: 'var(--fig-a)', opacity: 0.14 }, svg), cv = K.s('path', { fill: 'none', stroke: 'var(--fig-b)', 'stroke-width': 3.6 }, svg), en = K.s('path', { fill: 'none', stroke: 'var(--fig-a)', 'stroke-width': 3 }, svg), dt = K.s('circle', { r: 8, fill: 'var(--fig-b)' }, svg);
    const ring = K.s('ellipse', { cx: X(0), cy: AX, rx: 10, ry: 30, fill: 'none', 'stroke-width': 6 }, svg), pr = K.s('g', {}, svg); K.s('circle', { r: 12, fill: 'var(--fig-c)' }, pr); K.s('path', { d: 'M-6 0H6M0 -6V6', stroke: '#101010', 'stroke-width': 2.6 }, pr); const v = K.arrow(svg, 'vec-a', 3.4), eT = put('полная энергия', 690, 0, 'end');
    const show = K.readout(read, { h: 'потенциальная в центре', k: 'кинетическая сейчас', r: 'что будет' });
    let E = 0, z0 = -25;
    function setE() { z0 = st.z = -25; E = st.K + Wp(-25); st.v = Math.sqrt(2 * st.K); }
    function draw() {
      let d = '', a = ''; for (let z = -26; z <= 26; z += 0.5) { d += `${d ? 'L' : 'M'}${X(z).toFixed(1)} ${Y(Wp(z)).toFixed(1)}`; const w = Math.min(Wp(z), E); a += `L${X(z).toFixed(1)} ${Y(w).toFixed(1)}`; }
      cv.setAttribute('d', d); fill.setAttribute('d', `M${X(-26)} ${Y(E)}${a}L${X(26)} ${Y(E)}Z`); en.setAttribute('d', `M${X(-26)} ${Y(E)}H${X(26)}`); eT.setAttribute('y', Y(E) - 10); dt.setAttribute('cx', X(st.z)); dt.setAttribute('cy', Y(Wp(st.z))); pr.setAttribute('transform', `translate(${X(st.z).toFixed(1)} ${AX})`); ring.setAttribute('stroke', st.Q > 0 ? 'var(--fig-c)' : st.Q < 0 ? 'var(--fig-b)' : 'var(--fig-soft)');
      const L = st.v * 2.6; if (Math.abs(L) > 6) v.set(X(st.z) + Math.sign(L) * 14, AX, X(st.z) + Math.sign(L) * 14 + L, AX); else v.hide();
      const top = Wp(0), Kc = E - top; let s; if (z0 !== -25) s = 'колеблется между двумя точками'; else if (st.Q <= 0) s = `пролетит, в центре ${K.f(Kc, 0)} эВ`; else if (Kc > 0.5) s = `перевалит, в центре останется ${K.f(Kc, 0)} эВ`; else s = `повернёт в ${K.f(Math.sqrt(Math.max(0, (k9 * st.Q / E) ** 2 - R * R)), 1)} см от центра`;
      show({ h: `${K.f(top, 0)} эВ`, k: `${K.f(Math.max(0, E - Wp(st.z)), 0)} эВ`, r: s });
    }
    let stop = () => {};
    function run() { // шаги «прыжком через середину»: масса 1, энергия в эВ, длина в см
      let z = st.z, u = st.v; const dt_ = 0.004, a = (q) => k9 * st.Q * q / Math.hypot(R, q) ** 3, P = [[z, u]], osc = z0 !== -25; for (let i = 0; i < 6000; i++) { u += a(z) * dt_ / 2; z += u * dt_; u += a(z) * dt_ / 2; P.push([z, u]); if (Math.abs(z) > 25.05) break; if (osc && i > 40 && P.filter((_, n) => n && P[n - 1][1] * P[n][1] < 0).length >= 4) break; }
      stop(); stop = K.animate(Math.min(6500, 1800 + P.length * 7), (k) => { [st.z, st.v] = P[Math.min(P.length - 1, Math.round(k * (P.length - 1)))]; draw(); });
    }
    const upd = () => { stop(); setE(); draw(); };
    const sQ = K.slider(controls, { label: 'заряд кольца', min: -2, max: 2, step: 0.25, value: st.Q, show: (x) => `${x > 0 ? '+' : ''}${K.f(x, 2)} нКл` }, (x) => { st.Q = x; upd(); });
    K.slider(controls, { label: 'кинетическая на старте', min: 20, max: 400, step: 10, value: st.K, show: (x) => `${K.f(x, 0)} эВ` }, (x) => { st.K = x; upd(); });
    K.button(buttons, 'Пустить', () => { upd(); run(); });
    K.button(buttons, 'Отпустить без скорости', () => { stop(); if (st.Q >= 0) { st.Q = -1.5; sQ.set(-1.5); } z0 = st.z = -14; st.v = 0; E = Wp(-14); draw(); run(); });
    setE(); draw();
  };
})(window);

// Карта потенциала двух зарядов: эквипотенциали, две дороги между точками A и B и работа поля.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['potential-map'] = function (el) {
    const W = 720, H = 420, C = [[260, 210], [460, 210]], R0 = 15, G = 10; // 100 точек рисунка = 10 см
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Две дороги, одна работа',
      note: 'Линии проведены через 50 В, до ±1000 В: ближе к заряду они слились бы. Длина стрелки силы сжата, чтобы она помещалась. Поставь точки A и B куда хочешь и перенеси заряд +1 нКл сначала прямо, потом в обход. Предскажи, какая дорога «дороже». Где работа поля будет нулевой, хотя заряд прошёл длинный путь?',
      w: W, h: H, aria: 'Карта потенциала двух зарядов с эквипотенциальными линиями и двумя точками',
    });
    const st = { q: [3, -3], A: [150, 120], B: [570, 330], w: null, t: '' };
    const eqP = K.s('path', { fill: 'none', stroke: 'var(--fig-c)', 'stroke-width': 1.5, opacity: 0.7 }, svg), eqN = K.s('path', { fill: 'none', stroke: 'var(--fig-b)', 'stroke-width': 1.5, opacity: 0.8 }, svg), eq0 = K.s('path', { fill: 'none', stroke: 'var(--fig-ink)', 'stroke-width': 2, opacity: 0.8 }, svg);
    const way = K.s('path', { fill: 'none', stroke: 'var(--fig-a)', 'stroke-width': 4, 'stroke-linecap': 'round' }, svg);
    const ch = C.map(([x, y]) => { const o = K.s('g', { transform: `translate(${x} ${y})` }, svg); return { c: K.s('circle', { r: R0 }, o), s: K.s('path', { stroke: '#101010', 'stroke-width': 3 }, o) }; });
    const mov = K.s('circle', { r: 9, fill: 'var(--fig-a)', opacity: 0 }, svg), frc = K.arrow(svg, 'vec-d', 3.4);
    const pt = ['A', 'B'].map((n) => { const o = K.s('g', { tabindex: 0, style: 'cursor:grab;touch-action:none' }, svg); K.s('circle', { r: 26, fill: 'transparent' }, o); K.s('circle', { r: 8, fill: 'var(--fig-ink)' }, o); const l = K.label(o, 'lbl-m', n); l.setAttribute('x', 12); l.setAttribute('y', -10); return o; });
    const show = K.readout(read, { a: 'φ в A', b: 'φ в B', w: 'работа по пути', e: 'q(φA − φB)' });
    const phi = (x, y) => st.q.reduce((s, q, i) => s + 9 * q / Math.max(Math.hypot(x - C[i][0], y - C[i][1]), 1) * 1000, 0) / 1; // В
    const fld = (x, y) => { let u = 0, v = 0; st.q.forEach((q, i) => { const dx = (x - C[i][0]) / 1000, dy = (y - C[i][1]) / 1000, d = Math.max(Math.hypot(dx, dy), 0.001) ** 3; u += 9 * q * dx / d; v += 9 * q * dy / d; }); return [u, v]; }; // В/м
    function contours() { // «шагающие квадраты» по сетке
      const nx = W / G, ny = H / G, v = []; for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) v.push(phi(i * G, j * G)); const d = ['', '', ''];
      for (let lv = -20; lv <= 20; lv++) { const L = lv * 50, s = []; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const k = j * (nx + 1) + i, a = v[k], b = v[k + 1], c = v[k + nx + 2], e = v[k + nx + 1], p = [], E = (m, n, x1, y1, x2, y2) => { if ((m > L) !== (n > L)) { const t = (L - m) / (n - m); p.push([(x1 + t * (x2 - x1)) * G, (y1 + t * (y2 - y1)) * G]); } }; E(a, b, i, j, i + 1, j); E(b, c, i + 1, j, i + 1, j + 1); E(c, e, i + 1, j + 1, i, j + 1); E(e, a, i, j + 1, i, j); for (let n = 0; n + 1 < p.length; n += 2) s.push(`M${p[n][0].toFixed(1)} ${p[n][1].toFixed(1)}L${p[n + 1][0].toFixed(1)} ${p[n + 1][1].toFixed(1)}`); } d[lv > 0 ? 0 : lv < 0 ? 1 : 2] += s.join(''); }
      eqP.setAttribute('d', d[0]); eqN.setAttribute('d', d[1]); eq0.setAttribute('d', d[2]);
    }
    const f = (x) => `${K.f(Math.abs(x) < 0.5 ? 0 : x, 0)} В`, dj = (x) => `${K.f(Math.abs(x) < 0.5 ? 0 : x, 0)} нДж`;
    function draw() {
      st.q.forEach((q, i) => { ch[i].c.setAttribute('fill', q > 0 ? 'var(--fig-c)' : q < 0 ? 'var(--fig-b)' : 'var(--fig-soft)'); ch[i].s.setAttribute('d', q > 0 ? 'M-7 0H7M0 -7V7' : q < 0 ? 'M-7 0H7' : ''); });
      [st.A, st.B].forEach((p, i) => { pt[i].setAttribute('transform', `translate(${p[0]} ${p[1]})`); pt[i].setAttribute('aria-label', `Точка ${'AB'[i]}, двигается стрелками`); });
      const a = phi(...st.A), b = phi(...st.B); show({ a: f(a), b: f(b), w: st.w === null ? st.t || 'пусти заряд' : dj(st.w), e: dj(a - b) });
    }
    let stop = () => {};
    const reset = () => { stop(); st.w = null; st.t = ''; way.setAttribute('d', ''); mov.setAttribute('opacity', 0); frc.hide(); };
    function go(bend) {
      reset(); const [x1, y1] = st.A, [x2, y2] = st.B, dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy) || 1; let s = bend; // обход внутри рамки
      const c = (z) => [(x1 + x2) / 2 - dy / L * z, (y1 + y2) / 2 + dx / L * z]; if (bend) { const ok = (z) => { const m = c(z); return m[0] > -80 && m[0] < W + 80 && m[1] > -120 && m[1] < H + 120; }; s = ok(330) ? 330 : ok(-330) ? -330 : 200; } const m = c(s);
      const P = (t) => [(1 - t) ** 2 * x1 + 2 * t * (1 - t) * m[0] + t * t * x2, (1 - t) ** 2 * y1 + 2 * t * (1 - t) * m[1] + t * t * y2], N = 1500, A = [0]; let p = P(0), near = 1e9;
      for (let i = 1; i <= N; i++) { const q = P(i / N), e = fld((p[0] + q[0]) / 2, (p[1] + q[1]) / 2); A.push(A[i - 1] + (e[0] * (q[0] - p[0]) + e[1] * (q[1] - p[1])) / 1000); st.q.forEach((z, k) => { if (z) near = Math.min(near, Math.hypot(q[0] - C[k][0], q[1] - C[k][1])); }); p = q; }
      if (near < 16) { st.t = 'путь сквозь заряд, сдвинь точку'; draw(); return; }
      stop = K.animate(3200, (k) => { const n = Math.round(k * N), q = P(k), e = fld(...q), l = Math.hypot(...e), F = Math.min(70, 9 * Math.sqrt(l / 100)); let d = ''; for (let i = 0; i <= n; i += 25) { const z = P(i / N); d += `${i ? 'L' : 'M'}${z[0].toFixed(1)} ${z[1].toFixed(1)}`; } way.setAttribute('d', `${d}L${q[0].toFixed(1)} ${q[1].toFixed(1)}`); mov.setAttribute('cx', q[0]); mov.setAttribute('cy', q[1]); mov.setAttribute('opacity', 1); if (l > 1) frc.set(q[0], q[1], q[0] + F * e[0] / l, q[1] + F * e[1] / l); else frc.hide(); st.w = A[n]; draw(); });
    }
    pt.forEach((o, i) => {
      const key = 'AB'[i]; let on = false; const mv = (x, y) => { const p = [Math.max(14, Math.min(W - 24, x)), Math.max(24, Math.min(H - 14, y))]; if (C.some(([a, b]) => Math.hypot(p[0] - a, p[1] - b) < 26)) return; st[key] = p; reset(); draw(); };
      o.addEventListener('pointerdown', (e) => { on = true; o.setPointerCapture(e.pointerId); e.preventDefault(); });
      o.addEventListener('pointermove', (e) => { if (!on) return; const b = svg.getBoundingClientRect(); mv((e.clientX - b.left) * W / b.width, (e.clientY - b.top) * H / b.height); });
      ['pointerup', 'pointercancel'].forEach((n) => o.addEventListener(n, () => { on = false; }));
      o.addEventListener('keydown', (e) => { const v = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }[e.key]; if (!v) return; e.preventDefault(); mv(st[key][0] + v[0], st[key][1] + v[1]); });
    });
    [0, 1].forEach((i) => K.slider(controls, { label: `${i ? 'правый' : 'левый'} заряд`, min: -5, max: 5, step: 1, value: st.q[i], show: (x) => `${x > 0 ? '+' : ''}${K.f(x, 0)} нКл` }, (x) => { st.q[i] = x; reset(); contours(); draw(); }));
    K.button(buttons, 'Перенести прямо', () => go(0)); K.button(buttons, 'Перенести в обход', () => go(1));
    contours(); draw();
  };
})(window);

// Две ямы и барьер: тело движется вдоль оси x, на графике видно, сколько энергии кинетическая, сколько потенциальная.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  const M = 1, DT = 1 / 240, T_MAX = 14, X_LIM = 1.8;                 // кг, с, с, м
  const U = (x) => 10 * (0.9 * (x * x - 1) ** 2 + 0.1 * x + 0.12);     // Дж
  const force = (x) => -10 * (3.6 * x * (x * x - 1) + 0.1);            // Н, это −dU/dx

  g.DEMOS['potential-well'] = function (el) {
    const W = 720, H = 430, KX = 150, CX = 300, Y0 = 330, KY = 12.6;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Две ямы и барьер',
      note: 'Тело движется вдоль оси x, а шарик на кривой показывает его потенциальную энергию. Отпусти его при x₀ = −1,4 м и посмотри, где оно развернётся. Потом найди старт, с которого оно перевалит через барьер. Затем включи сопротивление.',
      w: W, h: H, aria: 'График потенциальной энергии с двумя ямами, линия полной энергии и движущаяся точка',
    });
    const st = { x0: -1.4, c: 0, i: 0 };
    let sim = [];
    const X = (x) => CX + x * KX, Y = (e) => Y0 - e * KY;
    K.s('path', { d: `M24 ${Y0}H586M${X(0)} ${Y0 + 6}V${Y0 - 6}M${X(-1)} ${Y0 + 6}V${Y0 - 6}M${X(1)} ${Y0 + 6}V${Y0 - 6}`, stroke: 'var(--fig-soft)', 'stroke-width': 1.6, fill: 'none' }, svg);
    const cap = (t, x, y, c, a) => { const l = K.label(svg, c, t); l.setAttribute('x', x); l.setAttribute('y', y); if (a) l.setAttribute('text-anchor', a); return l; };
    cap('−1', X(-1), Y0 + 26, 'lbl-m', 'middle'); cap('0', X(0), Y0 + 26, 'lbl-m', 'middle'); cap('1 м', X(1), Y0 + 26, 'lbl-m', 'middle'); cap('U(x)', X(0), Y(6.4), 'lbl-d', 'middle');
    let d = ''; for (let i = 0; i <= 160; i++) { const x = -1.72 + (3.42 * i) / 160; d += `${i ? 'L' : 'M'}${X(x).toFixed(1)} ${Y(U(x)).toFixed(1)}`; }
    K.s('path', { d, fill: 'none', stroke: 'var(--fig-d)', 'stroke-width': 3.2 }, svg);
    const eLine = K.s('line', { x1: 24, x2: 580, stroke: 'var(--fig-ink)', 'stroke-width': 2, 'stroke-dasharray': '9 6' }, svg), eLab = cap('E', 588, 0, '');
    const tBar = K.s('line', { stroke: 'var(--fig-a)', 'stroke-width': 5 }, svg), dot = K.s('circle', { r: 9, fill: 'var(--fig-soft)', stroke: 'var(--fig-ink)', 'stroke-width': 2.4 }, svg);
    const drop = K.s('line', { y2: 392, stroke: 'var(--fig-soft)', 'stroke-width': 1.2, 'stroke-dasharray': '3 5' }, svg);
    const body = K.s('rect', { y: 380, width: 28, height: 22, rx: 3, fill: 'var(--fig-soft)', 'fill-opacity': .5, stroke: 'var(--fig-ink)', 'stroke-width': 2 }, svg);
    K.s('line', { x1: 24, y1: 404, x2: 586, y2: 404, stroke: 'var(--fig-ink)', 'stroke-width': 2 }, svg);
    const aF = K.arrow(svg, 'vec-t', 3.4), aV = K.arrow(svg, 'vec-u', 3.4), lF = K.label(svg, 'lbl-b', 'F'), lV = K.label(svg, 'lbl-a', 'υ');
    // столбик: потенциальная, кинетическая, тепло
    const BX = 640, BY = 330, KB = 26;
    const part = [['var(--fig-d)', 'lbl-d', 'U'], ['var(--fig-a)', 'lbl-a', 'T'], ['var(--fig-c)', 'lbl-c', 'Q']].map(([c, cls, name]) => ({ rect: K.s('rect', { x: BX, width: 38, fill: c, 'fill-opacity': .72 }, svg), lab: cap(name, BX + 48, 0, cls) }));
    const frameR = K.s('rect', { x: BX, width: 38, fill: 'none', stroke: 'var(--fig-ink)', 'stroke-width': 1.8 }, svg);
    cap('энергия', BX + 19, BY + 26, 'lbl-m', 'middle');
    const show = K.readout(read, { x: 'x =', v: 'υ =', E: 'E =', b: 'вершина барьера' });
    const TOP = (() => { let m = 0; for (let x = -0.4; x <= 0.4; x += 0.001) m = Math.max(m, U(x)); return m; })();

    function build() {
      sim = [[st.x0, 0]]; let x = st.x0, v = 0;
      const acc = (p, q) => (force(p) - st.c * q) / M;
      for (let i = 0; i < T_MAX / DT; i++) {                           // метод Рунге — Кутты 4-го порядка
        const a1 = acc(x, v), v2 = v + (a1 * DT) / 2, a2 = acc(x + (v * DT) / 2, v2), v3 = v + (a2 * DT) / 2, a3 = acc(x + (v2 * DT) / 2, v3), v4 = v + a3 * DT, a4 = acc(x + v3 * DT, v4);
        x += (DT * (v + 2 * v2 + 2 * v3 + v4)) / 6; v += (DT * (a1 + 2 * a2 + 2 * a3 + a4)) / 6; sim.push([x, v]);
      }
    }
    function draw() {
      const [x, v] = sim[Math.min(sim.length - 1, Math.round(st.i))], u = U(x), t = (M * v * v) / 2, e = u + t, e0 = U(st.x0), q = Math.max(0, e0 - e), px = X(x), f = force(x);
      eLine.setAttribute('y1', Y(e)); eLine.setAttribute('y2', Y(e)); eLab.setAttribute('y', Y(e) + 6);
      dot.setAttribute('cx', px); dot.setAttribute('cy', Y(u)); tBar.setAttribute('x1', px); tBar.setAttribute('x2', px); tBar.setAttribute('y1', Y(u)); tBar.setAttribute('y2', Y(e));
      drop.setAttribute('x1', px); drop.setAttribute('x2', px); drop.setAttribute('y1', Y(u) + 10); body.setAttribute('x', px - 14);
      const fl = Math.max(-90, Math.min(90, f * 3)); if (Math.abs(fl) > 5) aF.set(px, 372, px + fl, 372); else aF.hide();
      lF.textContent = Math.abs(fl) > 5 ? 'F' : ''; lF.setAttribute('x', px + fl + (fl > 0 ? 8 : -18)); lF.setAttribute('y', 376);
      if (Math.abs(v) > 0.15) aV.set(px, 418, px + v * 14, 418); else aV.hide();
      lV.textContent = Math.abs(v) > 0.15 ? 'υ' : ''; lV.setAttribute('x', px + v * 14 + (v > 0 ? 8 : -18)); lV.setAttribute('y', 424);
      let y = BY; [u, t, q].forEach((w, i) => { const h = Math.max(0, w) * KB * (9 / Math.max(9, e0)); y -= h; part[i].rect.setAttribute('y', y); part[i].rect.setAttribute('height', h); part[i].lab.textContent = h > 14 ? ['U', 'T', 'Q'][i] : ''; part[i].lab.setAttribute('y', y + h / 2 + 6); });
      frameR.setAttribute('y', y); frameR.setAttribute('height', BY - y);
      show({ x: `${K.f(x)} м`, v: `${K.f(v)} м/с`, E: `${K.f(e, 1)} Дж`, b: `${K.f(TOP, 1)} Дж` });
    }
    let stop = () => {};
    const on = (key) => (x) => { stop(); st[key] = x; st.i = 0; build(); draw(); };
    K.slider(controls, { label: 'откуда отпустили x₀', min: -1.6, max: 1.6, step: 0.05, value: st.x0, show: (x) => `${K.f(x)} м` }, on('x0'));
    K.slider(controls, { label: 'вязкое сопротивление', min: 0, max: 1, step: 0.1, value: st.c, show: (x) => (x ? `${K.f(x, 1)} кг/с` : 'нет') }, on('c'));
    K.button(buttons, 'Отпустить', () => { stop(); const n = sim.length - 1; stop = K.animate(T_MAX * 1000, (k) => { st.i = k * n; draw(); }); });
    K.button(buttons, 'Сначала', () => { stop(); st.i = 0; draw(); });
    build(); draw();
  };
})(window);

// Разгон при постоянной мощности: тяга P/υ падает, сопротивление воздуха bυ² растёт, встреча кривых — предел скорости.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  const G = 9.81, GRIP = 0.7, DT = 0.02, SPEEDUP = 6;               // сцепление шин, шаг счёта в секундах, ускорение показа

  g.DEMOS['power-car'] = function (el) {
    const W = 720, H = 460, X0 = 70, Y0 = 410, KX = 6.8, KY = 24;    // график: пикселей на м/с и на кН
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Разгон до предела',
      note: 'Ведущие все четыре колеса, трением качения пренебрегаем. Нажми «Разогнать». Показ ускорен в 6 раз. Следи, как точка сползает по кривой тяги и где она остановится. Потом удвой мощность и посмотри, насколько вырос предел скорости.',
      w: W, h: H, aria: 'Машина разгоняется по дороге, под ней график тяги и сопротивления воздуха от скорости',
    });
    const st = { P: 75, m: 1200, b: 0.4, i: 0 };
    let sim = [];
    // дорога
    K.s('line', { x1: 0, y1: 118, x2: W, y2: 118, stroke: 'var(--fig-ink)', 'stroke-width': 2 }, svg);
    const dashes = K.s('g', { stroke: 'var(--fig-soft)', 'stroke-width': 4 }, svg);
    for (let i = -1; i < 10; i++) K.s('line', { x1: i * 80, y1: 132, x2: i * 80 + 40, y2: 132 }, dashes);
    const car = K.s('g', { transform: 'translate(330 118)', fill: 'var(--fig-soft)', 'fill-opacity': .45, stroke: 'var(--fig-ink)', 'stroke-width': 2.2, 'stroke-linejoin': 'round' }, svg);
    K.s('path', { d: 'M-62 -10V-30L-44 -36L-26 -58H18L38 -36L62 -30V-10Z' }, car);
    const wheels = [-36, 36].map((x) => { const w = K.s('g', {}, car); K.s('circle', { r: 11 }, w); K.s('path', { d: 'M-7 0H7' }, w); return [w, x]; });
    const aP = K.arrow(svg, 'vec-t', 4), aR = K.arrow(svg, 'vec-a', 4);
    const lP = K.label(svg, 'lbl-b', 'тяга'), lR = K.label(svg, 'lbl-c', 'воздух'); lR.setAttribute('text-anchor', 'end');
    // график
    const grid = K.s('g', { stroke: 'var(--fig-soft)', 'stroke-width': 1, 'stroke-dasharray': '2 6' }, svg);
    for (const v of [20, 40, 60, 80]) { K.s('line', { x1: X0 + v * KX, y1: Y0, x2: X0 + v * KX, y2: 164 }, grid); const l = K.label(svg, 'lbl-m', String(v)); l.setAttribute('x', X0 + v * KX); l.setAttribute('y', Y0 + 24); l.setAttribute('text-anchor', 'middle'); }
    for (const f of [2, 4, 6, 8]) { K.s('line', { x1: X0, y1: Y0 - f * KY, x2: 700, y2: Y0 - f * KY }, grid); const l = K.label(svg, 'lbl-m', String(f)); l.setAttribute('x', X0 - 10); l.setAttribute('y', Y0 - f * KY + 6); l.setAttribute('text-anchor', 'end'); }
    K.s('path', { d: `M${X0} 160V${Y0}H704`, fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 1.8 }, svg);
    const cap = (t, x, y, c, a) => { const l = K.label(svg, c, t); l.setAttribute('x', x); l.setAttribute('y', y); if (a) l.setAttribute('text-anchor', a); return l; };
    cap('F, кН', X0 + 10, 174, ''); cap('υ, м/с', 700, Y0 + 46, '', 'end');
    const cP = K.s('path', { fill: 'none', stroke: 'var(--fig-b)', 'stroke-width': 3 }, svg), cR = K.s('path', { fill: 'none', stroke: 'var(--fig-c)', 'stroke-width': 3 }, svg);
    const gap = K.s('line', { stroke: 'var(--fig-d)', 'stroke-width': 4 }, svg), dot = K.s('circle', { r: 7, fill: 'var(--fig-ink)' }, svg);
    const vm = K.s('line', { y1: Y0, stroke: 'var(--fig-a)', 'stroke-width': 1.8, 'stroke-dasharray': '6 5' }, svg), lvm = K.label(svg, 'lbl-a', ''); lvm.setAttribute('text-anchor', 'middle');
    const show = K.readout(read, { t: 'прошло', v: 'υ =', a: 'ускорение =', x: 'предел =' });

    const pull = (v) => Math.min((st.P * 1000) / Math.max(v, 0.01), GRIP * st.m * G), drag = (v) => st.b * v * v;
    const vmax = () => Math.cbrt((st.P * 1000) / st.b);
    function build() {
      sim = [[0, 0, 0]]; const lim = 0.985 * vmax(); let t = 0, v = 0, x = 0;
      while (v < lim && t < 240) { v += ((pull(v) - drag(v)) / st.m) * DT; x += v * DT; t += DT; sim.push([t, v, x]); }
      const line = (f, to) => { let d = ''; for (let i = 0; i <= 90; i++) { const v = (to * i) / 90; d += `${i ? 'L' : 'M'}${(X0 + v * KX).toFixed(1)} ${(Y0 - (f(v) / 1000) * KY).toFixed(1)}`; } return d; };
      cP.setAttribute('d', line(pull, 92)); cR.setAttribute('d', line(drag, Math.min(92, Math.sqrt(9800 / st.b))));
      const V = vmax(), px = X0 + V * KX, py = Y0 - (drag(V) / 1000) * KY;
      vm.setAttribute('x1', px); vm.setAttribute('x2', px); vm.setAttribute('y2', py); lvm.textContent = 'предел'; lvm.setAttribute('x', px); lvm.setAttribute('y', py - 14);
    }
    function draw() {
      const [t, v, x] = sim[Math.min(sim.length - 1, Math.round(st.i))], fp = pull(v), fr = drag(v);
      dashes.setAttribute('transform', `translate(${-((x * 12) % 80)} 0)`);
      wheels.forEach(([w, dx]) => w.setAttribute('transform', `translate(${dx} -8) rotate(${(x * 60) % 360})`));
      aP.set(398, 88, 398 + (fp / 1000) * 24, 88); lP.setAttribute('x', 400); lP.setAttribute('y', 70);
      if (fr > 60) aR.set(262, 88, 262 - (fr / 1000) * 24, 88); else aR.hide();
      lR.textContent = fr > 60 ? 'воздух' : ''; lR.setAttribute('x', 262); lR.setAttribute('y', 70);
      const px = X0 + v * KX, a = Y0 - (fp / 1000) * KY, b = Y0 - (fr / 1000) * KY;
      dot.setAttribute('cx', px); dot.setAttribute('cy', a); gap.setAttribute('x1', px); gap.setAttribute('x2', px); gap.setAttribute('y1', a); gap.setAttribute('y2', b);
      show({ t: `${K.f(t, 1)} с`, v: `${K.f(v, 1)} м/с (${K.f(v * 3.6, 0)} км/ч)`, a: `${K.f((fp - fr) / st.m, 2)} м/с²`, x: `${K.f(vmax() * 3.6, 0)} км/ч` });
    }
    let stop = () => {};
    const on = (key) => (x) => { stop(); st[key] = x; st.i = 0; build(); draw(); };
    K.slider(controls, { label: 'полезная мощность P', min: 25, max: 200, step: 25, value: st.P, show: (x) => `${x} кВт` }, on('P'));
    K.slider(controls, { label: 'масса m', min: 800, max: 1400, step: 100, value: st.m, show: (x) => `${x} кг` }, on('m'));
    K.slider(controls, { label: 'сопротивление b', min: 0.3, max: 1, step: 0.1, value: st.b, show: (x) => `${K.f(x, 1)} кг/м` }, on('b'));
    K.button(buttons, 'Разогнать', () => { stop(); const n = sim.length - 1; stop = K.animate((n * DT * 1000) / SPEEDUP, (k) => { st.i = k * n; draw(); }); });
    K.button(buttons, 'Сначала', () => { stop(); st.i = 0; draw(); });
    build(); draw();
  };
})(window);

// Молекулы бьют в правую стенку; из отдельных ударов складывается среднее давление.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['pressure-meter'] = function (el) {
    const W = 720, H = 400, BX = 40, BY = 40, BW = 300, BH = 200, GX = 420, GY = 240, GW = 270, GH = 190, TM = 20, NMAX = 120;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Давление из ударов',
      note: 'Справа каждая чёрточка — толчок стенке за десятую долю секунды, толстая линия — среднее с начала опыта, пунктир — ответ формулы. Запусти с пятью молекулами, потом со ста двадцатью. Когда скачки становятся незаметны?',
      w: W, h: H, aria: 'Слева молекулы в коробке, справа график толчков о стенку и их среднего значения',
    });
    const st = { n: 40, T: 300, m: 1, t: 0, sum: 0, cur: 0, hist: [] };
    const s = (d, w, c = '--fig-ink', dash = '') => K.s('path', { d, fill: 'none', stroke: `var(${c})`, 'stroke-width': w, 'stroke-dasharray': dash, 'stroke-linejoin': 'round' }, svg);
    s(`M${BX} ${BY}H${BX + BW}V${BY + BH}H${BX}Z`, 3); const wall = s(`M${BX + BW} ${BY}V${BY + BH}`, 7, '--fig-c');
    const dots = Array.from({ length: NMAX }, () => K.s('circle', { r: 5, fill: 'var(--fig-a)' }, svg));
    s(`M${GX} ${GY - GH}V${GY}H${GX + GW}`, 2); const bars = s('', 2, '--fig-soft'), avg = s('', 3.6, '--fig-a'), th = s('', 2, '--fig-d', '7 6');
    const put = (cls, t, x, y, a = 'start') => { const l = K.label(svg, cls, t); l.setAttribute('x', x); l.setAttribute('y', y); l.setAttribute('text-anchor', a); return l; };
    put('lbl-m', 'толчки', GX + 8, GY - GH + 4); put('lbl-m', 'время', GX + GW, GY + 26, 'end'); put('lbl-c', 'стенка с датчиком', BX + BW, BY + BH + 30, 'end');
    const show = K.readout(read, { N: 'молекул', v: 'квадратичная скорость', a: 'измерено', f: 'по формуле' });
    // Скорости: нормально распределённые проекции (датчик случайных чисел с постоянным зерном) и третья проекция не нужна: она на эту стенку не влияет.
    let seed = 11; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }, gs = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(6.283185 * rnd());
    const P = Array.from({ length: NMAX }, () => ({ x: rnd(), y: rnd(), u: gs(), v: gs() }));
    let k2 = 0; const vs = () => 110 * Math.sqrt(st.T / 300 / st.m); // пиксели в секунду на одну проекцию
    const norm = () => { k2 = 0; for (let i = 0; i < st.n; i++) k2 += P[i].u ** 2; k2 = Math.sqrt(st.n / Math.max(k2, 1e-6)); };
    const theory = () => st.n * st.m * vs() ** 2 / BW; // сила: N m <vx²> / L
    const SC = () => (GH - 20) / (3 * theory());
    function reset() { st.t = 0; st.sum = 0; st.cur = 0; st.hist = []; norm(); draw(); }
    function step(dt) {
      const v = vs();
      for (let i = 0; i < st.n; i++) { const p = P[i]; p.x += p.u * k2 * v * dt / BW; p.y += p.v * v * dt / BH; if (p.x > 1) { p.x = 2 - p.x; const q = 2 * st.m * Math.abs(p.u) * k2 * v; st.sum += q; st.cur += q; p.u = -Math.abs(p.u); } if (p.x < 0) { p.x = -p.x; p.u = Math.abs(p.u); } if (p.y > 1) { p.y = 2 - p.y; p.v = -Math.abs(p.v); } if (p.y < 0) { p.y = -p.y; p.v = Math.abs(p.v); } }
      const a = Math.floor(st.t * 10); st.t += dt; if (Math.floor(st.t * 10) > a) { st.hist.push([st.cur / 0.1, st.sum / st.t]); st.cur = 0; }
    }
    function draw() {
      dots.forEach((o, i) => { const on = i < st.n; o.setAttribute('opacity', on ? 1 : 0); if (on) { o.setAttribute('cx', (BX + 6 + P[i].x * (BW - 14)).toFixed(1)); o.setAttribute('cy', (BY + 7 + P[i].y * (BH - 14)).toFixed(1)); } });
      const k = SC(), X = (i) => GX + 2 + i * GW / (TM * 10), Y = (f) => GY - Math.min(GH, f * k); let b = '', a = '';
      st.hist.forEach(([f, m], i) => { b += `M${X(i).toFixed(1)} ${GY}V${Y(f).toFixed(1)}`; a += `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(m).toFixed(1)}`; });
      bars.setAttribute('d', b); avg.setAttribute('d', a); th.setAttribute('d', `M${GX} ${Y(theory())}H${GX + GW}`);
      const last = st.hist.length ? st.hist[st.hist.length - 1][1] / theory() : 0, p0 = st.n / 40 * st.T / 300;
      show({ N: String(st.n), v: `${K.f(517 * Math.sqrt(st.T / 300 / st.m), 0)} м/с`, a: st.hist.length ? `${K.f(100 * p0 * last, 0)} кПа` : '—', f: `${K.f(100 * p0, 0)} кПа` });
    }
    let stop = () => {};
    K.slider(controls, { label: 'молекул в коробке', min: 5, max: NMAX, step: 5, value: st.n, show: (x) => K.f(x, 0) }, (x) => { stop(); st.n = x; reset(); });
    K.slider(controls, { label: 'температура', min: 100, max: 900, step: 50, value: st.T, show: (x) => `${K.f(x, 0)} К` }, (x) => { stop(); st.T = x; reset(); });
    K.slider(controls, { label: 'масса молекулы, в азотных', min: 0.25, max: 4, step: 0.25, value: st.m, show: (x) => K.f(x, 2) }, (x) => { stop(); st.m = x; reset(); });
    K.button(buttons, 'Пуск', () => { stop(); reset(); stop = K.animate(TM * 1000, (k) => { const goal = k * TM; while (st.t + 0.0099 < goal) step(0.01); draw(); }); });
    K.button(buttons, 'Остановить', () => { stop(); });
    reset();
  };
})(window);

// Бросок под углом к горизонту: скорость, разложение g на касательное и нормальное ускорения, радиус кривизны.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  const G = 9.81;

  g.DEMOS['projectile'] = function (el) {
    const W = 720, H = 400, ML = 40, MB = 36, AW = 660;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Бросок под углом: одно движение как два',
      note: 'Нажми «Бросить» и посмотри на метки: они стоят через равное время. По горизонтали расстояния между ними одинаковые, а по вертикали нет. Потом останови время ползунком t и сравни касательное и нормальное ускорения в разных точках.',
      w: W, h: H, aria: 'Траектория тела, брошенного под углом, с векторами скорости и ускорения',
    });
    const st = { v0: 18, a: 50, t: 0.9, marks: true, rho: false };

    const ground = K.s('line', { x1: ML - 10, x2: W - 10, stroke: 'var(--fig-soft)', 'stroke-width': 1.5 }, svg);
    const path = K.s('path', { fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 2, 'stroke-dasharray': '1 6', 'stroke-linecap': 'round' }, svg);
    const marks = K.s('g', {}, svg);
    const circle = K.s('circle', { fill: 'none', stroke: 'var(--fig-d)', 'stroke-width': 1.2, 'stroke-dasharray': '5 5' }, svg);
    const rhoLine = K.s('line', { stroke: 'var(--fig-d)', 'stroke-width': 1, 'stroke-dasharray': '3 4' }, svg);
    const vx = K.arrow(svg, 'vec-u', 1.4), vy = K.arrow(svg, 'vec-u', 1.4);
    vx.el.setAttribute('opacity', '.55'); vy.el.setAttribute('opacity', '.55');
    const v = K.arrow(svg, 'vec-u', 3);
    const gv = K.arrow(svg, 'vec-a', 2.2);
    const at = K.arrow(svg, 'vec-t', 2.6), an = K.arrow(svg, 'vec-n', 2.6);
    const ball = K.s('circle', { r: 8, fill: 'var(--fig-ink)' }, svg);
    const lv = K.label(svg, 'lbl-a', 'υ'), lg = K.label(svg, 'lbl-c', 'g'), lt = K.label(svg, 'lbl-b', 'aτ'), ln = K.label(svg, 'lbl-d', 'an');
    const info = K.label(svg, 'lbl-m', '');
    info.setAttribute('x', W - 14); info.setAttribute('y', 26); info.setAttribute('text-anchor', 'end');

    const show = K.readout(read, {
      t: 't =', vx: 'υx =', vy: 'υy =', v: '|υ| =', at: 'aτ =', an: 'an =', rho: 'ρ =',
    });

    let sTime;
    function geometry() {
      const a = (st.a * Math.PI) / 180;
      const T = (2 * st.v0 * Math.sin(a)) / G;
      const L = (st.v0 * st.v0 * Math.sin(2 * a)) / G;
      const Hm = (st.v0 * st.v0 * Math.sin(a) ** 2) / (2 * G);
      const scale = AW / ((st.v0 * st.v0) / G); // масштаб под самую дальнюю траекторию при этой скорости
      return { a, T, L, Hm, scale };
    }

    function draw() {
      const gm = geometry();
      const X = (x) => ML + x * gm.scale, Y = (y) => H - MB - y * gm.scale;
      ground.setAttribute('y1', Y(0)); ground.setAttribute('y2', Y(0));
      const vx0 = st.v0 * Math.cos(gm.a), vy0 = st.v0 * Math.sin(gm.a);
      const posAt = (t) => ({ x: vx0 * t, y: vy0 * t - (G * t * t) / 2 });

      let d = '';
      for (let i = 0; i <= 80; i++) { const p = posAt((gm.T * i) / 80); d += (i ? ' L ' : 'M ') + X(p.x).toFixed(1) + ' ' + Y(p.y).toFixed(1); }
      path.setAttribute('d', d);

      marks.innerHTML = '';
      if (st.marks) {
        for (let i = 0; i <= 10; i++) {
          const p = posAt((gm.T * i) / 10);
          K.s('circle', { cx: X(p.x), cy: Y(p.y), r: 3.2, fill: 'var(--fig-b)', opacity: .8 }, marks);
          K.s('line', { x1: X(p.x), x2: X(p.x), y1: Y(0) - 5, y2: Y(0) + 5, stroke: 'var(--fig-b)', 'stroke-width': 1.5 }, marks);
        }
      }

      const t = Math.min(st.t, gm.T);
      const p = posAt(t);
      const ux = vx0, uy = vy0 - G * t;
      const sp = Math.hypot(ux, uy);
      const bx = X(p.x), by = Y(p.y);
      ball.setAttribute('cx', bx); ball.setAttribute('cy', by);

      const kv = 170 / st.v0; // пикселей на 1 м/с
      v.set(bx, by, bx + ux * kv, by - uy * kv);
      vx.set(bx, by, bx + ux * kv, by); vy.set(bx, by, bx, by - uy * kv);
      lv.setAttribute('x', bx + ux * kv + 8); lv.setAttribute('y', by - uy * kv - 6);

      const ka = 7.2; // пикселей на 1 м/с²
      gv.set(bx, by, bx, by + G * ka);
      lg.setAttribute('x', bx + 8); lg.setAttribute('y', by + G * ka + 4);
      // касательное: проекция g на направление скорости; нормальное: остальное
      const tx = ux / sp, ty = uy / sp;
      const aTau = -G * ty;                 // aτ = −g·υy/υ
      const aN = (G * Math.abs(ux)) / sp;   // an = g·υx/υ
      at.set(bx, by, bx + aTau * tx * ka, by - aTau * ty * ka);
      const nx = -G * 0 - aTau * tx, ny = -G - aTau * ty; // g − aτ·τ (в мировых осях)
      an.set(bx, by, bx + nx * ka, by - ny * ka);
      lt.setAttribute('x', bx + aTau * tx * ka + (aTau * tx >= 0 ? 8 : -30)); lt.setAttribute('y', by - aTau * ty * ka - 6);
      ln.setAttribute('x', bx + nx * ka + 8); ln.setAttribute('y', by - ny * ka + 16);

      const rho = (sp * sp) / aN;
      if (st.rho && isFinite(rho)) {
        const nl = Math.hypot(nx, ny);
        const cx = bx + (nx / nl) * rho * gm.scale, cy = by - (ny / nl) * rho * gm.scale;
        circle.setAttribute('cx', cx); circle.setAttribute('cy', cy); circle.setAttribute('r', rho * gm.scale);
        rhoLine.setAttribute('x1', bx); rhoLine.setAttribute('y1', by); rhoLine.setAttribute('x2', cx); rhoLine.setAttribute('y2', cy);
        circle.setAttribute('visibility', 'visible'); rhoLine.setAttribute('visibility', 'visible');
      } else { circle.setAttribute('visibility', 'hidden'); rhoLine.setAttribute('visibility', 'hidden'); }

      info.textContent = `полёт ${K.f(gm.T)} с, высота ${K.f(gm.Hm, 1)} м, дальность ${K.f(gm.L, 1)} м`;
      show({
        t: `${K.f(t)} с`, vx: `${K.f(ux, 1)} м/с`, vy: `${K.f(uy, 1)} м/с`, v: `${K.f(sp, 1)} м/с`,
        at: `${K.f(aTau, 2)} м/с²`, an: `${K.f(aN, 2)} м/с²`, rho: isFinite(rho) ? `${K.f(rho, 1)} м` : '—',
      });
      if (sTime) {
        sTime.input.max = gm.T.toFixed(2);
        if (st.t > gm.T) st.t = gm.T;
        sTime.set(st.t.toFixed(2));
      }
    }

    let stop = () => {};
    K.slider(controls, { label: 'начальная скорость υ₀', min: 5, max: 30, step: 0.5, value: st.v0, show: (x) => `${K.f(x, 1)} м/с` }, (x) => { stop(); st.v0 = x; draw(); });
    K.slider(controls, { label: 'угол α', min: 5, max: 85, step: 1, value: st.a, show: (x) => `${x}°` }, (x) => { stop(); st.a = x; draw(); });
    sTime = K.slider(controls, { label: 'время t', min: 0, max: geometry().T.toFixed(2), step: 0.01, value: st.t, show: (x) => `${K.f(x)} с` }, (x) => { stop(); st.t = x; draw(); });
    K.button(buttons, 'Бросить', () => {
      stop();
      const T = geometry().T;
      stop = K.animate(Math.min(6000, Math.max(1500, T * 1000)), (k) => { st.t = k * T; sTime.set(st.t.toFixed(2)); draw(); });
    });
    const bm = K.button(buttons, 'Метки времени: вкл', () => { st.marks = !st.marks; bm.textContent = `Метки времени: ${st.marks ? 'вкл' : 'выкл'}`; draw(); });
    const br = K.button(buttons, 'Круг кривизны: выкл', () => { st.rho = !st.rho; br.textContent = `Круг кривизны: ${st.rho ? 'вкл' : 'выкл'}`; draw(); });
    draw();
  };
})(window);

// Протон или нейтрон летит в ядро: кулоновский барьер, ядерная яма, туннельная вероятность.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['proton-nucleus'] = function (el) {
    const W = 720, H = 400, X0 = 70, X1 = 690, Y0 = 190, YT = 36, YB = 366, MC = 938.272, HC = 197.327;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Дотянется ли ядерная сила',
      note: 'Высота шарика над осью — его полная энергия, а кривая показывает потенциальную. Там, где кривая выше шарика, классической частице дороги нет. Подбери энергию, чтобы протон упал в яму, потом пусти нейтрон с самой маленькой энергией. В ядре шарик опускается ниже нуля: частица захвачена, а лишнюю энергию унёс гамма-квант. Глубина ямы нарисована не в масштабе.',
      w: W, h: H, aria: 'Потенциальная энергия частицы возле ядра и её движение',
    });
    const st = { Z: 26, E: 3, q: 1 };
    const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; };
    const ln = (c, w, da) => K.s('path', Object.assign({ fill: 'none', stroke: `var(--fig-${c})`, 'stroke-width': w, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, da ? { 'stroke-dasharray': da } : {}), svg);
    const zone = K.s('rect', { x: X0, y: YT, height: YB - YT, fill: 'var(--fig-a)', 'fill-opacity': 0.08 }, svg);
    ln('ink', 2).setAttribute('d', `M${X0} ${YT - 14}V${YB + 8}M${X0} ${Y0}H${X1}`); put('энергия', X0 + 8, YT - 14, 'start'); put('расстояние до центра', X1, Y0 + 24, 'end'); put('0', X0 - 10, Y0 + 5, 'end'); put('−40 МэВ', X0 + 8, YB + 24, 'start');
    const cu = ln('c', 3.4), en = ln('d', 1.8, '6 6'), te = put('', X1 - 36, 0, 'end', 'lbl-d'), tb = put('', 0, 0, 'start', 'lbl-c'), tz = put('ядро', 0, YB - 12, 'middle', 'lbl-a'), tick = [0, 1].map(() => put('', 0, Y0 + 24)), tl = ln('soft', 1.6), ball = K.s('circle', { r: 11, stroke: 'var(--fig-bg, #050805)', 'stroke-width': 2 }, svg);
    const show = K.readout(read, { r: 'радиус касания', b: 'барьер', c: 'ближе не подойдёт', p: 'шанс пройти сквозь барьер' });
    const A = () => { let a = 2 * st.Z; for (let i = 0; i < 30; i++) a = st.Z * (2 + 0.015 * Math.cbrt(a) ** 2); return st.Z === 1 ? 1 : Math.round(a); };
    const R = () => 1.2 * (Math.cbrt(A()) + 1), B = () => st.q * 1.44 * st.Z / R(), rc = () => (st.q ? 1.44 * st.Z / st.E : 0), over = () => st.E >= B(), xm = () => Math.max(5 * R(), over() ? 0 : 1.35 * rc()), X = (r) => X0 + r / xm() * (X1 - X0), top = () => 1.2 * Math.max(B(), st.E, 1), Y = (e) => Y0 - e / top() * (Y0 - YT);
    const prob = () => { if (over()) return 1; const x = R() / rc(), G = 2 / HC * Math.sqrt(2 * MC * A() / (A() + 1) * st.E) * rc() * (Math.acos(Math.sqrt(x)) - Math.sqrt(x * (1 - x))); return Math.exp(-G); };
    const sup = (q) => String(q).replace(/-/g, '⁻').replace(/\d/g, (c) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[+c]), pf = (p) => { if (p >= 1) return 'идёт поверху'; if (p >= 0.01) return `${K.f(100 * p, p > 0.1 ? 0 : 1)} %`; const e = Math.floor(Math.log10(p)); return `${K.f(p / 10 ** e, 1)}·10${sup(e)}`; };
    let r = null, stop = null, s = 1;
    function draw() {
      const a = R(), xr = X(a), b = B(); zone.setAttribute('width', xr - X0); tz.setAttribute('x', Math.max(X0 + 26, (X0 + xr) / 2));
      let d = `M${X0} ${YB}H${(xr - 5).toFixed(1)}Q${xr.toFixed(1)} ${YB} ${xr.toFixed(1)} ${YB - 14}V${Y(b).toFixed(1)}`; for (let x = xr; x <= X1; x += 5) d += `L${x.toFixed(1)} ${Y(st.q * 1.44 * st.Z / ((x - X0) / (X1 - X0) * xm())).toFixed(1)}`; cu.setAttribute('d', d);
      en.setAttribute('d', `M${X0} ${Y(st.E).toFixed(1)}H${X1}`); te.setAttribute('y', Y(st.E) - 9); te.textContent = `энергия ${K.f(st.E, 1)} МэВ`; tb.setAttribute('x', xr + 14); tb.setAttribute('y', Math.max(YT + 2, Y(b) - 4)); tb.textContent = st.q && Math.abs(Y(b) - Y(st.E)) > 26 ? `барьер ${K.f(b, 1)}` : '';
      const m = xm(), step = [2, 5, 10, 20, 50, 100, 200].find((q) => m / q < 3.6) || 400; let k = ''; tick.forEach((t, i) => { const q = (i + 1) * step, x = X(q); t.textContent = x < X1 - 290 ? `${q} фм` : ''; t.setAttribute('x', x); k += `M${x} ${Y0 - 5}v10`; }); tl.setAttribute('d', k);
      const x = r === null ? X1 - 14 : X(r), inside = r !== null && r < a; ball.setAttribute('cx', x); ball.setAttribute('cy', inside ? Y0 + 35 : Y(st.E)); ball.setAttribute('fill', st.q ? 'var(--fig-c)' : 'var(--fig-b)');
      show({ r: `${K.f(a, 1)} фм`, b: st.q ? `${K.f(b, 2)} МэВ` : 'нет', c: over() ? 'войдёт в ядро' : `${K.f(rc(), 1)} фм`, p: st.q ? pf(prob()) : 'барьера нет' });
    }
    const halt = () => { if (stop) stop(); stop = null; };
    function run() {
      halt(); r = xm() * 0.98; s = -1; let last = 0; const v0 = xm() / 1.7;
      stop = K.animate(5200, (k) => { const n = Math.floor(k * 1040); for (; last < n; last++) { if (r < R() && s < 0 && over()) { r = Math.max(R() * 0.45, r - v0 * 0.005 * 0.8); if (r <= R() * 0.46) s = 0; continue; } if (!s) continue; const w = st.E - st.q * 1.44 * st.Z / r; if (w <= 0 && s < 0) s = 1; r = Math.min(xm() * 0.98, r + s * v0 * 0.005 * Math.sqrt(Math.max(0.004, w / st.E))); } draw(); }, () => { stop = null; });
    }
    const set = (f) => (x) => { f(x); halt(); r = null; draw(); };
    K.slider(controls, { label: 'протонов в ядре', min: 1, max: 92, step: 1, value: st.Z, show: (x) => K.f(x, 0) }, set((x) => { st.Z = x; }));
    K.slider(controls, { label: 'энергия частицы', min: 0.5, max: 18, step: 0.1, value: st.E, show: (x) => `${K.f(x, 1)} МэВ` }, set((x) => { st.E = x; }));
    K.button(buttons, 'Пустить', run); const b = K.button(buttons, 'Взять нейтрон', () => { st.q = 1 - st.q; b.textContent = st.q ? 'Взять нейтрон' : 'Взять протон'; halt(); r = null; draw(); }); draw();
  };
})(window);

// Из состояния 1 в состояние 2 разными путями: площадь меняется, ΔU нет.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['pv-path'] = function (el) {
    const W = 720, H = 420, GX = 80, GY = 360, KX = 74, KY = 0.78, P1 = 100, V1 = 2, P2 = 200, V2 = 6;
    const { svg, controls, read, buttons } = K.frame(el, {
      title: 'Один старт, один финиш, разные дороги',
      note: 'Газ идёт из точки 1 в точку 2: сначала меняем давление, потом расширяем, потом опять меняем давление. Двигай среднюю полку. Предскажи, что изменится: работа, теплота или ΔU? Где работа самая маленькая?',
      w: W, h: H, aria: 'Диаграмма давление — объём с ломаным путём между двумя точками, площадь под путём закрашена',
    });
    const st = { p: 300, k: 1 }, X = (v) => GX + v * KX, Y = (p) => GY - p * KY;
    const s = (d, w, c = '--fig-ink', dash = '') => K.s('path', { d, fill: 'none', stroke: `var(${c})`, 'stroke-width': w, 'stroke-dasharray': dash, 'stroke-linejoin': 'round' }, svg);
    const put = (cls, t, x, y, a = 'start') => { const l = K.label(svg, cls, t); l.setAttribute('x', x); l.setAttribute('y', y); l.setAttribute('text-anchor', a); return l; };
    const area = K.s('path', { d: '', fill: 'var(--fig-b)', 'fill-opacity': 0.25 }, svg);
    s(`M${GX} 24V${GY}H${GX + 560}`, 2); put('lbl-m', 'p, кПа', GX + 12, 34); put('lbl-m', 'V, л', GX + 560, GY + 44, 'end');
    for (const v of [2, 4, 6]) { s(`M${X(v)} ${GY - 4}v8`, 2); put('lbl-m', String(v), X(v), GY + 24, 'middle'); }
    for (const p of [100, 200, 300, 400]) { s(`M${GX - 4} ${Y(p)}h8`, 2); put('lbl-m', String(p), GX - 12, Y(p) + 6, 'end'); }
    s(`M${X(V1)} ${Y(P1)}L${X(V2)} ${Y(P2)}`, 1.6, '--fig-soft', '5 6');
    const way = s('', 4, '--fig-a'), run = K.s('circle', { r: 9, fill: 'var(--fig-a)' }, svg);
    for (const [v, p, n, dx, dy] of [[V1, P1, '1', -20, 22], [V2, P2, '2', 16, 6]]) { K.s('circle', { cx: X(v), cy: Y(p), r: 7, fill: 'var(--fig-c)' }, svg); put('lbl-f', n, X(v) + dx, Y(p) + dy); }
    const la = put('lbl-m', 'площадь = работа', X(4), GY - 16, 'middle'); la.setAttribute('opacity', 0.9);
    const show = K.readout(read, { A: 'работа A', U: 'ΔU (двухатомный)', Q: 'теплота Q' });
    function at(k) { const pts = [[V1, P1], [V1, st.p], [V2, st.p], [V2, P2]], L = pts.slice(1).map((q, i) => Math.hypot((q[0] - pts[i][0]) * KX, (q[1] - pts[i][1]) * KY)); let d = k * (L[0] + L[1] + L[2]), i = 0; while (i < 2 && d > L[i]) { d -= L[i]; i++; } const u = L[i] ? Math.min(1, d / L[i]) : 0; return { i, v: pts[i][0] + (pts[i + 1][0] - pts[i][0]) * u, p: pts[i][1] + (pts[i + 1][1] - pts[i][1]) * u, pts }; }
    function draw() {
      const c = at(st.k), done = c.pts.slice(0, c.i + 1).concat([[c.v, c.p]]);
      way.setAttribute('d', done.map(([v, p], i) => `${i ? 'L' : 'M'}${X(v).toFixed(1)} ${Y(p).toFixed(1)}`).join('')); run.setAttribute('cx', X(c.v)); run.setAttribute('cy', Y(c.p));
      area.setAttribute('d', c.i ? `M${X(V1)} ${GY}V${Y(st.p)}H${X(c.v)}V${GY}Z` : ''); const A = c.i ? st.p * (c.v - V1) : 0, U = 2.5 * (c.p * c.v - P1 * V1);
      show({ A: `${K.f(A, 0)} Дж`, U: `${K.f(U, 0)} Дж`, Q: `${K.f(A + U, 0)} Дж` });
    }
    let stop = () => {};
    K.slider(controls, { label: 'давление полки', min: 20, max: 400, step: 20, value: st.p, show: (x) => `${K.f(x, 0)} кПа` }, (x) => { stop(); st.p = x; st.k = 1; draw(); });
    K.button(buttons, 'Пройти путь', () => { stop(); stop = K.animate(5000, (k) => { st.k = k; draw(); }); });
    draw();
  };
})(window);

// Собери адрон из кварков: заряд, барионный заряд, странность, имя частицы; попытка оторвать кварк.
(function (g) {
  'use strict';
  const K = g.DemoKit, A = '\u0303';
  /* u, d, s — кварки, U, D, S — антикварки; заряд и странность в третях и единицах */
  const Q = { u: 2, d: -1, s: -1, U: -2, D: 1, S: 1 }, ST = { u: 0, d: 0, s: -1, U: 0, D: 0, S: 1 };
  const N = { duu: ['протон', 938], ddu: ['нейтрон', 940], uuu: ['Δ⁺⁺, живёт 10⁻²³ с', 1232], ddd: ['Δ⁻, живёт 10⁻²³ с', 1232], dsu: ['гиперон Λ', 1116], suu: ['гиперон Σ⁺', 1189], dds: ['гиперон Σ⁻', 1197], ssu: ['гиперон Ξ⁰', 1315], dss: ['гиперон Ξ⁻', 1322], sss: ['гиперон Ω⁻', 1672], Du: ['пион π⁺', 140], Ud: ['пион π⁻', 140], Uu: ['пион π⁰', 135], Dd: ['пион π⁰', 135], Su: ['каон K⁺', 494], Us: ['каон K⁻', 494], Sd: ['каон K⁰', 498], Ds: ['анти-K⁰', 498], Ss: ['φ-мезон', 1019] };
  const show3 = (n) => { const s = n < 0 ? '−' : '', a = Math.abs(n); return a % 3 ? `${s}${a}/3` : `${s}${a / 3}`; }, name = (c) => (c === c.toUpperCase() ? c.toLowerCase() + A : c);
  g.DEMOS['quark-builder'] = function (el) {
    const W = 720, H = 340, CX = 220, CY = 170;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Собери частицу из кварков',
      note: 'Цвет кружка показывает «цвет» кварка, а не его вид. Сначала собери протон и нейтрон. Потом найди частицу с зарядом +1 из двух деталей. Попробуй набор из двух кварков или трёх, где один антикварк. А потом оторви кварк от готовой частицы и посмотри, что получится.',
      w: W, h: H, aria: 'Кварки внутри частицы и сумма их зарядов',
    });
    const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; };
    const ringE = K.s('circle', { cx: CX, cy: CY, r: 118, fill: 'var(--fig-soft)', 'fill-opacity': 0.08, stroke: 'var(--fig-soft)', 'stroke-width': 1.8, 'stroke-dasharray': '5 7' }, svg), ring2 = K.s('circle', { cx: 0, cy: CY, r: 62, fill: 'var(--fig-soft)', 'fill-opacity': 0.08, stroke: 'var(--fig-soft)', 'stroke-width': 1.8, 'stroke-dasharray': '5 7', opacity: 0 }, svg), glu = K.s('path', { fill: 'none', stroke: 'var(--fig-ink)', 'stroke-width': 2.4, 'stroke-opacity': 0.7, 'stroke-linejoin': 'round' }, svg), box = K.s('g', {}, svg), title = put('', 0, 0, 'start', 'lbl-ink'), sum = put('', 0, 0, 'start', 'lbl-d'), why = put('', 0, 0, 'start');
    const show = K.readout(read, { q: 'электрический заряд', b: 'барионный заряд', s: 'странность', m: 'масса' }); let L = ['u', 'u', 'd'], stop = null, tear = null;
    const kind = (l) => { const a = l.filter((c) => c === c.toUpperCase()).length, n = l.length; return n === 3 && (a === 0 || a === 3) ? 'барион' : n === 2 && a === 1 ? 'мезон' : null; }, find = (l) => { const k = l.slice().sort().join(''); if (N[k]) return N[k]; const v = l.map((c) => (c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase())).sort().join(''); return N[v] ? [/^(протон|нейтрон)/.test(N[v][0]) ? `анти${N[v][0]}` : `античастица: ${N[v][0].split(',')[0]}`, N[v][1]] : null; };
    const spring = (p0, q, a, t0 = 35, t1 = 35) => { const L0 = Math.hypot(q[0] - p0[0], q[1] - p0[1]), l = L0 - t0 - t1; if (l < 4) return ''; const u = (q[0] - p0[0]) / L0, v = (q[1] - p0[1]) / L0, p = [p0[0] + u * t0, p0[1] + v * t0], n = Math.max(24, Math.round(l / 2.5)); let d = ''; for (let i = 0; i <= n; i++) { const k = i / n, w = a * Math.sin(k * Math.max(6, l / 13) * Math.PI); d += `${i ? 'L' : 'M'}${(p[0] + u * l * k - v * w).toFixed(1)} ${(p[1] + v * l * k + u * w).toFixed(1)}`; } return d; };
    const place = (n) => (n === 3 ? [[CX - 62, CY + 38], [CX + 62, CY + 38], [CX, CY - 66]] : n === 2 ? [[CX - 60, CY], [CX + 60, CY]] : [[CX, CY]]);
    function quark(c, p, col) { const an = c === c.toUpperCase(); K.s('circle', { cx: p[0], cy: p[1], r: 33, fill: `var(--fig-${col})`, 'fill-opacity': an ? 0.12 : 0.55, stroke: `var(--fig-${col})`, 'stroke-width': 3, 'stroke-dasharray': an ? '7 5' : 'none' }, box); const t = K.label(box, 'lbl-ink', name(c)); t.setAttribute('x', p[0]); t.setAttribute('y', p[1] - 4); t.style.fontSize = '20px'; t.setAttribute('text-anchor', 'middle'); const q = K.label(box, 'lbl-ink', (Q[c] > 0 ? '+' : '') + show3(Q[c])); q.setAttribute('x', p[0]); q.setAttribute('y', p[1] + 17); q.style.fontSize = '20px'; q.setAttribute('text-anchor', 'middle'); }
    function draw() {
      box.textContent = ''; const col = ['c', 'a', 'b'], n = L.length, k = kind(L), P = place(n); let d = ''; ring2.setAttribute('opacity', 0); ringE.setAttribute('stroke', k ? 'var(--fig-a)' : 'var(--fig-soft)'); const tx = tear ? 24 : 400; title.setAttribute('x', tx); sum.setAttribute('x', tx); why.setAttribute('x', tx); title.setAttribute('y', tear ? 26 : 120); sum.setAttribute('y', tear ? 326 : 156); why.setAttribute('y', tear ? 326 : 192);
      if (tear) { const e = tear.k, x = CX + 50 + 380 * Math.min(1, e / 0.6), br = e > 0.6, nw = tear.n, li = n - 1, base = n === 3 ? [[CX - 50, CY - 60], [CX - 50, CY + 60]] : [[CX - 50, CY]]; base.forEach((p, i) => quark(L[i], p, n === 3 ? col[i] : col[0])); if (n === 3) d += spring(base[0], base[1], 5); const c0 = n === 3 ? [CX - 50, CY] : base[0]; if (!br) { d += spring([c0[0], CY], [x, CY], 6, n === 3 ? 0 : 31); quark(L[li], [x, CY], n === 3 ? col[2] : col[0]); } else { const u = Math.min(1, (e - 0.6) / 0.25), m = CX + 215, a = m + (CX + 50 - m) * u, b = m + (x - 100 - m) * u; d += spring([c0[0], CY], [a, CY], 6, n === 3 ? 0 : 31) + spring([b, CY], [x, CY], 6); quark(nw[0], [a, CY], n === 3 ? col[2] : col[0]); quark(nw[1], [b, CY], n === 3 ? col[2] : col[0]); quark(L[li], [x, CY], n === 3 ? col[2] : col[0]); ring2.setAttribute('cx', (b + x) / 2); ring2.setAttribute('r', 96); ring2.setAttribute('opacity', u); } title.textContent = br ? 'Струна порвалась, родилась новая пара' : 'Струна растягивается, энергия растёт'; sum.textContent = ''; why.textContent = br ? 'Вместо свободного кварка вылетел мезон' : ''; glu.setAttribute('d', d || 'M-9 -9'); return; }
      P.forEach((p, i) => { if (n > 1 && (n > 2 || i === 0)) d += spring(p, P[(i + 1) % n], 6); }); glu.setAttribute('d', d || 'M-9 -9'); L.forEach((c, i) => quark(c, P[i], n === 2 && k ? 'c' : col[i]));
      const q = L.reduce((a, c) => a + Q[c], 0), b = L.reduce((a, c) => a + (c === c.toUpperCase() ? -1 : 1), 0), s = L.reduce((a, c) => a + ST[c], 0), f = k ? find(L) : null; title.textContent = !n ? 'Добавь кварк' : f ? f[0] : 'Такой частицы нет'; sum.textContent = n ? `${L.map((c, i) => (Q[c] < 0 ? (i ? ' − ' : '−') : i ? ' + ' : '') + show3(Math.abs(Q[c]))).join('')} = ${show3(q)}` : ''; why.textContent = !n || f ? (k || '') : n === 1 ? 'один кварк не живёт' : 'цвета не гасятся'; show({ q: show3(q), b: show3(b), s: String(s).replace('-', '−'), m: f ? `${f[1]} МэВ` : '—' });
    }
    const halt = () => { if (stop) stop(); stop = null; tear = null; }, add = (c) => { halt(); if (L.length >= 3) L = []; L.push(c); draw(); };
    ['u', 'd', 's', 'U', 'D', 'S'].forEach((c) => K.button(buttons, c === c.toUpperCase() ? `анти-${c.toLowerCase()}` : c, () => add(c))); K.button(buttons, 'Очистить', () => { halt(); L = []; draw(); }); K.button(buttons, 'Протон', () => { halt(); L = ['u', 'u', 'd']; draw(); });
    K.button(buttons, 'Оторвать кварк', () => { halt(); if (!kind(L)) { L = ['u', 'u', 'd']; draw(); } const an = L[L.length - 1] === L[L.length - 1].toUpperCase(); tear = { k: 0, n: an ? ['D', 'd'] : ['d', 'D'] }; stop = K.animate(5200, (k) => { tear.k = k; draw(); }, () => { stop = null; }); }); draw();
  };
})(window);

// Гонка с горки: брусок без трения, шар, диск и обруч. При малом трении круглые тела начинают проскальзывать.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  const G = 9.81, L = 4;                                               // м/с², длина спуска, м

  g.DEMOS.race = function (el) {
    const W = 720, H = 430, KX = 134, R = 17, X0 = 70, Y0 = 56, GAP = 56;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Кто быстрее скатится',
      note: 'У круглых тел одинаковые масса и радиус. Угадай порядок на финише и нажми «Старт». Потом сделай склон круче, а трение меньше: сначала сорвётся в проскальзывание обруч.',
      w: W, h: H, aria: 'Четыре параллельных склона: по ним съезжают брусок, шар, диск и обруч',
    });
    const st = { a: 15, mu: 0.3, t: 0 };
    const KIND = [['брусок', 0], ['шар', 0.4], ['диск', 0.5], ['обруч', 1]];
    const lanes = KIND.map(([, k], i) => {
      const road = K.s('line', { stroke: 'var(--fig-ink)', 'stroke-width': 2 }, svg), fin = K.s('line', { stroke: 'var(--fig-a)', 'stroke-width': 3 }, svg), body = K.s('g', { stroke: 'var(--fig-ink)', 'stroke-width': 2.2 }, svg);
      if (!k) K.s('rect', { x: -19, y: -9, width: 38, height: 24, rx: 3, fill: 'var(--fig-soft)', 'fill-opacity': .6 }, body);
      else { K.s('circle', { r: R - 1, fill: k === 1 ? 'none' : 'var(--fig-d)', 'fill-opacity': k === 0.4 ? .75 : .4, 'stroke-width': k === 1 ? 5 : 2.2 }, body); K.s('path', { d: `M0 0L${R - 3} 0` }, body); }
      const res = K.label(svg, '', '');
      return { k, i, road, fin, body, res };
    });
    const show = K.readout(read, { s: 'шар', d: 'диск', o: 'обруч' });
    const calc = (k) => { const a = (st.a * Math.PI) / 180, s = Math.sin(a), c = Math.cos(a); if (!k) return { acc: G * s, eps: 0, slip: false }; const slip = Math.tan(a) > (st.mu * (1 + k)) / k + 1e-9; return slip ? { acc: G * (s - st.mu * c), eps: (st.mu * G * c) / k, slip } : { acc: (G * s) / (1 + k), eps: (G * s) / (1 + k), slip }; };
    function draw() {
      const a = (st.a * Math.PI) / 180, ux = Math.cos(a), uy = Math.sin(a), len = L * KX;
      const out = lanes.map((q) => {
        const m = calc(q.k), y0 = Y0 + q.i * GAP, T = Math.sqrt((2 * L) / m.acc), t = Math.min(st.t, T), s = (m.acc * t * t) / 2, turn = ((m.eps * t * t) / 2) * KX / R;
        q.road.setAttribute('x1', X0 - 30 * ux); q.road.setAttribute('y1', y0 - 30 * uy); q.road.setAttribute('x2', X0 + (len + 24) * ux); q.road.setAttribute('y2', y0 + (len + 24) * uy);
        q.fin.setAttribute('x1', X0 + len * ux); q.fin.setAttribute('y1', y0 + len * uy); q.fin.setAttribute('x2', X0 + len * ux + 14 * uy); q.fin.setAttribute('y2', y0 + len * uy - 14 * ux);
        const h = q.k ? R : 16, x = X0 + s * KX * ux + h * uy, y = y0 + s * KX * uy - h * ux;
        q.body.setAttribute('transform', `translate(${x} ${y}) rotate(${st.a + (q.k ? (turn * 57.2958) % 360 : 0)})`);
        q.res.setAttribute('x', X0 + (len + 30) * ux); q.res.setAttribute('y', y0 + (len + 30) * uy); q.res.textContent = `${KIND[q.i][0]}${st.t >= T ? ` ${K.f(T, 2)} с` : ''}`; q.res.setAttribute('class', q.i ? 'lbl-d' : 'lbl-m');
        return m;
      });
      const w = (m) => `${K.f(m.acc, 2)} м/с²${m.slip ? ', скользит' : ''}`;
      show({ s: w(out[1]), d: w(out[2]), o: w(out[3]) });
    }
    let stop = () => {};
    const on = (key) => (x) => { stop(); st[key] = x; st.t = 0; draw(); };
    K.slider(controls, { label: 'угол склона α', min: 5, max: 20, step: 1, value: st.a, show: (x) => `${x}°` }, on('a'));
    K.slider(controls, { label: 'трение μ', min: 0.05, max: 0.4, step: 0.05, value: st.mu, show: (x) => K.f(x) }, on('mu'));
    K.button(buttons, 'Старт', () => { stop(); const T = Math.max(...KIND.map(([, k]) => Math.sqrt((2 * L) / calc(k).acc))) + 0.1; stop = K.animate(T * 1300, (k) => { st.t = k * T; draw(); }); });
    K.button(buttons, 'Сначала', () => { stop(); st.t = 0; draw(); });
    draw();
  };
})(window);

// Приёмник: три станции, контур с переменной ёмкостью. Видна резонансная кривая и отклик на каждую станцию.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['radio-tune'] = function (el) {
    const W = 720, H = 430, X0 = 70, X1 = 690, Y0 = 330, HM = 270, F0 = 700, F1 = 1100, L = 2e-4;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Поймай станцию',
      note: 'Три станции вещают на 800, 900 и 990 кГц с одинаковой силой. Крути ёмкость и настройся на среднюю. Потом уменьшай добротность и следи, с какого момента соседи начинают мешать.',
      w: W, h: H, aria: 'Резонансная кривая контура и отклик на три радиостанции',
    });
    const FS = [800, 900, 990], NM = ['А', 'Б', 'В'], st = { C: 180, Q: 60 }, X = (f) => X0 + (f - F0) / (F1 - F0) * (X1 - X0);
    const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; };
    const wire = (d, c = 'ink', w = 3) => K.s('path', { d, fill: 'none', stroke: `var(--fig-${c})`, 'stroke-width': w }, svg);
    wire(`M${X0} ${Y0 - HM - 12}V${Y0}H${X1 + 14}`, 'soft', 2); [700, 800, 900, 1000, 1100].forEach((f) => { wire(`M${X(f)} ${Y0}v7`, 'soft', 2); put(String(f), X(f), Y0 + 28); }); put('частота, кГц', X1 + 10, Y0 + 54, 'end'); put('во сколько раз больше ЭДС', X0 + 10, 26, 'start'); [50, 100].forEach((v) => { const y = Y0 - v / 120 * HM; wire(`M${X0} ${y}H${X1}`, 'soft', 1).setAttribute('stroke-dasharray', '4 7'); put(String(v), X0 - 8, y + 6, 'end'); });
    const cv = wire('', 'b', 3), bars = FS.map((f, i) => { const r = K.s('rect', { x: X(f) - 9, width: 18, fill: 'var(--fig-a)' }, svg); put(NM[i], X(f), Y0 + 54, 'middle', 'lbl-a'); return r; }), vals = FS.map(() => put('', 0, 0, 'middle', 'lbl-a'));
    const show = K.readout(read, { f: 'контур настроен на', d: 'ширина пика', h: 'в наушниках' });
    function draw() {
      const f0 = 1 / (2 * Math.PI * Math.sqrt(L * st.C * 1e-12)) / 1000, U = (f) => { const x = f / f0; return 1 / Math.sqrt((1 - x * x) ** 2 + (x / st.Q) ** 2); }, Y = (u) => Y0 - u / 120 * HM;
      let d = ''; for (let n = 0; n <= 800; n++) { const f = F0 + (F1 - F0) * n / 800; d += `${n ? 'L' : 'M'}${X(f).toFixed(1)} ${Y(U(f)).toFixed(1)}`; } cv.setAttribute('d', d);
      const u = FS.map(U); u.forEach((v, i) => { bars[i].setAttribute('y', Y(v)); bars[i].setAttribute('height', Y0 - Y(v)); vals[i].setAttribute('y', Math.max(48, Y(v) - 10)); vals[i].textContent = K.f(v, 0); vals[i].setAttribute('text-anchor', FS[i] < f0 ? 'end' : 'start'); vals[i].setAttribute('x', X(FS[i]) + (FS[i] < f0 ? -14 : 14)); });
      const o = [0, 1, 2].sort((a, b) => u[b] - u[a]), k = u[o[0]] / u[o[1]];
      show({ f: `${K.f(f0, 0)} кГц`, d: `${K.f(f0 / st.Q, 0)} кГц`, h: u[o[0]] < 0.35 * st.Q ? 'почти тишина' : k > 5 ? `станция ${NM[o[0]]}, чисто` : `станция ${NM[o[0]]}, мешает ${NM[o[1]]}` });
    }
    let stop = () => {}; const s = K.slider(controls, { label: 'ёмкость', min: 105, max: 255, step: 0.5, value: st.C, show: (x) => `${K.f(x, 1)} пФ` }, (x) => { stop(); st.C = x; draw(); }); K.slider(controls, { label: 'добротность', min: 10, max: 120, step: 5, value: st.Q, show: (x) => K.f(x, 0) }, (x) => { stop(); st.Q = x; draw(); });
    K.button(buttons, 'Прокрутить ручку', () => { stop(); stop = K.animate(9000, (k) => { st.C = 255 - 150 * k; s.set(st.C); draw(); }); }); draw();
  };
})(window);

// Перемычка на рельсах, замкнутых на сопротивление: тянут постоянной силой или толкнули. m·dυ/dt = F − (Bl)²υ/R.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['rail-brake'] = function (el) {
    const W = 720, H = 440, Y1 = 40, Y2 = 180, X0 = 110, X1 = 660, GX = 70, GY = 412, GW = 590, GH = 150, TM = 6, m = 0.2, l = 0.5; // кг, м; график до 6 с
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Перемычку тянут, поле тормозит',
      note: 'Кнопка «Тянуть»: постоянная сила 0,2 Н. Кнопка «Толкнуть»: начальная скорость 3 м/с и больше никакой силы. Рельсы длинные: доехав до края, перемычка снова появляется слева. Пунктир: предельная скорость. Предскажи: что будет при выключенном поле? При каком сопротивлении перемычка затормозится быстрее?',
      w: W, h: H, aria: 'Перемычка на рельсах в магнитном поле и график скорости',
    });
    const st = { B: 0.6, R: 0.4, mode: 'pull', t: 0 };
    const put = (t, x, y, a = 'middle') => { const q = K.label(svg, 'lbl-m', t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); [['paint-order', 'stroke'], ['stroke', 'var(--fig-bg)'], ['stroke-width', 5], ['stroke-linejoin', 'round']].forEach(([k, v]) => q.setAttribute(k, v)); return q; };
    let d = ''; for (let y = Y1 + 25; y < Y2; y += 45) for (let x = X0 + 40; x < X1; x += 52) d += `M${x - 5} ${y - 5}l10 10m-10 0l10 -10`; const cr = K.s('path', { d, stroke: 'var(--fig-soft)', 'stroke-width': 1.8, fill: 'none' }, svg);
    K.s('path', { d: `M${X0 - 40} ${Y1 + 44}V${Y1}H${X1 + 20}M${X0 - 40} ${Y2 - 44}V${Y2}H${X1 + 20}`, fill: 'none', stroke: 'var(--fig-ink)', 'stroke-width': 4 }, svg); const lamp = K.s('rect', { x: X0 - 52, y: Y1 + 44, width: 24, height: Y2 - Y1 - 88, stroke: 'var(--fig-d)', 'stroke-width': 2.4, fill: 'var(--fig-d)' }, svg); put('R', X0 - 66, (Y1 + Y2) / 2 + 6, 'end');
    const bar = K.s('path', { stroke: 'var(--fig-c)', 'stroke-width': 9, 'stroke-linecap': 'round' }, svg), paint = (c, w) => { const a = K.arrow(svg, '', w); a.el.querySelector('line').style.stroke = `var(--fig-${c})`; a.el.querySelector('polygon').style.fill = `var(--fig-${c})`; return a; }, vI = paint('c', 3), vF = paint('b', 3.6), vA = paint('a', 3.6), nI = put('I', 0, 0, 'end'), nF = put('F', 0, 0), nA = put('Fₐ', 0, 0);
    K.s('path', { d: `M${GX} ${GY - GH - 10}V${GY}H${GX + GW + 14}`, fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 2 }, svg); put('υ, м/с', GX + 8, GY - GH - 2, 'start'); put('t, с', GX + GW + 14, GY - 10, 'end'); [1, 2, 3, 4, 5].forEach((v) => put(v, GX + v / TM * GW, GY + 22)); const yt = [1, 2].map(() => put('', GX - 8, 0, 'end'));
    const cv = K.s('path', { fill: 'none', stroke: 'var(--fig-b)', 'stroke-width': 3.4 }, svg), lim = K.s('path', { stroke: 'var(--fig-d)', 'stroke-width': 2.4, 'stroke-dasharray': '8 6' }, svg), pt = K.s('circle', { r: 7, fill: 'var(--fig-ink)' }, svg), show = K.readout(read, { v: 'скорость', i: 'ток', f: 'сила Ампера', p: 'нагрев' });
    const F = () => (st.mode === 'pull' ? 0.2 : 0), b = () => (st.B * l) ** 2 / st.R, V = (t) => { const k = b(), v0 = st.mode === 'pull' ? 0 : 3; if (k < 1e-9) return v0 + F() / m * t; const c = F() / k; return c + (v0 - c) * Math.exp(-k * t / m); }, S = (t) => { const n = 200; let s = 0; for (let i = 0; i < n; i++) s += V((i + 0.5) * t / n) * t / n; return s; };
    function draw(t) {
      st.t = t; const v = V(t), I = st.B * l * v / st.R, fa = I * st.B * l, top = st.mode === 'pull' ? (V(TM) > 3.2 ? 8 : 4) : 4, Y = (q) => GY - q / top * GH, x = X0 + ((S(t) / 1.2) % 1) * (X1 - X0 - 60), ym = (Y1 + Y2) / 2; bar.setAttribute('d', `M${x} ${Y1}V${Y2}`); cr.setAttribute('stroke-opacity', st.B); lamp.setAttribute('fill-opacity', Math.min(1, 0.08 + I * I * st.R / 0.7).toFixed(2));
      if (I > 0.02) { const L = 24 + Math.min(40, I * 20); vI.set(x - 16, ym + L / 2, x - 16, ym - L / 2); nI.setAttribute('x', x - 24); nI.setAttribute('y', ym + 6); nI.textContent = 'I'; } else { vI.hide(); nI.textContent = ''; }
      const ar = (a, n, q, y, s, tx) => { if (q > 0.004) { const L = Math.min(110, 14 + q * 330); a.set(x + s * 8, y, x + s * (8 + L), y); n.setAttribute('x', x + s * (8 + L / 2)); n.setAttribute('y', y - 10); n.textContent = tx; } else { a.hide(); n.textContent = ''; } }; ar(vF, nF, F(), Y1 + 34, 1, 'F'); ar(vA, nA, fa, Y2 - 18, -1, 'Fₐ');
      let c = ''; for (let i = 0; i <= 160; i++) { const q = t * i / 160; c += `${i ? 'L' : 'M'}${(GX + q / TM * GW).toFixed(1)} ${Y(V(q)).toFixed(1)}`; } cv.setAttribute('d', c); pt.setAttribute('cx', GX + t / TM * GW); pt.setAttribute('cy', Y(v)); const k = b(), vm = k > 1e-9 ? F() / k : 1e9; lim.setAttribute('d', st.mode === 'pull' && vm < top ? `M${GX} ${Y(vm)}H${GX + GW}` : 'M0 0'); yt.forEach((n, i) => { const q = top * (i + 1) / 2; n.textContent = q; n.setAttribute('y', Y(q) + 6); });
      show({ v: `${K.f(v, 2)} м/с`, i: `${K.f(I, 2)} А`, f: `${K.f(fa, 3)} Н`, p: `${K.f(I * I * st.R, 3)} Вт` });
    }
    let stop = () => {}; const go = (mode) => () => { stop(); st.mode = mode; stop = K.animate(6000, (k) => draw(TM * k)); };
    K.slider(controls, { label: 'поле', min: 0, max: 1, step: 0.1, value: st.B, show: (x) => (x ? `${K.f(x, 1)} Тл` : 'выключено') }, (x) => { stop(); st.B = x; draw(TM); }); K.slider(controls, { label: 'сопротивление', min: 0.1, max: 2, step: 0.1, value: st.R, show: (x) => `${K.f(x, 1)} Ом` }, (x) => { stop(); st.R = x; draw(TM); });
    K.button(buttons, 'Тянуть', go('pull')); K.button(buttons, 'Толкнуть', go('push')); draw(TM);
  };
})(window);

// RC-фильтр: на входе медленный сигнал и быстрая помеха, на выходе то, что осталось. Выход можно снять с конденсатора или с резистора.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['rc-filter'] = function (el) {
    const W = 720, H = 470, GX = 60, GW = 630, Y1 = 130, Y2 = 336, A = 58, TM = 20, F1 = 100, F2 = 2000; // мс, Гц
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Убери свист',
      note: 'На входе звук 100 Гц и свист 2000 Гц, вдвое слабее. Подбери R и C так, чтобы свист почти пропал, а звук уцелел. Потом сними напряжение с резистора и проверь, что останется.',
      w: W, h: H, aria: 'Сигнал на входе и на выходе фильтра',
    });
    const st = { R: 1, C: 100, hp: false }, put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; };
    const wire = (d, c = 'ink', w = 3) => K.s('path', { d, fill: 'none', stroke: `var(--fig-${c})`, 'stroke-width': w }, svg);
    [Y1, Y2].forEach((y) => wire(`M${GX} ${y - 88}V${y + 88}M${GX} ${y}H${GX + GW + 14}`, 'soft', 2)); put('вход', GX + 12, Y1 - 100, 'start', 'lbl-c'); const oL = put('', GX + 12, Y2 - 100, 'start', 'lbl-a'); [5, 10, 15, 20].forEach((v) => put(String(v), GX + v / TM * GW, Y2 + 112)); put('t, мс', GX + 60, Y2 + 112);
    const cI = wire('', 'c', 2.6), cO = wire('', 'a', 2.8), show = K.readout(read, { g: 'граничная частота', a: 'осталось от звука', b: 'осталось от свиста' });
    const plot = (el2, y, f) => { let d = ''; for (let n = 0; n <= 1400; n++) { const t = TM * n / 1400; d += `${n ? 'L' : 'M'}${(GX + GW * n / 1400).toFixed(1)} ${(y - A * f(t / 1000)).toFixed(1)}`; } el2.setAttribute('d', d); };
    function draw() {
      const tau = st.R * 1e3 * st.C * 1e-9, k = (f) => { const x = 2 * Math.PI * f * tau, n = Math.hypot(1, x); return st.hp ? [x / n, Math.PI / 2 - Math.atan(x)] : [1 / n, -Math.atan(x)]; }, [a1, p1] = k(F1), [a2, p2] = k(F2), w1 = 2 * Math.PI * F1, w2 = 2 * Math.PI * F2;
      plot(cI, Y1, (t) => Math.sin(w1 * t) + 0.5 * Math.sin(w2 * t)); plot(cO, Y2, (t) => a1 * Math.sin(w1 * t + p1) + 0.5 * a2 * Math.sin(w2 * t + p2)); oL.textContent = st.hp ? 'выход с резистора' : 'выход с конденсатора';
      const fg = 1 / (2 * Math.PI * tau); show({ g: fg < 1000 ? `${K.f(fg, 0)} Гц` : `${K.f(fg / 1000, 1)} кГц`, a: `${K.f(a1 * 100, 0)} %`, b: `${K.f(a2 * 100, 0)} %` });
    }
    K.slider(controls, { label: 'сопротивление', min: 0.5, max: 20, step: 0.5, value: st.R, show: (x) => `${K.f(x, 1)} кОм` }, (x) => { st.R = x; draw(); }); K.slider(controls, { label: 'ёмкость', min: 10, max: 500, step: 10, value: st.C, show: (x) => `${K.f(x, 0)} нФ` }, (x) => { st.C = x; draw(); });
    const b = K.button(buttons, 'Снять с резистора', () => { st.hp = !st.hp; b.textContent = st.hp ? 'Снять с конденсатора' : 'Снять с резистора'; draw(); }); draw();
  };
})(window);

// Судья реакций: ученик решает, возможен ли процесс, потом видит баланс всех зарядов и энергии.
(function (g) {
  'use strict';
  const K = g.DemoKit, NB = 'ν\u0303';
  /* знак, индекс, Q, B, Le, Lμ, S, масса в МэВ, цвет */
  const P = { p: ['p', '', 1, 1, 0, 0, 0, 938.27, 'c'], ap: ['p\u0303', '', -1, -1, 0, 0, 0, 938.27, 'c'], n: ['n', '', 0, 1, 0, 0, 0, 939.57, 'c'], L: ['Λ', '', 0, 1, 0, 0, -1, 1115.68, 'c'], e: ['e⁻', '', -1, 0, 1, 0, 0, 0.511, 'b'], E: ['e⁺', '', 1, 0, -1, 0, 0, 0.511, 'b'], m: ['μ⁻', '', -1, 0, 0, 1, 0, 105.66, 'b'], M: ['μ⁺', '', 1, 0, 0, -1, 0, 105.66, 'b'], v: ['ν', 'e', 0, 0, 1, 0, 0, 0, 'b'], V: [NB, 'e', 0, 0, -1, 0, 0, 0, 'b'], w: ['ν', 'μ', 0, 0, 0, 1, 0, 0, 'b'], W: [NB, 'μ', 0, 0, 0, -1, 0, 0, 'b'], g: ['γ', '', 0, 0, 0, 0, 0, 0, 'a'], a: ['π⁺', '', 1, 0, 0, 0, 0, 139.57, 'd'], b: ['π⁻', '', -1, 0, 0, 0, 0, 139.57, 'd'], o: ['π⁰', '', 0, 0, 0, 0, 0, 134.98, 'd'], k: ['K⁰', '', 0, 0, 0, 0, 1, 497.61, 'd'], q: ['K⁻', '', -1, 0, 0, 0, -1, 493.68, 'd'] };
  const R = [['n', 'p e V', 1, 'бета-распад, слабое взаимодействие'], ['n', 'p e', 0, 'не хватает антинейтрино'], ['p', 'E o', 0, 'протон — самый лёгкий барион'], ['m', 'e V w', 1, 'обычный распад мюона, слабое'], ['m', 'e g', 0, 'сорт лептона просто так не меняется'], ['o', 'g g', 1, 'электромагнитный распад'], ['p', 'n E v', 0, 'свободный протон легче нейтрона'], ['b p', 'L k', 1, 'сильное, странные частицы рождаются парой'], ['b p', 'L o', 0, 'странность одна не рождается'], ['L', 'p b', 1, 'слабое, странность изменилась на 1'], ['V p', 'n E', 1, 'так поймали антинейтрино'], ['a', 'M w', 1, 'слабый распад пиона'], ['p p', 'p p p ap', 1, 'если энергии хватит, от 5,6 ГэВ'], ['e E', 'g', 0, 'один фотон не может унести нулевой импульс'], ['L', 'p q', 0, 'продукты тяжелее исходной частицы'], ['q', 'm W', 1, 'слабый распад каона'], ['n', 'a b', 0, 'барион пропал']];
  g.DEMOS['reaction-judge'] = function (el) {
    const W = 720, H = 412;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Судья реакций',
      note: 'Сначала реши сам: сложи заряды слева и справа. Массы сравнивай только у распадов: при столкновении недостающую энергию даёт разгон. Потом нажми свой ответ, и появится проверка по каждому закону.',
      w: W, h: H, aria: 'Реакция между частицами и таблица законов сохранения',
    });
    const box = K.s('g', {}, svg), show = K.readout(read, { n: 'реакция', s: 'верно' }); let i = 0, open = null, ok = 0, all = 0; const seen = new Set();
    const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(box, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; }, ln = (d, c, w) => K.s('path', { d, fill: 'none', stroke: `var(--fig-${c})`, 'stroke-width': w, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, box);
    const ball = (k, x) => { const p = P[k]; K.s('circle', { cx: x, cy: 64, r: 34, fill: `var(--fig-${p[8]})`, 'fill-opacity': 0.2, stroke: `var(--fig-${p[8]})`, 'stroke-width': 2.8 }, box); put(p[0], x - (p[1] ? 4 : 0), 71, 'middle', 'lbl-ink'); if (p[1]) put(p[1], x + 14, 80, 'middle', 'lbl-ink'); }, sg = (v) => (v > 0 ? `+${v}` : String(v).replace('-', '−'));
    function draw() {
      box.textContent = ''; const [l, r, yes, why] = R[i], A = l.split(' '), B = r.split(' '), n = A.length + B.length, w = (n - 2) * 88 + 88 * 2 + 30; let x = 360 - w / 2 + 44; A.forEach((k, j) => { ball(k, x); if (j < A.length - 1) put('+', x + 44, 71, 'middle', 'lbl-ink'); x += 88; }); ln(`M${x - 38} 64H${x + 12}m-10 -8l10 8l-10 8`, 'ink', 3); x += 62; B.forEach((k, j) => { ball(k, x); if (j < B.length - 1) put('+', x + 44, 71, 'middle', 'lbl-ink'); x += 88; });
      show({ n: `${i + 1} из ${R.length}`, s: `${ok} из ${all}` }); if (open === null) { put('Возможен такой процесс?', 360, 210, 'middle', 'lbl-ink'); return; }
      const sum = (L, k) => L.reduce((a, q) => a + P[q][k], 0), X = [40, 395, 470, 515, 640]; put('до', X[1], 134); put('после', X[3], 134); [['электрический заряд', 2], ['барионный заряд', 3], ['электронный лептонный', 4], ['мюонный лептонный', 5], ['странность', 6]].forEach(([t, k], j) => { const y = 164 + j * 30, a = sum(A, k), b = sum(B, k), weak = k === 6 && yes && Math.abs(a - b) === 1, good = a === b; put(t, X[0], y, 'start', 'lbl-ink'); put(sg(a), X[1], y, 'middle', 'lbl-ink'); put(sg(b), X[3], y, 'middle', 'lbl-ink'); if (good) ln(`M${X[4] - 8} ${y - 5}l6 6l11 -13`, 'a', 3); else if (weak) put('слабое', X[4], y, 'middle', 'lbl-d'); else ln(`M${X[4] - 7} ${y - 12}l14 14m0 -14l-14 14`, 'c', 3); });
      const y = 314, a = sum(A, 7), b = sum(B, 7), dec = A.length === 1, good = !dec || a > b, ph = B.length === 1; put('энергия и импульс', X[0], y, 'start', 'lbl-ink'); put(`${K.f(a, 0)}`, X[1], y, 'middle', 'lbl-ink'); put(`${K.f(b, 0)} МэВ`, X[3], y, 'middle', 'lbl-ink'); if (!dec && b > a && !ph) put('разгон', X[4], y, 'middle', 'lbl-d'); else if (good && !ph) ln(`M${X[4] - 8} ${y - 5}l6 6l11 -13`, 'a', 3); else ln(`M${X[4] - 7} ${y - 12}l14 14m0 -14l-14 14`, 'c', 3);
      const vc = open === !!yes ? 'lbl-a' : 'lbl-c'; put(`${open === !!yes ? 'Верно' : 'Ошибка'}. ${yes ? 'Идёт' : 'Не идёт'}:`, 360, 360, 'middle', vc); put(why, 360, 394, 'middle', vc);
    }
    const say = (v) => { if (open !== null) return; open = v; if (!seen.has(i)) { seen.add(i); all++; if (v === !!R[i][2]) ok++; } draw(); };
    const sl = K.slider(controls, { label: 'номер реакции', min: 1, max: R.length, step: 1, value: 1, show: (x) => String(x) }, (x) => { i = x - 1; open = null; draw(); }); void sl;
    K.button(buttons, 'Возможен', () => say(true)); K.button(buttons, 'Невозможен', () => say(false)); K.button(buttons, 'Следующая', () => { i = (i + 1) % R.length; const q = controls.querySelector('input'); if (q) { q.value = i + 1; q.dispatchEvent(new Event('input', { bubbles: true })); } open = null; draw(); }); draw();
  };
})(window);

// Луч на границе двух сред: преломление, отражение и полное отражение. Яркость лучей по формулам Френеля для неполяризованного света.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['refraction-ray'] = function (el) {
    const W = 720, H = 440, X = 360, Y = 220, L = 196, D = Math.PI / 180;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Поверни луч',
      note: 'Сейчас луч идёт из воздуха в стекло. Наклони его посильнее. Потом нажми «Поменять среды» и найди угол, с которого наружу не выходит ничего.',
      w: W, h: H, aria: 'Луч падает на границу двух сред, часть отражается, часть преломляется',
    });
    const st = { a: 50, n1: 1, n2: 1.5 };
    const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; };
    const up = K.s('rect', { x: 0, y: 0, width: W, height: Y, fill: 'var(--fig-b)' }, svg), dn = K.s('rect', { x: 0, y: Y, width: W, height: H - Y, fill: 'var(--fig-b)' }, svg);
    const ln = (c, w, da) => K.s('path', Object.assign({ fill: 'none', stroke: `var(--fig-${c})`, 'stroke-width': w, 'stroke-linecap': 'round' }, da ? { 'stroke-dasharray': da } : {}), svg);
    ln('ink', 2).setAttribute('d', `M0 ${Y}H${W}`); ln('soft', 1.6, '7 6').setAttribute('d', `M${X} 14V${H - 14}`);
    const inR = ln('d', 6), reR = ln('d', 6), trR = ln('a', 6), aA = ln('ink', 2), aB = ln('ink', 2), lA = put('α', 0, 0), lB = put('β', 0, 0), nU = put('', 16, 34, 'start'), nD = put('', 16, H - 18, 'start'), tot = put('полное отражение', W - 14, H - 18, 'end', 'lbl-c');
    const show = K.readout(read, { a: 'угол падения', b: 'угол преломления', r: 'отразилось', l: 'предельный угол' });
    const arc = (q, f, s) => `M${X} ${Y - s * q}A${q} ${q} 0 0 ${s > 0 ? 0 : 0} ${(X + (s > 0 ? -1 : 1) * q * Math.sin(f)).toFixed(1)} ${(Y - s * q * Math.cos(f)).toFixed(1)}`;
    function draw() {
      const a = st.a * D, s = st.n1 * Math.sin(a) / st.n2, full = s >= 1, b = full ? Math.PI / 2 : Math.asin(s), ca = Math.cos(a), cb = Math.cos(b);
      const rs = (st.n1 * ca - st.n2 * cb) / (st.n1 * ca + st.n2 * cb), rp = (st.n2 * ca - st.n1 * cb) / (st.n2 * ca + st.n1 * cb), R = full ? 1 : (rs * rs + rp * rp) / 2;
      const op = (v) => (v <= 0 ? 0 : 0.18 + 0.82 * Math.sqrt(v)).toFixed(2);
      inR.setAttribute('d', `M${X - L * Math.sin(a)} ${Y - L * ca}L${X} ${Y}`); reR.setAttribute('d', `M${X} ${Y}L${X + L * Math.sin(a)} ${Y - L * ca}`); reR.setAttribute('opacity', op(R));
      trR.setAttribute('d', `M${X} ${Y}L${X + L * Math.sin(b)} ${Y + L * cb}`); trR.setAttribute('opacity', full ? 0 : op(1 - R));
      aA.setAttribute('d', arc(58, a, 1)); aB.setAttribute('d', full ? '' : arc(66, b, -1)); lA.setAttribute('x', X - 84 * Math.sin(a / 2)); lA.setAttribute('y', Y - 80 * Math.cos(a / 2) + 6); lB.setAttribute('x', X + 94 * Math.sin(b / 2)); lB.setAttribute('y', Y + 94 * Math.cos(b / 2) + 8); lB.setAttribute('opacity', full ? 0 : 1); tot.setAttribute('opacity', full ? 1 : 0);
      up.setAttribute('fill-opacity', (0.22 * (st.n1 - 1)).toFixed(3)); dn.setAttribute('fill-opacity', (0.22 * (st.n2 - 1)).toFixed(3)); nU.textContent = `n₁ = ${K.f(st.n1, 2)}`; nD.textContent = `n₂ = ${K.f(st.n2, 2)}`;
      show({ a: `${K.f(st.a, 0)}°`, b: full ? 'луча нет' : `${K.f(b / D, 1)}°`, r: `${K.f(100 * R, 0)} %`, l: st.n1 > st.n2 ? `${K.f(Math.asin(st.n2 / st.n1) / D, 1)}°` : 'нет: вторая среда не менее плотная' });
    }
    K.slider(controls, { label: 'угол падения', min: 0, max: 88, step: 1, value: st.a, show: (x) => `${K.f(x, 0)}°` }, (x) => { st.a = x; draw(); });
    const s1 = K.slider(controls, { label: 'n сверху', min: 1, max: 2.4, step: 0.01, value: st.n1, show: (x) => K.f(x, 2) }, (x) => { st.n1 = x; draw(); });
    const s2 = K.slider(controls, { label: 'n снизу', min: 1, max: 2.4, step: 0.01, value: st.n2, show: (x) => K.f(x, 2) }, (x) => { st.n2 = x; draw(); });
    K.button(buttons, 'Поменять среды', () => { [st.n1, st.n2] = [st.n2, st.n1]; s1.set(st.n1); s2.set(st.n2); draw(); });
    draw();
  };
})(window);

// Источник 12 В, сопротивление и катушка: включили на 1 с, потом источник отключили, а цепь замкнули. Ток и ЭДС самоиндукции от времени.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['rl-switch'] = function (el) {
    const W = 720, H = 440, GX = 330, GW = 350, G1 = 190, G2 = 330, TM = 2, E0 = 12, HI = 150, HE = 74; // графики до 2 с
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Разгон и торможение тока',
      note: 'Первую секунду источник включён, потом его отключают, а цепь остаётся замкнутой. Предскажи: как изменится кривая тока, если удвоить индуктивность? А если удвоить сопротивление? Когда ЭДС самоиндукции меняет знак?',
      w: W, h: H, aria: 'Цепь с катушкой и графики тока и ЭДС самоиндукции',
    });
    const st = { L: 1, R: 4, t: TM };
    const put = (t, x, y, a = 'middle') => { const q = K.label(svg, 'lbl-m', t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; }, wire = (d, c = 'ink', w = 3) => K.s('path', { d, fill: 'none', stroke: `var(--fig-${c})`, 'stroke-width': w }, svg);
    wire('M50 180V80H92M50 196V330H230V262M190 80H230V150'); wire('M28 180H72', 'c', 3); wire('M38 196H62', 'c', 6); put('12 В', 66, 220, 'start'); wire('M130 330V120'); K.s('circle', { cx: 92, cy: 80, r: 5, fill: 'var(--fig-ink)' }, svg); K.s('circle', { cx: 130, cy: 120, r: 5, fill: 'var(--fig-ink)' }, svg); K.s('circle', { cx: 160, cy: 80, r: 5, fill: 'var(--fig-ink)' }, svg); wire('M160 80H190'); const key = wire('', 'd', 5);
    K.s('rect', { x: 219, y: 84, width: 22, height: 62, fill: 'var(--fig-bg, #111)', stroke: 'var(--fig-d)', 'stroke-width': 2.4 }, svg); put('R', 252, 122, 'start'); wire('M230 146V166a18 12 0 0 1 0 24a18 12 0 0 1 0 24a18 12 0 0 1 0 24a18 12 0 0 1 0 24', 'c', 4); put('L', 260, 220, 'start'); const halo = K.s('ellipse', { cx: 238, cy: 214, rx: 34, ry: 62, fill: 'var(--fig-a)' }, svg);
    const aI = K.arrow(svg, '', 3.4); aI.el.querySelector('line').style.stroke = 'var(--fig-a)'; aI.el.querySelector('polygon').style.fill = 'var(--fig-a)'; const lab = put('', 140, 390);
    wire(`M${GX} ${G1 - HI - 12}V${G1}H${GX + GW + 14}M${GX} ${G2 - HE - 8}V${G2 + HE + 8}M${GX} ${G2}H${GX + GW + 14}`, 'soft', 2); put('ток, А', GX + 8, G1 - HI - 14, 'start'); put('ЭДС самоиндукции, В', GX + 8, G2 + HE + 26, 'start'); [0.5, 1, 1.5, 2].forEach((v) => put(String(v).replace('.', ','), GX + v / TM * GW, G1 + 24)); put('t, с', GX + GW, G1 - 10, 'end'); put('+12', GX - 8, G2 - HE + 6, 'end'); put('−12', GX - 8, G2 + HE + 6, 'end'); const yt = [1, 2].map(() => put('', GX - 8, 0, 'end')), lim = K.s('path', { stroke: 'var(--fig-d)', 'stroke-width': 2, 'stroke-dasharray': '7 6' }, svg);
    const c1 = wire('', 'a', 3.4), c2 = wire('', 'b', 3.4), p1 = K.s('circle', { r: 7, fill: 'var(--fig-ink)' }, svg), p2 = K.s('circle', { r: 7, fill: 'var(--fig-ink)' }, svg), show = K.readout(read, { t: 'τ = L/R', i: 'ток', e: 'ЭДС самоиндукции', w: 'энергия поля' });
    const I = (t) => { const T = st.L / st.R, m = E0 / st.R; return t <= 1 ? m * (1 - Math.exp(-t / T)) : m * (1 - Math.exp(-1 / T)) * Math.exp(-(t - 1) / T); }, EM = (t) => (t <= 1 ? -(E0 - I(t) * st.R) : I(t) * st.R);
    function draw(t) {
      st.t = t; const m = E0 / st.R, X = (q) => GX + q / TM * GW, Y = (q) => G1 - q / 6 * HI, Z = (q) => G2 - q / 12 * HE, i = I(t), e = EM(t), on = t <= 1; key.setAttribute('d', on ? 'M160 80L92 80' : 'M160 80L130 120');
      if (i > 0.03) aI.set(210, 312, 210 - 18 - 9 * i, 312); else aI.hide(); lab.textContent = on ? 'источник включён' : 'источник отключён'; halo.setAttribute('fill-opacity', Math.min(0.5, st.L * i * i / 2 / 14).toFixed(3));
      let a = '', b = ''; for (let n = 0; n <= 300; n++) { const q = Math.min(t, TM * n / 300); a += `${n ? 'L' : 'M'}${X(q).toFixed(1)} ${Y(I(q)).toFixed(1)}`; b += `${n ? 'L' : 'M'}${X(q).toFixed(1)} ${Z(EM(q)).toFixed(1)}`; } c1.setAttribute('d', a); c2.setAttribute('d', b); p1.setAttribute('cx', X(t)); p1.setAttribute('cy', Y(i)); p2.setAttribute('cx', X(t)); p2.setAttribute('cy', Z(e)); lim.setAttribute('d', `M${GX} ${Y(m)}H${X(1)}`); yt.forEach((q, n) => { q.textContent = 3 * (n + 1); q.setAttribute('y', Y(3 * (n + 1)) + 6); });
      show({ t: `${K.f(st.L / st.R * 1000, 0)} мс`, i: `${K.f(i, 2)} А`, e: `${K.f(Math.abs(e) < 0.005 ? 0 : e, 2)} В`, w: `${K.f(st.L * i * i / 2, 2)} Дж` });
    }
    let stop = () => {}; K.slider(controls, { label: 'индуктивность', min: 0.1, max: 2, step: 0.1, value: st.L, show: (x) => `${K.f(x, 1)} Гн` }, (x) => { stop(); st.L = x; draw(st.t); }); K.slider(controls, { label: 'сопротивление', min: 2, max: 12, step: 1, value: st.R, show: (x) => `${K.f(x, 0)} Ом` }, (x) => { stop(); st.R = x; draw(st.t); });
    const s = K.slider(controls, { label: 'время', min: 0, max: 2, step: 0.01, value: 2, show: (x) => `${K.f(x, 2)} с` }, (x) => { stop(); draw(x); }); K.button(buttons, 'Включить', () => { stop(); stop = K.animate(7000, (k) => { s.set(TM * k); draw(TM * k); }); }); draw(TM);
  };
})(window);

// Ракета в пустоте: топливо сгорает равномерно, скорость растёт по формуле Циолковского.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  const M0 = 100, ORBIT = 7.9, TIME = 7;        // стартовая масса, т; первая космическая, км/с; длительность показа, с

  g.DEMOS.rocket = function (el) {
    const W = 720, H = 520, X0 = 86, Y0 = 472, KX = 5.6, KY = 17.5;   // график: пикселей на процент и на км/с
    const RX = 250, RY = 92;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Хватит ли топлива до орбиты',
      note: 'Стартовая масса всегда 100 т, тяжести и воздуха нет. Подбери скорость струи и долю топлива, нажми «Запустить» и следи, когда скорость растёт быстрее всего: в начале или в конце.',
      w: W, h: H, aria: 'Ракета летит вправо, топливо в баке убывает, внизу график скорости от сгоревшей массы',
    });
    const st = { u: 3, f: 85, k: 0 };          // k — какая часть топлива уже сгорела

    const stars = Array.from({ length: 26 }, (_, i) => ({ x: (i * 197) % W, y: 14 + ((i * 71) % 152), d: 0.5 + ((i * 37) % 50) / 100, el: K.s('circle', { r: i % 3 ? 1.6 : 2.4, fill: 'var(--fig-soft)' }, svg) }));
    const flame = K.s('path', { fill: 'var(--fig-d)', 'fill-opacity': .55 }, svg);
    K.s('path', { d: `M${RX} ${RY - 28} H${RX + 170} Q${RX + 226} ${RY - 20} ${RX + 244} ${RY} Q${RX + 226} ${RY + 20} ${RX + 170} ${RY + 28} H${RX} Z M${RX} ${RY - 28} l-20 -18 v92 l20 -18`, fill: 'var(--fig-soft)', 'fill-opacity': .3, stroke: 'var(--fig-ink)', 'stroke-width': 2.2, 'stroke-linejoin': 'round' }, svg);
    const tank = K.s('rect', { y: RY - 20, height: 40, rx: 3, fill: 'var(--fig-b)', 'fill-opacity': .55 }, svg);
    K.s('rect', { x: RX + 10, y: RY - 20, width: 150, height: 40, rx: 3, fill: 'none', stroke: 'var(--fig-b)', 'stroke-width': 1.4 }, svg);
    const vec = K.arrow(svg, 'vec-u', 3.6), vl = K.label(svg, 'lbl-a', 'υ');
    const verdict = K.label(svg, 'lbl-m', ''); verdict.setAttribute('x', 20); verdict.setAttribute('y', 186);

    const axis = { stroke: 'var(--fig-soft)', 'stroke-width': 1.4 };
    K.s('line', { x1: X0, y1: Y0, x2: X0 + 100 * KX + 14, y2: Y0, ...axis }, svg);
    K.s('line', { x1: X0, y1: Y0, x2: X0, y2: Y0 - 14 * KY - 8, ...axis }, svg);
    const tick = (x, y, s, anchor, cls = 'lbl-m') => { const l = K.label(svg, cls, s); l.setAttribute('x', x); l.setAttribute('y', y); l.setAttribute('text-anchor', anchor); return l; };
    for (const p of [25, 50, 75, 100]) { K.s('line', { x1: X0 + p * KX, y1: Y0 - 4, x2: X0 + p * KX, y2: Y0 + 4, ...axis }, svg); tick(X0 + p * KX, Y0 + 26, String(p), 'middle'); }
    for (const v of [4, 12]) { K.s('line', { x1: X0 - 4, y1: Y0 - v * KY, x2: X0 + 4, y2: Y0 - v * KY, ...axis }, svg); tick(X0 - 10, Y0 - v * KY + 6, String(v), 'end'); }
    K.s('line', { x1: X0, y1: Y0 - ORBIT * KY, x2: X0 + 100 * KX, y2: Y0 - ORBIT * KY, stroke: 'var(--fig-c)', 'stroke-width': 1.6, 'stroke-dasharray': '7 6' }, svg);
    tick(X0 - 10, Y0 - ORBIT * KY + 6, '7,9', 'end', 'lbl-c'); tick(X0 + 12, Y0 - ORBIT * KY - 10, 'первая космическая', 'start', 'lbl-c');
    tick(X0 + 12, Y0 - 14 * KY + 8, 'υ, км/с', 'start', 'lbl-a'); tick(X0 + 100 * KX, Y0 - 12, 'сгорело, т', 'end');
    const plan = K.s('path', { fill: 'none', stroke: 'var(--fig-a)', 'stroke-width': 1.8, 'stroke-dasharray': '3 5' }, svg);
    const done = K.s('path', { fill: 'none', stroke: 'var(--fig-a)', 'stroke-width': 3.6 }, svg);
    const point = K.s('circle', { r: 7, fill: 'var(--fig-ink)' }, svg);
    const show = K.readout(read, { v: 'скорость =', m: 'масса сейчас =', a: 'ускорение выросло в' });

    const speed = (burnt) => st.u * Math.log(M0 / (M0 - burnt));
    const curve = (to) => Array.from({ length: 61 }, (_, i) => (to * i) / 60).map((b, i) => `${i ? 'L' : 'M'}${(X0 + b * KX).toFixed(1)} ${(Y0 - speed(b) * KY).toFixed(1)}`).join(' ');

    let way = 0;
    function draw() {
      const burnt = st.f * st.k, m = M0 - burnt, v = speed(burnt), full = speed(st.f), on = st.k > 0 && st.k < 1;
      for (const s of stars) { s.el.setAttribute('cx', (((s.x - way * s.d) % W) + W) % W); s.el.setAttribute('cy', s.y); }
      tank.setAttribute('x', RX + 10); tank.setAttribute('width', Math.max(0, 150 * (st.f / 95) * (1 - st.k)));
      const len = on ? 60 + st.u * 26 + 8 * Math.sin(st.k * 160) : 0;
      flame.setAttribute('d', on ? `M${RX - 18} ${RY - 20} Q${RX - 20 - len * 0.6} ${RY - 16} ${RX - 20 - len} ${RY} Q${RX - 20 - len * 0.6} ${RY + 16} ${RX - 18} ${RY + 20} Z` : '');
      vec.set(RX + 256, RY, RX + 256 + v * 11, RY);
      vl.setAttribute('x', RX + 262); vl.setAttribute('y', RY - 16); vl.setAttribute('visibility', v > 0.05 ? 'visible' : 'hidden');
      plan.setAttribute('d', curve(st.f)); done.setAttribute('d', st.k > 0 ? curve(burnt) : '');
      point.setAttribute('cx', X0 + burnt * KX); point.setAttribute('cy', Y0 - v * KY);
      const left = ORBIT - full;
      verdict.textContent = on ? 'двигатель работает' : st.k === 0 ? 'ракета готова' : left > 0 ? `не хватило ${K.f(left, 1)} км/с` : 'хватило: это скорость для орбиты';
      show({ v: `${K.f(v)} км/с`, m: `${K.f(m, 0)} т`, a: `${K.f(M0 / m, 1)} раза` });
    }

    let stop = () => {};
    const reset = (key) => (x) => { stop(); st[key] = x; st.k = 0; way = 0; draw(); };
    K.slider(controls, { label: 'скорость струи u', min: 2, max: 4.5, step: 0.1, value: st.u, show: (x) => `${K.f(x, 1)} км/с` }, reset('u'));
    K.slider(controls, { label: 'топливо', min: 50, max: 95, step: 1, value: st.f, show: (x) => `${x} т из 100` }, reset('f'));
    K.button(buttons, 'Запустить', () => {
      stop(); let last = 0; way = 0;
      stop = K.animate(TIME * 1000, (k) => { way += (k - last) * TIME * speed(st.f * k) * 60; last = k; st.k = k; draw(); });   // звёзды бегут тем быстрее, чем больше скорость
    });
    K.button(buttons, 'Сначала', () => { stop(); st.k = 0; way = 0; draw(); });
    draw();
  };
})(window);

// Стержень на передвижной оси: период от расстояния между осью и центром масс.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['rod-pendulum'] = function (el) {
    const W = 720, H = 400, OX = 160, OY = 110, S = 230, X0 = 380, Y0 = 340, SX = 6.2, SY = 98, G = 9.81;                 // S — пикселей в метре, стержень 1 м
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Где повесить стержень',
      note: 'Двигай ось вдоль метрового стержня. Найди место, где он качается быстрее всего. Потом найди две разные оси с одинаковым периодом и сложи расстояния от них до центра масс. Сравни сумму с приведённой длиной.',
      w: W, h: H, aria: 'Стержень качается на оси, справа график периода от расстояния до центра масс',
    });
    const st = { l: 50, t: 0 }, JC = 1 / 12;
    const s = (d, w, c = '--fig-ink', dash = '') => K.s('path', { d, fill: 'none', stroke: `var(${c})`, 'stroke-width': w, 'stroke-dasharray': dash }, svg);
    const Lr = (l) => l + JC / l, T = (l) => 2 * Math.PI * Math.sqrt(Lr(l) / G), X = (cm) => X0 + cm * SX, Y = (t) => Y0 - (t - 1) * SY * 1.6;
    s(`M${X0} ${Y0 + 8}V36M${X0} ${Y0}H706`, 1.6);
    { let d = ''; for (let c = 5; c <= 50; c += .5) d += `${d ? 'L' : 'M'}${X(c).toFixed(1)} ${Y(T(c / 100)).toFixed(1)}`; s(d, 3.2, '--fig-a'); }
    const put = (cls, t, x, y) => { const l = K.label(svg, cls, t); l.setAttribute('x', x); l.setAttribute('y', y); return l; };
    put('lbl-a', 'T, с', X0 + 10, 48); put('lbl-m', 'l, см', 660, Y0 + 48);
    for (const c of [10, 20, 30, 40, 50]) { s(`M${X(c)} ${Y0 - 5}V${Y0 + 5}`, 1.6); const l = put('lbl-m', String(c), X(c), Y0 + 24); l.setAttribute('text-anchor', 'middle'); }
    const lev = s('', 1.6, '--fig-d', '6 5'), dt = K.s('circle', { r: 8, fill: 'var(--fig-a)', stroke: 'var(--fig-ink)', 'stroke-width': 1.8 }, svg), d2 = K.s('circle', { r: 6, fill: 'none', stroke: 'var(--fig-d)', 'stroke-width': 2.4 }, svg);
    s(`M${OX - 46} ${OY - 20}H${OX - 14}M${OX + 14} ${OY - 20}H${OX + 46}`, 0);
    const body = K.s('g', {}, svg); const bar = K.s('rect', { width: 18, rx: 6, x: -9, height: S, fill: 'var(--fig-soft)', 'fill-opacity': .55, stroke: 'var(--fig-ink)', 'stroke-width': 2.2 }, body), cm = K.s('circle', { r: 6, fill: 'var(--fig-ink)' }, body), oc = K.s('circle', { r: 7, fill: 'none', stroke: 'var(--fig-d)', 'stroke-width': 2.6 }, body);
    K.s('circle', { cx: OX, cy: OY, r: 8, fill: 'var(--fig-a)', stroke: 'var(--fig-ink)', 'stroke-width': 2 }, svg);
    put('lbl-a', 'ось', OX + 20, OY - 6); const lc = put('', 'C', 0, 0), lo = put('lbl-d', 'O′', 0, 0);
    const show = K.readout(read, { l: 'от оси до центра масс', T: 'период', L: 'приведённая длина', p: 'вторая ось с тем же периодом' });
    function draw() {
      const l = st.l / 100, L = Lr(l), a = 0.22 * Math.cos(2 * Math.PI / T(l) * st.t), l2 = JC / l;
      body.setAttribute('transform', `translate(${OX} ${OY}) rotate(${-a * 180 / Math.PI})`); bar.setAttribute('y', (l - .5) * S); cm.setAttribute('cy', l * S);
      const vis = L * S < H - OY - 14; oc.setAttribute('cy', L * S); oc.setAttribute('opacity', vis ? 1 : 0); lo.setAttribute('opacity', vis ? 1 : 0);
      lc.setAttribute('x', OX + l * S * Math.sin(a) + 18); lc.setAttribute('y', OY + l * S * Math.cos(a) + 6); lo.setAttribute('x', OX + L * S * Math.sin(a) + 18); lo.setAttribute('y', OY + L * S * Math.cos(a) + 6);
      dt.setAttribute('cx', X(st.l)); dt.setAttribute('cy', Y(T(l))); const ok = l2 <= .5001 && l2 >= .05; d2.setAttribute('cx', X(l2 * 100)); d2.setAttribute('cy', Y(T(l))); d2.setAttribute('opacity', ok ? 1 : 0); lev.setAttribute('d', `M${X0} ${Y(T(l))}H700`);
      show({ l: `${K.f(st.l, 0)} см`, T: `${K.f(T(l), 3)} с`, L: `${K.f(L * 100, 1)} см`, p: ok ? `${K.f(l2 * 100, 1)} см от центра` : 'за краем стержня' });
    }
    let stop = () => {};
    K.slider(controls, { label: 'расстояние l', min: 5, max: 50, step: 1, value: st.l, show: (x) => `${x} см` }, (x) => { stop(); st.l = x; st.t = 0; draw(); });
    K.button(buttons, 'Качать', () => { stop(); const n = 5 * T(st.l / 100); stop = K.animate(n * 1000, (k) => { st.t = n * k; draw(); }); });
    K.button(buttons, 'Сначала', () => { stop(); st.t = 0; draw(); });
    draw();
  };
})(window);

// Колесо на дороге: качение без проскальзывания, буксование и юз; скорости точек обода и след отмеченной точки.
(function (g) {
  'use strict';
  const K = g.DemoKit;

  g.DEMOS['rolling'] = function (el) {
    const W = 720, H = 300;
    const GY = 258, RP = 60;         // уровень дороги и радиус колеса на экране
    const X0 = 80, X1 = 600;         // откуда и докуда едет центр (почти полторы арки циклоиды)
    const KV = 34;                   // пикселей на одну скорость центра υc
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Колесо: качение, буксование, юз',
      note: 'При ωR = υ<sub>c</sub> колесо катится без проскальзывания: нижняя точка стоит, верхняя едет вдвое быстрее центра, отмеченная точка рисует циклоиду. Сдвинь первый ползунок вправо, и колесо забуксует: низ обода поедет назад, а след сделает петли. Влево колесо пойдёт юзом, низ обода заскользит вперёд.',
      w: W, h: H, aria: 'Колесо на дороге, скорости его точек, мгновенная ось и след точки обода',
    });
    const st = { k: 1, s: Math.round(Math.PI * 60), vel: true, axis: true }; // старт: отмеченная точка наверху, видна половина арки

    K.s('line', { x1: 10, x2: W - 10, y1: GY, y2: GY, stroke: 'var(--fig-soft)', 'stroke-width': 1.6 }, svg);
    for (let x = 20; x < W; x += 24) K.s('line', { x1: x, y1: GY + 2, x2: x - 7, y2: GY + 9, stroke: 'var(--fig-soft)', 'stroke-width': 1 }, svg);
    const trace = K.s('path', { fill: 'none', stroke: 'var(--fig-b)', 'stroke-width': 2, 'stroke-linecap': 'round' }, svg);

    const wheel = K.s('g', {}, svg);
    const rim = K.s('circle', { r: RP, fill: 'var(--fig-soft)', 'fill-opacity': .12, stroke: 'var(--fig-ink)', 'stroke-width': 2.2 }, wheel);
    const spokes = K.s('g', {}, wheel);
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      K.s('line', { x1: 0, y1: 0, x2: RP * Math.cos(a), y2: RP * Math.sin(a), stroke: 'var(--fig-soft)', 'stroke-width': 1.2 }, spokes);
    }
    K.s('circle', { r: 4.5, fill: 'var(--fig-ink)' }, wheel);
    rim.setAttribute('cx', 0); rim.setAttribute('cy', 0);

    const axisLines = K.s('g', {}, svg);
    const axisMark = K.s('g', {}, svg);
    K.s('circle', { r: 7, fill: 'none', stroke: 'var(--fig-d)', 'stroke-width': 2 }, axisMark);
    K.s('circle', { r: 2.5, fill: 'var(--fig-d)' }, axisMark);
    const axisNote = K.label(svg, 'lbl-d', '');

    const names = ['top', 'front', 'back', 'bottom', 'center', 'mark'];
    const arrows = {};
    names.forEach((n) => { arrows[n] = K.arrow(svg, n === 'mark' ? 'vec-t' : 'vec-u', n === 'center' ? 2.2 : 2.8); });
    const markDot = K.s('circle', { r: 6.5, fill: 'var(--fig-b)' }, svg);
    const lc = K.label(svg, 'lbl-a', 'υc');

    const show = K.readout(read, {
      k: 'ωR / υc =', top: 'υ верха =', bottom: 'υ низа =', side: 'υ переднего края =', slip: 'низ обода:',
    });

    // Скорость точки со смещением (dx, dy) от центра на экране, в единицах υc (экранные оси, y вниз).
    function velAt(dx, dy) {
      const w = st.k / RP;           // ω в единицах υc на пиксель, вращение по часовой стрелке
      return { x: 1 - w * dy, y: w * dx };
    }

    function rimPoint(s) {
      const th = (st.k * s) / RP;
      return { x: X0 + s - RP * Math.sin(th), y: GY - RP + RP * Math.cos(th), th };
    }

    function draw() {
      const cx = X0 + st.s, cy = GY - RP;
      const th = (st.k * st.s) / RP;
      wheel.setAttribute('transform', `translate(${cx} ${cy})`);
      spokes.setAttribute('transform', `rotate(${(th * 180) / Math.PI})`);

      // след отмеченной точки (в начале она внизу, у дороги)
      let d = '';
      const n = Math.max(2, Math.ceil(st.s / 2));
      for (let i = 0; i <= n; i++) {
        const p = rimPoint((st.s * i) / n);
        d += (i ? ' L ' : 'M ') + p.x.toFixed(1) + ' ' + p.y.toFixed(1);
      }
      trace.setAttribute('d', d);
      const m = rimPoint(st.s);
      markDot.setAttribute('cx', m.x); markDot.setAttribute('cy', m.y);

      const pts = {
        top: { dx: 0, dy: -RP }, front: { dx: RP, dy: 0 }, back: { dx: -RP, dy: 0 },
        bottom: { dx: 0, dy: RP }, center: { dx: 0, dy: 0 }, mark: { dx: m.x - cx, dy: m.y - cy },
      };
      for (const name of names) {
        const p = pts[name];
        if (!st.vel && name !== 'center') { arrows[name].hide(); continue; }
        const v = velAt(p.dx, p.dy);
        const x = cx + p.dx, y = cy + p.dy;
        arrows[name].set(x, y, x + v.x * KV, y + v.y * KV);
      }
      lc.setAttribute('x', cx + KV + 6); lc.setAttribute('y', cy - 8);

      // мгновенная ось: точка, где скорость равна нулю, на расстоянии υc/ω под центром
      axisLines.innerHTML = '';
      let axisText = '';
      if (st.axis && st.k > 0.02) {
        const ay = cy + RP / st.k;
        if (ay < H - 6) {
          axisMark.setAttribute('transform', `translate(${cx} ${ay})`);
          axisMark.setAttribute('visibility', 'visible');
          for (const name of ['top', 'front', 'back']) {
            const p = pts[name];
            K.s('line', { x1: cx, y1: ay, x2: cx + p.dx, y2: cy + p.dy, stroke: 'var(--fig-d)', 'stroke-width': 1, 'stroke-dasharray': '4 5' }, axisLines);
          }
          axisText = Math.abs(st.k - 1) < 0.01 ? 'мгновенная ось: точка касания' : st.k > 1 ? 'мгновенная ось внутри колеса' : 'мгновенная ось под дорогой';
          axisNote.setAttribute('x', cx + 14); axisNote.setAttribute('y', Math.min(ay + 28, H - 6));
        } else {
          axisMark.setAttribute('visibility', 'hidden');
          axisText = 'мгновенная ось далеко под дорогой';
          axisNote.setAttribute('x', cx + 14); axisNote.setAttribute('y', H - 8);
        }
      } else {
        axisMark.setAttribute('visibility', 'hidden');
        if (st.axis && st.k <= 0.02) { axisText = 'колесо не вращается, мгновенной оси нет'; axisNote.setAttribute('x', cx + 14); axisNote.setAttribute('y', H - 8); }
      }
      // в правой половине подпись встаёт слева от колеса, иначе она уходит за край рамки
      const leftSide = cx > W / 2;
      axisNote.setAttribute('text-anchor', leftSide ? 'end' : 'start');
      axisNote.setAttribute('x', leftSide ? cx - 14 : cx + 14);
      axisNote.textContent = axisText;

      const bottom = 1 - st.k;
      show({
        k: K.f(st.k, 2),
        top: `${K.f(1 + st.k, 2)} υc`,
        bottom: `${K.f(bottom, 2)} υc`,
        side: `${K.f(Math.hypot(1, st.k), 2)} υc`,
        slip: Math.abs(bottom) < 0.01 ? 'стоит, скольжения нет' : bottom < 0 ? 'скользит назад (буксует)' : 'скользит вперёд (юз)',
      });
    }

    let stop = () => {};
    const sk = K.slider(controls, { label: 'ωR / υ<sub>c</sub>', min: 0, max: 2, step: 0.05, value: st.k, show: (x) => K.f(x, 2) }, (x) => { stop(); st.k = x; draw(); });
    const ss = K.slider(controls, { label: 'путь центра', min: 0, max: X1 - X0, step: 1, value: st.s, show: (x) => `${K.f(x / (2 * Math.PI * RP), 2)} × 2πR` }, (x) => { stop(); st.s = x; draw(); });
    K.button(buttons, 'Покатить', () => {
      stop();
      stop = K.animate(6000, (k) => { st.s = k * (X1 - X0); ss.set(Math.round(st.s)); draw(); });
    });
    K.button(buttons, 'Без проскальзывания', () => { stop(); st.k = 1; sk.set(1); draw(); });
    const bv = K.button(buttons, 'Скорости точек: вкл', () => { st.vel = !st.vel; bv.textContent = `Скорости точек: ${st.vel ? 'вкл' : 'выкл'}`; draw(); });
    const ba = K.button(buttons, 'Мгновенная ось: вкл', () => { st.axis = !st.axis; ba.textContent = `Мгновенная ось: ${st.axis ? 'вкл' : 'выкл'}`; draw(); });
    draw();
  };
})(window);

// Вращение диска: угол общий для всех точек, скорости и ускорения растут с расстоянием до оси; рядом график ω(t).
(function (g) {
  'use strict';
  const K = g.DemoKit;

  g.DEMOS['rotation'] = function (el) {
    const W = 720, H = 400;
    const CX = 200, CY = 205, RP = 150;   // центр и радиус диска на экране
    const RM = 0.6;                       // радиус диска в метрах
    const RADII = [0.2, 0.4, 0.6];        // три точки на одном радиусе, м
    const TMAX = 4;                       // длительность разгона, с
    const GX0 = 470, GX1 = 690, GY0 = 330, GY1 = 80; // рамка графика ω(t)

    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Диск: угол общий, скорости разные',
      note: 'Нажми «Раскрутить». Три точки сидят на одном радиусе: угол поворота у них общий, а стрелки скорости растут вместе с расстоянием до оси, и их концы лежат на одной прямой. Включи ускорения, поставь ω₀ = 0 и время на ноль: ускорение крайней точки направлено по касательной. Сдвигай время вперёд и смотри, как оно поворачивается к центру. Стрелки ускорений нарисованы в своём масштабе: полная стрелка всегда одной длины, поэтому следи за направлением и за тем, как делятся a<sub>τ</sub> и a<sub>n</sub>. Их числа под рисунком.',
      w: W, h: H, aria: 'Вращающийся диск с тремя точками на одном радиусе, их скорости и ускорения, справа график угловой скорости от времени',
    });
    const st = { w0: 0, eps: 1.5, t: 1.2, acc: false };

    // диск: всё внутри группы поворачивается целиком
    const disk = K.s('g', {}, svg);
    K.s('circle', { cx: CX, cy: CY, r: RP, fill: 'var(--fig-soft)', 'fill-opacity': .14, stroke: 'var(--fig-soft)', 'stroke-width': 1.6 }, disk);
    K.s('path', { d: `M${CX},${CY} L${CX + RP},${CY} A${RP},${RP} 0 0 0 ${CX + RP * Math.cos(0.5)},${CY - RP * Math.sin(0.5)} Z`, fill: 'var(--fig-c)', 'fill-opacity': .14 }, disk);
    for (let i = 1; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      K.s('line', { x1: CX, y1: CY, x2: CX + RP * Math.cos(a), y2: CY - RP * Math.sin(a), stroke: 'var(--fig-soft)', 'stroke-width': 1, 'stroke-dasharray': '3 6' }, disk);
    }
    K.s('line', { x1: CX, y1: CY, x2: CX + RP, y2: CY, stroke: 'var(--fig-ink)', 'stroke-width': 1.6 }, disk);
    K.s('circle', { cx: CX, cy: CY, r: 4.5, fill: 'var(--fig-ink)' }, svg);
    // направление вращения: против часовой стрелки
    K.s('path', { d: `M${CX + 26},${CY - 2} A26,26 0 1 0 ${CX + 2},${CY + 26}`, fill: 'none', stroke: 'var(--fig-c)', 'stroke-width': 2.2 }, svg);
    K.arrow(svg, 'vec-a', 2.2).set(CX - 8, CY + 25.5, CX + 5, CY + 26);
    const lOmega = K.label(svg, 'lbl-c', 'ω');
    lOmega.setAttribute('x', CX - 44); lOmega.setAttribute('y', CY - 18);

    const tipLine = K.s('line', { stroke: 'var(--fig-a)', 'stroke-width': 1.2, 'stroke-dasharray': '5 5' }, svg);
    const vArrows = RADII.map(() => K.arrow(svg, 'vec-u', 2.8));
    const aT = K.arrow(svg, 'vec-t', 2.4), aN = K.arrow(svg, 'vec-n', 2.4), aFull = K.arrow(svg, 'vec-a', 2);
    const dots = RADII.map(() => K.s('circle', { r: 5.5, fill: 'var(--fig-ink)' }, svg));
    const lv = K.label(svg, 'lbl-a', 'υ'), lt = K.label(svg, 'lbl-b', 'aτ'), ln = K.label(svg, 'lbl-d', 'an'), la = K.label(svg, 'lbl-c', 'a');

    // график ω(t): площадь под ним — угол поворота
    K.s('line', { x1: GX0, y1: GY0, x2: GX1, y2: GY0, stroke: 'var(--fig-soft)', 'stroke-width': 1.2 }, svg);
    K.s('line', { x1: GX0, y1: GY0, x2: GX0, y2: GY1 - 16, stroke: 'var(--fig-soft)', 'stroke-width': 1.2 }, svg);
    const gArea = K.s('polygon', { fill: 'var(--fig-a)', 'fill-opacity': .2 }, svg);
    const gLine = K.s('line', { stroke: 'var(--fig-a)', 'stroke-width': 2.6 }, svg);
    const gDot = K.s('circle', { r: 5, fill: 'var(--fig-a)' }, svg);
    const gTop = K.label(svg, 'lbl-m', '');
    gTop.setAttribute('x', GX0 - 8); gTop.setAttribute('y', GY1 + 4); gTop.setAttribute('text-anchor', 'end');
    const gx = K.label(svg, 'lbl-m', `t, с (0…${TMAX})`);
    gx.setAttribute('x', GX1); gx.setAttribute('y', GY0 + 22); gx.setAttribute('text-anchor', 'end');
    const gy = K.label(svg, 'lbl-m', 'ω, рад/с');
    gy.setAttribute('x', GX0 + 8); gy.setAttribute('y', GY1 - 20);
    const gPhi = K.label(svg, 'lbl-a', 'площадь = φ');

    const show = K.readout(read, {
      t: 't =', phi: 'φ =', w: 'ω =', v: 'υ края =', at: 'aτ =', an: 'an =', a: 'a =', beta: 'угол a с υ',
    });

    function draw() {
      const t = st.t;
      const w = st.w0 + st.eps * t;
      const phi = st.w0 * t + (st.eps * t * t) / 2;
      disk.setAttribute('transform', `rotate(${(-phi * 180) / Math.PI} ${CX} ${CY})`);

      const c = Math.cos(phi), s = Math.sin(phi);
      const wMax = st.w0 + st.eps * TMAX;
      const kv = wMax > 1e-6 ? 120 / (wMax * RM) : 0; // пикселей на 1 м/с, постоянно за весь разгон
      const pts = RADII.map((r) => {
        const rp = (r / RM) * RP;
        return { r, x: CX + rp * c, y: CY - rp * s };
      });
      pts.forEach((p, i) => {
        dots[i].setAttribute('cx', p.x); dots[i].setAttribute('cy', p.y);
        const len = w * p.r * kv;
        vArrows[i].set(p.x, p.y, p.x - s * len, p.y - c * len); // касательная при вращении против часовой стрелки
      });
      const outer = pts[pts.length - 1];
      const tipLen = w * RM * kv;
      const tipX = outer.x - s * tipLen, tipY = outer.y - c * tipLen;
      if (tipLen > 2) {
        tipLine.setAttribute('visibility', 'visible');
        tipLine.setAttribute('x1', CX); tipLine.setAttribute('y1', CY);
        tipLine.setAttribute('x2', CX + (tipX - CX) * 1.08); tipLine.setAttribute('y2', CY + (tipY - CY) * 1.08);
      } else tipLine.setAttribute('visibility', 'hidden');
      lv.setAttribute('x', tipX + 8); lv.setAttribute('y', tipY - 6);

      // ускорения крайней точки
      const at = st.eps * RM, an = w * w * RM, a = Math.hypot(at, an);
      if (st.acc && a > 1e-9) {
        const ka = 95 / a; // масштаб ускорений подстраивается: важны направление и соотношение
        const tx = -s * at * ka, ty = -c * at * ka;  // по касательной
        const nx = -c * an * ka, ny = s * an * ka;   // к оси
        aT.set(outer.x, outer.y, outer.x + tx, outer.y + ty);
        aN.set(outer.x, outer.y, outer.x + nx, outer.y + ny);
        aFull.set(outer.x, outer.y, outer.x + tx + nx, outer.y + ty + ny);
        lt.setAttribute('x', outer.x + tx + 6); lt.setAttribute('y', outer.y + ty - 6);
        ln.setAttribute('x', outer.x + nx + 6); ln.setAttribute('y', outer.y + ny + 16);
        la.setAttribute('x', outer.x + tx + nx + 6); la.setAttribute('y', outer.y + ty + ny + 4);
        [lt, ln, la].forEach((l) => l.setAttribute('visibility', 'visible'));
      } else {
        aT.hide(); aN.hide(); aFull.hide();
        [lt, ln, la].forEach((l) => l.setAttribute('visibility', 'hidden'));
      }

      // график
      const top = Math.max(wMax, 1);
      const GX = (tt) => GX0 + ((GX1 - GX0) * tt) / TMAX, GY = (ww) => GY0 - ((GY0 - GY1) * ww) / top;
      gLine.setAttribute('x1', GX(0)); gLine.setAttribute('y1', GY(st.w0));
      gLine.setAttribute('x2', GX(TMAX)); gLine.setAttribute('y2', GY(wMax));
      gArea.setAttribute('points', `${GX(0)},${GY0} ${GX(0)},${GY(st.w0)} ${GX(t)},${GY(w)} ${GX(t)},${GY0}`);
      gDot.setAttribute('cx', GX(t)); gDot.setAttribute('cy', GY(w));
      gTop.textContent = K.f(top, 1);
      // подпись справа от закрашенной площади, если под прямой хватает места
      gPhi.setAttribute('x', GX(t) + 8); gPhi.setAttribute('y', GY0 - 10);
      gPhi.setAttribute('visibility', phi > 0.05 && GY0 - GY(w + st.eps * 0.6) > 30 && GX(t) < GX1 - 90 ? 'visible' : 'hidden');

      const beta = a > 1e-9 ? (Math.atan2(an, at) * 180) / Math.PI : 0;
      show({
        t: `${K.f(t)} с`,
        phi: `${K.f(phi, 1)} рад = ${K.f(phi / (2 * Math.PI), 2)} об`,
        w: `${K.f(w, 2)} рад/с`,
        v: `${K.f(w * RM, 2)} м/с`,
        at: `${K.f(at, 2)} м/с²`,
        an: `${K.f(an, 2)} м/с²`,
        a: `${K.f(a, 2)} м/с²`,
        beta: a > 1e-9 ? `${K.f(beta, 0)}°` : '—',
      });
    }

    let stop = () => {};
    K.slider(controls, { label: 'начальная угловая скорость ω₀', min: 0, max: 4, step: 0.1, value: st.w0, show: (x) => `${K.f(x, 1)} рад/с` }, (x) => { stop(); st.w0 = x; draw(); });
    K.slider(controls, { label: 'угловое ускорение ε', min: 0, max: 3, step: 0.1, value: st.eps, show: (x) => `${K.f(x, 1)} рад/с²` }, (x) => { stop(); st.eps = x; draw(); });
    const sTime = K.slider(controls, { label: 'время t', min: 0, max: TMAX, step: 0.01, value: st.t, show: (x) => `${K.f(x)} с` }, (x) => { stop(); st.t = x; draw(); });
    K.button(buttons, 'Раскрутить', () => {
      stop();
      stop = K.animate(5000, (k) => { st.t = k * TMAX; sTime.set(st.t.toFixed(2)); draw(); });
    });
    const bAcc = K.button(buttons, 'Ускорения: выкл', () => {
      st.acc = !st.acc;
      bAcc.textContent = `Ускорения: ${st.acc ? 'вкл' : 'выкл'}`;
      draw();
    });
    draw();
  };
})(window);

// Скамья Жуковского: человек с гантелями сверху. Меняем расстояние до гантелей на ходу, момент импульса сохраняется.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  const J0 = 1.5, M = 3, R0 = 0.8, N0 = 0.4;                            // кг·м² (человек и скамья), масса гантели, начальный радиус, об/с

  g.DEMOS.skater = function (el) {
    const W = 720, H = 400, CX = 200, CY = 200, KR = 190;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Прижми руки на ходу',
      note: 'Нажми «Закрутить», а потом двигай ползунок, пока скамья вращается. Следи, какая полоска не меняется никогда. Энергию добавляют мышцы, когда тянут гантели к себе. Числа относятся к вращающейся скамье.',
      w: W, h: H, aria: 'Человек на вращающейся скамье держит гантели, вид сверху; полоски момента инерции, угловой скорости, момента импульса и энергии',
    });
    const st = { r: R0, a: 0 };
    const J = (r) => J0 + 2 * M * r * r, L = J(R0) * N0 * 2 * Math.PI, Lmax = L / J(0.2);
    K.s('circle', { cx: CX, cy: CY, r: R0 * KR + 14, fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 1.4, 'stroke-dasharray': '4 7' }, svg);
    const man = K.s('g', { stroke: 'var(--fig-ink)', 'stroke-width': 2.4 }, svg);
    const arms = K.s('line', { y1: 0, y2: 0, 'stroke-width': 9, 'stroke-linecap': 'round' }, man);
    const db = [-1, 1].map(() => K.s('rect', { y: -20, width: 18, height: 40, rx: 5, fill: 'var(--fig-d)' }, man));
    K.s('ellipse', { rx: 40, ry: 26, fill: 'var(--fig-soft)' }, man); K.s('circle', { r: 17, cy: -2, fill: 'var(--fig-bg, var(--fig-soft))' }, man); K.s('path', { d: 'M-5 -18L0 -27L5 -18', fill: 'none' }, man);
    const BX = 430, BW = 240, bars = [['момент инерции', '--fig-soft', 'lbl-m'], ['угловая скорость', '--fig-a', 'lbl-a'], ['момент импульса', '--fig-d', 'lbl-d'], ['энергия', '--fig-b', 'lbl-b']].map(([t, c, k], i) => {
      const y = 50 + i * 84, l = K.label(svg, k, t); l.setAttribute('x', BX); l.setAttribute('y', y);
      K.s('rect', { x: BX, y: y + 12, width: BW, height: 24, rx: 3, fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 1.4 }, svg);
      return K.s('rect', { x: BX, y: y + 12, height: 24, rx: 3, fill: `var(${c})`, 'fill-opacity': .75 }, svg);
    });
    const show = K.readout(read, { J: 'J =', w: 'ω =', L: 'L =', T: 'T =' });
    function draw() {
      const j = J(st.r), w = L / j, T = (L * w) / 2, x = st.r * KR;
      man.setAttribute('transform', `translate(${CX} ${CY}) rotate(${(-st.a * 57.2958) % 360})`);
      arms.setAttribute('x1', -x); arms.setAttribute('x2', x); db[0].setAttribute('x', -x - 9); db[1].setAttribute('x', x - 9);
      [j / J(R0), w / Lmax, .7, T / ((L * Lmax) / 2)].forEach((q, i) => bars[i].setAttribute('width', BW * q));
      show({ J: `${K.f(j, 2)} кг·м²`, w: `${K.f(w, 2)} рад/с`, L: `${K.f(L, 1)} кг·м²/с`, T: `${K.f(T, 1)} Дж` });
    }
    let stop = () => {};
    K.slider(controls, { label: 'гантели от оси', min: 0.2, max: 0.8, step: 0.02, value: st.r, show: (x) => `${K.f(x * 100, 0)} см` }, (x) => { st.r = x; draw(); });
    K.button(buttons, 'Закрутить', () => { stop(); const D = 30; let t0 = 0; stop = K.animate(D * 1000, (k) => { const t = k * D; st.a += (L / J(st.r)) * (t - t0); t0 = t; draw(); }); });
    K.button(buttons, 'Пауза', () => { stop(); stop = () => {}; });
    draw();
  };
})(window);

// Санки на снегу: сила под углом, трение и счёт работы. Кинетическая энергия равна сумме полосок.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  const M = 10, G = 9.81, S_MAX = 10, PX = 52, X0 = 120, KE = 0.27;   // кг, м/с², м, пикселей на метр, на джоуль

  g.DEMOS['sled-work'] = function (el) {
    const W = 720, H = 440, FLOOR = 180, BX = 330;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Кто сколько положил на счёт',
      note: 'Санки массой 10 кг уже едут, их тянут 10 метров. Поставь угол 90° и посмотри, что делает работа силы. Потом 150°. Всё время проверяй: нижняя полоска равна сумме трёх верхних, работа трения входит с минусом.',
      w: W, h: H, aria: 'Санки едут по снегу под действием силы, внизу полоски работ и кинетической энергии',
    });
    const st = { F: 60, a: 30, mu: 0.1, v0: 3, t: 0 };
    K.s('line', { x1: 0, y1: FLOOR, x2: W, y2: FLOOR, stroke: 'var(--fig-ink)', 'stroke-width': 2 }, svg);
    for (let i = 0; i <= S_MAX; i += 2) { K.s('line', { x1: X0 + i * PX, y1: FLOOR, x2: X0 + i * PX, y2: FLOOR + 8, stroke: 'var(--fig-soft)', 'stroke-width': 1.6 }, svg); const l = K.label(svg, 'lbl-m', i === S_MAX ? '10 м' : String(i)); l.setAttribute('x', X0 + i * PX); l.setAttribute('y', FLOOR + 28); l.setAttribute('text-anchor', 'middle'); }
    const sled = K.s('g', { fill: 'none', stroke: 'var(--fig-ink)', 'stroke-width': 2.4, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, svg);
    K.s('rect', { x: -30, y: -44, width: 60, height: 24, rx: 3, fill: 'var(--fig-soft)', 'fill-opacity': .45 }, sled);
    K.s('path', { d: 'M-34 -3H34Q46 -3 46 -16M-22 -20V-3M22 -20V-3' }, sled);
    const aF = K.arrow(svg, 'vec-t', 3.4), aT = K.arrow(svg, 'vec-a', 3.4), aV = K.arrow(svg, 'vec-u', 3.2);
    const lF = K.label(svg, 'lbl-b', 'F'), lT = K.label(svg, 'lbl-c', 'трение'), lV = K.label(svg, 'lbl-a', 'υ');
    const verdict = K.label(svg, 'lbl-m', ''); verdict.setAttribute('x', 20); verdict.setAttribute('y', 26);
    K.s('line', { x1: BX, y1: 236, x2: BX, y2: 432, stroke: 'var(--fig-soft)', 'stroke-width': 1.6 }, svg);
    const bars = [['энергия вначале', 'var(--fig-soft)', 'lbl-m'], ['работа силы', 'var(--fig-b)', 'lbl-b'], ['работа трения', 'var(--fig-c)', 'lbl-c'], ['энергия сейчас', 'var(--fig-d)', 'lbl-d']].map(([name, color, cls], i) => {
      const y = 242 + i * 48, l = K.label(svg, cls, name); l.setAttribute('x', 16); l.setAttribute('y', y + 23);
      return { y, rect: K.s('rect', { y, height: 32, rx: 3, fill: color, 'fill-opacity': .72 }, svg), num: K.label(svg, '', '') };
    });
    const show = K.readout(read, { v: 'υ =', s: 'путь =', N: 'реакция снега N =' });

    function model() {
      const al = (st.a * Math.PI) / 180, N = M * G - st.F * Math.sin(al), fr = st.mu * N, pull = st.F * Math.cos(al);
      const moves = st.v0 > 0 || pull > fr, acc = moves ? (pull - fr) / M : 0, v2 = st.v0 ** 2 + 2 * acc * S_MAX;
      let T = 0;
      if (moves) T = v2 <= 0 ? -st.v0 / acc : Math.abs(acc) < 1e-6 ? S_MAX / st.v0 : (Math.sqrt(v2) - st.v0) / acc;
      return { al, N, fr, pull, acc, T, stops: moves && v2 <= 0, moves };
    }
    function draw() {
      const r = model(), t = Math.min(st.t, r.T), v = Math.max(0, st.v0 + r.acc * t), s = r.moves ? st.v0 * t + (r.acc * t * t) / 2 : 0;
      const x = X0 + s * PX, y = FLOOR - 32, k = 1.15;
      sled.setAttribute('transform', `translate(${x} ${FLOOR})`);
      const back = Math.cos(r.al) < 0 ? -1 : 1, ax = x + back * 30, ex = ax + st.F * k * Math.cos(r.al), ey = y - st.F * k * Math.sin(r.al);
      aF.set(ax, y, ex, ey); lF.textContent = st.F ? 'F' : ''; lF.setAttribute('x', ex + (back < 0 ? -18 : 8)); lF.setAttribute('y', ey - 4);
      const run = v > 0.02, f = run ? r.fr : 0;
      if (f > 1) aT.set(x - 46, FLOOR - 6, x - 46 - Math.max(16, f * k), FLOOR - 6); else aT.hide();
      lT.textContent = f > 1 ? 'трение' : ''; lT.setAttribute('x', x - 50); lT.setAttribute('y', FLOOR + 50); lT.setAttribute('text-anchor', 'middle');
      if (run) aV.set(x - 20, 56, x - 20 + v * 9, 56); else aV.hide();
      lV.textContent = run ? 'υ' : ''; lV.setAttribute('x', x - 36); lV.setAttribute('y', 62);
      const T0 = (M * st.v0 ** 2) / 2, A = r.pull * s, B = -r.fr * s;
      [T0, A, B, T0 + A + B].forEach((q, i) => {
        const b = bars[i], w = Math.abs(q) * KE, neg = q < -0.05;
        b.rect.setAttribute('x', neg ? BX - w : BX); b.rect.setAttribute('width', Math.max(0.1, w));
        b.num.textContent = `${K.f(Math.abs(q) < 0.5 ? 0 : q, 0)} Дж`; b.num.setAttribute('x', neg ? BX + 10 : BX + w + 10); b.num.setAttribute('y', b.y + 23);
      });
      verdict.textContent = !r.moves ? (r.pull < -r.fr ? 'сила тянет назад, вперёд не поедут' : 'не сдвинулись: тяга меньше трения') : st.t >= r.T && st.t > 0 ? (r.stops ? (r.pull < -r.fr ? 'остановились; дальше сила потянет их назад' : 'остановились: энергия кончилась') : 'проехали 10 м') : '';
      show({ v: `${K.f(v)} м/с`, s: `${K.f(s, 1)} м`, N: `${K.f(r.N, 0)} Н` });
    }
    let stop = () => {};
    const on = (key) => (x) => { stop(); st[key] = x; st.t = 0; draw(); };
    K.slider(controls, { label: 'сила F', min: 0, max: 80, step: 10, value: st.F, show: (x) => `${x} Н` }, on('F'));
    K.slider(controls, { label: 'угол к движению α', min: 0, max: 180, step: 10, value: st.a, show: (x) => `${x}°` }, on('a'));
    K.slider(controls, { label: 'трение μ', min: 0, max: 0.3, step: 0.05, value: st.mu, show: (x) => K.f(x) }, on('mu'));
    K.slider(controls, { label: 'начальная скорость υ₀', min: 0, max: 5, step: 1, value: st.v0, show: (x) => `${x} м/с` }, on('v0'));
    K.button(buttons, 'Поехали', () => {
      stop(); const T = model().T; st.t = 0; draw(); if (!T) return;
      stop = K.animate(Math.max(1500, Math.min(6000, T * 1000)), (k) => { st.t = k * T; draw(); });
    });
    K.button(buttons, 'Сначала', () => { stop(); st.t = 0; draw(); });
    draw();
  };
})(window);

// Одна щель: полоса на экране, кривая освещённости и дуга векторов для выбранного места.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['slit-diffraction'] = function (el) {
    const W = 720, H = 400, X = 236, N = 216, M = 5.4, L = 2; // M пикселей на миллиметр экрана, экран в 2 м
    const { svg, controls, read } = K.frame(el, {
      title: 'Сожми щель',
      note: 'Экран в двух метрах от щели. Сначала сузь щель и посмотри, что с полосой. Потом веди точку по экрану: справа видно, как из одинаковых стрелок складывается дуга и куда она сворачивается на тёмном месте.',
      w: W, h: H, aria: 'Полоса света за щелью, график освещённости и векторная диаграмма',
    });
    const st = { b: 0.1, l: 600, x: 8 };
    const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; };
    const ln = (c, w, da) => K.s('path', Object.assign({ fill: 'none', stroke: `var(--fig-${c})`, 'stroke-width': w, 'stroke-linecap': 'round' }, da ? { 'stroke-dasharray': da } : {}), svg);
    const bars = Array.from({ length: N }, (_, i) => K.s('rect', { x: X - N + i * 2, y: 20, width: 2.4, height: 76 }, svg)); ln('ink', 2).setAttribute('d', `M${X - N} 330H${X + N}`);
    const gr = ln('a', 3), mk = ln('c', 2, '6 5'), pt = K.s('circle', { r: 8, fill: 'var(--fig-c)' }, svg); [-40, -20, 0, 20, 40].forEach((m) => { put(m ? K.f(m, 0) : '0', X + m * M, 360); ln('ink', 2).setAttribute('d', `M${X + m * M} 330v7`); }); put('мм на экране', X, 390);
    const arc = ln('a', 3.4), vec = K.arrow(svg, 'vec-u', 4); put('сумма волн', 588, 40); put('от всей щели', 588, 66);
    const show = K.readout(read, { w: 'ширина центральной полосы', d: 'разность хода от краёв', i: 'освещённость в точке' });
    const U = (x) => Math.PI * st.b * (x / 1000 / L) / (st.l * 1e-6), I = (u) => (Math.abs(u) < 1e-6 ? 1 : (Math.sin(u) / u) ** 2);
    function draw() {
      const c = K.rgb(st.l); let d = ''; bars.forEach((b, i) => { const v = I(U((i * 2 + 1.2 - N) / M)); b.setAttribute('fill', K.css(c, Math.sqrt(v))); d += `${i ? 'L' : 'M'}${(X - N + i * 2 + 1.2).toFixed(1)} ${(328 - 200 * v).toFixed(1)}`; }); gr.setAttribute('d', d);
      const u = U(st.x), px = X + st.x * M, D = 2 * u, S = 190; pt.setAttribute('cx', px); pt.setAttribute('cy', 328 - 200 * I(u)); mk.setAttribute('d', `M${px} 20V330`);
      const P = [[0, 0]]; for (let i = 1; i <= 60; i++) { const a = D * (i - 0.5) / 60, q = P[i - 1]; P.push([q[0] + S / 60 * Math.cos(a), q[1] - S / 60 * Math.sin(a)]); } const xs = P.map((q) => q[0]), ys = P.map((q) => q[1]), ox = 588 - (Math.min(...xs) + Math.max(...xs)) / 2, oy = 200 - (Math.min(...ys) + Math.max(...ys)) / 2; arc.setAttribute('d', P.map((q, i) => `${i ? 'L' : 'M'}${(q[0] + ox).toFixed(1)} ${(q[1] + oy).toFixed(1)}`).join('')); vec.set(ox, oy, P[60][0] + ox, P[60][1] + oy);
      show({ w: `${K.f(2 * st.l * 1e-6 * L * 1000 / st.b, 1)} мм`, d: `${K.f(u / Math.PI, 2)} λ`, i: `${K.f(100 * I(u), 1)} % от центра` });
    }
    K.slider(controls, { label: 'ширина щели', min: 0.03, max: 0.4, step: 0.01, value: st.b, show: (x) => `${K.f(x, 2)} мм` }, (x) => { st.b = x; draw(); });
    K.slider(controls, { label: 'длина волны', min: 420, max: 680, step: 5, value: st.l, show: (x) => `${K.f(x, 0)} нм` }, (x) => { st.l = x; draw(); });
    K.slider(controls, { label: 'точка на экране', min: -38, max: 38, step: 0.5, value: st.x, show: (x) => `${K.f(x, 1)} мм` }, (x) => { st.x = x; draw(); });
    draw();
  };
})(window);

// Соотношение неопределённостей на щели: сужаем щель, пучок расходится.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['slit-heisenberg'] = function (el) {
    const W = 720, H = 400, SX = 190, EX = 520, MY = 190, MM = 26; // MM пикселей экрана на 1 мм
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Зажми электрон в щели',
      note: 'Сужай щель и следи за пятном на экране. Пунктир показывает прежнее пятно. Смотри на последнее число: оно не меняется, как бы ты ни двигал ползунки.',
      w: W, h: H, aria: 'Пучок электронов проходит щель и расходится на экране',
    });
    const st = { a: 0.2, v: 4 }, R = Array.from({ length: 70 }, (_, i) => { const v = Math.sin(i * 78.233 + 1.7) * 43758.5453; return v - Math.floor(v); });
    const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; };
    const ln = (c, w, da) => K.s('path', Object.assign({ fill: 'none', stroke: `var(--fig-${c})`, 'stroke-width': w, 'stroke-linejoin': 'round' }, da ? { 'stroke-dasharray': da } : {}), svg);
    const cone = K.s('path', { fill: 'var(--fig-b)', opacity: 0.14 }, svg), wall = ln('ink', 7), scr = ln('ink', 4), old = ln('ink', 2, '6 6'), cur = ln('a', 3.4), A1 = K.arrow(svg, 'q', 3), A2 = K.arrow(svg, 'q', 3), es = R.map(() => K.s('circle', { r: 4, fill: 'var(--fig-b)', visibility: 'hidden' }, svg)); scr.setAttribute('d', `M${EX} 30V350`); old.setAttribute('opacity', 0.6);
    [A1, A2].forEach((q, i) => { q.el.setAttribute('stroke', `var(--fig-${i ? 'c' : 'b'})`); q.el.setAttribute('fill', `var(--fig-${i ? 'c' : 'b'})`); }); put('щель', SX, 376); put('экран, до него 1 м', EX, 376); const tP = put('поперечный импульс, крупно', SX + 16, 0, 'start', 'lbl-c');
    const lam = () => 6.626e-34 / (9.109e-31 * st.v * 1e6), Y = () => lam() / (st.a * 1e-6) * 1000 * MM; // полуширина пятна в пикселях
    const S2 = (u) => { const x = Math.PI * u; return x ? (Math.sin(x) / x) ** 2 : 1; }, prof = () => { const w = Y(); let d = ''; for (let i = -160; i <= 160; i++) d += `${i > -160 ? 'L' : 'M'}${(EX + 14 + 150 * S2(i / w)).toFixed(1)} ${MY + i}`; return d; };
    const show = K.readout(read, { x: 'место известно до', p: 'поперечный импульс до', b: 'пятно на экране', k: 'произведение' });
    function draw() {
      const gap = 4 + 14 * st.a, w = Y(), c = Math.min(160, w); wall.setAttribute('d', `M${SX} 30V${MY - gap / 2}M${SX} ${MY + gap / 2}V350`); cone.setAttribute('d', `M${SX} ${MY - gap / 2}L${EX} ${MY - c}V${MY + c}L${SX} ${MY + gap / 2}Z`); cur.setAttribute('d', prof());
      const px = 6.626e-34 / (st.a * 1e-6), L = Math.min(130, 9.5 * px * 1e27); A1.set(SX + 14, MY, SX + 110, MY); A2.set(SX + 14, MY, SX + 14, MY + Math.max(8, L)); tP.setAttribute('y', Math.min(340, MY + Math.max(8, L) + 22));
      show({ x: `${K.f(st.a, 2)} мкм`, p: `${K.f(px * 1e27, 2)}·10⁻²⁷ кг·м/с`, b: `${K.f(2 * w / MM, 1)} мм`, k: '1,00 h' });
    }
    let stop = null; const halt = () => { if (stop) stop(); stop = null; es.forEach((e) => e.setAttribute('visibility', 'hidden')); };
    // места попаданий: обращаем распределение перебором
    const hits = () => { const w = Y(), c = []; let s = 0; for (let i = -160; i <= 160; i++) { s += S2(i / w); c.push(s); } return R.map((r) => c.findIndex((q) => q >= r * s) - 160); };
    const run = () => { halt(); const h = hits(); stop = K.animate(6000, (k) => es.forEach((e, i) => { const q = (k * 6 - i * 0.06) / 1.4; e.setAttribute('visibility', q > 0 ? 'visible' : 'hidden'); const z = Math.min(1, Math.max(0, q)), x = 20 + (EX - 24) * z; e.setAttribute('cx', x); e.setAttribute('cy', x < SX ? MY : MY + h[i] * (x - SX) / (EX - 4 - SX)); })); };
    const sa = K.slider(controls, { label: 'ширина щели', min: 0.05, max: 1, step: 0.05, value: st.a, show: (x) => `${K.f(x, 2)} мкм` }, (x) => { halt(); st.a = x; draw(); }); K.slider(controls, { label: 'скорость электронов', min: 2, max: 12, step: 0.5, value: st.v, show: (x) => `${K.f(x, 1)}·10⁶ м/с` }, (x) => { halt(); st.v = x; draw(); });
    K.button(buttons, 'Пустить электроны', run); K.button(buttons, 'Сузить щель', () => { halt(); old.setAttribute('d', prof()); const a0 = st.a > 0.12 ? st.a : 1; stop = K.animate(4000, (k) => { st.a = Math.max(0.05, Math.round((a0 + (0.05 - a0) * k) * 20) / 20); sa.set(st.a); draw(); }); }); K.button(buttons, 'Запомнить пятно', () => old.setAttribute('d', prof())); old.setAttribute('d', prof()); draw();
  };
})(window);

// Плёнка в белом свете: толщина, угол и показатель задают, какие волны усилены в отражении и какого оно цвета.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['soap-film'] = function (el) {
    const W = 720, H = 420, D = Math.PI / 180, L = Array.from({ length: 61 }, (_, i) => 400 + i * 5), SX = (l) => 390 + (l - 400) * 1.03;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Раскрась плёнку',
      note: 'Начни с нулевой толщины и медленно добавляй. Справа видно, какие длины волн усилены, а квадрат над ними показывает цвет плёнки. Потом наклони луч при той же толщине.',
      w: W, h: H, aria: 'Луч отражается от двух граней плёнки, справа цвет отражения и его спектр',
    });
    const st = { d: 320, a: 0, n: 1.33 };
    const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; };
    const ln = (c, w) => K.s('path', { fill: 'none', stroke: `var(--fig-${c})`, 'stroke-width': w, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, svg);
    const film = K.s('rect', { x: 20, y: 190, width: 320, fill: 'var(--fig-b)', 'fill-opacity': 0.25, stroke: 'var(--fig-b)', 'stroke-width': 2 }, svg), i0 = ln('ink', 5), r1 = ln('d', 4), r2 = ln('a', 4), nm = put('', 30, 400, 'start');
    const sw = K.s('rect', { x: 390, y: 20, width: 310, height: 130, rx: 6, stroke: 'var(--fig-soft)', 'stroke-width': 2 }, svg), bars = L.map((l) => K.s('rect', { x: SX(l) - 2.6, width: 5.4 }, svg)); ln('ink', 2).setAttribute('d', 'M388 370H702'); put('400', 400, 398); put('700 нм', 700, 398, 'end'); put('спектр отражения', 545, 190);
    const show = K.readout(read, { p: 'разность хода', m: 'усилены в видимом свете', c: 'на просвет' });
    const I = (l) => Math.sin(2 * Math.PI * st.d * Math.sqrt(st.n ** 2 - Math.sin(st.a * D) ** 2) / l) ** 2, sum = L.map(K.rgb).reduce((a, c) => a.map((v, i) => v + c[i]), [0, 0, 0]);
    function draw() {
      const q = Math.sqrt(st.n ** 2 - Math.sin(st.a * D) ** 2), P = 2 * st.d * q, h = st.d * 0.11, a = Math.max(4, st.a) * D, b = Math.asin(Math.sin(a) / st.n), s = h * Math.tan(b), T = 160, x = 100, c = [0, 0, 0];
      film.setAttribute('height', Math.max(1, h)); const lx = Math.min(80, T * Math.tan(a)), ly = lx / Math.tan(a), e = Math.min(lx, 370 - x - 2 * s);
      i0.setAttribute('d', `M${x - lx} ${190 - ly}L${x} 190`); r1.setAttribute('d', `M${x} 190L${x + lx} ${190 - ly}`); r2.setAttribute('d', `M${x} 190L${x + s} ${190 + h}L${x + 2 * s} 190L${x + 2 * s + e} ${190 - e / Math.tan(a)}`); nm.textContent = `d = ${K.f(st.d, 0)} нм`;
      L.forEach((l, k) => { const v = I(l), r = K.rgb(l); for (let j = 0; j < 3; j++) c[j] += r[j] * v; bars[k].setAttribute('y', 370 - 150 * v); bars[k].setAttribute('height', 150 * v); bars[k].setAttribute('fill', K.css(r)); }); const col = c.map((v, j) => v / sum[j]); sw.setAttribute('fill', K.css(col));
      const m = []; for (let k = 0; k < 12; k++) { const l = P / (k + 0.5); if (l >= 400 && l <= 700) m.push(K.f(l, 0)); }
      const inv = col.map((v) => 1 - v), hi = Math.max(...inv), lo = Math.min(...inv), nameOf = (v) => { if (hi - lo < 0.2) return hi > 0.6 ? 'почти белая' : 'сероватая'; const [r, gg, bb] = v.map((u) => (u - lo) / (hi - lo)); return r > 0.6 && gg > 0.6 ? 'желтоватая' : r > 0.6 && bb > 0.6 ? 'розоватая' : gg > 0.6 && bb > 0.6 ? 'голубоватая' : r === 1 ? 'красноватая' : gg === 1 ? 'зеленоватая' : 'синеватая'; };
      show({ p: `${K.f(P, 0)} нм и ещё полволны`, m: m.length ? `${m.join(', ')} нм` : 'ни одной', c: nameOf(inv) });
    }
    const s1 = K.slider(controls, { label: 'толщина', min: 0, max: 1000, step: 5, value: st.d, show: (x) => `${K.f(x, 0)} нм` }, (x) => { stop(); st.d = x; draw(); });
    K.slider(controls, { label: 'угол падения', min: 0, max: 60, step: 1, value: st.a, show: (x) => `${K.f(x, 0)}°` }, (x) => { stop(); st.a = x; draw(); });
    K.slider(controls, { label: 'n плёнки', min: 1.2, max: 1.6, step: 0.01, value: st.n, show: (x) => K.f(x, 2) }, (x) => { stop(); st.n = x; draw(); });
    let stop = () => {}; K.button(buttons, 'Плёнка стекает', () => { stop(); stop = K.animate(12000, (k) => { st.d = Math.round(1000 * (1 - k) / 5) * 5; s1.set(st.d); draw(); }); });
    draw();
  };
})(window);

// Груз на одной пружине, на двух рядом и на двух друг за другом. Справа прямые F(x) для трёх способов.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  const G = 9.81;
  const MODES = [['Одна', (k) => k], ['Две рядом', (k) => 2 * k], ['Две цепочкой', (k) => k / 2]];

  g.DEMOS.springs = function (el) {
    const W = 720, H = 500, TOP = 36, CX = 165;
    const L0 = 100, PXM = 400;                    // длина свободной пружины, px; пикселей на метр растяжения
    const X0 = 372, Y0 = 440, KX = 720, KY = 17;   // график: пикселей на метр и на ньютон
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Один груз, три подвеса',
      note: 'Все пружины одинаковые. Повесь груз на одну, на две рядом и на две цепочкой. Перед каждым нажатием попробуй угадать, во сколько раз изменится растяжение x.',
      w: W, h: H, aria: 'Груз висит на пружинах, справа график силы от растяжения для трёх способов соединения',
    });
    const st = { m: 1, k: 200, mode: 0, x: 0 };

    K.s('line', { x1: 40, y1: TOP, x2: 290, y2: TOP, stroke: 'var(--fig-ink)', 'stroke-width': 4 }, svg);
    const coils = [0, 1].map(() => K.s('path', { fill: 'none', stroke: 'var(--fig-ink)', 'stroke-width': 2.4, 'stroke-linejoin': 'round' }, svg));
    const bar = K.s('line', { stroke: 'var(--fig-ink)', 'stroke-width': 4 }, svg);
    const load = K.s('rect', { rx: 4, fill: 'var(--fig-soft)', 'fill-opacity': .45, stroke: 'var(--fig-ink)', 'stroke-width': 2 }, svg);
    const mass = K.label(svg, '', ''); mass.setAttribute('text-anchor', 'middle');
    const free = K.s('line', { stroke: 'var(--fig-soft)', 'stroke-width': 1.4, 'stroke-dasharray': '5 5', x1: 60, x2: 290 }, svg);
    const ax = K.arrow(svg, 'vec-a', 2.8), lx = K.label(svg, 'lbl-c', 'x');

    const axis = { stroke: 'var(--fig-soft)', 'stroke-width': 1.4 };
    K.s('line', { x1: X0, y1: Y0, x2: X0 + 0.4 * KX + 16, y2: Y0, ...axis }, svg);
    K.s('line', { x1: X0, y1: Y0, x2: X0, y2: Y0 - 20 * KY - 16, ...axis }, svg);
    const tick = (x, y, s, anchor) => { const l = K.label(svg, 'lbl-m', s); l.setAttribute('x', x); l.setAttribute('y', y); l.setAttribute('text-anchor', anchor); };
    for (const c of [10, 20, 30]) { K.s('line', { x1: X0 + c / 100 * KX, y1: Y0 - 4, x2: X0 + c / 100 * KX, y2: Y0 + 4, ...axis }, svg); tick(X0 + c / 100 * KX, Y0 + 26, String(c), 'middle'); }
    for (const n of [10, 20]) { K.s('line', { x1: X0 - 4, y1: Y0 - n * KY, x2: X0 + 4, y2: Y0 - n * KY, ...axis }, svg); tick(X0 - 10, Y0 - n * KY + 6, String(n), 'end'); }
    tick(X0 + 10, Y0 - 20 * KY - 14, 'F, Н', 'start'); tick(X0 + 0.4 * KX + 14, Y0 + 26, 'x, см', 'end');
    const lines = MODES.map(() => K.s('line', { x1: X0, y1: Y0, stroke: 'var(--fig-a)' }, svg));
    const guide = K.s('path', { fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 1.2, 'stroke-dasharray': '4 4' }, svg);
    const point = K.s('circle', { r: 7, fill: 'var(--fig-c)' }, svg);
    const show = K.readout(read, { F: 'груз тянет F = mg =', k: 'общая жёсткость =', x: 'растяжение x =' });

    const kAll = () => MODES[st.mode][1](st.k);
    const target = () => (st.m * G) / kAll();

    function coil(e, x, y1, y2) {
      const n = 9, lead = 12, step = (y2 - y1 - 2 * lead) / (2 * n);
      let d = `M${x} ${y1} V${y1 + lead}`;
      for (let i = 0; i < 2 * n; i++) d += ` L${x + (i % 2 ? -13 : 13)} ${y1 + lead + step * (i + 0.5)}`;
      e.setAttribute('d', `${d} L${x} ${y2 - lead} V${y2}`);
    }

    function draw() {
      const n = st.mode === 2 ? 2 : 1, yFree = TOP + L0 * n, yEnd = yFree + st.x * PXM;
      if (st.mode === 1) { coil(coils[0], CX - 34, TOP, yEnd); coil(coils[1], CX + 34, TOP, yEnd); }
      else if (st.mode === 2) { const mid = (TOP + yEnd) / 2; coil(coils[0], CX, TOP, mid); coil(coils[1], CX, mid, yEnd); }
      else coil(coils[0], CX, TOP, yEnd);
      coils[1].setAttribute('visibility', st.mode ? 'visible' : 'hidden');
      bar.setAttribute('x1', CX - (st.mode === 1 ? 44 : 10)); bar.setAttribute('x2', CX + (st.mode === 1 ? 44 : 10)); bar.setAttribute('y1', yEnd); bar.setAttribute('y2', yEnd);
      const s = 34 + st.m * 11, w = Math.max(104, s * 1.6), on = st.m > 0;   // подпись помещается и на телефоне
      for (const e of [load, mass]) e.setAttribute('visibility', on ? 'visible' : 'hidden');
      load.setAttribute('x', CX - w / 2); load.setAttribute('y', yEnd + 2); load.setAttribute('width', w); load.setAttribute('height', s);
      mass.textContent = `${K.f(st.m, 2)} кг`; mass.setAttribute('x', CX); mass.setAttribute('y', yEnd + s / 2 + 8);
      free.setAttribute('y1', yFree); free.setAttribute('y2', yFree);
      ax.set(262, yFree, 262, yEnd);
      lx.setAttribute('x', 274); lx.setAttribute('y', (yFree + yEnd) / 2 + 6); lx.setAttribute('visibility', st.x * PXM > 6 ? 'visible' : 'hidden');

      MODES.forEach(([, kf], i) => {
        const k = kf(st.k), xe = Math.min(0.4, 20 / k), act = i === st.mode;
        lines[i].setAttribute('x2', X0 + xe * KX); lines[i].setAttribute('y2', Y0 - k * xe * KY);
        lines[i].setAttribute('stroke-width', act ? 3.6 : 1.6); lines[i].setAttribute('opacity', act ? 1 : 0.45);
      });
      const F = kAll() * st.x, px = X0 + st.x * KX, py = Y0 - F * KY;
      guide.setAttribute('d', `M${px} ${Y0} V${py} H${X0}`); point.setAttribute('cx', px); point.setAttribute('cy', py);
      show({ F: `${K.f(st.m * G, 1)} Н`, k: `${K.f(kAll(), 0)} Н/м`, x: `${K.f(target() * 100, 1)} см` });
    }

    // Груз приходит к новому положению с затухающим качанием; числа на табло сразу для равновесия.
    let stop = () => {};
    function settle(from) {
      stop();
      const to = target(), d = from - to;
      stop = K.animate(1100, (k) => { st.x = k >= 1 ? to : Math.max(0, to + d * Math.exp(-4.5 * k) * Math.cos(11 * k)); draw(); });
    }
    K.slider(controls, { label: 'масса груза m', min: 0, max: 2, step: 0.25, value: st.m, show: (x) => `${K.f(x, 2)} кг` }, (v) => { stop(); st.m = v; st.x = target(); draw(); });
    K.slider(controls, { label: 'жёсткость одной пружины k', min: 100, max: 400, step: 20, value: st.k, show: (x) => `${x} Н/м` }, (v) => { stop(); st.k = v; st.x = target(); draw(); });
    const btns = MODES.map(([name], i) => K.button(buttons, name, () => {
      const from = st.x; st.mode = i;
      btns.forEach((b, j) => b.setAttribute('aria-pressed', String(j === i)));
      settle(from);
    }));
    btns.forEach((b, j) => b.setAttribute('aria-pressed', String(j === 0)));
    st.x = target(); draw();
  };
})(window);

// Быстрое и медленное сжатие: адиабата и изотерма рядом.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['squeeze'] = function (el) {
    const W = 720, H = 400, BX = 30, BY = 60, BH = 180, SC = 52, N = 26, V0 = 5, P0 = 100, T0 = 300, GX = 430, GY = 330, KX = 46, KY = 0.42;
    const GAS = [['гелий', 5 / 3], ['воздух', 1.4], ['метан', 4 / 3]];
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Сожми медленно, сожми быстро',
      note: 'Начало одно: 5 л, 100 кПа, 300 К. Сожми газ медленно, потом быстро и сравни точки на графике. Подожди после быстрого сжатия: газ остынет при том же объёме. У какого газа быстрое сжатие горячее?',
      w: W, h: H, aria: 'Слева цилиндр с поршнем, справа график давление — объём с изотермой и адиабатой',
    });
    const st = { V: V0, T: T0, r: 3, k: 1, t: 0, tr: [] };
    const s = (d, w, c = '--fig-ink', dash = '') => K.s('path', { d, fill: 'none', stroke: `var(${c})`, 'stroke-width': w, 'stroke-dasharray': dash, 'stroke-linejoin': 'round' }, svg);
    const put = (cls, t, x, y, a = 'start') => { const l = K.label(svg, cls, t); l.setAttribute('x', x); l.setAttribute('y', y); l.setAttribute('text-anchor', a); return l; };
    s(`M${BX + 6 * SC} ${BY}H${BX}V${BY + BH}H${BX + 6 * SC}`, 4);
    const warm = K.s('rect', { x: BX + 2, y: BY + 2, height: BH - 4, fill: 'var(--fig-c)' }, svg), mols = Array.from({ length: N }, () => K.s('circle', { r: 6, fill: 'var(--fig-a)' }, svg)), piston = K.s('rect', { y: BY + 3, width: 14, height: BH - 6, fill: 'var(--fig-soft)', stroke: 'var(--fig-ink)', 'stroke-width': 2.4 }, svg), out = [0, 1, 2].map(() => K.arrow(svg, 'vec-f', 4)), say = put('lbl-m', '', BX, BY - 22);
    s(`M${GX} 40V${GY}H${GX + 260}`, 2); put('lbl-m', 'p, кПа', GX + 10, 48); put('lbl-m', 'V, л', GX + 260, GY + 44, 'end');
    for (const v of [1, 3, 5]) { s(`M${GX + v * KX} ${GY - 4}v8`, 2); put('lbl-m', String(v), GX + v * KX, GY + 22, 'middle'); } for (const p of [200, 400, 600]) { s(`M${GX - 4} ${GY - p * KY}h8`, 2); put('lbl-m', String(p), GX - 10, GY - p * KY + 6, 'end'); }
    const X = (v) => GX + v * KX, Y = (p) => GY - p * KY, pr = () => P0 * V0 / T0 * st.T / st.V, fam = (n) => { let d = ''; for (let i = 0; i <= 60; i++) { const v = V0 - i * 0.07, p = P0 * (V0 / v) ** n; if (p > 660) break; d += `${i ? 'L' : 'M'}${X(v).toFixed(1)} ${Y(p).toFixed(1)}`; } return d; };
    const iso = s(fam(1), 1.8, '--fig-b', '6 5'), adi = s('', 1.8, '--fig-c', '6 5'), way = s('', 4, '--fig-a'), pt = K.s('circle', { r: 8, fill: 'var(--fig-a)' }, svg);
    put('lbl-m', 'нижняя — изотерма, верхняя — адиабата', GX + 270, 392, 'end');
    const seed = mols.map((_, i) => ({ x: (i * 0.7549 + 0.1) % 1, y: (i * 0.5698 + 0.13) % 1, a: (i * 2.399) % 6.283, q: 0.7 + 0.6 * ((i * 0.29) % 1) })), tri = (u, L) => { const m = ((u % (2 * L)) + 2 * L) % (2 * L); return m < L ? m : 2 * L - m; };
    const show = K.readout(read, { T: 'температура', p: 'давление', V: 'объём' });
    function draw(heat = 0) {
      const w = st.V * SC; mols.forEach((o, i) => { const q = seed[i], u = 95 * q.q * st.t; o.setAttribute('cx', (BX + 9 + tri(q.x * (w - 18) + Math.cos(q.a) * u, w - 18)).toFixed(1)); o.setAttribute('cy', (BY + 9 + tri(q.y * (BH - 18) + Math.sin(q.a) * u, BH - 18)).toFixed(1)); });
      warm.setAttribute('width', w - 2); warm.setAttribute('fill-opacity', Math.min(0.55, (st.T - T0) / 500).toFixed(3)); piston.setAttribute('x', BX + w);
      out.forEach((a, i) => { const x = BX + 24 + i * 34, L = 1 + 40 * heat; a.set(x, BY + BH + 12, x, BY + BH + 12 + L); }); out.forEach((a) => a.el && a.el.setAttribute('opacity', heat > 0.05 ? 1 : 0));
      adi.setAttribute('d', fam(GAS[st.k][1])); way.setAttribute('d', st.tr.map(([v, p], i) => `${i ? 'L' : 'M'}${X(v).toFixed(1)} ${Y(p).toFixed(1)}`).join('')); pt.setAttribute('cx', X(st.V)); pt.setAttribute('cy', Y(pr()));
      show({ T: `${K.f(st.T, 0)} К`, p: `${K.f(pr(), 0)} кПа`, V: `${K.f(st.V, 1)} л` });
    }
    let stop = () => {};
    const start = () => { stop(); st.V = V0; st.T = T0; st.tr = [[V0, P0]]; };
    K.slider(controls, { label: 'сжать во столько раз', min: 1.5, max: 3, step: 0.5, value: st.r, show: (x) => `в ${K.f(x, 1)}` }, (x) => { start(); st.r = x; say.textContent = ''; draw(); });
    K.slider(controls, { label: 'газ', min: 0, max: 2, step: 1, value: st.k, show: (x) => GAS[x][0] }, (x) => { start(); st.k = x; say.textContent = ''; draw(); });
    K.button(buttons, 'Медленно', () => { start(); const t0 = st.t; say.textContent = 'медленно: тепло успевает уйти'; stop = K.animate(9000, (k) => { st.t = t0 + 9 * k; st.V = V0 + (V0 / st.r - V0) * k; st.tr.push([st.V, pr()]); draw(k < 1 ? 0.6 : 0); }); });
    K.button(buttons, 'Быстро', () => { start(); const t0 = st.t, gm = GAS[st.k][1], Ve = V0 / st.r, Tm = T0 * st.r ** (gm - 1); stop = K.animate(9000, (k) => { st.t = t0 + 9 * k; const u = Math.min(1, k / 0.12); st.V = V0 + (Ve - V0) * u; st.T = u < 1 ? T0 * (V0 / st.V) ** (gm - 1) : T0 + (Tm - T0) * Math.exp(-Math.max(0, k - 0.35) * 10); say.textContent = k < 0.35 ? 'быстро: тепло уйти не успело' : 'теперь газ остывает при том же объёме'; st.tr.push([st.V, pr()]); draw(k > 0.35 && k < 1 ? (st.T - T0) / (Tm - T0) : 0); }); });
    st.tr = [[V0, P0]]; draw();
  };
})(window);

// Падающая и отражённая волны складываются в стоячую; второй конец помогает увидеть собственные частоты.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['standing-wave'] = function (el) {
    const W = 720, H = 400, X0 = 50, L = 600, Y1 = 90, Y2 = 260, A = 34, TM = 16, NU = 0.5;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Две волны навстречу',
      note: 'Сверху падающая волна бежит вправо, отражённая влево. Снизу их сумма. Правый конец закреплён. Подбери число полуволн так, чтобы и левый конец не двигался: это собственная частота струны. Потом освободи правый конец: теперь подходят 0,5, 1,5, 2,5.',
      w: W, h: H, aria: 'Падающая и отражённая волны сверху, их сумма снизу с отмеченными узлами',
    });
    const st = { n: 2.4, t: 0.5, free: false };
    const s = (d, w, c = '--fig-ink', dash = '') => K.s('path', { d, fill: 'none', stroke: `var(${c})`, 'stroke-width': w, 'stroke-dasharray': dash, 'stroke-linejoin': 'round' }, svg);
    s(`M${X0} ${Y1}H${X0 + L}M${X0} ${Y2}H${X0 + L}`, 1.2, '--fig-soft', '4 6'); const w1 = s(`M${X0 + L} 34V${Y2 + 90}`, 5), w0 = s(`M${X0} ${Y2 - 84}V${Y2 + 84}`, 3, '--fig-soft');
    const a = s('', 2.4, '--fig-b'), b = s('', 2.4, '--fig-c'), e = s('', 1.6, '--fig-d', '6 5'), c = s('', 3.6, '--fig-a'); const nodes = Array.from({ length: 8 }, () => K.s('circle', { r: 6.5, fill: 'var(--fig-b)' }, svg)), end = K.s('circle', { r: 8, fill: 'none', stroke: 'var(--fig-ink)', 'stroke-width': 3 }, svg);
    const put = (cls, t, x, y) => { const l = K.label(svg, cls, t); l.setAttribute('x', x); l.setAttribute('y', y); return l; };
    put('lbl-b', 'падающая', X0, 30); put('lbl-c', 'отражённая', X0 + 220, 30); const st2 = put('lbl-m', '', X0, 384);
    const show = K.readout(read, { n: 'полуволн на длине', l: 'длина волны', d: 'между узлами' });
    function draw() {
      const k = Math.PI * st.n / L, w = 2 * Math.PI * NU * st.t, sg = st.free ? 1 : -1, x = (i) => i * 3, f = (q) => A * Math.cos(w - k * q), r = (q) => sg * A * Math.cos(w - k * (2 * L - q) );
      const P = (fn, y) => { let d = ''; for (let i = 0; i <= L / 3; i++) d += `${i ? 'L' : 'M'}${X0 + x(i)} ${(y - fn(x(i))).toFixed(1)}`; return d; };
      a.setAttribute('d', P(f, Y1)); b.setAttribute('d', P(r, Y1)); c.setAttribute('d', P((q) => f(q) + r(q), Y2));
      const env = (q) => 2 * A * Math.abs(st.free ? Math.cos(k * (L - q)) : Math.sin(k * (L - q))); e.setAttribute('d', P(env, Y2) + P((q) => -env(q), Y2));
      nodes.forEach((o, i) => { const q = L - (i + (st.free ? 0.5 : 0)) * L / st.n, ok = q >= -0.5; o.setAttribute('cx', X0 + q); o.setAttribute('cy', Y2); o.setAttribute('opacity', ok ? 1 : 0); });
      end.setAttribute('cx', X0 + L); end.setAttribute('cy', Y2 - f(L) - r(L)); end.setAttribute('opacity', st.free ? 1 : 0); w1.setAttribute('stroke', st.free ? 'var(--fig-soft)' : 'var(--fig-ink)');
      const m = st.free ? Math.abs(st.n - Math.floor(st.n) - 0.5) < 0.01 : Math.abs(st.n - Math.round(st.n)) < 0.01; w0.setAttribute('stroke', m ? 'var(--fig-ink)' : 'var(--fig-soft)'); w0.setAttribute('stroke-width', m ? 5 : 3);
      st2.textContent = m ? 'левый конец стоит: это собственная частота' : 'левый конец движется: закрепить его нельзя';
      show({ n: K.f(st.n, 1), l: `${K.f(2 / st.n, 2)} длины струны`, d: `${K.f(1 / st.n, 2)} длины струны` });
    }
    let stop = () => {};
    K.slider(controls, { label: 'полуволн на длине струны', min: 0.5, max: 5, step: 0.1, value: st.n, show: (x) => K.f(x, 1) }, (x) => { stop(); st.n = Math.round(x * 10) / 10; st.t = 0.5; draw(); });
    K.button(buttons, 'Пуск', () => { stop(); stop = K.animate(TM * 1000, (k) => { st.t = 0.5 + TM * k; draw(); }); });
    K.button(buttons, 'Свободный / закреплённый конец', () => { st.free = !st.free; draw(); });
    K.button(buttons, 'Сначала', () => { stop(); st.t = 0.5; draw(); });
    draw();
  };
})(window);

// Поле от расстояния до оси: сплошной провод, труба, коаксиальный кабель. Контур захватывает ток, поле = μ₀·I(внутри)/(2πr).
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['thick-wire-field'] = function (el) {
    const W = 720, H = 380, CX = 180, CY = 180, PX = 15, GX = 390, GY = 320, GW = 300, GH = 250, RM = 10; // 15 точек на мм, график до 10 мм
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Контур растёт от оси',
      note: 'Пунктирная окружность: контур. Закрашен ток, который он захватил. Предскажи: где поле наибольшее у сплошного провода? Что будет в полости трубы? Почему у кабеля поле снаружи исчезает?',
      w: W, h: H, aria: 'Сечение проводника с контуром и график магнитного поля от расстояния до оси',
    });
    const KIND = { wire: { n: 'Сплошной', z: [[0, 5, 1]] }, tube: { n: 'Труба', z: [[4, 5, 1]] }, coax: { n: 'Коаксиальный', z: [[0, 2, 1], [6, 7.5, -1]] } }, st = { k: 'wire', I: 50, r: 3 };
    const put = (t, x, y, a = 'middle') => { const l = K.label(svg, 'lbl-m', t); l.setAttribute('x', x); l.setAttribute('y', y); l.setAttribute('text-anchor', a); return l; };
    const ringD = (a, b) => { const c = (R, s) => (R > 0 ? `M${CX - R * PX} ${CY}A${R * PX} ${R * PX} 0 1 ${s} ${CX + R * PX} ${CY}A${R * PX} ${R * PX} 0 1 ${s} ${CX - R * PX} ${CY}Z` : ''); return c(b, 1) + c(a, 0); };
    const zone = [0, 1].map(() => K.s('path', { 'fill-rule': 'evenodd', 'fill-opacity': 0.16, 'stroke-width': 2 }, svg)), got = [0, 1].map(() => K.s('path', { 'fill-rule': 'evenodd', 'fill-opacity': 0.55 }, svg)), loop = K.s('circle', { cx: CX, cy: CY, fill: 'none', stroke: 'var(--fig-a)', 'stroke-width': 3, 'stroke-dasharray': '9 6' }, svg);
    const tip = K.arrow(svg, '', 4); tip.el.querySelector('line').style.stroke = 'var(--fig-a)'; tip.el.querySelector('polygon').style.fill = 'var(--fig-a)';
    K.s('path', { d: `M${GX} ${GY - GH - 14}V${GY}H${GX + GW + 10}`, fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 2 }, svg); put('B, мТл', GX + 8, GY - GH - 4, 'start'); put('r, мм', GX + GW + 10, GY + 44, 'end'); [0, 2, 4, 6, 8, 10].forEach((v) => put(v, GX + v / RM * GW, GY + 22));
    const yt = [1, 2].map(() => put('', GX - 8, 0, 'end')), curve = K.s('path', { fill: 'none', stroke: 'var(--fig-a)', 'stroke-width': 3.4 }, svg), dot = K.s('circle', { r: 8, fill: 'var(--fig-ink)' }, svg), show = K.readout(read, { i: 'захвачен ток', b: 'поле на контуре' });
    const enc = (r) => KIND[st.k].z.reduce((s, [a, b, q]) => s + q * (r <= a ? 0 : r >= b ? 1 : (r * r - a * a) / (b * b - a * a)), 0) * st.I, B = (r) => (r < 1e-6 ? 0 : 0.2 * enc(r) / r); // мТл при r в мм
    function draw() {
      const Z = KIND[st.k].z, top = 0.2 * 100 / (st.k === 'coax' ? 2 : 5) * (st.I > 50 ? 1.08 : 0.54), X = (r) => GX + r / RM * GW, Y = (b) => GY - b / top * GH;
      zone.forEach((p, i) => { const z = Z[i]; p.setAttribute('d', z ? ringD(z[0], z[1]) : 'M0 0'); const c = z && z[2] < 0 ? 'var(--fig-b)' : 'var(--fig-c)'; p.setAttribute('fill', c); p.setAttribute('stroke', c); const q = z && Math.min(st.r, z[1]); got[i].setAttribute('d', z && st.r > z[0] ? ringD(z[0], q) : 'M0 0'); got[i].setAttribute('fill', c); });
      loop.setAttribute('r', st.r * PX); let d = ''; for (let i = 0; i <= 300; i++) { const r = RM * i / 300; d += `${i ? 'L' : 'M'}${X(r).toFixed(1)} ${Y(B(r)).toFixed(1)}`; } curve.setAttribute('d', d);
      const b = B(st.r), L = Math.min(110, b / top * 130); if (L > 3) tip.set(CX + st.r * PX, CY, CX + st.r * PX, CY - L); else tip.hide(); dot.setAttribute('cx', X(st.r)); dot.setAttribute('cy', Y(b)); yt.forEach((l, i) => { const v = [Math.round(top / 2.16 * 10) / 10, Math.round(top / 1.08 * 10) / 10][i]; l.textContent = K.f(v, v % 1 ? 1 : 0); l.setAttribute('y', Y(v) + 6); });
      show({ i: `${K.f(enc(st.r), 1)} А`, b: `${K.f(b, 2)} мТл` });
    }
    const sr = K.slider(controls, { label: 'радиус контура', min: 0.2, max: 10, step: 0.1, value: st.r, show: (x) => `${K.f(x, 1)} мм` }, (x) => { st.r = x; draw(); });
    K.slider(controls, { label: 'ток', min: 10, max: 100, step: 5, value: st.I, show: (x) => `${K.f(x, 0)} А` }, (x) => { st.I = x; draw(); });
    let stop = () => {}; Object.entries(KIND).forEach(([k, v]) => K.button(buttons, v.n, () => { stop(); st.k = k; stop = K.animate(3500, (u) => { st.r = 0.2 + 9.8 * u; sr.set(st.r); draw(); }); }));
    draw();
  };
})(window);

// Два соединённых шара: как делится заряд и где сильнее поле.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['tip-spheres'] = function (el) {
    const W = 720, H = 350, A = [150, 160], B = [540, 160], PX = 3.6, R1 = 30;
    const { svg, controls, read } = K.frame(el, {
      title: 'Большой и маленький шар на одной проволоке',
      note: 'Шары стоят далеко друг от друга, проволока показана с разрывом. Толщина красного слоя показывает плотность заряда, длина стрелок показывает поле. Выше 4,5 МВ/м стрелки больше не растут: воздух уже пробит, смотри на число. Предскажи: на каком шаре заряд больше, а у какого раньше пробьётся воздух? При каком радиусе маленького шара это случится?',
      w: W, h: H, aria: 'Два заряженных шара разного радиуса, соединённые проволокой, со стрелками поля',
    });
    const st = { r: 10, f: 200 };
    const wire = K.s('path', { stroke: 'var(--fig-ink)', 'stroke-width': 3, fill: 'none' }, svg), balls = [A, B].map(() => ({ c: K.s('circle', { fill: 'var(--fig-c)', 'fill-opacity': 0.14, stroke: 'var(--fig-c)' }, svg), a: K.s('path', { stroke: 'var(--fig-a)', 'stroke-width': 3, fill: 'none' }, svg), h: K.s('path', { fill: 'var(--fig-a)' }, svg) })), spark = K.s('path', { fill: 'none', stroke: 'var(--fig-d)', 'stroke-width': 2.4, 'stroke-linejoin': 'round' }, svg);
    const put = (t, x, y) => { const l = K.label(svg, 'lbl-m', t); l.setAttribute('x', x); l.setAttribute('y', y); l.setAttribute('text-anchor', 'middle'); return l; }, t1 = put('', A[0], 336), t2 = put('', B[0], 336);
    const show = K.readout(read, { q: 'заряды', s: 'плотность заряда у маленького больше', e: 'поле у маленького' });
    function draw() {
      const E = [R1, st.r].map((r) => st.f * 1000 / (r / 100)), Q = [R1, st.r].map((r) => st.f * 1000 * r / 100 / 9e9);
      wire.setAttribute('d', `M${A[0] + R1 * PX} 160H345M360 150L350 170M372 150L362 170M377 160H${B[0] - st.r * PX}`);
      balls.forEach((b, i) => { const r = [R1, st.r][i] * PX, c = [A, B][i], w = Math.min(16, 1.5 + E[i] / 3e5), L = Math.min(72, E[i] / 3e6 * 48); b.c.setAttribute('cx', c[0]); b.c.setAttribute('cy', c[1]); b.c.setAttribute('r', r); b.c.setAttribute('stroke-width', w.toFixed(1)); let d = '', h = ''; for (let k = 0; k < 12; k++) { if (k === (i ? 6 : 0)) continue; const f = k * Math.PI / 6, u = Math.cos(f), v = Math.sin(f), s = r + w / 2 + 2, x = c[0] + (s + L) * u, y = c[1] + (s + L) * v; d += `M${c[0] + s * u} ${c[1] + s * v}L${x} ${y}`; h += `M${x + 9 * u} ${y + 9 * v}L${x - 5 * v} ${y + 5 * u}L${x + 5 * v} ${y - 5 * u}Z`; } b.a.setAttribute('d', d); b.h.setAttribute('d', h); });
      const over = E[1] > 3e6, r = st.r * PX; let z = ''; if (over) for (let k = 0; k < 9; k++) { const f = k * 0.7 + 0.35; if (Math.cos(f) < -0.9) continue; let s = r + 6, p = `M${B[0] + s * Math.cos(f)} ${B[1] + s * Math.sin(f)}`; for (let j = 1; j < 5; j++) { s += 9; const q = f + (j % 2 ? 0.09 : -0.09); p += `L${(B[0] + s * Math.cos(q)).toFixed(1)} ${(B[1] + s * Math.sin(q)).toFixed(1)}`; } z += p; } spark.setAttribute('d', z);
      t1.textContent = `E = ${K.f(E[0] / 1e6, 2)} МВ/м`; t2.textContent = `E = ${K.f(E[1] / 1e6, 2)} МВ/м`;
      show({ q: `${K.f(Q[0] * 1e6, 2)} и ${K.f(Q[1] * 1e6, 2)} мкКл`, s: `в ${K.f(R1 / st.r, 1)} раза`, e: over ? 'больше 3 МВ/м, воздух пробит' : 'меньше 3 МВ/м, воздух держит' });
    }
    K.slider(controls, { label: 'радиус маленького', min: 2, max: 30, step: 1, value: st.r, show: (x) => `${K.f(x, 0)} см` }, (x) => { st.r = x; draw(); });
    K.slider(controls, { label: 'потенциал', min: 20, max: 300, step: 10, value: st.f, show: (x) => `${K.f(x, 0)} кВ` }, (x) => { st.f = x; draw(); });
    draw();
  };
})(window);

// Идеальный трансформатор: напряжения относятся как витки, мощность одинакова. Режим «батарейка»: на вторичной только всплеск при включении.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['transformer'] = function (el) {
    const W = 720, H = 460, GX = 70, GW = 590, G1 = 350, HG = 86, TAU = 0.12; // график в долях показанного времени
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Собери трансформатор',
      note: 'Предскажи до того, как двинуть ползунок: сколько витков нужно на второй обмотке, чтобы получить 23 В? Что станет с током первой обмотки, если убрать нагрузку? Что покажет вторая обмотка, если вместо розетки взять батарейку? У розетки 230 В — действующее значение, размах на графике в √2 раз больше, 325 В.',
      w: W, h: H, aria: 'Трансформатор с двумя обмотками и графики напряжений',
    });
    const st = { a: 1000, b: 500, R: 50, r0: 50, dc: false, k: 1 };
    const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); [['paint-order', 'stroke'], ['stroke', 'var(--fig-bg)'], ['stroke-width', 5], ['stroke-linejoin', 'round']].forEach(([k, v]) => q.setAttribute(k, v)); return q; }, pth = (o) => K.s('path', Object.assign({ fill: 'none' }, o), svg);
    pth({ d: 'M200 24H520V204H200ZM250 74V154H470V74Z', 'fill-rule': 'evenodd', fill: 'var(--fig-ink)', 'fill-opacity': 0.12, stroke: 'var(--fig-ink)', 'stroke-width': 2.4 }); const w1 = pth({ stroke: 'var(--fig-c)', 'stroke-width': 4 }), w2 = pth({ stroke: 'var(--fig-a)', 'stroke-width': 4 }), fl = K.arrow(svg, '', 5); fl.el.querySelector('line').style.stroke = 'var(--fig-d)'; fl.el.querySelector('polygon').style.fill = 'var(--fig-d)';
    pth({ d: 'M194 78H90M194 150H90', stroke: 'var(--fig-c)', 'stroke-width': 3 }); pth({ d: 'M526 78H620V90M526 150H620V138', stroke: 'var(--fig-a)', 'stroke-width': 3 }); const lamp = K.s('circle', { cx: 620, cy: 114, r: 24, stroke: 'var(--fig-a)', 'stroke-width': 3, fill: 'var(--fig-a)' }, svg), src = put('', 80, 120, 'end'), n1 = put('', 225, 226), n2 = put('', 495, 226); put('поток', 360, 118);
    pth({ d: `M${GX} ${G1 - HG - 8}V${G1 + HG + 8}M${GX} ${G1}H${GX + GW + 12}`, stroke: 'var(--fig-soft)', 'stroke-width': 2 }); put('время', GX + GW + 10, G1 - 12, 'end'); const c1 = pth({ stroke: 'var(--fig-c)', 'stroke-width': 3 }), c2 = pth({ stroke: 'var(--fig-a)', 'stroke-width': 3 }), d1 = K.s('circle', { r: 6, fill: 'var(--fig-c)' }, svg), d2 = K.s('circle', { r: 6, fill: 'var(--fig-a)' }, svg), yl = put('', GX - 8, 0, 'end'), show = K.readout(read, { u: 'на второй', i: 'ток второй', j: 'ток первой', p: 'мощность' });
    const amp = (q) => (q < 0.0995 ? `${K.f(q * 1000, q < 0.01 ? 2 : 0)} мА` : `${K.f(q, 2)} А`), rat = () => st.b / st.a, U1 = (k) => (st.dc ? (k < 0.1 ? 0 : 1) : Math.SQRT2 * Math.sin(6 * Math.PI * k)), U2 = (k) => (st.dc ? (k < 0.1 ? 0 : rat() * Math.exp(-(k - 0.1) / TAU)) : rat() * U1(k)), F = (k) => (st.dc ? (k < 0.1 ? 0 : 1 - Math.exp(-(k - 0.1) / TAU)) : -Math.cos(6 * Math.PI * k)); // напряжения в долях U₁
    function draw(k) {
      st.k = k; const U = st.dc ? 12 : 230, top = Math.max(1, rat()) * (st.dc ? 1 : Math.SQRT2), Y = (q) => G1 - q / top * HG, X = (q) => GX + q * GW, coil = (x, n) => { let d = ''; const m = Math.max(2, Math.round(n / 100)); for (let i = 0; i < m; i++) { const y = 78 + 72 * i / (m - 1); d += `M${x - 31} ${y - 1.5}L${x + 31} ${y + 1.5}`; } return d; }; w1.setAttribute('d', coil(225, st.a)); w2.setAttribute('d', coil(495, st.b));
      const f = F(k) * 74; if (Math.abs(f) > 4) fl.set(360 - f, 49, 360 + f, 49); else fl.hide(); let a = '', b = ''; for (let i = 0; i <= 400; i++) { const q = k * i / 400; a += `${i ? 'L' : 'M'}${X(q).toFixed(1)} ${Y(U1(q)).toFixed(1)}`; b += `${i ? 'L' : 'M'}${X(q).toFixed(1)} ${Y(U2(q)).toFixed(1)}`; } c1.setAttribute('d', a); c2.setAttribute('d', b); d1.setAttribute('cx', X(k)); d1.setAttribute('cy', Y(U1(k))); d2.setAttribute('cx', X(k)); d2.setAttribute('cy', Y(U2(k)));
      const u = st.dc ? 0 : U * rat(), i = u / st.R, on = st.R < 1e6; src.textContent = st.dc ? '12 В' : '230 В'; yl.textContent = K.f(top * U, 0); yl.setAttribute('y', G1 - HG + 6); n1.textContent = `${st.a} витков`; n2.textContent = `${st.b} витков`; lamp.setAttribute('fill-opacity', on ? Math.min(1, 0.05 + (st.dc ? U2(k) * 0.3 : Math.sqrt(u * i) / 40)).toFixed(2) : 0); lamp.setAttribute('stroke-dasharray', on ? '0' : '5 6');
      show(st.dc ? { u: `${K.f(U2(k) * U, 1)} В`, i: !on || k < 0.1 ? 'нет' : k > 0.7 ? 'почти нет' : 'всплеск', j: k < 0.1 ? 'нет' : k > 0.7 ? 'большой и постоянный' : 'растёт', p: !on || k < 0.1 ? 'ноль' : k > 0.7 ? 'почти ноль' : 'короткий всплеск' } : { u: `${K.f(u, 1)} В`, i: on ? amp(i) : 'нет', j: on ? amp(i * rat()) : 'почти ноль', p: on ? (u * i < 1 ? `${K.f(u * i * 1000, 0)} мВт` : `${K.f(u * i, 1)} Вт`) : 'почти ноль' });
    }
    let stop = () => {}; const run = () => { stop(); stop = K.animate(6000, draw); };
    K.slider(controls, { label: 'витков на первой', min: 500, max: 2000, step: 100, value: st.a, show: (x) => K.f(x, 0) }, (x) => { stop(); st.a = x; draw(1); }); K.slider(controls, { label: 'витков на второй', min: 10, max: 2000, step: 10, value: st.b, show: (x) => K.f(x, 0) }, (x) => { stop(); st.b = x; draw(1); }); K.slider(controls, { label: 'сопротивление лампы', min: 50, max: 500, step: 10, value: st.R, show: (x) => `${K.f(x, 0)} Ом` }, (x) => { stop(); st.r0 = x; if (st.R < 1e6) st.R = x; draw(1); });
    K.button(buttons, 'Розетка', () => { st.dc = false; run(); }); K.button(buttons, 'Батарейка', () => { st.dc = true; run(); }); const bl = K.button(buttons, 'Убрать лампу', () => { stop(); st.R = st.R < 1e6 ? 1e9 : st.r0; if (bl && bl.tagName) bl.textContent = st.R < 1e6 ? 'Убрать лампу' : 'Вернуть лампу'; draw(1); }); draw(1);
  };
})(window);

// Волновой пакет и барьер: честное решение уравнения Шрёдингера по шагам (схема Кранка — Николсон).
(function (g) {
  'use strict';
  const K = g.DemoKit;
  // единицы: эВ, нм, фс. ħ²/2m = 0,0381 эВ·нм², ħ = 0,6582 эВ·фс
  const C = 0.0381, HB = 0.6582, DX = 0.025, N = 880, DT = 0.004, XB = 11, X0 = 5, SG = 1;
  function Sim(E, U, l) {
    const k = Math.sqrt(E / C), re = new Float64Array(N), im = new Float64Array(N), V = new Float64Array(N), a = DT / (2 * HB), o = -a * C / (DX * DX), nb = Math.round(l / DX), ib = Math.round(XB / DX);
    let s = 0; for (let i = 0; i < N; i++) { const x = i * DX, q = Math.exp(-((x - X0) ** 2) / (4 * SG * SG)); re[i] = q * Math.cos(k * x); im[i] = q * Math.sin(k * x); s += q * q * DX; V[i] = i >= ib && i < ib + nb ? U : 0; } s = Math.sqrt(s); for (let i = 0; i < N; i++) { re[i] /= s; im[i] /= s; }
    // прогонка: (1 + iaH)ψ' = (1 − iaH)ψ, коэффициенты считаем один раз
    const d = new Float64Array(N), cr = new Float64Array(N), ci = new Float64Array(N), mr = new Float64Array(N), mi = new Float64Array(N), pr = new Float64Array(N), pi = new Float64Array(N);
    for (let i = 0; i < N; i++) { d[i] = a * (2 * C / (DX * DX) + V[i]); let br = 1, bi = d[i]; if (i) { br += o * ci[i - 1]; bi -= o * cr[i - 1]; } const z = br * br + bi * bi; mr[i] = br / z; mi[i] = -bi / z; cr[i] = -o * mi[i]; ci[i] = o * mr[i]; }
    function step() {
      for (let i = 0; i < N; i++) { const lr = i ? re[i - 1] : 0, li = i ? im[i - 1] : 0, rr = i < N - 1 ? re[i + 1] : 0, ri = i < N - 1 ? im[i + 1] : 0; let xr = re[i] + d[i] * im[i] + o * (li + ri), xi = im[i] - d[i] * re[i] - o * (lr + rr); if (i) { xr += o * pi[i - 1]; xi -= o * pr[i - 1]; } pr[i] = xr * mr[i] - xi * mi[i]; pi[i] = xr * mi[i] + xi * mr[i]; }
      re[N - 1] = pr[N - 1]; im[N - 1] = pi[N - 1]; for (let i = N - 2; i >= 0; i--) { re[i] = pr[i] - (cr[i] * re[i + 1] - ci[i] * im[i + 1]); im[i] = pi[i] - (cr[i] * im[i + 1] + ci[i] * re[i + 1]); }
    }
    return { re, im, step, ie: ib + nb, total: Math.round(10 / (2 * C * k / HB) / DT) };
  }
  g.TunnelSim = Sim;
  g.DEMOS['tunnel-packet'] = function (el) {
    const W = 720, H = 400, PX = 30, L = 30, Y0 = 350, PE = 20;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Пусти электрон на барьер',
      note: 'Браузер по шагам решает уравнение Шрёдингера. Горб показывает, где электрон вероятнее. Сравни итог с оценкой, потом удвой ширину. Попробуй и барьер ниже энергии.',
      w: W, h: H, aria: 'Волновой пакет налетает на прямоугольный барьер',
    });
    const st = { E: 5, U: 7, l: 0.2 };
    const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; };
    const ln = (c, w, da) => K.s('path', Object.assign({ fill: 'none', stroke: `var(--fig-${c})`, 'stroke-width': w, 'stroke-linejoin': 'round' }, da ? { 'stroke-dasharray': da } : {}), svg);
    const bar = K.s('rect', { fill: 'var(--fig-c)', 'fill-opacity': 0.35, stroke: 'var(--fig-ink)', 'stroke-width': 2 }, svg), base = ln('ink', 2.4), le = ln('d', 1.8, '7 6'), body = K.s('path', { fill: 'var(--fig-a)', 'fill-opacity': 0.3 }, svg), f = ln('a', 2.8), big = ln('b', 2.2, '5 5'), tE = put('', 696, 0, 'end', 'lbl-d'), tU = put('', 0, 0, 'start', 'lbl-c'), tB = put('', 690, 40, 'end', 'lbl-b'), tm = put('', 34, 40, 'start'); base.setAttribute('d', `M${L} ${Y0}H690`); put('22 нм', 360, 382);
    const show = K.readout(read, { r: 'отразилось', d: 'прошло', o: 'оценка e^(−2ϰl)', w: 'что по Ньютону' }); let sim = null, done = 0, stop = null;
    const exact = () => { const q = st.U - st.E, k = Math.sqrt(Math.abs(q) / C) * st.l; if (Math.abs(q) < 1e-6) return 1 / (1 + st.E * st.l * st.l / C / 4); const s = q > 0 ? Math.sinh(k) : Math.sin(k); return 1 / (1 + st.U ** 2 * s * s / (4 * st.E * Math.abs(q))); };
    function draw() {
      const y = Y0 - st.E * PE, A = 290; let d = '', m = '', P = 0, F = 0; const T = exact(), mag = 10 ** Math.max(0, Math.floor(-Math.log10(T) + 0.2)); for (let i = 0; i < N; i++) { const p = sim.re[i] ** 2 + sim.im[i] ** 2; F += p; if (i >= sim.ie) P += p; if (i % 2 === 0) { const x = (L + i * DX * PX).toFixed(1); d += `${i ? 'L' : 'M'}${x} ${(y - A * p).toFixed(1)}`; if (i > sim.ie + 1) m += `${m ? 'L' : 'M'}${x} ${(y - A * p * mag).toFixed(1)}`; } }
      f.setAttribute('d', d); body.setAttribute('d', `${d}V${y}H${L}Z`); big.setAttribute('d', mag > 1 ? m : 'M0 0'); tB.textContent = mag > 1 ? `голубым: прошедшее, увеличено в ${String(mag).replace(/\B(?=(\d{3})+$)/g, ' ')} раз` : ''; bar.setAttribute('x', L + XB * PX); bar.setAttribute('y', Y0 - st.U * PE); bar.setAttribute('width', st.l * PX); bar.setAttribute('height', st.U * PE); le.setAttribute('d', `M${L} ${y}H690`); tE.setAttribute('y', y + 20); tE.textContent = `E = ${K.f(st.E, 1)} эВ`; tU.setAttribute('x', L + (XB + st.l) * PX + 12); tU.setAttribute('y', Math.min(Y0 - 12, Y0 - st.U * PE + (st.U > st.E ? 6 : 22))); tU.textContent = `U = ${K.f(st.U, 1)} эВ`; tm.textContent = `время ${K.f(done * DT, 1)} фс`;
      const D = P / F, end = done >= sim.total, pc = (x) => (x > 0.001 ? `${K.f(100 * x, x > 0.1 ? 0 : 2)} %` : x > 1e-6 ? `${K.f(1e6 * x, 0)} из миллиона` : 'меньше одной миллионной'); show({ r: end ? pc(1 - D) : 'пока летит', d: end ? pc(D) : 'пока летит', o: st.U > st.E ? pc(Math.exp(-2 * Math.sqrt((st.U - st.E) / C) * st.l)) : st.U === st.E ? 'барьер вровень с энергией' : 'барьер ниже энергии', w: st.U > st.E ? 'не пройдёт' : st.U === st.E ? 'остановится на краю' : 'пройдёт' });
    }
    const reset = () => { if (stop) stop(); stop = null; sim = Sim(st.E, st.U, st.l); done = 0; draw(); };
    const run = () => { reset(); stop = K.animate(7000, (k) => { const n = Math.round(k * sim.total); while (done < n) { sim.step(); done++; } draw(); }); };
    const se = K.slider(controls, { label: 'энергия электрона', min: 2, max: 9, step: 0.5, value: st.E, show: (x) => `${K.f(x, 1)} эВ` }, (x) => { st.E = x; reset(); }); K.slider(controls, { label: 'высота барьера', min: 1, max: 12, step: 0.5, value: st.U, show: (x) => `${K.f(x, 1)} эВ` }, (x) => { st.U = x; reset(); }); const sl = K.slider(controls, { label: 'ширина барьера', min: 0.1, max: 0.8, step: 0.05, value: st.l, show: (x) => `${K.f(x, 2)} нм` }, (x) => { st.l = x; reset(); });
    K.button(buttons, 'Запустить', run); K.button(buttons, 'Удвоить ширину', () => { st.l = st.l * 2 > 0.8 ? 0.1 : st.l * 2; sl.set(st.l); run(); }); K.button(buttons, 'Сначала', reset); reset();
  };
})(window);

// Витки на одной оси: поле каждого по точной формуле, сумма на графике. Два витка на расстоянии радиуса: катушки Гельмгольца.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['turns-to-solenoid'] = function (el) {
    const W = 720, H = 430, CX = 360, AY = 100, R = 48, GY = 390, GH = 170, X0 = 40, X1 = 680; // R на рисунке 48 точек = 5 см
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Из витков собираем соленоид',
      note: 'Все витки радиусом 5 см, ток 1 А. Сверху разрез, снизу поле вдоль оси. Предскажи: каким станет график, когда витков много? Почему на краю поле вдвое меньше? Тонкие линии на графике показывают вклад каждого витка.',
      w: W, h: H, aria: 'Разрез ряда витков с током и график магнитного поля вдоль их общей оси',
    });
    const st = { n: 1, d: 0.5 }, MAX = 41, put = (t, x, y, a = 'middle') => { const l = K.label(svg, 'lbl-m', t); l.setAttribute('x', x); l.setAttribute('y', y); l.setAttribute('text-anchor', a); return l; };
    K.s('path', { d: `M${X0} ${AY}H${X1}`, stroke: 'var(--fig-soft)', 'stroke-width': 1.5, 'stroke-dasharray': '6 5' }, svg);
    K.s('path', { d: `M${X0} ${GY - GH - 14}V${GY}H${X1}`, fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 2 }, svg); put('B, мкТл', X0 + 8, GY - GH - 4, 'start'); put('вдоль оси', X1, GY + 24, 'end');
    const turns = Array.from({ length: MAX }, () => { const G = K.s('g', {}, svg); K.s('ellipse', { rx: 9, ry: R, fill: 'none', stroke: 'var(--fig-c)', 'stroke-width': 1.4, opacity: 0.5 }, G); K.s('circle', { cy: -R, r: 6, fill: 'var(--fig-bg, #111)', stroke: 'var(--fig-c)', 'stroke-width': 2 }, G); K.s('circle', { cy: -R, r: 2, fill: 'var(--fig-c)' }, G); K.s('circle', { cy: R, r: 6, fill: 'var(--fig-bg, #111)', stroke: 'var(--fig-c)', 'stroke-width': 2 }, G); K.s('path', { d: `M-3 ${R - 3}L3 ${R + 3}M-3 ${R + 3}L3 ${R - 3}`, stroke: 'var(--fig-c)', 'stroke-width': 1.6 }, G); return G; });
    const thin = Array.from({ length: MAX }, () => K.s('path', { fill: 'none', stroke: 'var(--fig-b)', 'stroke-width': 1.2, opacity: 0.5 }, svg)), lim = K.s('path', { fill: 'none', stroke: 'var(--fig-d)', 'stroke-width': 2, 'stroke-dasharray': '8 6' }, svg), limT = put('', X1, 0, 'end'), curve = K.s('path', { fill: 'none', stroke: 'var(--fig-a)', 'stroke-width': 3.6 }, svg), arr = Array.from({ length: 9 }, () => { const a = K.arrow(svg, '', 3); a.el.querySelector('line').style.stroke = 'var(--fig-a)'; a.el.querySelector('polygon').style.fill = 'var(--fig-a)'; return a; });
    limT.style.fill = 'var(--fig-d)';
    const show = K.readout(read, { c: 'в центре', e: 'на краю', l: 'формула μ₀nI' }), B0 = 4 * Math.PI * 0.1 / (2 * 0.05); // мкТл: центр одного витка
    const one = (u) => B0 * (1 + u * u) ** -1.5; // u в радиусах
    function draw() {
      const xs = Array.from({ length: st.n }, (_, i) => (i - (st.n - 1) / 2) * st.d), sum = (u) => xs.reduce((s, x) => s + one(u - x), 0), Li = 2 * B0 / st.d, long = st.n >= 6, top = Math.max(B0 * 1.15, ...Array.from({ length: 65 }, (_, i) => sum((i / 64 - 0.5) * 13)), long ? Li : 0) * 1.06, y = (b) => GY - b / top * GH;
      const trace = (f) => { let d = ''; for (let i = 0; i <= 160; i++) { const X = X0 + (X1 - X0) * i / 160; d += `${i ? 'L' : 'M'}${X.toFixed(1)} ${y(f((X - CX) / R)).toFixed(1)}`; } return d; };
      turns.forEach((G, i) => { const on = i < st.n; G.setAttribute('visibility', on ? 'visible' : 'hidden'); if (on) G.setAttribute('transform', `translate(${(CX + xs[i] * R).toFixed(1)} ${AY})`); thin[i].setAttribute('d', on && st.n > 1 ? trace((u) => one(u - xs[i])) : 'M0 0'); });
      curve.setAttribute('d', trace(sum)); lim.setAttribute('d', long ? `M${X0} ${y(Li)}H${X1}` : 'M0 0'); limT.textContent = long ? 'μ₀nI' : ''; limT.setAttribute('y', y(Li) - 8);
      arr.forEach((a, i) => { const X = X0 + 40 + i * 70, b = sum((X - CX) / R) / top; a.set(X - 27 * b, AY, X + 27 * b, AY); });
      const f = (b) => `${K.f(b, 1)} мкТл`; show({ c: f(sum(0)), e: f(sum(xs[st.n - 1] + (st.n > 1 ? st.d / 2 : 0))), l: long ? f(Li) : 'мало витков' });
    }
    const sn = K.slider(controls, { label: 'витков', min: 1, max: MAX, step: 1, value: st.n, show: (x) => K.f(x, 0) }, (x) => { st.n = x; sd.input.max = Math.min(3, 12 / Math.max(1, x - 1)); if (st.d > +sd.input.max) { st.d = +sd.input.max; sd.set(st.d); } draw(); });
    const sd = K.slider(controls, { label: 'шаг намотки', min: 0.1, max: 3, step: 0.05, value: st.d, show: (x) => `${K.f(x * 5, 2)} см` }, (x) => { st.d = x; draw(); });
    const set = (n, d) => () => { st.n = n; st.d = d; sn.set(n); sd.input.max = Math.min(3, 12 / Math.max(1, n - 1)); sd.set(d); draw(); };
    K.button(buttons, 'Один виток', set(1, 0.5)); K.button(buttons, 'Катушки Гельмгольца', set(2, 1)); K.button(buttons, 'Длинный соленоид', set(41, 0.25));
    draw();
  };
})(window);

// Одна петля, плёнка на ней выдувается: сквозь провод, между пластинами, за конденсатор. Ток проводимости и ток смещения сквозь плёнку, сумма одна.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['two-films'] = function (el) {
    const W = 720, H = 420, Y = 170, XL = 130, P1 = 330, P2 = 430, HP = 70; // контур, пластины, их полувысота
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Одна петля, любая плёнка',
      note: 'Конденсатор заряжают постоянным током. Плёнка натянута на петлю, ползунок её выдувает. Предскажи: какой ток зарядов пройдёт сквозь плёнку, когда её край окажется между пластинами? Что займёт его место? Что будет, если плёнка охватит весь конденсатор?',
      w: W, h: H, aria: 'Провод с конденсатором, петля и плёнка, под ними столбики двух токов',
    });
    const st = { x: 240, I: 2, k: 0.6 };
    const put = (t, x, y, a = 'middle') => { const q = K.label(svg, 'lbl-m', t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; }, pth = (o) => K.s('path', Object.assign({ fill: 'none' }, o), svg), ink = 'var(--fig-ink)';
    const film = pth({ stroke: 'var(--fig-b)', 'stroke-width': 3, 'stroke-dasharray': '9 6' }); film.setAttribute('fill', 'var(--fig-b)'); film.setAttribute('fill-opacity', 0.12);
    pth({ d: `M20 ${Y}H${P1}M${P2} ${Y}H700`, stroke: ink, 'stroke-width': 4 }); pth({ d: `M${P1} ${Y - HP}V${Y + HP}M${P2} ${Y - HP}V${Y + HP}`, stroke: ink, 'stroke-width': 7 }); const pl = [-50, -17, 17, 50].map((q) => [K.label(svg, 'lbl-c', '+'), K.label(svg, 'lbl-b', '−'), q]); pl.forEach(([a, b, q]) => { a.setAttribute('x', P1 - 14); b.setAttribute('x', P2 + 14); [a, b].forEach((e) => { e.setAttribute('y', Y + q + 6 + (Math.abs(q) < 20 ? Math.sign(q) * 8 : 0)); e.setAttribute('text-anchor', 'middle'); }); });
    const eA = [-54, -27, 0, 27, 54].map((q) => { const a = K.arrow(svg, '', 3); a.el.querySelector('line').style.stroke = 'var(--fig-a)'; a.el.querySelector('polygon').style.fill = 'var(--fig-a)'; return [a, q]; }), ch = Array.from({ length: 16 }, () => K.s('circle', { r: 5, fill: 'var(--fig-c)' }, svg));
    K.s('ellipse', { cx: XL, cy: Y, rx: 20, ry: 104, stroke: 'var(--fig-d)', 'stroke-width': 5, fill: 'none' }, svg); put('петля', XL - 66, Y + 92); const hit = K.s('circle', { cy: Y, r: 9, stroke: 'var(--fig-d)', 'stroke-width': 3, fill: 'none' }, svg);
    const bars = [['ток зарядов', 'c'], ['ток смещения', 'a'], ['сумма', 'd']].map(([t, c], i) => { const y = 330 + i * 30; put(t, 190, y + 6, 'end'); K.s('rect', { x: 204, y: y - 9, width: 460, height: 18, rx: 3, fill: 'none', stroke: 'var(--fig-soft)' }, svg); return K.s('rect', { x: 204, y: y - 9, height: 18, rx: 3, fill: `var(--fig-${c})` }, svg); }), show = K.readout(read, { a: 'ток зарядов', b: 'ток смещения', c: 'сумма', w: 'плёнка пересекает' });
    function draw() {
      const { x, I, k } = st, mid = x > P1 && x < P2, i = mid ? 0 : I, d = mid ? I : 0; film.setAttribute('d', x <= XL + 6 ? `M${XL} ${Y - 104}A20 104 0 0 1 ${XL} ${Y + 104}A20 104 0 0 1 ${XL} ${Y - 104}Z` : `M${XL} ${Y - 104}C${XL + (x - XL) * 0.7} ${Y - 142} ${x} ${Y - 128} ${x} ${Y}S${XL + (x - XL) * 0.7} ${Y + 142} ${XL} ${Y + 104}Z`);
      hit.setAttribute('cx', Math.max(x, XL)); hit.setAttribute('visibility', mid ? 'hidden' : 'visible'); const q = Math.min(1, k * I / 5); eA.forEach(([a, dy]) => { const L = 6 + 32 * q; a.set(380 - L, Y + dy, 380 + L, Y + dy); a.el.setAttribute('opacity', (0.25 + 0.75 * q).toFixed(2)); }); pl.forEach(([a, b], n) => { const o = q > n * 0.2 ? 1 : 0.15; a.setAttribute('opacity', o); b.setAttribute('opacity', o); });
      const way = 900 * k * I / 2; ch.forEach((c, n) => { const s = (n % 8) / 8, L1 = P1 - 20, L2 = 700 - P2, u = (way / 300 + s) % 1; c.setAttribute('cx', n < 8 ? 20 + L1 * u : P2 + L2 * u); c.setAttribute('cy', Y); }); [i, d, i + d].forEach((v, n) => bars[n].setAttribute('width', Math.max(0, 460 * v / 5).toFixed(1)));
      show({ a: `${K.f(i, 1)} А`, b: `${K.f(d, 1)} А`, c: `${K.f(i + d, 1)} А`, w: mid ? 'растущее поле' : x < P1 ? 'провод до пластин' : 'провод за ними' });
    }
    let stop = () => {}; K.slider(controls, { label: 'плёнка выдута на', min: 0, max: 500, step: 5, value: st.x - XL, show: (x) => `${K.f(x / 10, 1)} см` }, (x) => { const q = XL + x; st.x = q > P1 - 5 && q < P1 + 17 ? (q < P1 + 6 ? P1 - 5 : P1 + 17) : q > P2 - 5 && q < P2 + 20 ? (q < P2 + 8 ? P2 - 5 : P2 + 20) : q; draw(); }); K.slider(controls, { label: 'ток в проводе', min: 0.5, max: 5, step: 0.5, value: st.I, show: (x) => `${K.f(x, 1)} А` }, (x) => { st.I = x; draw(); });
    K.button(buttons, 'Зарядить', () => { stop(); stop = K.animate(6000, (k) => { st.k = k; draw(); }); }); draw();
  };
})(window);

// Молекулы в коробке: сколько их слева. Гистограмма наблюдений против числа расстановок.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['two-halves'] = function (el) {
    const W = 720, H = 400, BX = 30, BY = 50, BW = 320, BH = 240, GX = 400, GW = 290, GB = 300, GH = 210, DT = 0.05;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Соберутся ли слева?',
      note: 'В начале все молекулы слева. Отпусти их и следи, сколько раз они соберутся снова. Начни с четырёх, потом возьми десять и сто. Столбики — что увидели, линия — что обещает подсчёт расстановок.',
      w: W, h: H, aria: 'Слева коробка с молекулами, справа гистограмма: какую долю времени в левой половине было столько-то молекул',
    });
    const NS = [4, 10, 20, 50, 100], st = { i: 0, t: 0, h: [], n: 0 };
    const put = (cls, t, x, y, a = 'middle') => { const l = K.label(svg, cls, t); l.setAttribute('x', x); l.setAttribute('y', y); l.setAttribute('text-anchor', a); return l; };
    K.s('rect', { x: BX, y: BY, width: BW, height: BH, fill: 'none', stroke: 'var(--fig-ink)', 'stroke-width': 3 }, svg); K.s('path', { d: `M${BX + BW / 2} ${BY}V${BY + BH}`, stroke: 'var(--fig-soft)', 'stroke-width': 2, 'stroke-dasharray': '6 6' }, svg);
    const mols = Array.from({ length: 100 }, () => K.s('circle', { r: 5, fill: 'var(--fig-a)' }, svg)), bars = K.s('path', { fill: 'var(--fig-b)', 'fill-opacity': 0.6 }, svg), th = K.s('path', { fill: 'none', stroke: 'var(--fig-c)', 'stroke-width': 2.6 }, svg);
    K.s('path', { d: `M${GX} ${GB}H${GX + GW}`, stroke: 'var(--fig-ink)', 'stroke-width': 2 }, svg); const x0 = put('lbl-m', '0', GX, GB + 24), xm = put('lbl-m', '', GX + GW / 2, GB + 24), x1 = put('lbl-m', '', GX + GW, GB + 24); put('lbl-m', 'сколько молекул слева', GX + GW / 2, GB + 50); put('lbl-m', 'доля времени', GX, 40, 'start');
    const cnt = put('lbl', '', BX + BW / 2, BY + BH + 40), show = K.readout(read, { w: 'расстановок сейчас', s: 'энтропия расположения', p: 'шанс, что все слева' });
    const tri = (u, L) => { const m = ((u % (2 * L)) + 2 * L) % (2 * L); return m < L ? m : 2 * L - m; };
    /* у каждой молекулы своя скорость; доля x меньше половины — молекула слева */
    const xAt = (i, t) => tri(0.04 + 0.42 * ((i * 0.7549 + 0.1) % 1) + (i % 2 ? 1 : -1) * (0.23 + 0.55 * ((i * 0.6180 + 0.37) % 1)) * t, 1), yAt = (i, t) => tri((i * 0.5698 + 0.13) % 1 + (0.2 + 0.5 * ((i * 0.4142 + 0.71) % 1)) * t, 1);
    const left = (t, N) => { let c = 0; for (let i = 0; i < N; i++) if (xAt(i, t) < 0.5) c++; return c; }, lnC = (n, k) => { let s = 0; for (let i = 1; i <= k; i++) s += Math.log((n - k + i) / i); return s; };
    function draw() {
      const N = NS[st.i], w = GW / (N + 1), top = Math.exp(lnC(N, N / 2) - N * Math.log(2)) * 1.35, Y = (p) => GB - Math.min(1, p / top) * GH, now = left(st.t, N), lw = lnC(N, now);
      mols.forEach((m, i) => { m.setAttribute('opacity', i < N ? 1 : 0); if (i < N) { m.setAttribute('cx', (BX + 9 + xAt(i, st.t) * (BW - 18)).toFixed(1)); m.setAttribute('cy', (BY + 9 + yAt(i, st.t) * (BH - 18)).toFixed(1)); } });
      let b = '', l = ''; for (let k = 0; k <= N; k++) { const x = GX + k * w, p = st.n ? (st.h[k] || 0) / st.n : 0; if (p > 0) b += `M${(x + w * 0.1).toFixed(1)} ${GB}V${Y(p).toFixed(1)}h${(w * 0.8).toFixed(1)}V${GB}Z`; const y = Y(Math.exp(lnC(N, k) - N * Math.log(2))).toFixed(1); l += `${k ? 'V' : `M${x} `}${y}h${w.toFixed(2)}`; }
      bars.setAttribute('d', b || 'M0 0'); th.setAttribute('d', l); xm.textContent = String(N / 2); x1.textContent = String(N); cnt.textContent = `слева ${now}, справа ${N - now}`;
      const big = (x) => (x < Math.log(1e5) ? K.f(Math.exp(x), 0) : `≈10^${K.f(x / Math.LN10, 0)}`), tot = N * Math.log(2); show({ w: big(lw), s: `${K.f(lw, 1)} k`, p: tot < Math.log(1e7) ? `1 из ${K.f(2 ** N, 0)}` : `1 из 10^${K.f(tot / Math.LN10, 0)}` });
    }
    let stop = () => {}; const off = () => { stop(); st.t = 0; st.n = 0; st.h = []; };
    K.slider(controls, { label: 'молекул', min: 0, max: 4, step: 1, value: 0, show: (x) => String(NS[x]) }, (x) => { off(); st.i = x; draw(); });
    K.button(buttons, 'Отпустить', () => { off(); stop = K.animate(20000, (u) => { const T = 60 * u; while ((st.n + 1) * DT <= T) { st.n++; const c = left(st.n * DT, NS[st.i]); st.h[c] = (st.h[c] || 0) + 1; } st.t = T; draw(); }); });
    draw();
  };
})(window);

// Две точки через круглый объектив: кружки Эйри складываются, критерий Рэлея.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  const J1 = (x) => { let s = 0; for (let i = 0; i < 60; i++) { const t = Math.PI * (i + 0.5) / 60; s += Math.cos(t - x * Math.sin(t)); } return s / 60; };
  const T = Array.from({ length: 801 }, (_, i) => { const x = i / 10; return x < 0.05 ? 1 : (2 * J1(x) / x) ** 2; }), A = (x) => { const u = Math.min(799, Math.abs(x) * 10), i = Math.floor(u); return T[i] + (T[i + 1] - T[i]) * (u - i); }; // кружок Эйри с шагом 0,1
  g.DEMOS['two-stars'] = function (el) {
    const W = 720, H = 400, NX = 64, NY = 36, C = 6, X0 = 20, Y0 = 20, SC = 3; // SC угловых секунд на половину ширины
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Раздели двойную звезду',
      note: 'Уменьшай угол между звёздами, пока не перестанешь видеть две. Затем нажми «Увеличить картинку»: поможет ли? Теперь прибавь диаметр объектива.',
      w: W, h: H, aria: 'Изображение двух звёзд в телескопе и график освещённости вдоль них',
    });
    const st = { D: 0.1, l: 550, a: 2.2, z: 1 };
    const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; };
    const ln = (c, w, da) => K.s('path', Object.assign({ fill: 'none', stroke: `var(--fig-${c})`, 'stroke-width': w }, da ? { 'stroke-dasharray': da } : {}), svg);
    const px = []; for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) px.push(K.s('rect', { x: X0 + i * C, y: Y0 + j * C, width: C + 0.4, height: C + 0.4 }, svg)); K.s('rect', { x: X0, y: Y0, width: NX * C, height: NY * C, fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 2 }, svg);
    ln('ink', 2).setAttribute('d', `M${X0} 350H${X0 + NX * C}`); const c1 = ln('b', 1.8, '6 5'), c2 = ln('c', 1.8, '6 5'), gr = ln('a', 3); put('вдоль линии звёзд', X0 + NX * C / 2, 382);
    const lens = K.s('circle', { cx: 570, cy: 128, fill: 'var(--fig-b)', 'fill-opacity': 0.22, stroke: 'var(--fig-b)', 'stroke-width': 2.4 }, svg), lt = put('', 570, 262), ver = put('', 570, 320, 'middle', 'lbl-d');
    const show = K.readout(read, { t: 'предел по Рэлею', a: 'угол между звёздами', d: 'провал между ними' }), SEC = 206265;
    function draw() {
      const k = Math.PI * st.D / (st.l * 1e-9) / SEC, h = st.a / 2, sc = Math.max(SC / st.z, st.a * 0.65), c = K.rgb(st.l), I = (x, y) => A(k * Math.hypot(x - h, y)) + A(k * Math.hypot(x + h, y)); let M = 0; for (let i = 0; i <= 60; i++) M = Math.max(M, I(st.a * i / 60, 0));
      px.forEach((p, n) => { const i = n % NX, j = Math.floor(n / NX), x = ((i + 0.5) / NX * 2 - 1) * sc, y = ((j + 0.5) / NY * 2 - 1) * sc * NY / NX; p.setAttribute('fill', K.css(c, Math.min(1, I(x, y) / M * 1.1))); });
      const P = (f) => { let d = ''; for (let i = 0; i <= 192; i++) { const x = (i / 96 - 1) * sc; d += `${i ? 'L' : 'M'}${(X0 + i * NX * C / 192).toFixed(1)} ${(349 - 88 * f(x) / M).toFixed(1)}`; } return d; }; gr.setAttribute('d', P((x) => I(x, 0))); c1.setAttribute('d', P((x) => A(k * (x - h)))); c2.setAttribute('d', P((x) => A(k * (x + h))));
      lens.setAttribute('r', 14 + 300 * st.D); lt.textContent = `D = ${K.f(st.D * 100, 0)} см`; const t = 1.22 * st.l * 1e-9 / st.D * SEC, dip = 1 - I(0, 0) / M; ver.textContent = st.a < t * 0.8 ? 'слились' : st.a < t * 1.05 ? 'на пределе' : 'видны две';
      show({ t: `${K.f(t, 2)}″`, a: `${K.f(st.a, 2)}″`, d: dip > 0.005 ? `${K.f(dip * 100, 0)} %` : 'нет' });
    }
    K.slider(controls, { label: 'угол между звёздами', min: 0.2, max: 4, step: 0.05, value: st.a, show: (x) => `${K.f(x, 2)}″` }, (x) => { st.a = x; draw(); });
    K.slider(controls, { label: 'диаметр объектива', min: 0.05, max: 0.3, step: 0.01, value: st.D, show: (x) => `${K.f(x * 100, 0)} см` }, (x) => { st.D = x; draw(); });
    K.slider(controls, { label: 'длина волны', min: 420, max: 680, step: 10, value: st.l, show: (x) => `${K.f(x, 0)} нм` }, (x) => { st.l = x; draw(); });
    const bz = K.button(buttons, 'Увеличить картинку', () => { st.z = st.z === 1 ? 2 : 1; bz.textContent = st.z === 1 ? 'Увеличить картинку' : 'Вернуть масштаб'; draw(); });
    draw();
  };
})(window);

// Поле двух длинных параллельных проводов в плоскости разреза: стрелки поля и сложение векторов в пробной точке.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['two-wires-field'] = function (el) {
    const W = 720, H = 400, CX = 360, CY = 190, PX = 24; // 24 точки на сантиметр
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Два провода, одно поле',
      note: 'Провода смотрят на тебя концами. Точка внутри кружка: ток к нам, крест: от нас. Предскажи: где поле нулевое, если токи одинаковы? Куда уйдёт нулевая точка, если один ток уменьшить? Тонкие стрелки показывают поля проводов, каждая цвета своего провода. Толстая показывает их сумму.',
      w: W, h: H, aria: 'Стрелки магнитного поля вокруг двух проводов и сложение двух векторов в пробной точке',
    });
    const st = { a: 10, b: 10, x: 5, y: 3 }, D = 10; // токи, А; точка, см; между проводами 10 см
    const F = (I, x0, x, y) => { const dx = x - x0, dy = y, q = dx * dx + dy * dy; return q < 0.02 ? [0, 0] : [-20 * I * dy / q, 20 * I * dx / q]; }; // мкТл, ось y вверх
    const sum = (x, y) => { const p = F(st.a, -D / 2, x, y), q = F(st.b, D / 2, x, y); return [p[0] + q[0], p[1] + q[1], p, q]; };
    const grid = []; for (let j = -7; j <= 7; j++) for (let i = -14; i <= 14; i++) grid.push({ x: i, y: j, a: K.arrow(svg, 'demo-field', 2) });
    grid.forEach((q) => { q.a.el.style.color = 'var(--fig-soft)'; q.a.el.querySelector('line').style.stroke = 'var(--fig-soft)'; q.a.el.querySelector('polygon').style.fill = 'var(--fig-soft)'; });
    const wire = [-D / 2, D / 2].map((x, i) => { const c = `var(--fig-${i ? 'c' : 'b'})`, G = K.s('g', { transform: `translate(${CX + x * PX} ${CY})` }, svg); K.s('circle', { r: 15, fill: 'var(--fig-bg, #111)', stroke: c, 'stroke-width': 3 }, G); return { dot: K.s('circle', { r: 5, fill: c }, G), cr: K.s('path', { d: 'M-8 -8L8 8M-8 8L8 -8', stroke: c, 'stroke-width': 3 }, G) }; });
    const paint = (c, w) => { const a = K.arrow(svg, '', w); a.el.querySelector('line').style.stroke = `var(--fig-${c})`; a.el.querySelector('polygon').style.fill = `var(--fig-${c})`; return a; };
    const v1 = paint('b', 3), v2 = paint('c', 3), vs = paint('a', 4.4), P = K.s('circle', { r: 6, fill: 'var(--fig-ink)' }, svg);
    const show = K.readout(read, { p: 'поле первого', q: 'поле второго', s: 'вместе' });
    function draw() {
      grid.forEach((q) => { const [u, v] = sum(q.x, q.y), B = Math.hypot(u, v), near = Math.min(Math.hypot(q.x + D / 2, q.y), Math.hypot(q.x - D / 2, q.y)) < 0.9; if (near || B < 0.4) return q.a.hide(); const L = Math.min(9.5, 3 + 1.9 * Math.log(1 + B / 3)), X = CX + q.x * PX, Y = CY - q.y * PX; q.a.set(X - u / B * L, Y + v / B * L, X + u / B * L, Y - v / B * L); q.a.el.setAttribute('opacity', Math.min(1, 0.22 + B / 60).toFixed(2)); });
      [st.a, st.b].forEach((I, i) => { wire[i].dot.setAttribute('visibility', I > 0 ? 'visible' : 'hidden'); wire[i].cr.setAttribute('visibility', I < 0 ? 'visible' : 'hidden'); });
      const [u, v, p, q] = sum(st.x, st.y), X = CX + st.x * PX, Y = CY - st.y * PX, hot = Math.hypot(st.x + D / 2, st.y) < 0.5 || Math.hypot(st.x - D / 2, st.y) < 0.5, k = 1.3, top = Math.max(Math.hypot(...p), Math.hypot(...q), Math.hypot(u, v)) * k, z = top > 150 ? 150 / top : 1, cut = ([a, b]) => [a * k * z, b * k * z];
      P.setAttribute('cx', X); P.setAttribute('cy', Y);
      [[v1, p], [v2, q], [vs, [u, v]]].forEach(([a, w]) => { if (hot) return a.hide(); const [m, n] = cut(w); a.set(X, Y, X + m, Y - n); });
      const t = (w) => (hot ? 'внутри провода' : `${K.f(Math.hypot(w[0], w[1]), 1)} мкТл`); show({ p: t(p), q: t(q), s: t([u, v]) });
    }
    const sI = (l, k) => K.slider(controls, { label: l, min: -20, max: 20, step: 1, value: st[k], show: (x) => (x ? `${K.f(Math.abs(x), 0)} А ${x > 0 ? 'к нам' : 'от нас'}` : 'выключен') }, (x) => { st[k] = x; draw(); });
    const s1 = sI('ток слева', 'a'), s2 = sI('ток справа', 'b');
    const sx = K.slider(controls, { label: 'точка: вправо', min: -13, max: 13, step: 0.5, value: st.x, show: (x) => `${K.f(x, 1)} см` }, (x) => { st.x = x; draw(); });
    const sy = K.slider(controls, { label: 'точка: вверх', min: -7, max: 7, step: 0.5, value: st.y, show: (x) => `${K.f(x, 1)} см` }, (x) => { st.y = x; draw(); });
    const set = (a, b, x, y) => () => { Object.assign(st, { a, b, x, y }); s1.set(a); s2.set(b); sx.set(x); sy.set(y); draw(); };
    K.button(buttons, 'В одну сторону', set(10, 10, 0, 3)); K.button(buttons, 'В разные', set(10, -10, 0, 0)); K.button(buttons, 'Один провод', set(10, 0, 0, 0));
    draw();
  };
})(window);

// Вакуумный диод: облако электронов у катода, закон трёх вторых, насыщение.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['vacuum-diode'] = function (el) {
    const W = 720, H = 400, GX = 420, GY = 300, GW = 260, GH = 220, UM = 200, IM = 60;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Вакуумный диод',
      note: 'Сначала поднимай напряжение при постоянном накале. Предскажи, когда ток перестанет расти и что поможет поднять его дальше. Потом поменяй накал и сравни начало кривых.',
      w: W, h: H, aria: 'Электроны летят от горячего катода к аноду, рядом график тока от напряжения',
    });
    const st = { U: 60, T: 2400 }, put = (t, x, y, a = 'middle', c = 'lbl-m') => { const l = K.label(svg, c, t); l.setAttribute('x', x); l.setAttribute('y', y); l.setAttribute('text-anchor', a); return l; };
    const child = (U) => (U <= 0 ? 0 : 0.02 * U ** 1.5), sat = (T) => 0.1 * 1000 * 60 * T * T * Math.exp(-4.5 / (8.62e-5 * T)); // мА: 0,1 см² вольфрама
    const cur = (U, T) => { const a = child(U), b = sat(T); return a ? (a ** -4 + b ** -4) ** -0.25 : 0; };
    K.s('rect', { x: 40, y: 70, width: 300, height: 230, rx: 70, fill: 'var(--fig-soft)', 'fill-opacity': 0.08, stroke: 'var(--fig-soft)', 'stroke-width': 2 }, svg);
    const glow = K.s('rect', { x: 72, y: 104, width: 34, height: 162, rx: 12, fill: 'var(--fig-d)' }, svg); K.s('rect', { x: 84, y: 110, width: 10, height: 150, rx: 4, fill: 'var(--fig-d)' }, svg); K.s('rect', { x: 290, y: 110, width: 10, height: 150, rx: 4, fill: 'var(--fig-c)' }, svg); put('катод', 90, 336); put('анод', 294, 336); const sg = put('', 318, 100);
    const N = 44, els = Array.from({ length: N }, (_, i) => ({ c: K.s('circle', { r: 5, fill: 'var(--fig-b)' }, svg), y: 118 + ((i * 0.618) % 1) * 134, q: (i * 0.7549) % 1, r: 8 + 46 * ((i * 0.5698) % 1) }));
    K.s('path', { d: `M${GX} ${GY - GH - 16}V${GY}H${GX + GW + 12}`, fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 2 }, svg); put('I, мА', GX + 10, GY - GH - 12, 'start'); put('U, В', GX + GW + 6, GY + 48, 'end'); [100, 200].forEach((v) => { K.s('path', { d: `M${GX + v / UM * GW} ${GY - 5}V${GY + 5}`, stroke: 'var(--fig-soft)', 'stroke-width': 2 }, svg); put(v, GX + v / UM * GW, GY + 24); }); [20, 40].forEach((v) => { K.s('path', { d: `M${GX - 5} ${GY - v / IM * GH}H${GX + 5}`, stroke: 'var(--fig-soft)', 'stroke-width': 2 }, svg); put(v, GX - 12, GY - v / IM * GH + 6, 'end'); });
    const law = K.s('path', { fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 1.8, 'stroke-dasharray': '6 6' }, svg), line = K.s('path', { fill: 'none', stroke: 'var(--fig-a)', 'stroke-width': 3.4 }, svg), dot = K.s('circle', { r: 7, fill: 'var(--fig-a)' }, svg), show = K.readout(read, { i: 'ток', s: 'насыщение', m: 'режим' });
    const xy = (U, I) => `${(GX + U / UM * GW).toFixed(1)} ${(GY - Math.min(IM, I) / IM * GH).toFixed(1)}`, pathOf = (f, top) => { let d = ''; for (let i = 0; i <= 100; i++) { const U = i / 100 * UM, I = f(U); if (I > top) break; d += `${i ? 'L' : 'M'}${xy(U, I)}`; } return d; };
    let ph = 0;
    function place() { // доля летящих равна доле тока от насыщения, остальные висят у катода
      const I = cur(st.U, st.T), S = sat(st.T), share = I / S, n = Math.round(Math.min(1, 0.35 + S / 60) * N), sp = Math.sqrt(Math.max(0, st.U) / 100);
      els.forEach((e, i) => { const on = i < n, fly = on && (i + 0.5) / n < share; e.c.setAttribute('visibility', on ? 'visible' : 'hidden'); const c = (ph * (0.35 + 0.65 * sp) + e.q) % 1; const x = fly ? 98 + 190 * c * c : 98 + e.r * (0.6 + 0.4 * Math.sin(ph * 5 + i * 2)); e.c.setAttribute('cx', x.toFixed(1)); e.c.setAttribute('cy', (e.y + (fly ? 0 : 5 * Math.sin(ph * 7 + i))).toFixed(1)); });
    }
    function draw() {
      const I = cur(st.U, st.T), S = sat(st.T); law.setAttribute('d', pathOf(child, IM)); line.setAttribute('d', pathOf((U) => cur(U, st.T), IM)); dot.setAttribute('cx', GX + Math.max(0, st.U) / UM * GW); dot.setAttribute('cy', GY - Math.min(IM, I) / IM * GH);
      glow.setAttribute('fill-opacity', (0.1 + (st.T - 2200) / 300 * 0.45).toFixed(2)); sg.textContent = st.U > 0 ? '+' : st.U < 0 ? '−' : '';
      show({ i: `${K.f(I, 1)} мА`, s: `${K.f(S, 1)} мА`, m: st.U < 0 ? 'заперт' : st.U === 0 ? 'почти нет тока' : I / S > 0.93 ? 'насыщение' : I / child(st.U) > 0.93 ? 'закон 3/2' : 'переход' }); place();
    }
    let stop = () => {}; const run = () => { stop(); const p0 = ph; stop = K.animate(7000, (k) => { ph = p0 + 7 * k; place(); }); };
    const sU = K.slider(controls, { label: 'напряжение на аноде', min: -40, max: UM, step: 5, value: st.U, show: (x) => `${K.f(x, 0)} В` }, (x) => { st.U = x; draw(); });
    const sT = K.slider(controls, { label: 'накал катода', min: 2200, max: 2500, step: 20, value: st.T, show: (x) => `${K.f(x, 0)} К` }, (x) => { st.T = x; draw(); });
    const set = (U, T) => () => { st.U = U; st.T = T; sU.set(U); sT.set(T); draw(); run(); };
    K.button(buttons, 'Пустить электроны', run); K.button(buttons, 'Поменять полюсы', set(-40, 2400)); K.button(buttons, 'Насыщение', set(200, 2400));
    draw();
  };
})(window);

// Изотермическое сжатие углекислого газа по Ван-дер-Ваальсу: цилиндр и точка на изотерме.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['vdw-iso'] = function (el) {
    const W = 720, H = 420, TK = 304, PK = 7.4, VK = 128, GX = 300, GY = 360, GW = 390, GH = 320, VL = 0.45, VR = 4, PM = 2, BX = 40, BW = 150, BOT = 360, N = 26;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Сожми углекислый газ',
      note: 'Цилиндр стоит в большой ванне с водой, и температура не меняется. Предскажи, что будет с давлением, когда появится жидкость. Потом подними температуру выше 31 °C и сожми ещё раз: где граница?',
      w: W, h: H, aria: 'Слева цилиндр с жидкостью и паром под поршнем, справа изотерма на диаграмме давление — объём',
    });
    const pr = (v, t) => (8 * t) / (3 * v - 1) - 3 / (v * v), X = (v) => GX + 14 + (v - VL) / (VR - VL) * (GW - 40), Y = (p) => GY - p / PM * (GH - 14);
    const st = { T: 275, v: 3.8, k: 0 }; let sh = null;
    function shelf(t) {
      if (t >= 1) return null; const f = (v) => 4 * t * v ** 3 - (3 * v - 1) ** 2, bis = (h, lo, hi) => { const s = h(lo) > 0; for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if ((h(m) > 0) === s) lo = m; else hi = m; } return (lo + hi) / 2; };
      const a = bis(f, 0.34, 1), b = bis(f, 1, 40); let lo = Math.max(1e-6, pr(a, t)), hi = pr(b, t), v1, v3;
      for (let i = 0; i < 60; i++) { const p = (lo + hi) / 2; v1 = bis((v) => pr(v, t) - p, 0.3334, a); v3 = bis((v) => pr(v, t) - p, b, 900); if ((8 * t / 3) * Math.log((3 * v3 - 1) / (3 * v1 - 1)) + 3 / v3 - 3 / v1 - p * (v3 - v1) > 0) lo = p; else hi = p; }
      return { p: (lo + hi) / 2, v1, v3 };
    }
    const ln = (c, w, dash = '') => K.s('path', { fill: 'none', stroke: `var(${c})`, 'stroke-width': w, 'stroke-dasharray': dash, 'stroke-linejoin': 'round' }, svg);
    const put = (cls, t, x, y, a = 'start') => { const l = K.label(svg, cls, t); l.setAttribute('x', x); l.setAttribute('y', y); l.setAttribute('text-anchor', a); return l; };
    const dome = K.s('path', { fill: 'var(--fig-d)', 'fill-opacity': 0.14, stroke: 'var(--fig-d)', 'stroke-width': 1.6 }, svg); { const L = [], R = []; for (let t = 0.8; t < 0.999; t += 0.008) { const s = shelf(t); L.push([s.v1, s.p]); R.unshift([s.v3, s.p]); } dome.setAttribute('d', `M${[...L, [1, 1], ...R].map(([v, p]) => `${X(Math.min(v, VR)).toFixed(1)} ${Y(p).toFixed(1)}`).join('L')}V${GY}H${X(L[0][0])}Z`); }
    ln('--fig-ink', 2).setAttribute('d', `M${GX} 20V${GY}H${GX + GW}`); put('lbl-m', 'давление', GX + 10, 30); put('lbl-m', 'объём', GX + GW, GY + 26, 'end');
    const wave = ln('--fig-soft', 2, '6 5'), iso = ln('--fig-a', 3.4), pt = K.s('circle', { r: 8, fill: 'var(--fig-ink)' }, svg);
    ln('--fig-ink', 4).setAttribute('d', `M${BX} 30V${BOT}H${BX + BW}V30`); const vap = K.s('rect', { x: BX + 3, width: BW - 6, fill: 'var(--fig-b)' }, svg), liq = K.s('rect', { x: BX + 3, width: BW - 6, fill: 'var(--fig-b)', 'fill-opacity': 0.6 }, svg), men = ln('--fig-ink', 2), mols = Array.from({ length: N }, () => K.s('circle', { r: 4.5, fill: 'var(--fig-a)' }, svg)), pis = K.s('rect', { x: BX + 3, width: BW - 6, height: 14, fill: 'var(--fig-soft)', stroke: 'var(--fig-ink)', 'stroke-width': 2 }, svg), cap = put('lbl-m', '', BX + BW / 2, BOT + 28, 'middle');
    const show = K.readout(read, { p: 'давление', V: 'объём моля', x: 'доля жидкости' }), pts = (a, b, n, f) => Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n).map(f), D = (q) => q.length ? `M${q.map(([v, p]) => `${X(v).toFixed(1)} ${Y(Math.min(p, PM)).toFixed(1)}`).join('L')}` : '';
    function curve() {
      const t = st.T / TK; sh = shelf(t); let v0 = VL; while (pr(v0, t) > PM) v0 += 0.002; st.min = v0; const at = (v) => [v, pr(v, t)];
      iso.setAttribute('d', D(sh ? [...pts(v0, sh.v1, 60, at), ...pts(Math.min(sh.v3, VR), VR, 40, (v) => (v <= sh.v3 ? [v, sh.p] : at(v)))] : pts(v0, VR, 120, at))); wave.setAttribute('d', sh ? D(pts(sh.v1, Math.min(sh.v3, VR), 80, at)) : '');
    }
    function draw() {
      const t = st.T / TK, v = Math.max(st.v, st.min), inn = sh && v > sh.v1 && v < sh.v3, p = inn ? sh.p : pr(v, t), x = inn ? (sh.v3 - v) / (sh.v3 - sh.v1) : sh && v <= sh.v1 ? 1 : 0, h = 300 * v / 3.95, y = BOT - h, hl = sh ? 300 * Math.min(v, sh.v1) * x / 3.95 : 0;
      pt.setAttribute('cx', X(v)); pt.setAttribute('cy', Y(p)); pis.setAttribute('y', y - 14); vap.setAttribute('y', y); vap.setAttribute('height', Math.max(0, h - hl)); const den = 1 / (inn ? sh.v3 : v); vap.setAttribute('fill-opacity', Math.min(0.5, 0.05 + 0.2 * den).toFixed(3)); liq.setAttribute('y', BOT - hl); liq.setAttribute('height', Math.max(0, hl)); men.setAttribute('d', inn && hl > 0.5 ? `M${BX + 3} ${BOT - hl}h${BW - 6}` : '');
      mols.forEach((m, i) => { const w = i < Math.round(N * x), top = w ? BOT - hl : y, hh = w ? hl : h - hl, a = (i * 0.7549 + 0.1) % 1, b = (i * 0.5698 + 0.13) % 1; m.setAttribute('cx', (BX + 10 + a * (BW - 20)).toFixed(1)); m.setAttribute('cy', (top + 5 + b * Math.max(0, hh - 10)).toFixed(1)); });
      cap.textContent = !sh ? 'сверхкритический, границы нет' : inn ? 'жидкость и насыщенный пар' : v <= sh.v1 ? 'только жидкость' : 'только пар'; show({ p: `${K.f(p * PK, 1)} МПа`, V: `${K.f(v * VK, 0)} см³`, x: sh ? `${K.f(100 * x, 0)} %` : 'границы нет' });
    }
    let stop = () => {}; const sv = {};
    K.slider(controls, { label: 'температура', min: 265, max: 335, step: 5, value: st.T, show: (x) => `${K.f(x, 0)} К (${K.f(x - 273, 0)} °C)` }, (x) => { stop(); st.T = x; curve(); draw(); });
    sv.v = K.slider(controls, { label: 'объём моля', min: 0.6, max: 3.8, step: 0.02, value: st.v, show: (x) => `${K.f(x * VK, 0)} см³` }, (x) => { stop(); st.v = x; draw(); });
    K.button(buttons, 'Сжать', () => { stop(); const a = 3.8, b = Math.max(0.6, st.min); stop = K.animate(8000, (k) => { st.v = a + (b - a) * k; sv.v.set(st.v); draw(); }); });
    put('lbl-m', 'по Ван-дер-Ваальсу; на опыте полка ниже', GX + GW, GY + 50, 'end'); curve(); draw();
  };
})(window);

// Мгновенная скорость как предел средней: при Δt → 0 хорда Δr ложится на касательную.
(function (g) {
  'use strict';
  const K = g.DemoKit;

  // Движение по кривой: x = 1,4t, y = 1,7 + 1,5·sin(0,75t) (метры, секунды).
  const pos = (t) => ({ x: 1.4 * t, y: 1.7 + 1.5 * Math.sin(0.75 * t) });
  const vel = (t) => ({ x: 1.4, y: 1.125 * Math.cos(0.75 * t) });
  const speed = (t) => Math.hypot(1.4, 1.125 * Math.cos(0.75 * t));

  // Путь вдоль траектории — интеграл модуля скорости (метод Симпсона).
  function pathLen(t1, t2) {
    const n = 200, h = (t2 - t1) / n;
    let sum = speed(t1) + speed(t2);
    for (let i = 1; i < n; i++) sum += speed(t1 + i * h) * (i % 2 ? 4 : 2);
    return (sum * h) / 3;
  }

  g.DEMOS['velocity-limit'] = function (el) {
    const W = 720, H = 400, S = 78, X0 = 44, Y0 = 372;
    const X = (x) => X0 + x * S, Y = (y) => Y0 - y * S;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Средняя скорость превращается в мгновенную',
      note: 'Двигай ползунок Δt влево или нажми «Δt → 0». Смотри на две вещи: хорда Δr прижимается к траектории, а стрелка средней скорости поворачивается и совпадает с касательной.',
      w: W, h: H, aria: 'Траектория точки, хорда перемещения и векторы средней и мгновенной скорости',
    });

    // оси
    K.s('line', { x1: X0, y1: Y0, x2: W - 16, y2: Y0, class: 'soft', stroke: 'currentColor', 'stroke-width': 1, style: 'color:var(--fig-soft)' }, svg);
    K.s('line', { x1: X0, y1: Y0, x2: X0, y2: 16, stroke: 'currentColor', 'stroke-width': 1, style: 'color:var(--fig-soft)' }, svg);
    const tO = K.label(svg, 'lbl-m', 'O'); tO.setAttribute('x', X0 - 20); tO.setAttribute('y', Y0 + 18);
    const tx = K.label(svg, 'lbl-m', 'x, м'); tx.setAttribute('x', W - 54); tx.setAttribute('y', Y0 + 22);
    const ty = K.label(svg, 'lbl-m', 'y, м'); ty.setAttribute('x', X0 + 8); ty.setAttribute('y', 28);

    // траектория
    let d = '';
    for (let t = 0; t <= 6.01; t += 0.05) { const p = pos(t); d += (d ? ' L ' : 'M ') + X(p.x).toFixed(1) + ' ' + Y(p.y).toFixed(1); }
    K.s('path', { d, fill: 'none', stroke: 'var(--fig-soft)', 'stroke-width': 2, 'stroke-dasharray': '2 5', 'stroke-linecap': 'round' }, svg);

    const tangent = K.s('line', { stroke: 'var(--fig-a)', 'stroke-width': 1, 'stroke-dasharray': '6 6', opacity: .6 }, svg);
    const r1 = K.arrow(svg, 'vec-r', 1.4); r1.el.setAttribute('style', 'color:var(--fig-soft);stroke:var(--fig-soft);fill:var(--fig-soft)');
    const r2 = K.arrow(svg, 'vec-r', 1.4); r2.el.setAttribute('style', 'stroke:var(--fig-soft);fill:var(--fig-soft)');
    const dr = K.arrow(svg, 'vec-n', 2.4);
    const vAvg = K.arrow(svg, 'vec-t', 3);
    const vInst = K.arrow(svg, 'vec-u', 3);
    const p1 = K.s('circle', { r: 6, fill: 'var(--fig-ink)' }, svg);
    const p2 = K.s('circle', { r: 5, fill: 'var(--bg)', stroke: 'var(--fig-ink)', 'stroke-width': 2 }, svg);
    const l1 = K.label(svg, '', '1'), l2 = K.label(svg, '', '2');
    const lv = K.label(svg, 'lbl-a', 'υ'), la = K.label(svg, 'lbl-b', 'υср'), ldr = K.label(svg, 'lbl-d', 'Δr');

    const state = { t1: 1.4, k: 10 };
    const dtOf = (k) => 2 * Math.pow(0.005, k / 100); // от 2 с до 0,01 с

    const show = K.readout(read, {
      dt: 'Δt =', dr: '|Δr| =', ds: 'путь Δs =', va: '|υср| =', v: '|υ| =', ang: 'угол между ними',
    });

    function draw() {
      const dt = dtOf(state.k);
      const a = pos(state.t1), b = pos(state.t1 + dt), v = vel(state.t1);
      const ax = X(a.x), ay = Y(a.y), bx = X(b.x), by = Y(b.y);
      r1.set(X0, Y0, ax, ay); r2.set(X0, Y0, bx, by);
      dr.set(ax, ay, bx, by);
      // векторы скорости в масштабе «сколько метров за 1 секунду»
      const avg = { x: (b.x - a.x) / dt, y: (b.y - a.y) / dt };
      vAvg.set(ax, ay, X(a.x + avg.x), Y(a.y + avg.y));
      vInst.set(ax, ay, X(a.x + v.x), Y(a.y + v.y));
      const L = 4;
      tangent.setAttribute('x1', X(a.x - v.x * L)); tangent.setAttribute('y1', Y(a.y - v.y * L));
      tangent.setAttribute('x2', X(a.x + v.x * L)); tangent.setAttribute('y2', Y(a.y + v.y * L));
      p1.setAttribute('cx', ax); p1.setAttribute('cy', ay);
      p2.setAttribute('cx', bx); p2.setAttribute('cy', by);
      l1.setAttribute('x', ax - 18); l1.setAttribute('y', ay + 22);
      l2.setAttribute('x', bx + 8); l2.setAttribute('y', by + 22);
      lv.setAttribute('x', X(a.x + v.x) + 6); lv.setAttribute('y', Y(a.y + v.y) - 8);
      la.setAttribute('x', X(a.x + avg.x) + 6); la.setAttribute('y', Y(a.y + avg.y) + 20);
      ldr.setAttribute('x', (ax + bx) / 2 + 6); ldr.setAttribute('y', (ay + by) / 2 + 22);
      ldr.setAttribute('visibility', Math.hypot(bx - ax, by - ay) > 40 ? 'visible' : 'hidden');
      p2.setAttribute('visibility', Math.hypot(bx - ax, by - ay) > 8 ? 'visible' : 'hidden');
      l2.setAttribute('visibility', Math.hypot(bx - ax, by - ay) > 22 ? 'visible' : 'hidden');

      const drLen = Math.hypot(b.x - a.x, b.y - a.y);
      const ds = pathLen(state.t1, state.t1 + dt);
      const cos = (avg.x * v.x + avg.y * v.y) / (Math.hypot(avg.x, avg.y) * Math.hypot(v.x, v.y));
      const ang = (Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI;
      show({
        dt: `${K.f(dt, dt < 0.1 ? 3 : 2)} с`,
        dr: `${K.f(drLen, 3)} м`, ds: `${K.f(ds, 3)} м`,
        va: `${K.f(Math.hypot(avg.x, avg.y), 3)} м/с`, v: `${K.f(speed(state.t1), 3)} м/с`,
        ang: `${K.f(ang, 1)}°`,
      });
    }

    const sT = K.slider(controls, { label: 'момент t₁', min: 0.3, max: 4.4, step: 0.05, value: state.t1, show: (v) => `${K.f(v)} с` }, (v) => { stop(); state.t1 = v; draw(); });
    const sK = K.slider(controls, { label: 'промежуток Δt', min: 0, max: 100, step: 1, value: state.k, show: (v) => `${K.f(dtOf(v), dtOf(v) < 0.1 ? 3 : 2)} с` }, (v) => { stop(); state.k = v; draw(); });
    let stop = () => {};
    K.button(buttons, 'Δt → 0', () => {
      stop();
      const from = state.k;
      stop = K.animate(2600, (k) => { state.k = from + (100 - from) * (1 - Math.pow(1 - k, 2)); sK.set(Math.round(state.k)); draw(); });
    });
    K.button(buttons, 'Сначала', () => { stop(); state.k = 10; state.t1 = 1.4; sK.set(10); sT.set(1.4); draw(); });
    draw();
  };
})(window);

// Цепочка частиц: поперечная и продольная волна, снимок и одна отмеченная частица.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['wave-chain'] = function (el) {
    const W = 720, H = 420, N = 65, DX = 10, X0 = 40, Y1 = 110, Y2 = 300, M = 100, A = 13, AL = 8, AG = 60, TM = 16, IM = 30;        // 100 точек = 1 м
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Волна бежит, частицы стоят',
      note: 'Следи за крупной частицей: она качается около своего места. Внизу снимок смещений в этот же миг. Меняй частоту и скорость волны и смотри, что станет с длиной волны. Кнопка переключает поперечную волну на продольную. Размах сильно увеличен: в настоящей упругой волне частицы движутся во много раз медленнее самой волны.',
      w: W, h: H, aria: 'Ряд частиц, по которому бежит волна, и график смещения от координаты',
    });
    const st = { nu: 0.5, v: 1, t: 0, lon: false };
    const s = (d, w, c = '--fig-ink', dash = '') => K.s('path', { d, fill: 'none', stroke: `var(${c})`, 'stroke-width': w, 'stroke-dasharray': dash, 'stroke-linejoin': 'round' }, svg);
    s(`M${X0} ${Y2 + 86}V${Y2 - 86}M${X0} ${Y2}H700`, 1.6); const guide = s(`M${X0 + IM * DX} 50V${Y2 + 76}`, 1.3, '--fig-soft', '4 6');
    const cur = s('', 3, '--fig-a'), dim = s('', 2.2, '--fig-d'), pt = K.s('circle', { r: 7, fill: 'var(--fig-b)' }, svg);
    const ds = Array.from({ length: N }, (_, i) => K.s('circle', { r: i === IM ? 9 : 4.5, fill: `var(${i === IM ? '--fig-b' : '--fig-a'})` }, svg));
    const put = (cls, t, x, y) => { const l = K.label(svg, cls, t); l.setAttribute('x', x); l.setAttribute('y', y); return l; };
    put('', 'ξ', X0 + 10, Y2 - 72); put('lbl-m', 'x', 690, Y2 + 26); const lam = put('lbl-d', 'λ', 0, Y2 - 72), ty = put('lbl-m', '', X0, 30); const va = K.arrow(svg, 'vec-u'); va.set(560, 30, 640, 30); put('', 'υ', 652, 36);
    const show = K.readout(read, { l: 'длина волны', T: 'период', u: 'наибольшая скорость частицы' });
    const xi = (x) => { const q = 2 * Math.PI * st.nu * (st.t - x / M / st.v); return Math.cos(q); };
    function draw() {
      ds.forEach((c, i) => { const x = i * DX, z = xi(x); c.setAttribute('cx', X0 + x + (st.lon ? AL * z : 0)); c.setAttribute('cy', Y1 - (st.lon ? 0 : 3 * A * z)); });
      let d = ''; for (let i = 0; i <= 320; i++) { const x = i * 2; d += `${i ? 'L' : 'M'}${X0 + x} ${(Y2 - AG * xi(x)).toFixed(1)}`; } cur.setAttribute('d', d); pt.setAttribute('cx', X0 + IM * DX); pt.setAttribute('cy', Y2 - AG * xi(IM * DX));
      const L = st.v / st.nu * M, crest = ((st.t * st.v * M) % L + L) % L; dim.setAttribute('d', `M${X0 + crest} ${Y2 - 68}h${L}m0 -6v12M${X0 + crest} ${Y2 - 74}v12`); lam.setAttribute('x', X0 + crest + L / 2 - 6); const ok = crest + L <= 650; dim.setAttribute('opacity', ok ? 1 : 0); lam.setAttribute('opacity', ok ? 1 : 0);
      ty.textContent = st.lon ? 'продольная: сжатия и разрежения' : 'поперечная: горбы и впадины';
      const a = (st.lon ? AL : 3 * A) / M; show({ l: `${K.f(st.v / st.nu, 2)} м`, T: `${K.f(1 / st.nu, 2)} с`, u: `${K.f(2 * Math.PI * st.nu * a, 2)} м/с` });
    }
    let stop = () => {};
    const go = (k) => (x) => { stop(); st[k] = x; st.t = 0; draw(); };
    K.slider(controls, { label: 'частота', min: 0.4, max: 1, step: 0.1, value: st.nu, show: (x) => `${K.f(x, 1)} Гц` }, go('nu'));
    K.slider(controls, { label: 'скорость волны', min: 0.8, max: 2, step: 0.1, value: st.v, show: (x) => `${K.f(x, 1)} м/с` }, go('v'));
    K.button(buttons, 'Пуск', () => { stop(); stop = K.animate(TM * 1000, (k) => { st.t = TM * k; draw(); }); });
    K.button(buttons, 'Поперечная / продольная', () => { st.lon = !st.lon; draw(); });
    K.button(buttons, 'Сначала', () => { stop(); st.t = 0; draw(); });
    void guide; draw();
  };
})(window);

// Волновой пакет: гребень бежит с фазовой скоростью, огибающая с групповой.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['wave-packet'] = function (el) {
    const W = 720, H = 300, X0 = 30, Y0 = 150, A = 84, SG = 62, LA = 40, C0 = 190, V = 45, TM = 8;
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Гребень и группа',
      note: 'Большая точка сидит на одном гребне, ромб отмечает середину группы. Меняй групповую скорость и смотри, кто кого обгоняет. При 0,5 получатся волны на глубокой воде. Расплывание пакета здесь не показано.',
      w: W, h: H, aria: 'Волновой пакет с отмеченными гребнем и серединой группы',
    });
    const st = { q: 0.5, t: 0 };
    const s = (d, w, c = '--fig-ink', dash = '') => K.s('path', { d, fill: 'none', stroke: `var(${c})`, 'stroke-width': w, 'stroke-dasharray': dash, 'stroke-linejoin': 'round' }, svg);
    s(`M${X0} ${Y0}H700`, 1.6); s(`M${C0} 40V262`, 1.3, '--fig-soft', '4 6');
    const e1 = s('', 2, '--fig-d', '6 5'), cur = s('', 2.8, '--fig-a'), dm = s('', 2, '--fig-d'), pt = K.s('circle', { r: 8, fill: 'var(--fig-b)', stroke: 'var(--fig-ink)', 'stroke-width': 1.6 }, svg);
    dm.setAttribute('fill', 'var(--fig-d)');
    const put = (cls, t, x, y) => { const l = K.label(svg, cls, t); l.setAttribute('x', x); l.setAttribute('y', y); return l; };
    put('lbl-m', 'x', 690, Y0 + 26); const lb = put('lbl-b', 'гребень', 0, 34), ld = put('lbl-d', 'группа', 0, 284);
    const show = K.readout(read, { a: 'гребень прошёл', b: 'группа прошла', c: 'отношение скоростей U/υ' });
    function draw() {
      const c = C0 + st.q * V * st.t, p = C0 + V * st.t, env = (x) => Math.exp(-((x - c) ** 2) / (2 * SG * SG));
      let d = '', a = '', b = ''; for (let i = 0; i <= 670; i += 1) { const x = X0 + i, e = env(x); d += `${i ? 'L' : 'M'}${x} ${(Y0 - A * e * Math.cos(2 * Math.PI * (x - p) / LA)).toFixed(1)}`; if (i % 5 === 0) { a += `${i ? 'L' : 'M'}${x} ${(Y0 - A * e).toFixed(1)}`; b += `${i ? 'L' : 'M'}${x} ${(Y0 + A * e).toFixed(1)}`; } }
      cur.setAttribute('d', d); e1.setAttribute('d', a + b); pt.setAttribute('cx', p); pt.setAttribute('cy', Y0 - A * env(p)); dm.setAttribute('d', `M${c} ${250}l9 9l-9 9l-9 -9Z`);
      lb.setAttribute('x', Math.max(4, Math.min(620, p - 34))); ld.setAttribute('x', Math.max(4, Math.min(640, c + 18)));
      show({ a: `${K.f(V * st.t / LA, 1)} длин волн`, b: `${K.f(st.q * V * st.t / LA, 1)} длин волн`, c: K.f(st.q, 2) });
    }
    let stop = () => {};
    K.slider(controls, { label: 'групповая скорость / фазовая', min: -0.25, max: 1.25, step: 0.25, value: st.q, show: (x) => K.f(x, 2) }, (x) => { stop(); st.q = x; st.t = 0; draw(); });
    K.button(buttons, 'Пуск', () => { stop(); stop = K.animate(TM * 1000, (k) => { st.t = TM * k; draw(); }); });
    K.button(buttons, 'Сначала', () => { stop(); st.t = 0; draw(); });
    draw();
  };
})(window);

// Частица в глубокой яме: ширина, номер уровня, |ψ|², смесь двух состояний, поимка частицы.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['well-levels'] = function (el) {
    const W = 720, H = 430, X0 = 90, Y0 = 340, PE = 14.5, PL = 215, EM = 21; // пикселей на эВ и на нм
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Электрон в яме',
      note: 'Меняй ширину ямы и номер уровня. Потом нажми «Поймать 100 раз» и сравни точки с графиком. Кнопка «Смешать» складывает два соседних состояния: такое состояние уже не стационарное.',
      w: W, h: H, aria: 'Яма, уровни энергии и волновая функция электрона',
    });
    const st = { l: 1, n: 2, sq: 0, mix: 0, ph: 0 };
    const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; };
    const ln = (c, w, da) => K.s('path', Object.assign({ fill: 'none', stroke: `var(--fig-${c})`, 'stroke-width': w, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, da ? { 'stroke-dasharray': da } : {}), svg);
    const lv = ln('soft', 1.8), sel = ln('d', 2.4), wall = ln('ink', 5), f = ln('a', 3.4), dots = ln('b', 5), tl = [1, 2, 3, 4, 5, 6].map((n) => put('', 0, 0, 'start')), tx = put('стенка', 0, 408), hint = put('', 700, 36, 'end', 'lbl-d'); put('энергия', 14, 40, 'start');
    const E = (n) => 0.37603 * n * n / st.l ** 2, Y = (e) => Y0 - e * PE, psi = (n, u) => Math.sin(n * Math.PI * u);
    const dens = (u) => { if (!st.mix) return psi(st.n, u) ** 2; const a = psi(st.n, u), b = psi(st.n + 1, u); return (a * a + b * b + 2 * a * b * Math.cos(st.ph)) / 2; };
    const show = K.readout(read, { e: 'энергия', w: 'длина волны электрона', d: 'до следующего уровня', t: 'что видно' });
    function draw() {
      const w = st.l * PL, e = Math.min(E(st.n), EM); wall.setAttribute('d', `M${X0} 24V${Y0}H${X0 + w}V24`); let d = ''; tl.forEach((t, i) => { const n = i + 1, y = Y(E(n)), on = E(n) < EM; if (on) d += `M${X0} ${y}H${X0 + w}`; const near = n > 1 && Y(E(n - 1)) - y < 17; t.setAttribute('visibility', on && (!near || n === st.n) && !(n === st.n - 1 && Y(E(n)) - Y(E(st.n)) < 17) && !(n > st.n && Y(E(st.n)) - y < 17) ? 'visible' : 'hidden'); t.setAttribute('x', X0 + w + 14); t.setAttribute('y', y + 5); t.textContent = `n = ${n}: ${K.f(E(n), 2)} эВ`; }); lv.setAttribute('d', d || 'M0 0');
      sel.setAttribute('d', `M${X0} ${Y(e)}H${X0 + w}`); let q = ''; const A = st.sq || st.mix ? 46 : 30; for (let i = 0; i <= 200; i++) { const u = i / 200, v = st.sq || st.mix ? dens(u) / (st.mix ? 1.4 : 1) : psi(st.n, u); q += `${i ? 'L' : 'M'}${(X0 + u * w).toFixed(1)} ${(Y(e) - A * v).toFixed(1)}`; } f.setAttribute('d', q); tx.setAttribute('x', X0 + w / 2); tx.textContent = 'где поймали'; hint.textContent = E(st.n) > EM ? 'этот уровень выше рисунка' : st.mix ? '|ψ|² смеси' : st.sq ? '|ψ|²' : 'ψ';
      show({ e: `${K.f(E(st.n), 2)} эВ`, w: `${K.f(2 * st.l / st.n, 2)} нм`, d: `${K.f(E(st.n + 1) - E(st.n), 2)} эВ`, t: st.mix ? 'горб ходит от стенки к стенке' : `горбов ${st.n}, нулей внутри ${st.n - 1}` });
    }
    let stop = null; const halt = () => { if (stop) stop(); stop = null; }, clear = () => dots.setAttribute('d', 'M0 0'), off = () => { halt(); st.mix = 0; st.ph = 0; clear(); bm.textContent = 'Смешать с соседним'; };
    K.slider(controls, { label: 'ширина ямы', min: 0.4, max: 2, step: 0.05, value: st.l, show: (x) => `${K.f(x, 2)} нм` }, (x) => { st.l = x; clear(); draw(); }); K.slider(controls, { label: 'номер уровня', min: 1, max: 5, step: 1, value: st.n, show: (x) => K.f(x, 0) }, (x) => { off(); st.n = x; draw(); });
    const bs = K.button(buttons, 'Показать |ψ|²', () => { st.sq = 1 - st.sq; bs.textContent = st.sq ? 'Показать ψ' : 'Показать |ψ|²'; draw(); });
    let seed = 11; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    K.button(buttons, 'Поймать 100 раз', () => { if (st.mix) off(); halt(); st.sq = 1; bs.textContent = 'Показать ψ'; const P = []; while (P.length < 100) { const u = rnd(); if (rnd() < dens(u)) P.push([X0 + u * st.l * PL, Y0 + 14 + rnd() * 34]); } draw(); stop = K.animate(3500, (k) => dots.setAttribute('d', P.slice(0, Math.ceil(100 * k)).map(([x, y]) => `M${x.toFixed(1)} ${y.toFixed(1)}h.1`).join('') || 'M0 0')); });
    const bm = K.button(buttons, 'Смешать с соседним', () => { if (st.mix) { off(); draw(); return; } off(); st.mix = 1; bm.textContent = 'Одно состояние'; draw(); stop = K.animate(12000, (k) => { st.ph = k * 8 * Math.PI; draw(); }); });
    clear(); draw();
  };
})(window);

// Экран в опыте Юнга: полосы настоящего цвета и график освещённости. Можно включить белый свет.
(function (g) {
  'use strict';
  const K = g.DemoKit;
  g.DEMOS['young-screen'] = function (el) {
    const W = 720, H = 400, X = 360, M = 17, N = 340, BW = [400, 425, 450, 475, 500, 525, 550, 575, 600, 625, 650, 675, 700]; // M пикселей на миллиметр экрана
    const { svg, controls, buttons, read } = K.frame(el, {
      title: 'Экран Юнга',
      note: 'Сведи щели ближе и посмотри на ширину полос. Потом смени цвет. Потом включи белый свет и найди единственную белую полосу.',
      w: W, h: H, aria: 'Полосы на экране и график освещённости под ними',
    });
    const st = { d: 0.5, L: 2, l: 550, w: false };
    const put = (t, x, y, a = 'middle', c = 'lbl-m') => { const q = K.label(svg, c, t); q.setAttribute('x', x); q.setAttribute('y', y); q.setAttribute('text-anchor', a); return q; };
    const bars = Array.from({ length: N }, (_, i) => K.s('rect', { x: X - N + i * 2, y: 20, width: 2.4, height: 120 }, svg));
    const ln = (c, w) => K.s('path', { fill: 'none', stroke: `var(--fig-${c})`, 'stroke-width': w }, svg); ln('ink', 2).setAttribute('d', `M20 340H700M20 340V170`);
    const gr = ln('a', 3), dm = ln('d', 2.6); [-20, -10, 0, 10, 20].forEach((m) => { put(m ? `${K.f(m, 0)}` : '0 мм', X + m * M, 372); ln('ink', 2).setAttribute('d', `M${X + m * M} 340v8`); }); put('освещённость', 30, 176, 'start');
    const show = K.readout(read, { w: 'ширина полосы', n: 'полос на экране', a: 'угол между соседними' });
    const wide = (l) => l * 1e-6 * st.L * 1e3 / st.d, cos2 = (x, l) => Math.cos(Math.PI * x / wide(l)) ** 2;
    const I = (x, l) => { const u = 2 * Math.PI / M / wide(l); return (1 + Math.sin(u) / u * Math.cos(2 * Math.PI * x / wide(l))) / 2; }; // среднее по ширине одного столбика, иначе узкие полосы дают ложный узор
    const sum = BW.map(K.rgb).reduce((a, c) => a.map((v, i) => v + c[i]), [0, 0, 0]);
    function draw() {
      const one = K.rgb(st.l); let d = '';
      bars.forEach((b, i) => { const x = (i * 2 + 1.2 - N) / M; let c, y; if (st.w) { const q = [0, 0, 0]; BW.forEach((l) => { const v = I(x, l), r = K.rgb(l); for (let k = 0; k < 3; k++) q[k] += r[k] * v; }); c = q.map((v, k) => v / sum[k]); y = (c[0] + c[1] + c[2]) / 3; } else { y = I(x, st.l); c = one.map((v) => v * y); } b.setAttribute('fill', K.css(c)); if (st.w) d += `${i ? 'L' : 'M'}${(X - N + i * 2 + 1.2).toFixed(1)} ${(338 - 130 * y).toFixed(1)}`; });
      if (!st.w) for (let i = 0; i <= 4 * N; i++) d += `${i ? 'L' : 'M'}${(X - N + i / 2).toFixed(1)} ${(338 - 130 * cos2((i / 2 - N) / M, st.l)).toFixed(1)}`;
      gr.setAttribute('d', d); const w = st.l * 1e-6 * st.L * 1e3 / st.d, x2 = X + w * M; dm.setAttribute('d', st.w || x2 > 700 ? '' : `M${X} 152H${x2}M${X} 146v12M${x2} 146v12`);
      show(st.w ? { w: `от ${K.f(400e-6 * st.L * 1e3 / st.d, 1)} до ${K.f(700e-6 * st.L * 1e3 / st.d, 1)} мм`, n: 'чётких две-три', a: 'у каждого цвета свой' } : { w: `${K.f(w, 2)} мм`, n: K.f(2 * Math.floor(20 / w) + 1, 0), a: `${K.f(st.l * 1e-6 / st.d * 1e3, 2)} мрад` });
    }
    K.slider(controls, { label: 'между щелями', min: 0.1, max: 1, step: 0.05, value: st.d, show: (x) => `${K.f(x, 2)} мм` }, (x) => { st.d = x; draw(); });
    K.slider(controls, { label: 'до экрана', min: 0.5, max: 4, step: 0.1, value: st.L, show: (x) => `${K.f(x, 1)} м` }, (x) => { st.L = x; draw(); });
    K.slider(controls, { label: 'длина волны', min: 400, max: 700, step: 5, value: st.l, show: (x) => `${K.f(x, 0)} нм` }, (x) => { st.l = x; st.w = false; bt.textContent = 'Белый свет'; draw(); });
    const bt = K.button(buttons, 'Белый свет', () => { st.w = !st.w; bt.textContent = st.w ? 'Один цвет' : 'Белый свет'; draw(); });
    draw();
  };
})(window);
