/* Фразы — карточки для английского.
   Всё хранится на устройстве (localStorage). Каждая запись прогресса
   хранит время изменения (u), чтобы позже включить синхронизацию с облаком
   и объединять прогресс без потерь: побеждает более свежая запись. */
(function () {
  'use strict';

  const { fsrs, generatorParameters, createEmptyCard, Rating, State } = window.FSRS;
  const scheduler = fsrs(generatorParameters({ enable_fuzz: true }));

  // ---------- Хранилище ----------
  const P = 'ea.v1.';
  const store = {
    get(key, fallback) {
      try { const v = localStorage.getItem(P + key); return v == null ? fallback : JSON.parse(v); }
      catch (e) { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem(P + key, JSON.stringify(value)); return true; }
      catch (e) { toast('Не хватает места на устройстве для сохранения'); return false; }
    }
  };

  const DEFAULT_SETTINGS = { newPerDay: 15, direction: 'ru-en', rate: 0.9, voiceURI: '', autoSpeak: true, disabled: { tat2: true, tat3: true, tat4: true, tat5: true, tat6: true } };
  let settings = Object.assign({}, DEFAULT_SETTINGS, store.get('settings', {}));
  let progress = store.get('progress', {});      // id -> { c: карточка FSRS, u: время изменения }
  let userDecks = store.get('userDecks', []);    // свои и загруженные колоды
  let daily = store.get('daily', {});            // дата -> { n: новых, r: повторений }
  let starterDecks = [];

  function saveSettings() { settings.u = new Date().toISOString(); store.set('settings', settings); }
  function saveProgress() { store.set('progress', progress); }
  function saveUserDecks() { return store.set('userDecks', userDecks); }
  function saveDaily() { store.set('daily', daily); }

  // ---------- Помощники ----------
  function h(tag, props, ...children) {
    const el = document.createElement(tag);
    if (props) for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className = v;
      else if (k in el && k !== 'list') el[k] = v;
      else el.setAttribute(k, v);
    }
    for (const c of children.flat(Infinity)) {
      if (c == null || c === false) continue;
      el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return el;
  }
  const app = document.getElementById('app');
  function render(...nodes) { app.replaceChildren(...nodes.flat(Infinity).filter(n => n != null && n !== false)); window.scrollTo(0, 0); }
  let toastTimer;
  function toast(text) {
    document.querySelectorAll('.toast').forEach(t => t.remove());
    const t = h('div', { class: 'toast' }, text);
    document.body.append(t);
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.remove(), 2600);
  }
  function today() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function todayStats() { return daily[today()] || { n: 0, r: 0 }; }
  function bumpToday(field) {
    const k = today(); daily[k] = daily[k] || { n: 0, r: 0 }; daily[k][field]++; saveDaily();
  }
  function streak() {
    let count = 0; const d = new Date();
    if (!daily[today()] || !daily[today()].r) d.setDate(d.getDate() - 1); // сегодня ещё не занимался — серия не сгорает
    for (;;) {
      const k = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      if (daily[k] && daily[k].r > 0) { count++; d.setDate(d.getDate() - 1); } else break;
    }
    return count;
  }
  function plural(n, one, few, many) {
    const m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
    return many;
  }
  function formatInterval(due, now) {
    const min = Math.max(1, Math.round((new Date(due) - now) / 60000));
    if (min < 60) return min + ' мин';
    const hrs = Math.round(min / 60);
    if (hrs < 24) return hrs + ' ч';
    const days = Math.round(hrs / 24);
    if (days < 31) return days + ' дн';
    const months = Math.round(days / 30);
    if (months < 12) return months + ' мес';
    return (days / 365).toFixed(1) + ' г';
  }

  // ---------- Колоды ----------
  function allDecks() { return starterDecks.concat(userDecks); }
  function isEnabled(deck) { return !settings.disabled[deck.id]; }
  function cardIndex() {
    const map = new Map();
    for (const d of allDecks()) for (const c of d.cards) map.set(c.id, { card: c, deck: d });
    return map;
  }
  function deckCounts(deck, now) {
    let due = 0, fresh = 0, learned = 0;
    for (const c of deck.cards) {
      const p = progress[c.id];
      if (!p) fresh++;
      else { learned++; if (new Date(p.c.due) <= now) due++; }
    }
    return { due, fresh, learned, total: deck.cards.length };
  }

  // ---------- Озвучка ----------
  let voices = [];
  function loadVoices() {
    if (!('speechSynthesis' in window)) return;
    voices = speechSynthesis.getVoices().filter(v => /^en[-_]/i.test(v.lang));
  }
  if ('speechSynthesis' in window) {
    loadVoices();
    speechSynthesis.addEventListener && speechSynthesis.addEventListener('voiceschanged', loadVoices);
  }
  function pickVoice() {
    if (!voices.length) loadVoices();
    return voices.find(v => v.voiceURI === settings.voiceURI)
      || voices.find(v => v.lang === 'en-US' && /samantha|alex|google/i.test(v.name))
      || voices.find(v => v.lang === 'en-US') || voices[0] || null;
  }
  function speak(text) {
    if (!('speechSynthesis' in window)) { toast('Озвучка не поддерживается в этом браузере'); return; }
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const v = pickVoice();
    if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'en-US';
    u.rate = settings.rate;
    speechSynthesis.speak(u);
  }
  function speakBtn(text) {
    return h('button', { class: 'speak', 'aria-label': 'Озвучить', onclick: (e) => { e.stopPropagation(); speak(text); } }, '🔊');
  }

  // ---------- Очередь повторений ----------
  function buildQueue() {
    const now = new Date();
    const due = [], fresh = [];
    let newLeft = Math.max(0, settings.newPerDay - todayStats().n);
    for (const d of allDecks()) {
      if (!isEnabled(d)) continue;
      for (const c of d.cards) {
        const p = progress[c.id];
        if (p) { if (new Date(p.c.due) <= now) due.push({ card: c, deck: d, due: new Date(p.c.due) }); }
        else fresh.push({ card: c, deck: d, isNew: true });
      }
    }
    due.sort((a, b) => a.due - b.due);
    // новые фразы берём по очереди из разных колод, чтобы не было 15 фраз про такси подряд
    const byDeck = new Map();
    for (const f of fresh) { if (!byDeck.has(f.deck.id)) byDeck.set(f.deck.id, []); byDeck.get(f.deck.id).push(f); }
    const lists = [...byDeck.values()]; const picked = [];
    while (newLeft > 0 && lists.some(l => l.length)) {
      for (const l of lists) { if (newLeft > 0 && l.length) { picked.push(l.shift()); newLeft--; } }
    }
    // новые фразы перемешиваем с повторениями: одна новая на каждые три старые
    const queue = []; let i = 0, j = 0;
    while (i < due.length || j < picked.length) {
      for (let k = 0; k < 3 && i < due.length; k++) queue.push(due[i++]);
      if (j < picked.length) queue.push(picked[j++]);
    }
    return queue;
  }

  // ---------- Экраны ----------
  let currentTab = 'home';
  function setTab(tab) {
    currentTab = tab;
    document.body.classList.remove('studying');
    document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    ({ home: viewHome, decks: viewDecks, add: viewAdd, settings: viewSettings })[tab]();
  }
  document.getElementById('tabs').addEventListener('click', (e) => {
    const b = e.target.closest('.tab'); if (b) setTab(b.dataset.tab);
  });

  function viewHome() {
    const now = new Date();
    const queue = buildQueue();
    const dueCount = queue.filter(q => !q.isNew).length;
    const newCount = queue.filter(q => q.isNew).length;
    const s = todayStats();
    const st = streak();
    let learned = 0; for (const id in progress) learned++;
    render(
      h('h1', null, 'Фразы'),
      h('p', { class: 'muted' }, 'Английский по ситуациям. Говори ответ вслух, потом проверяй.'),
      h('div', { class: 'stats' },
        h('div', { class: 'stat' }, h('b', null, dueCount), h('span', null, 'повторить')),
        h('div', { class: 'stat' }, h('b', null, newCount), h('span', null, 'новых')),
        h('div', { class: 'stat' }, h('b', null, st), h('span', null, plural(st, 'день подряд', 'дня подряд', 'дней подряд')))
      ),
      h('button', { class: 'btn-main', disabled: queue.length === 0, onclick: () => startStudy() },
        queue.length ? 'Начать (' + queue.length + ')' : 'На сегодня всё'),
      queue.length === 0 ? h('p', { class: 'muted hint' },
        s.r ? 'Сегодня ты повторил ' + s.r + ' ' + plural(s.r, 'карточку', 'карточки', 'карточек') + '. Возвращайся завтра.'
            : 'Включи колоды во вкладке «Колоды» или добавь новых в «Настройках».') : null,
      h('div', { class: 'box' },
        h('div', null, 'Сегодня: ' + s.r + ' ' + plural(s.r, 'повторение', 'повторения', 'повторений') + ', ' + s.n + ' ' + plural(s.n, 'новая фраза', 'новые фразы', 'новых фраз')),
        h('div', { class: 'muted small' }, 'Всего в работе: ' + learned + '. Новых в день: ' + settings.newPerDay + '.')
      ),
      h('h2', null, 'Колоды'),
      allDecks().map(d => deckRow(d, now))
    );
  }

  function deckRow(d, now) {
    const c = deckCounts(d, now || new Date());
    const sw = h('input', { type: 'checkbox', checked: isEnabled(d), onchange: (e) => {
      if (e.target.checked) delete settings.disabled[d.id]; else settings.disabled[d.id] = true;
      saveSettings(); if (currentTab === 'home') viewHome();
    } });
    return h('div', { class: 'deck' },
      h('div', { class: 'info', onclick: () => viewDeck(d) },
        h('div', { class: 'name' }, d.name),
        h('div', { class: 'meta' }, c.total + ' фраз · выучено ' + c.learned + (c.due ? ' · повторить ' + c.due : ''))),
      h('label', { class: 'switch', 'aria-label': 'Учить эту колоду' }, sw, h('span'))
    );
  }

  // ---------- Тренировка ----------
  let session = null;
  function startStudy() {
    const queue = buildQueue();
    if (!queue.length) return;
    session = { queue, done: 0 };
    document.body.classList.add('studying');
    showCard();
  }

  function showCard() {
    if (!session.queue.length) return finishStudy();
    const item = session.queue[0];
    const c = item.card;
    const ruFirst = settings.direction === 'ru-en';
    const header = h('div', { class: 'study-top' },
      h('button', { class: 'back', onclick: () => { session = null; setTab('home'); } }, '‹ Выйти'),
      h('span', { class: 'muted small' }, 'Осталось: ' + session.queue.length));
    const front = ruFirst
      ? [h('div', { class: 'q' }, c.ru), c.note ? h('div', { class: 'note' }, '💡 ' + c.note) : null]
      : [h('div', { class: 'row' }, h('div', { class: 'q', style: 'flex:1' }, c.en), speakBtn(c.en))];
    const flash = h('div', { class: 'flash' },
      h('span', { class: 'chip' }, item.deck.name + (item.isNew ? ' · новая' : '')),
      front);
    const reveal = h('button', { class: 'btn-main', onclick: () => showAnswer(item, flash, reveal) }, 'Показать ответ');
    render(header, flash,
      h('div', { class: 'hint' }, reveal),
      h('p', { class: 'muted small hint' }, ruFirst ? 'Сначала скажи фразу по-английски вслух.' : 'Скажи вслух, что это значит.'));
    if (!ruFirst && settings.autoSpeak) speak(c.en);
  }

  function showAnswer(item, flash, reveal) {
    const c = item.card;
    const ruFirst = settings.direction === 'ru-en';
    flash.append(h('div', { class: 'sep' }));
    if (ruFirst) flash.append(h('div', { class: 'row' }, h('div', { class: 'a', style: 'flex:1' }, c.en), speakBtn(c.en)));
    else {
      flash.append(h('div', { class: 'a' }, c.ru));
      if (c.note) flash.append(h('div', { class: 'note' }, '💡 ' + c.note));
    }
    if (ruFirst && settings.autoSpeak) speak(c.en);

    const now = new Date();
    const p = progress[c.id];
    const fsrsCard = p ? p.c : createEmptyCard(now);
    const preview = scheduler.repeat(fsrsCard, now);
    const labels = [[Rating.Again, 'Снова', 'g1'], [Rating.Hard, 'Трудно', 'g2'], [Rating.Good, 'Хорошо', 'g3'], [Rating.Easy, 'Легко', 'g4']];
    const grades = h('div', { class: 'grades' }, labels.map(([r, name, cls]) =>
      h('button', { class: cls, onclick: () => grade(item, preview[r].card, now) },
        name, h('small', null, formatInterval(preview[r].card.due, now)))));
    reveal.replaceWith(grades);
  }

  function grade(item, newCard, now) {
    const c = item.card;
    const plain = JSON.parse(JSON.stringify(newCard)); // даты превращаются в строки
    progress[c.id] = { c: plain, u: now.toISOString() };
    saveProgress();
    bumpToday('r');
    if (item.isNew) { bumpToday('n'); item.isNew = false; }
    session.queue.shift();
    session.done++;
    // если карточку нужно повторить в ближайшие 20 минут, вернём её в конец этой же тренировки
    if (new Date(plain.due) - now < 20 * 60000) session.queue.push(item);
    showCard();
  }

  function finishStudy() {
    const done = session ? session.done : 0;
    session = null;
    document.body.classList.remove('studying');
    render(
      h('h1', null, 'Готово 🎉'),
      h('p', null, 'Ты прошёл ' + done + ' ' + plural(done, 'карточку', 'карточки', 'карточек') + '.'),
      h('p', { class: 'muted' }, 'Серия: ' + streak() + ' ' + plural(streak(), 'день', 'дня', 'дней') + ' подряд.'),
      h('button', { class: 'btn-main', onclick: () => setTab('home') }, 'На главную'));
  }

  // ---------- Колоды и просмотр ----------
  function viewDecks() {
    render(
      h('h1', null, 'Колоды'),
      h('p', { class: 'muted' }, 'Нажми на колоду, чтобы посмотреть фразы. Переключатель включает её в тренировку.'),
      allDecks().map(d => deckRow(d)),
      h('h2', null, 'Загрузить колоду из файла'),
      importBox());
  }

  function viewDeck(d) {
    const list = h('div', { class: 'box' }, d.cards.map(c =>
      h('div', { class: 'item' },
        h('div', { class: 't' },
          h('div', { class: 'en' }, c.en),
          h('div', null, c.ru),
          c.note ? h('div', { class: 'note' }, c.note) : null,
          c.src ? h('div', { class: 'muted small' }, c.src) : null),
        speakBtn(c.en))));
    const actions = [];
    if (d.source === 'user' || d.source === 'import') {
      actions.push(h('button', { onclick: () => {
        if (!confirm('Удалить колоду «' + d.name + '»? Прогресс по её карточкам тоже удалится.')) return;
        for (const c of d.cards) delete progress[c.id];
        userDecks = userDecks.filter(x => x.id !== d.id);
        saveUserDecks(); saveProgress(); setTab('decks'); toast('Колода удалена');
      } }, 'Удалить колоду'));
    }
    render(
      h('button', { class: 'back', onclick: () => setTab(currentTab) }, '‹ Назад'),
      h('h1', null, d.name),
      d.desc ? h('p', { class: 'muted' }, d.desc) : null,
      h('p', { class: 'muted small' }, d.cards.length + ' фраз'),
      list, actions);
  }

  // ---------- Добавить свою фразу ----------
  const MY_DECK_ID = 'user-my';
  function myDeck() {
    let d = userDecks.find(x => x.id === MY_DECK_ID);
    if (!d) { d = { id: MY_DECK_ID, name: 'Мои фразы', desc: 'Фразы, которые ты добавил сам.', source: 'user', cards: [] }; userDecks.unshift(d); }
    return d;
  }
  function viewAdd() {
    const en = h('input', { type: 'text', placeholder: 'How are you doing?', autocapitalize: 'sentences' });
    const ru = h('input', { type: 'text', placeholder: 'Как у тебя дела?' });
    const note = h('textarea', { placeholder: 'Когда это говорят (необязательно)' });
    render(
      h('h1', null, 'Своя фраза'),
      h('p', { class: 'muted' }, 'Услышал фразу в видео или разговоре — добавь её сюда. Она попадёт в колоду «Мои фразы».'),
      h('label', null, 'По-английски'), en,
      h('div', { class: 'hint' }, h('button', { onclick: () => en.value.trim() && speak(en.value.trim()) }, '🔊 Послушать')),
      h('label', null, 'Перевод'), ru,
      h('label', null, 'Когда говорят'), note,
      h('p'),
      h('button', { class: 'btn-main', onclick: () => {
        const e = en.value.trim(), r = ru.value.trim();
        if (!e || !r) { toast('Заполни английский и перевод'); return; }
        const d = myDeck();
        d.cards.push({ id: 'u-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), en: e, ru: r, note: note.value.trim() });
        saveUserDecks();
        en.value = ''; ru.value = ''; note.value = '';
        toast('Добавлено в «Мои фразы»');
      } }, 'Сохранить'));
  }

  // ---------- Загрузка колоды из файла ----------
  const MAX_IMPORT = 5000;
  function stripHtml(s) {
    const t = document.createElement('template'); t.innerHTML = s; // разбор без выполнения скриптов
    return (t.content.textContent || '').replace(/\s+/g, ' ').trim();
  }
  function parseCsvLine(line, sep) {
    const out = []; let cur = '', q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
      else if (ch === '"') q = true;
      else if (ch === sep) { out.push(cur); cur = ''; }
      else cur += ch;
    }
    out.push(cur); return out;
  }
  function parseDeckFile(text) {
    const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim() && !l.startsWith('#'));
    if (!lines.length) return [];
    const sample = lines.slice(0, 20).join('\n');
    const sep = sample.includes('\t') ? '\t' : (sample.split(';').length > sample.split(',').length ? ';' : ',');
    const rows = [];
    for (const line of lines) {
      const cols = (sep === '\t' ? line.split('\t') : parseCsvLine(line, sep)).map(stripHtml);
      if (cols.length < 2 || !cols[0] || !cols[1]) continue;
      rows.push(cols);
      if (rows.length >= MAX_IMPORT) break;
    }
    // если в первой колонке русский, а во второй английский, меняем местами
    const cyr = (s) => /[а-яё]/i.test(s);
    const swap = rows.slice(0, 30).filter(r => cyr(r[0]) && !cyr(r[1])).length > rows.slice(0, 30).length / 2;
    return rows.map(r => swap ? { en: r[1], ru: r[0], note: r[2] || '' } : { en: r[0], ru: r[1], note: r[2] || '' });
  }
  function hashId(s) { let x = 2166136261; for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); } return (x >>> 0).toString(36); }
  function importBox() {
    const file = h('input', { type: 'file', accept: '.txt,.tsv,.csv,text/plain,text/csv' });
    return h('div', { class: 'box' },
      h('p', { class: 'muted small' }, 'Подходит текстовый файл, где в строке сначала английский, потом перевод, потом (необязательно) пояснение. Колонки разделены табуляцией, точкой с запятой или запятой. Например, выгрузка из Anki: «Файл → Экспорт → Записи в виде обычного текста». До ' + MAX_IMPORT + ' строк.'),
      file,
      h('p'),
      h('button', { class: 'btn-main', onclick: async () => {
        const f = file.files && file.files[0];
        if (!f) { toast('Выбери файл'); return; }
        if (f.size > 5 * 1024 * 1024) { toast('Файл больше 5 МБ. Возьми часть строк.'); return; }
        const rows = parseDeckFile(await f.text());
        if (!rows.length) { toast('Не нашёл в файле пар «английский — перевод»'); return; }
        const name = f.name.replace(/\.[^.]+$/, '') || 'Загруженная колода';
        const id = 'imp-' + hashId(name + rows.length + rows[0].en);
        if (userDecks.some(d => d.id === id)) { toast('Эта колода уже загружена'); return; }
        const seen = new Set();
        const cards = rows.filter(r => { const k = r.en.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; })
          .map(r => ({ id: id + '-' + hashId(r.en.toLowerCase()), en: r.en, ru: r.ru, note: r.note }));
        userDecks.push({ id, name, desc: 'Загружено из файла ' + f.name, source: 'import', cards });
        if (saveUserDecks() !== false) { toast('Загружено фраз: ' + cards.length); setTab('decks'); }
      } }, 'Загрузить'));
  }

  // ---------- Настройки и резервная копия ----------
  function viewSettings() {
    loadVoices();
    const newSel = h('select', { onchange: (e) => { settings.newPerDay = +e.target.value; saveSettings(); toast('Сохранено'); } },
      [5, 10, 15, 20, 30, 50].map(n => h('option', { value: n, selected: settings.newPerDay === n }, n + ' в день')));
    const dirSel = h('select', { onchange: (e) => { settings.direction = e.target.value; saveSettings(); toast('Сохранено'); } },
      h('option', { value: 'ru-en', selected: settings.direction === 'ru-en' }, 'Вижу русский → говорю английский'),
      h('option', { value: 'en-ru', selected: settings.direction === 'en-ru' }, 'Слышу английский → понимаю'));
    const rateLabel = h('span', null, settings.rate.toFixed(2));
    const rate = h('input', { type: 'range', min: 0.5, max: 1.2, step: 0.05, value: settings.rate,
      oninput: (e) => { settings.rate = +e.target.value; rateLabel.textContent = settings.rate.toFixed(2); },
      onchange: () => saveSettings() });
    const voiceSel = h('select', { onchange: (e) => { settings.voiceURI = e.target.value; saveSettings(); speak('Hi! How are you doing today?'); } },
      h('option', { value: '' }, 'Автоматически'),
      voices.map(v => h('option', { value: v.voiceURI, selected: settings.voiceURI === v.voiceURI }, v.name + ' (' + v.lang + ')')));
    const auto = h('input', { type: 'checkbox', checked: settings.autoSpeak, onchange: (e) => { settings.autoSpeak = e.target.checked; saveSettings(); } });
    const restoreFile = h('input', { type: 'file', accept: '.json,application/json' });

    render(
      h('h1', null, 'Настройки'),
      h('label', null, 'Новых фраз в день'), newSel,
      h('label', null, 'Как тренироваться'), dirSel,
      h('label', null, 'Скорость речи: ', rateLabel), rate,
      h('label', null, 'Голос'), voiceSel,
      h('div', { class: 'deck' }, h('div', { class: 'info' }, h('div', { class: 'name' }, 'Озвучивать ответ сам'),
        h('div', { class: 'meta' }, 'Телефон читает фразу, когда открываешь ответ')), h('label', { class: 'switch' }, auto, h('span'))),
      h('div', { class: 'hint' }, h('button', { onclick: () => speak('Hi! How are you doing today?') }, '🔊 Проверить голос')),

      h('h2', null, 'Резервная копия'),
      h('p', { class: 'muted small' }, 'Прогресс хранится только на этом устройстве. Раз в неделю сохраняй копию в «Файлы» или iCloud Drive, чтобы ничего не потерять.'),
      h('button', { class: 'btn-main', onclick: exportBackup }, 'Сохранить копию'),
      h('label', null, 'Восстановить из копии'), restoreFile,
      h('p'),
      h('button', { onclick: async () => {
        const f = restoreFile.files && restoreFile.files[0];
        if (!f) { toast('Выбери файл копии'); return; }
        try { importBackup(JSON.parse(await f.text())); } catch (e) { toast('Это не похоже на файл копии'); }
      } }, 'Восстановить'),

      h('h2', null, 'О приложении'),
      h('p', { class: 'muted small' }, 'Стартовые колоды написаны для этого приложения. Алгоритм повторений: ts-fsrs (лицензия MIT). Озвучка: встроенный голос телефона. Фразы из базы Tatoeba (tatoeba.org) и сборника manythings.org/anki распространяются по лицензии CC BY.'),
      h('p', { class: 'muted small' }, 'Версия ' + APP_VERSION));
  }

  function exportBackup() {
    const data = { app: 'english-phrases', version: 1, exportedAt: new Date().toISOString(), settings, progress, userDecks, daily };
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const name = 'frazy-backup-' + today() + '.json';
    const file = new File([blob], name, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file], title: name }).catch(() => {});
    } else {
      const a = h('a', { href: URL.createObjectURL(blob), download: name });
      document.body.append(a); a.click(); a.remove();
    }
  }

  // объединение: для каждой карточки остаётся более свежая запись — так же будет работать облачная синхронизация
  function importBackup(data) {
    if (!data || data.app !== 'english-phrases') { toast('Это не похоже на файл копии'); return; }
    let merged = 0;
    for (const [id, rec] of Object.entries(data.progress || {})) {
      if (!progress[id] || progress[id].u < rec.u) { progress[id] = rec; merged++; }
    }
    for (const d of data.userDecks || []) {
      const mine = userDecks.find(x => x.id === d.id);
      if (!mine) userDecks.push(d);
      else { const ids = new Set(mine.cards.map(c => c.id)); for (const c of d.cards) if (!ids.has(c.id)) mine.cards.push(c); }
    }
    for (const [k, v] of Object.entries(data.daily || {})) {
      const m = daily[k] || { n: 0, r: 0 }; daily[k] = { n: Math.max(m.n, v.n || 0), r: Math.max(m.r, v.r || 0) };
    }
    if (data.settings && (!settings.u || data.settings.u > settings.u)) settings = Object.assign({}, DEFAULT_SETTINGS, data.settings);
    saveProgress(); saveUserDecks(); saveDaily(); store.set('settings', settings);
    toast('Восстановлено карточек: ' + merged);
    setTab('home');
  }

  // ---------- Телеграм ----------
  function setupTelegram() {
    const inTg = /tgWebApp/.test(location.hash + location.search) || window.TelegramWebviewProxy;
    if (!inTg) return;
    const s = document.createElement('script');
    s.src = 'https://telegram.org/js/telegram-web-app.js';
    s.onload = () => {
      const tg = window.Telegram && window.Telegram.WebApp; if (!tg) return;
      tg.ready(); tg.expand();
      const tp = tg.themeParams || {}; const root = document.documentElement.style;
      if (tp.bg_color) root.setProperty('--bg', tp.secondary_bg_color || tp.bg_color);
      if (tp.secondary_bg_color) root.setProperty('--card', tp.bg_color);
      if (tp.text_color) root.setProperty('--text', tp.text_color);
      if (tp.hint_color) root.setProperty('--muted', tp.hint_color);
      if (tp.button_color) root.setProperty('--accent', tp.button_color);
      if (tp.button_text_color) root.setProperty('--accent-text', tp.button_text_color);
    };
    document.head.append(s);
  }

  // ---------- Запуск ----------
  const APP_VERSION = '1.0.0';
  async function boot() {
    setupTelegram();
    for (const file of ['data/starter.json', 'data/tatoeba.json']) {
      try {
        const res = await fetch(file, { cache: 'no-cache' });
        starterDecks = starterDecks.concat((await res.json()).decks);
      } catch (e) {
        toast('Не удалось загрузить ' + file);
      }
    }
    setTab('home');
    if ('serviceWorker' in navigator && location.protocol === 'https:') {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  }
  boot();
})();
