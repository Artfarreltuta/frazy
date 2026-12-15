/* Фразы — карточки для английского и испанского.
   Поле en в карточке — фраза на изучаемом языке (английском или испанском), так исторически.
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

  const DEFAULT_SETTINGS = { lang: 'en', newPerDay: 15, direction: 'ru-en', rate: 0.9, voiceURI: '', autoSpeak: true, neural: true, disabled: { lv2: true, lv3: true, lv4: true, lv5: true, lv6: true } };
  let settings = Object.assign({}, DEFAULT_SETTINGS, store.get('settings', {}));
  let progress = store.get('progress', {});      // id -> { c: карточка FSRS, u: время изменения }
  let userDecks = store.get('userDecks', []);    // свои и загруженные колоды
  let daily = store.get('daily', {});            // дата -> { n: новых, r: повторений }
  let starterDecks = [];  // колоды текущего языка
  let allData = [];       // колоды всех языков

  // ---------- Языки ----------
  // Прогресс у языков общий по id карточек (у испанских id начинаются с es-), а уровень, свой голос,
  // выключенные колоды и дневная статистика у каждого языка свои. Неактивный язык хранится в settings.other.
  const LANGS = {
    en: { flag: '🇬🇧', name: 'Английский', gen: 'английского', adv: 'по-английски', acc: 'английский', tts: 'en-US', re: /^en[-_]/i, loc: [/en[-_]us/i, /en[-_]gb/i],
      add: 'How are you doing?', tip: 'Голос телефона можно сделать лучше: Настройки iPhone → Универсальный доступ → Устный контент → Голоса → Английский. Скачай Ava, Zoe или Evan с пометкой «улучшенное качество», потом закрой и снова открой приложение. Если голос не появился в списке, Safari его не видит, это ошибка iOS.' },
    es: { flag: '🇪🇸', name: 'Испанский', gen: 'испанского', adv: 'по-испански', acc: 'испанский', tts: 'es-ES', re: /^es[-_]/i, loc: [/es[-_]es/i, /es[-_]mx/i],
      add: '¿Qué tal estás?', tip: 'Голос телефона можно сделать лучше: Настройки iPhone → Универсальный доступ → Устный контент → Голоса → Испанский. Скачай голос с пометкой «улучшенное качество», например Mónica, потом закрой и снова открой приложение. На Android голоса ставятся в настройках синтеза речи.' }
  };
  const PER_LANG = ['level', 'curLv', 'disabled', 'voiceURI'];
  function lang() { return LANGS[settings.lang] ? settings.lang : 'en'; }
  function L() { return LANGS[lang()]; }
  function ofLang(x) { return (x.lang || 'en') === lang(); }
  function applyLangData() {
    starterDecks = allData.filter(ofLang);
    scenes = allScenes.filter(ofLang);
    voices = []; loadVoices();
  }
  function switchLang(k) {
    if (!LANGS[k] || k === lang()) return;
    const other = Object.assign({}, settings.other || {});
    const cur = {}; for (const f of PER_LANG) cur[f] = settings[f];
    other[lang()] = cur;
    const next = other[k] || {};
    delete other[k];
    for (const f of PER_LANG) settings[f] = next[f] !== undefined ? next[f] : (f === 'disabled' ? {} : f === 'voiceURI' ? '' : null);
    settings.other = other; settings.lang = k;
    saveSettings(); cloud.flush();
    applyLangData();
  }

  function saveSettings() { settings.u = new Date().toISOString(); store.set('settings', settings); cloud.schedule(); }
  function saveProgress() { store.set('progress', progress); cloud.schedule(); }
  function saveUserDecks() { cloud.schedule(); return store.set('userDecks', userDecks); }
  function saveDaily() { store.set('daily', daily); cloud.schedule(); }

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
  function dk(k) { return lang() === 'en' ? k : lang() + ':' + k; } // ключ дня: у каждого языка своя статистика
  function todayStats() { return daily[dk(today())] || { n: 0, r: 0 }; }
  function bumpToday(field) {
    const k = dk(today()); daily[k] = daily[k] || { n: 0, r: 0 }; daily[k][field]++; saveDaily();
  }
  function streak() {
    let count = 0; const d = new Date();
    if (!daily[dk(today())] || !daily[dk(today())].r) d.setDate(d.getDate() - 1); // сегодня ещё не занимался — серия не сгорает
    for (;;) {
      const k = dk(d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'));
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

  // ---------- Значки ----------
  const ICONS = {
    speak: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
    close: '<path d="M6 6l12 12M18 6 6 18"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'
  };
  function icon(name) {
    const t = document.createElement('template'); // строки только наши, из ICONS
    t.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICONS[name] + '</svg>';
    return t.content.firstChild;
  }
  const DECK_EMOJI = { help: '🆘', react: '💬', cafe: '☕', taxi: '🚕', meet: '👋', shop: '🛒', home: '🏠', client: '🎬',
    doctor: '🩺', bank: '💳', airport: '✈️', hotel: '🏨', sport: '🏃', phone: '📞', upwork: '💼', plans: '📅', opinion: '💭', smalltalk: '☀️',
    lv1: '🌱', lv2: '🌿', lv3: '🌳', lv4: '🌲', lv5: '⛰️', lv6: '🏔️' };
  function deckEmoji(d) {
    return DECK_EMOJI[d.id] || DECK_EMOJI[d.id.replace(/^es-/, '')] || ({ tatoeba: '📚', user: '✍️', import: '📥' })[d.source] || '🗂️';
  }

  // ---------- Колоды ----------
  function allDecks() { return starterDecks.concat(userDecks.filter(ofLang)); }
  function isEnabled(deck) { return !settings.disabled[deck.id]; }
  // 1.7: главная кнопка ведёт по уровням (от выбранного и выше), темы (колоды по ситуациям) тренируются отдельно.
  function levelDecks() { return starterDecks.filter(d => d.level).sort((a, b) => a.level - b.level); }
  function themeDecks() { return starterDecks.filter(d => d.source === 'starter'); }
  function isOwnDeck(d) { return d.source === 'user' || d.source === 'import'; }
  function startLevel() { return ({ a0: 1, a1: 1, a2: 2, b1: 3, b2: 4, c1: 5, c2: 6 })[settings.level] || 1; }
  function curLevel() {
    const start = startLevel();
    for (const d of levelDecks()) if (d.level >= start && d.cards.some(c => !progress[c.id])) return d;
    return null;
  }
  // что входит в главную тренировку: все уровни (новые только с выбранного и выше) и свои включённые колоды
  function inMainPath(d) { return d.level ? true : isOwnDeck(d) ? isEnabled(d) : false; }
  function deckCounts(deck, now) {
    let due = 0, fresh = 0, learned = 0;
    for (const c of deck.cards) {
      const p = progress[c.id];
      if (!p) fresh++;
      else { learned++; if (new Date(p.c.due) <= now) due++; }
    }
    return { due, fresh, learned, total: deck.cards.length };
  }
  function bar(value, max) {
    const pct = max ? Math.min(100, Math.round(value / max * 100)) : 0;
    return h('div', { class: 'bar' }, h('i', { style: 'width:' + pct + '%' }));
  }

  // ---------- Озвучка ----------
  // На iPhone среди голосов есть «шуточные» и старые синтетические. Прячем их,
  // а остальные сортируем: премиум, улучшенные, обычные; американские и британские выше.
  const NOVELTY = /^(albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|pipe organ|superstar|trinoids|whisper|wobble|zarvox|junior|ralph|fred|kathy|eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley|deranged|hysterical)\b/i;
  const NICE = ['ava', 'zoe', 'evan', 'nathan', 'noelle', 'joelle', 'samantha', 'allison', 'susan', 'tom', 'serena', 'daniel', 'kate', 'oliver', 'karen', 'moira', 'tessa', 'alex'];
  function voiceQuality(v) {
    const id = (v.voiceURI || '') + ' ' + v.name;
    if (/eloquence/i.test(id) || NOVELTY.test(v.name)) return 0;
    if (/premium|премиум|natural/i.test(id)) return 3;
    if (/enhanced|улучш|siri|google/i.test(id)) return 2;
    return 1;
  }
  const QUALITY_NAME = { 3: 'премиум', 2: 'улучшенный', 1: 'обычный' };
  function voiceScore(v) {
    const q = voiceQuality(v);
    if (!q) return -1;
    const loc = L().loc[0].test(v.lang) ? 3 : L().loc[1].test(v.lang) ? 2 : 1;
    const n = NICE.findIndex(x => v.name.toLowerCase().startsWith(x));
    return q * 100 + loc * 10 + (n < 0 ? 0 : (NICE.length - n) / NICE.length * 9);
  }
  let voices = [];
  function loadVoices() {
    if (!('speechSynthesis' in window)) return;
    const seen = new Set();
    voices = speechSynthesis.getVoices()
      .filter(v => L().re.test(v.lang) && !seen.has(v.voiceURI) && seen.add(v.voiceURI))
      .filter(v => voiceScore(v) >= 0)
      .sort((a, b) => voiceScore(b) - voiceScore(a));
  }
  if ('speechSynthesis' in window) {
    loadVoices();
    speechSynthesis.addEventListener && speechSynthesis.addEventListener('voiceschanged', loadVoices);
  }
  function pickVoice() {
    if (!voices.length) loadVoices();
    return voices.find(v => v.voiceURI === settings.voiceURI) || voices[0] || null;
  }
  function voiceLabel(v) { return v.name.replace(/\s*\((enhanced|premium|улучшенное качество|высокое качество)\)/i, '') + ' — ' + QUALITY_NAME[voiceQuality(v)] + ' (' + v.lang.replace('_', '-') + ')'; }
  // Нейросетевые записи: audio/<a>.mp3, где a хранится в карточке. Если записи нет — голос телефона.
  const player = typeof Audio !== 'undefined' ? new Audio() : null;
  function speak(x, rate) {
    const text = typeof x === 'string' ? x : x.en;
    const a = typeof x === 'string' ? null : x.a;
    if (a && settings.neural !== false && player) {
      if ('speechSynthesis' in window) speechSynthesis.cancel();
      player.pause();
      player.src = 'audio/' + a + '.mp3';
      player.playbackRate = rate || settings.rate;
      player.preservesPitch = true;
      const p = player.play();
      if (p && p.catch) p.catch(() => speakTTS(text));
      return;
    }
    speakTTS(text);
  }
  function speakTTS(text) {
    if (!('speechSynthesis' in window)) { toast('Озвучка не поддерживается в этом браузере'); return; }
    if (player) player.pause();
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const v = pickVoice();
    if (v) { u.voice = v; u.lang = v.lang; } else u.lang = L().tts;
    u.rate = settings.rate;
    speechSynthesis.speak(u);
  }
  function speakBtn(x, small) {
    return h('button', { class: 'speak' + (small ? ' sm' : ''), 'aria-label': 'Озвучить', onclick: (e) => { e.stopPropagation(); speak(x); } }, icon('speak'));
  }

  // ---------- Очередь повторений ----------
  function buildQueue(extraNew, only) {
    const now = new Date();
    const due = []; let freshTotal = 0;
    let newLeft = (only ? 10 : Math.max(0, settings.newPerDay - todayStats().n)) + (extraNew || 0);
    const decks = only ? [only] : allDecks().filter(inMainPath).sort((a, b) => (a.level || 99) - (b.level || 99));
    const start = startLevel();
    const levelStream = [], lists = [];
    for (const d of decks) {
      const fr = [];
      for (const c of d.cards) {
        const p = progress[c.id];
        if (p) { if (new Date(p.c.due) <= now) due.push({ card: c, deck: d, due: new Date(p.c.due) }); }
        else if (only || !d.level || d.level >= start) fr.push({ card: c, deck: d, isNew: true });
      }
      freshTotal += fr.length;
      // уровни идут подряд: пока не начаты все фразы уровня, следующий не трогаем
      if (d.level && !only) levelStream.push(...fr); else if (fr.length) lists.push(fr);
    }
    if (levelStream.length) lists.unshift(levelStream);
    due.sort((a, b) => a.due - b.due);
    const picked = [];
    while (newLeft > 0 && lists.some(l => l.length)) {
      for (const l of lists) { if (newLeft > 0 && l.length) { picked.push(l.shift()); newLeft--; } }
    }
    // новые фразы перемешиваем с повторениями: одна новая на каждые три старые
    const queue = []; let i = 0, j = 0;
    while (i < due.length || j < picked.length) {
      for (let k = 0; k < 3 && i < due.length; k++) queue.push(due[i++]);
      if (j < picked.length) queue.push(picked[j++]);
    }
    queue.freshLeft = freshTotal - picked.length;
    return queue;
  }

  // ---------- Экраны ----------
  let currentTab = 'home';
  function setTab(tab) {
    currentTab = tab;
    studyKeys = null;
    stopSceneAudio();
    document.body.classList.remove('studying');
    document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    ({ home: viewHome, decks: viewDecks, add: viewAdd, settings: viewSettings })[tab]();
  }
  document.getElementById('tabs').addEventListener('click', (e) => {
    const b = e.target.closest('.tab'); if (b) setTab(b.dataset.tab);
  });

  // ---------- Сезонное оформление (по дате на телефоне) ----------
  // Зима (декабрь–февраль): снежинки. С 1 декабря по 15 января ещё новогодняя шапка над названием.
  // Весной и летом ничего. Выключается в Настройках → «Оформление».
  function season(d = new Date()) {
    const m = d.getMonth() + 1, day = d.getDate();
    return { winter: m === 12 || m <= 2, holiday: m === 12 || (m === 1 && day <= 15) };
  }
  const HAT_SVG = '<svg viewBox="0 0 42 32" aria-hidden="true"><path d="M3 25Q9 6 22 3Q34 1 37 16L33 25Z" fill="#e5484d"/><path d="M22 3Q34 1 37 16L34 20Q31 8 22 5Z" fill="#c13a3f"/><rect x="1" y="21.5" width="35" height="7.5" rx="3.75" fill="#fff" stroke="#d6dacb"/><circle cx="37" cy="17" r="4.2" fill="#fff" stroke="#d6dacb"/></svg>';
  function applySeason() {
    const on = settings.decor !== false;
    const s = on ? season() : { winter: false, holiday: false };
    document.body.classList.toggle('holiday', s.holiday);
    let layer = document.getElementById('snow');
    const calm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!s.winter || calm) { if (layer) layer.remove(); return; }
    if (layer) return;
    layer = document.createElement('div'); layer.id = 'snow'; layer.setAttribute('aria-hidden', 'true');
    const N = 16;
    for (let i = 0; i < N; i++) {
      const f = document.createElement('i'), b = document.createElement('b');
      const star = i % 3 === 0;
      if (star) { b.textContent = '❄'; b.className = 'star'; b.style.fontSize = (9 + Math.random() * 5).toFixed(1) + 'px'; }
      else { const z = (3 + Math.random() * 3).toFixed(1) + 'px'; b.style.width = z; b.style.height = z; }
      f.style.left = ((i + Math.random()) * 100 / N).toFixed(1) + '%';
      f.style.animationDuration = (14 + Math.random() * 12).toFixed(1) + 's';
      f.style.animationDelay = '-' + (Math.random() * 26).toFixed(1) + 's';
      b.style.animationDuration = (3 + Math.random() * 3).toFixed(1) + 's';
      b.style.opacity = (0.45 + Math.random() * 0.4).toFixed(2);
      f.append(b); layer.append(f);
    }
    document.body.prepend(layer);
  }
  function brandTitle() {
    const hat = document.createElement('span'); hat.className = 'hat'; hat.innerHTML = HAT_SVG; // строка наша
    return h('h1', { class: 'brand' }, hat, 'Фразы');
  }

  function viewHome() {
    applySeason();
    const queue = buildQueue();
    const dueCount = queue.filter(q => !q.isNew).length;
    const newCount = queue.filter(q => q.isNew).length;
    const s = todayStats();
    const st = streak();
    let learned = 0; for (const id in progress) learned++;
    const cur = curLevel();
    if (cur && settings.curLv && cur.level > settings.curLv) toast('Уровень ' + settings.curLv + ' пройден! Дальше: ' + cur.name);
    if (cur && settings.curLv !== cur.level) { settings.curLv = cur.level; saveSettings(); }
    const curStarted = cur ? cur.cards.filter(c => progress[c.id]).length : 0;
    const lvLine = cur
      ? [h('div', { class: 'label' }, cur.name), bar(curStarted, cur.cards.length), h('div', { class: 'label small' }, 'Начато ' + curStarted + ' из ' + cur.cards.length)]
      : h('div', { class: 'label' }, 'Все уровни пройдены 🏆');
    const now = new Date(); let themeDue = 0;
    for (const d of themeDecks()) themeDue += deckCounts(d, now).due;

    const hero = queue.length
      ? h('div', { class: 'hero' },
          lvLine,
          h('div', { class: 'nums' },
            h('div', null, h('b', null, dueCount), h('span', null, 'повторить')),
            h('div', null, h('b', null, newCount), h('span', null, plural(newCount, 'новая', 'новые', 'новых')))),
          h('button', { class: 'btn-main', onclick: () => startStudy() }, s.r ? 'Продолжить' : 'Начать'),
          !newCount && queue.freshLeft > 0 ? h('p', { class: 'center' }, h('button', { class: 'btn-ghost', onclick: () => startStudy(5) }, 'Добавить 5 новых фраз')) : null,
          s.r ? [bar(s.r, s.r + queue.length), h('div', { class: 'label' }, 'Сделано сегодня: ' + s.r)] : null)
      : h('div', { class: 'hero' },
          lvLine,
          h('div', { class: 'done' }, s.r ? 'На сегодня всё 🎉' : 'Нечего повторять'),
          h('div', { class: 'label' }, s.r
            ? 'Ты повторил ' + s.r + ' ' + plural(s.r, 'карточку', 'карточки', 'карточек') + '. Новые повторения появятся завтра.'
            : 'Все фразы уровней уже в работе.'),
          queue.freshLeft > 0 ? h('p', null, h('button', { class: 'btn-main', onclick: () => startStudy(5) }, 'Ещё 5 новых фраз')) : null);

    render(
      h('div', { class: 'top' },
        brandTitle(),
        h('div', { class: 'top-r' },
          h('button', { class: 'lang-pill', 'aria-label': 'Язык: ' + L().name, onclick: () => showLangPicker(() => setTab('home'), { cancel: true }) }, L().flag + ' ' + lang().toUpperCase()),
          h('span', { class: 'streak', title: 'Дней подряд' }, '🔥 ' + st + ' ' + plural(st, 'день', 'дня', 'дней')))),
      h('p', { class: 'muted' }, 'Скажи фразу вслух, потом проверь себя.'),
      hero,
      h('button', { class: 'wide-btn', onclick: viewThemes }, h('span', { class: 'wb-ico' }, '🗂️'),
        h('span', null, h('b', null, 'Темы'), h('small', null, 'Кафе, такси, работа и другие ситуации' + (themeDue ? ' · повторить ' + themeDue : ''))), h('span', { class: 'wb-go' }, '›')),
      h('button', { class: 'wide-btn', onclick: () => startDictation() }, h('span', { class: 'wb-ico' }, '✍️'),
        h('span', null, h('b', null, 'Диктант'), h('small', null, 'Слушаешь фразу и пишешь её')), h('span', { class: 'wb-go' }, '›')),
      scenes.length ? h('button', { class: 'wide-btn', onclick: viewScenes }, h('span', { class: 'wb-ico' }, '🎭'),
        h('span', null, h('b', null, 'Сценки'), h('small', null, 'Диалоги: отвечаешь вслух за себя')), h('span', { class: 'wb-go' }, '›')) : null,
      h('div', { class: 'tiles' },
        h('button', { class: 'tile', onclick: () => setTab('decks') }, h('b', null, learned), h('span', null, 'фраз в работе')),
        h('button', { class: 'tile', onclick: () => showLevel(() => setTab('home'), { cancel: true }) },
          h('b', null, (LEVELS.find(x => x.k === settings.level) || { t: 'Уровень ' + (cur ? cur.level : 6) }).t.split(' · ')[0]), h('span', null, 'мой уровень ›'))),
      h('p', { class: 'muted small center' }, 'Новых фраз в день: ' + settings.newPerDay + '. Меняется в настройках.'));
  }

  // ---------- Темы ----------
  function viewThemes() {
    const now = new Date();
    render(
      h('button', { class: 'back', onclick: () => setTab('home') }, '‹ Назад'),
      h('h1', null, 'Темы'),
      h('p', { class: 'muted' }, 'Фразы по ситуациям. Выбери тему: в тренировке будут её новые фразы и повторения.'),
      themeDecks().map(d => {
        const c = deckCounts(d, now);
        return h('button', { class: 'wide-btn', onclick: () => viewTheme(d) }, h('span', { class: 'wb-ico' }, deckEmoji(d)),
          h('span', null, h('b', null, d.name), h('small', null, c.learned + ' из ' + c.total + ' в работе' + (c.due ? ' · повторить ' + c.due : ''))),
          h('span', { class: 'wb-go' }, '›'));
      }));
  }
  function viewTheme(d) {
    const c = deckCounts(d, new Date());
    const can = c.due || c.fresh;
    render(
      h('button', { class: 'back', onclick: viewThemes }, '‹ Темы'),
      h('h1', null, deckEmoji(d) + ' ' + d.name),
      d.desc ? h('p', { class: 'muted' }, d.desc) : null,
      h('div', { class: 'box' },
        h('div', { class: 'meta' }, c.total + ' ' + plural(c.total, 'фраза', 'фразы', 'фраз') + ' · в работе ' + c.learned + (c.due ? ' · повторить ' + c.due : '')),
        h('p'), bar(c.learned, c.total)),
      h('button', { class: 'btn-main', onclick: () => { if (can) startStudy(0, d); } }, can ? 'Тренировать тему' : 'На сегодня всё повторено'),
      h('p'),
      h('button', { onclick: () => startDictation(d) }, '✍️ Диктант по теме'),
      h('h2', null, 'Фразы темы'),
      h('div', { class: 'box' }, d.cards.map(x => phraseItem(x))));
  }

  function deckRow(d) {
    const c = deckCounts(d, new Date());
    const row = h('div', { class: 'deck' + (isEnabled(d) ? '' : ' off') });
    const sw = h('input', { type: 'checkbox', checked: isEnabled(d), onchange: (e) => {
      if (e.target.checked) delete settings.disabled[d.id]; else settings.disabled[d.id] = true;
      row.classList.toggle('off', !e.target.checked);
      saveSettings();
    } });
    if (!isOwnDeck(d)) row.className = 'deck';
    row.append(
      h('div', { class: 'ico', onclick: () => viewDeck(d) }, deckEmoji(d)),
      h('div', { class: 'info', onclick: () => viewDeck(d) },
        h('div', { class: 'name' }, d.name),
        h('div', { class: 'meta' }, c.total + ' ' + plural(c.total, 'фраза', 'фразы', 'фраз') + ' · выучено ' + c.learned + (c.due ? ' · повторить ' + c.due : '')),
        bar(c.learned, c.total)),
      isOwnDeck(d) ? h('label', { class: 'switch', 'aria-label': 'Учить эту колоду' }, sw, h('span')) : null);
    return row;
  }

  // ---------- Тренировка ----------
  let session = null;
  let studyKeys = null;
  document.addEventListener('keydown', (e) => { if (studyKeys && !e.metaKey && !e.ctrlKey) studyKeys(e); });

  function startStudy(extraNew, only) {
    const queue = buildQueue(extraNew, only);
    if (!queue.length) { toast('Сейчас нечего тренировать'); return; }
    session = { queue, done: 0, total: queue.length, only: only || null };
    document.body.classList.add('studying');
    showCard();
  }

  function showCard() {
    if (!session.queue.length) return finishStudy();
    const item = session.queue[0];
    const c = item.card;
    const ruFirst = settings.direction === 'ru-en';
    const header = h('div', { class: 'study-top' },
      h('button', { class: 'close', 'aria-label': 'Выйти', onclick: () => { session = null; setTab('home'); } }, icon('close')),
      bar(session.done, session.done + session.queue.length),
      h('span', { class: 'count' }, session.queue.length));
    const front = ruFirst
      ? [h('div', { class: 'q' }, c.ru), c.note ? h('div', { class: 'note' }, '💡 ' + c.note) : null]
      : [h('div', { class: 'row' }, h('div', { class: 'q', style: 'flex:1' }, c.en), speakBtn(c))];
    const body = h('div', { class: 'grow' }, front);
    const tapHint = h('div', { class: 'tap-hint' }, ruFirst ? 'Скажи ' + L().adv + ' вслух, потом нажми на карточку' : 'Скажи вслух, что это значит, потом нажми на карточку');
    let opened = false;
    const open = () => { if (opened) return; opened = true; showAnswer(item, flash, body, tapHint, dock); };
    const flash = h('div', { class: 'flash', onclick: open },
      h('div', { class: 'row', style: 'flex:none' },
        h('span', { class: 'chip', style: 'flex:none' }, deckEmoji(item.deck) + ' ' + item.deck.name),
        item.isNew ? h('span', { class: 'chip new', style: 'flex:none' }, 'новая') : null),
      body, tapHint);
    const dock = h('div', { class: 'dock' }, h('div', null, h('button', { class: 'btn-main', onclick: open }, 'Показать ответ')));
    render(header, flash, dock);
    studyKeys = (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); open(); } };
    if (!ruFirst && settings.autoSpeak) speak(c);
  }

  function showAnswer(item, flash, body, tapHint, dock) {
    const c = item.card;
    const ruFirst = settings.direction === 'ru-en';
    flash.classList.add('open');
    tapHint.remove();
    body.append(h('div', { class: 'sep' }));
    if (ruFirst) body.append(h('div', { class: 'row a-wrap' }, h('div', { class: 'a', style: 'flex:1' }, c.en), speakBtn(c)));
    else {
      body.append(h('div', { class: 'a-wrap' }, h('div', { class: 'a' }, c.ru)));
      if (c.note) body.append(h('div', { class: 'note' }, '💡 ' + c.note));
    }
    if (ruFirst && settings.autoSpeak) speak(c);

    const now = new Date();
    const p = progress[c.id];
    const fsrsCard = p ? p.c : createEmptyCard(now);
    const preview = scheduler.repeat(fsrsCard, now);
    const labels = [[Rating.Again, 'Снова', 'g1'], [Rating.Hard, 'Трудно', 'g2'], [Rating.Good, 'Хорошо', 'g3'], [Rating.Easy, 'Легко', 'g4']];
    let graded = false;
    const doGrade = (r) => { if (graded) return; graded = true; grade(item, preview[r].card, now); };
    dock.replaceChildren(h('div', { class: 'grades' }, labels.map(([r, name, cls]) =>
      h('button', { class: cls, onclick: () => doGrade(r) }, name, h('small', null, formatInterval(preview[r].card.due, now))))));
    studyKeys = (e) => {
      const n = { '1': Rating.Again, '2': Rating.Hard, '3': Rating.Good, '4': Rating.Easy, ' ': Rating.Good, 'Enter': Rating.Good }[e.key];
      if (n) { e.preventDefault(); doGrade(n); }
    };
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
    const only = session ? session.only : null;
    session = null;
    cloud.flush();
    studyKeys = null;
    document.body.classList.remove('studying');
    const st = streak();
    const more = buildQueue(5, only);
    render(
      h('div', { class: 'hero center' },
        h('div', { style: 'font-size:48px' }, '🎉'),
        h('div', { class: 'done' }, 'Готово!'),
        h('div', { class: 'label' }, 'Ты прошёл ' + done + ' ' + plural(done, 'карточку', 'карточки', 'карточек') + '. Серия: ' + st + ' ' + plural(st, 'день', 'дня', 'дней') + ' подряд.')),
      only ? h('button', { class: 'btn-main', onclick: () => viewTheme(only) }, 'К теме') : h('button', { class: 'btn-main', onclick: () => setTab('home') }, 'На главную'),
      more.length ? h('p', { class: 'center' }, h('button', { class: 'btn-ghost', onclick: () => startStudy(5, only) }, 'Ещё 5 новых фраз')) : null);
  }

  // ---------- Колоды и просмотр ----------
  function viewDecks() {
    const groups = [
      ['Уровни (примерно)', levelDecks()],
      ['Темы', themeDecks()],
      ['Мои и загруженные', allDecks().filter(d => d.source === 'user' || d.source === 'import')]
    ].filter(g => g[1].length);
    const lists = h('div', null, groups.map(([title, decks]) => {
      const allOn = decks.every(isEnabled);
      const own = decks.every(isOwnDeck);
      return [h('div', { class: 'group-title' },
        h('h2', null, title),
        !own ? null : h('button', { class: 'btn-ghost', onclick: () => {
          for (const d of decks) { if (allOn) settings.disabled[d.id] = true; else delete settings.disabled[d.id]; }
          saveSettings(); viewDecks();
        } }, allOn ? 'Выключить все' : 'Включить все')),
      decks.map(d => deckRow(d))];
    }));
    const results = h('div');
    let timer;
    const q = h('input', { type: 'search', placeholder: 'Найти фразу', 'aria-label': 'Поиск по фразам', oninput: () => {
      clearTimeout(timer); timer = setTimeout(() => showSearch(q.value, results, lists), 150);
    } });
    render(
      h('h1', null, 'Колоды'),
      h('p', { class: 'muted' }, 'Нажми на колоду, чтобы посмотреть фразы. Уровни проходятся по порядку с главной кнопки, темы тренируются в разделе «Темы» на главной.'),
      h('div', { class: 'search' }, icon('search'), q),
      results, lists,
      h('details', { class: 'box' }, h('summary', null, 'Загрузить колоду из файла'), importBox()));
  }

  function showSearch(text, results, lists) {
    const s = text.trim().toLowerCase();
    if (s.length < 2) { results.replaceChildren(); lists.hidden = false; return; }
    lists.hidden = true;
    const found = [];
    for (const d of allDecks()) for (const c of d.cards) {
      if (c.en.toLowerCase().includes(s) || c.ru.toLowerCase().includes(s)) found.push({ c, d });
      if (found.length >= 60) break;
    }
    results.replaceChildren(
      h('p', { class: 'muted small' }, found.length ? 'Найдено: ' + found.length + (found.length >= 60 ? ' и больше' : '') : 'Ничего не нашёл'),
      found.length ? h('div', { class: 'box' }, found.map(({ c, d }) => phraseItem(c, d))) : null);
  }

  function phraseItem(c, d) {
    const p = progress[c.id];
    return h('div', { class: 'item' },
      h('div', { class: 't' },
        h('div', { class: 'en' }, c.en),
        h('div', null, c.ru),
        c.note ? h('div', { class: 'note' }, c.note) : null,
        d ? h('div', { class: 'muted small' }, deckEmoji(d) + ' ' + d.name) : null,
        p ? h('div', { class: 'mark' }, 'в работе · следующее повторение через ' + formatInterval(p.c.due, new Date())) : null,
        c.src ? h('div', { class: 'muted small' }, c.src) : null),
      speakBtn(c, true));
  }

  function viewDeck(d) {
    const c = deckCounts(d, new Date());
    const actions = [];
    if (d.source === 'user' || d.source === 'import') {
      actions.push(h('button', { onclick: () => {
        if (!confirm('Удалить колоду «' + d.name + '»? Прогресс по её карточкам тоже удалится.')) return;
        for (const x of d.cards) delete progress[x.id];
        userDecks = userDecks.filter(x => x.id !== d.id);
        saveUserDecks(); saveProgress(); cloud.flush(); setTab('decks'); toast('Колода удалена');
      } }, 'Удалить колоду'));
    }
    const sw = h('input', { type: 'checkbox', checked: isEnabled(d), onchange: (e) => {
      if (e.target.checked) delete settings.disabled[d.id]; else settings.disabled[d.id] = true; saveSettings();
    } });
    render(
      h('button', { class: 'back', onclick: () => setTab(currentTab) }, '‹ Назад'),
      h('h1', null, deckEmoji(d) + ' ' + d.name),
      d.desc ? h('p', { class: 'muted' }, d.desc) : null,
      h('div', { class: 'box' },
        isOwnDeck(d) ? h('div', { class: 'setrow' },
          h('div', { class: 'info' }, h('div', { class: 'name' }, 'Учить эту колоду'),
            h('div', { class: 'meta' }, c.total + ' ' + plural(c.total, 'фраза', 'фразы', 'фраз') + ' · выучено ' + c.learned)),
          h('label', { class: 'switch' }, sw, h('span')))
          : h('div', { class: 'meta' }, c.total + ' ' + plural(c.total, 'фраза', 'фразы', 'фраз') + ' · в работе ' + c.learned),
        h('p'), bar(c.learned, c.total)),
      d.source === 'starter' ? h('button', { class: 'btn-main', onclick: () => startStudy(0, d) }, 'Тренировать тему') : null,
      h('div', { class: 'box' }, d.cards.map(x => phraseItem(x))),
      actions);
  }

  // ---------- Добавить свою фразу ----------
  const MY_DECK_ID = 'user-my';
  function myDeck() {
    const myId = lang() === 'en' ? MY_DECK_ID : MY_DECK_ID + '-' + lang();
    let d = userDecks.find(x => x.id === myId);
    if (!d) { d = { id: myId, lang: lang(), name: 'Мои фразы', desc: 'Фразы, которые ты добавил сам.', source: 'user', cards: [] }; userDecks.unshift(d); }
    return d;
  }
  function viewAdd() {
    const en = h('input', { type: 'text', placeholder: L().add, autocapitalize: 'sentences' });
    const ru = h('input', { type: 'text', placeholder: 'Как у тебя дела?' });
    const note = h('textarea', { placeholder: 'Когда это говорят (необязательно)' });
    render(
      h('h1', null, 'Своя фраза'),
      h('p', { class: 'muted' }, 'Услышал фразу в видео или разговоре — добавь её сюда. Она попадёт в колоду «Мои фразы».'),
      h('label', null, L().adv[0].toUpperCase() + L().adv.slice(1)), en,
      h('div', { class: 'hint' }, h('button', { onclick: () => en.value.trim() && speak(en.value.trim()) }, icon('speak'), ' Послушать')),
      h('label', null, 'Перевод'), ru,
      h('label', null, 'Когда говорят'), note,
      h('p'),
      h('button', { class: 'btn-main', onclick: () => {
        const e = en.value.trim(), r = ru.value.trim();
        if (!e || !r) { toast('Заполни фразу и перевод'); return; }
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
      h('p', { class: 'muted small' }, 'Подходит текстовый файл, где в строке сначала фраза на изучаемом языке, потом перевод, потом (необязательно) пояснение. Колонки разделены табуляцией, точкой с запятой или запятой. Например, выгрузка из Anki: «Файл → Экспорт → Записи в виде обычного текста». До ' + MAX_IMPORT + ' строк.'),
      file,
      h('p'),
      h('button', { class: 'btn-main', onclick: async () => {
        const f = file.files && file.files[0];
        if (!f) { toast('Выбери файл'); return; }
        if (f.size > 5 * 1024 * 1024) { toast('Файл больше 5 МБ. Возьми часть строк.'); return; }
        const rows = parseDeckFile(await f.text());
        if (!rows.length) { toast('Не нашёл в файле пар «фраза — перевод»'); return; }
        const name = f.name.replace(/\.[^.]+$/, '') || 'Загруженная колода';
        const id = 'imp-' + hashId(name + rows.length + rows[0].en);
        if (userDecks.some(d => d.id === id)) { toast('Эта колода уже загружена'); return; }
        const seen = new Set();
        const cards = rows.filter(r => { const k = r.en.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; })
          .map(r => ({ id: id + '-' + hashId(r.en.toLowerCase()), en: r.en, ru: r.ru, note: r.note }));
        userDecks.push({ id, lang: lang(), name, desc: 'Загружено из файла ' + f.name, source: 'import', cards });
        if (saveUserDecks() !== false) { toast('Загружено фраз: ' + cards.length); setTab('decks'); }
      } }, 'Загрузить'));
  }

  // ---------- Настройки и резервная копия ----------
  function setRow(title, meta, control) {
    return h('div', { class: 'setrow' }, h('div', { class: 'info' }, h('div', { class: 'name' }, title), meta ? h('div', { class: 'meta' }, meta) : null), control);
  }
  function toggle(checked, onchange) {
    return h('label', { class: 'switch' }, h('input', { type: 'checkbox', checked, onchange: (e) => onchange(e.target.checked) }), h('span'));
  }
  function sampleCard() { const d = starterDecks[0]; return d && d.cards[0] ? d.cards[0] : { en: 'Hi! How are you doing today?' }; }

  function viewSettings() {
    loadVoices();
    const newSel = h('select', { onchange: (e) => { settings.newPerDay = +e.target.value; saveSettings(); toast('Сохранено'); } },
      [5, 10, 15, 20, 30, 50].map(n => h('option', { value: n, selected: settings.newPerDay === n }, n + ' в день')));
    const dirSel = h('select', { onchange: (e) => { settings.direction = e.target.value; saveSettings(); toast('Сохранено'); } },
      h('option', { value: 'ru-en', selected: settings.direction === 'ru-en' }, 'Вижу русский → говорю ' + L().acc),
      h('option', { value: 'en-ru', selected: settings.direction === 'en-ru' }, 'Слышу ' + L().acc + ' → понимаю'));
    const rateLabel = h('span', null, settings.rate.toFixed(2));
    const rate = h('input', { type: 'range', min: 0.5, max: 1.2, step: 0.05, value: settings.rate,
      oninput: (e) => { settings.rate = +e.target.value; rateLabel.textContent = settings.rate.toFixed(2); },
      onchange: () => saveSettings() });
    const best = voices[0];
    const voiceSel = h('select', { onchange: (e) => { settings.voiceURI = e.target.value; saveSettings(); speak('Hi! How are you doing today?'); } },
      h('option', { value: '' }, 'Автоматически' + (best ? ': ' + voiceLabel(best) : '')),
      voices.map(v => h('option', { value: v.voiceURI, selected: settings.voiceURI === v.voiceURI }, voiceLabel(v))));
    const restoreFile = h('input', { type: 'file', accept: '.json,application/json' });

    render(
      h('h1', null, 'Настройки'),

      h('h2', null, 'Тренировка'),
      h('div', { class: 'box' },
        h('label', { style: 'margin-top:0' }, 'Язык'),
        h('button', { onclick: () => showLangPicker(() => viewSettings(), { cancel: true }) }, L().flag + ' ' + L().name, ' · изменить'),
        h('label', null, 'Мой уровень'),
        h('button', { onclick: () => showLevel(() => viewSettings(), { cancel: true }) }, levelName(settings.level), ' · изменить'),
        h('label', null, 'Новых фраз в день'), newSel,
        h('label', null, 'Как тренироваться'), dirSel),

      h('h2', null, 'Голос'),
      h('div', { class: 'box' },
        setRow('Нейросетевой голос', 'Фразы из колод записаны заранее живым голосом. Свои фразы читает голос телефона.',
          toggle(settings.neural !== false, (v) => { settings.neural = v; saveSettings(); speak(sampleCard()); })),
        h('div', { class: 'sep', style: 'margin:14px 0' }),
        setRow('Озвучивать ответ сам', 'Фраза звучит, когда открываешь ответ',
          toggle(settings.autoSpeak, (v) => { settings.autoSpeak = v; saveSettings(); })),
        h('label', null, 'Скорость речи: ', rateLabel), rate,
        h('label', null, 'Голос телефона (для своих фраз)'), voiceSel,
        h('p'),
        h('button', { class: 'btn-main', onclick: () => speak(sampleCard()) }, icon('speak'), ' Проверить голос'),
        h('div', { class: 'tip' }, L().tip)),

      h('h2', null, 'Оформление'),
      h('div', { class: 'box' },
        setRow('Снежинки и праздник', 'Меняется само по дате: зимой падают снежинки, до 15 января над названием новогодняя шапка.',
          toggle(settings.decor !== false, (v) => { settings.decor = v; saveSettings(); applySeason(); }))),

      h('h2', null, 'Резервная копия'),
      h('div', { class: 'box' },
        h('p', { class: 'muted small', style: 'margin-top:0' }, cloud.on
          ? 'Прогресс сохраняется в твоём аккаунте Телеграма и виден на всех твоих устройствах. Копия в файл нужна, только чтобы перенести прогресс в Safari.'
          : 'Прогресс хранится только на этом устройстве. Раз в неделю сохраняй копию в «Файлы» или iCloud Drive, чтобы ничего не потерять. В Телеграме прогресс сохраняется в аккаунте сам.'),
        h('button', { class: 'btn-main', onclick: exportBackup }, 'Сохранить копию'),
        h('label', null, 'Восстановить из копии'), restoreFile,
        h('p'),
        h('button', { onclick: async () => {
          const f = restoreFile.files && restoreFile.files[0];
          if (!f) { toast('Выбери файл копии'); return; }
          try { importBackup(JSON.parse(await f.text())); } catch (e) { toast('Это не похоже на файл копии'); }
        } }, 'Восстановить')),

      h('h2', null, 'О приложении'),
      h('div', { class: 'row' },
        h('button', { onclick: () => showIntro() }, 'Как пользоваться'),
        h('button', { onclick: () => showNews('0') }, 'Что нового')),
      h('p', { class: 'muted small' }, 'Колоды по ситуациям написаны для этого приложения. Алгоритм повторений: ts-fsrs (лицензия MIT). Нейросетевой голос: Kokoro-82M (лицензия Apache 2.0). Фразы из базы Tatoeba (tatoeba.org) и сборника manythings.org/anki распространяются по лицензии CC BY 2.0 FR.'),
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
  // Возвращает Telegram.WebApp, если приложение открыто внутри Телеграма, иначе null.
  function setupTelegram() {
    const inTg = /tgWebApp/.test(location.hash + location.search) || window.TelegramWebviewProxy;
    if (!inTg) return Promise.resolve(null);
    return new Promise((resolve) => {
      const s = document.createElement('script');
      s.src = 'https://telegram.org/js/telegram-web-app.js';
      s.onload = () => {
        const tg = window.Telegram && window.Telegram.WebApp; if (!tg) return resolve(null);
        tg.ready(); tg.expand();
        const tp = tg.themeParams || {}; const root = document.documentElement.style;
        if (tp.bg_color) root.setProperty('--bg', tp.secondary_bg_color || tp.bg_color);
        if (tp.secondary_bg_color) root.setProperty('--card', tp.bg_color);
        if (tp.text_color) root.setProperty('--text', tp.text_color);
        if (tp.hint_color) root.setProperty('--muted', tp.hint_color);
        // салатовый акцент оставляем свой, чтобы приложение выглядело одинаково
        resolve(tg);
      };
      s.onerror = () => resolve(null);
      document.head.append(s);
    });
  }

  // ---------- Облако Телеграма ----------
  // В Телеграме прогресс хранится ещё и в CloudStorage: он привязан к аккаунту и этому боту,
  // виден на всех устройствах и возвращается после переустановки. Лимиты: 1024 ключа, значение до 4096 знаков.
  // Ключи: m — служебное, s — настройки и статистика, p0..pN — прогресс по корзинам, d0..dN — свои колоды.
  const cloud = {
    on: false, cs: null, written: {}, timer: null, busy: false, again: false,
    call(method, ...args) {
      return new Promise((resolve, reject) => {
        try { this.cs[method](...args, (err, res) => err ? reject(err) : resolve(res)); } catch (e) { reject(e); }
      });
    },
    schedule(delay) {
      if (!this.on) return;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.flush(), delay == null ? 2500 : delay);
    }
  };
  const t36 = (iso) => iso ? Math.round(new Date(iso).getTime() / 1000).toString(36) : '';
  const f36 = (s) => s ? new Date(parseInt(s, 36) * 1000).toISOString() : null;
  const r4 = (x) => Math.round(x * 10000) / 10000;
  function packRec(p) {
    const c = p.c;
    return [t36(c.due), r4(c.stability), r4(c.difficulty), c.elapsed_days, c.scheduled_days, c.reps, c.lapses, c.learning_steps || 0, c.state, t36(c.last_review), t36(p.u)];
  }
  function unpackRec(a) {
    return { c: { due: f36(a[0]), stability: a[1], difficulty: a[2], elapsed_days: a[3], scheduled_days: a[4], reps: a[5], lapses: a[6],
      learning_steps: a[7], state: a[8], last_review: f36(a[9]) || undefined }, u: f36(a[10]) };
  }
  function bucketOf(id, n) { let x = 2166136261; for (let i = 0; i < id.length; i++) { x ^= id.charCodeAt(i); x = Math.imul(x, 16777619); } return (x >>> 0) % n; }
  function chunk(str, size) { const out = []; for (let i = 0; i < str.length; i += size) out.push(str.slice(i, i + size)); return out.length ? out : ['']; }

  function cloudBlobs() {
    const ids = Object.keys(progress);
    let n = 16; while (n < 512 && ids.length * 90 / n > 2000) n *= 2; // ~2000 знаков в корзине, большой запас до 4096
    const buckets = Array.from({ length: n }, () => ({}));
    for (const id of ids) buckets[bucketOf(id, n)][id] = packRec(progress[id]);
    const out = {};
    buckets.forEach((b, i) => { out['p' + i] = JSON.stringify(b); });
    const decks = chunk(JSON.stringify(userDecks), 4000);
    decks.forEach((s, i) => { out['d' + i] = s; });
    // настройки и статистика дней лежат в одном значении (до 4096 знаков): берём самые свежие дни, пока влезают
    const days = Object.keys(daily).sort((a, b) => b.slice(-10).localeCompare(a.slice(-10))); const y = {};
    let sv = JSON.stringify({ s: settings, y });
    for (const k of days) { y[k] = daily[k]; const t = JSON.stringify({ s: settings, y }); if (t.length > 3900) { delete y[k]; break; } sv = t; }
    out.s = sv;
    out.m = JSON.stringify({ v: 1, pb: n, dn: decks.length });
    return out;
  }

  cloud.flush = async function () {
    if (!this.on) return;
    if (this.busy) { this.again = true; return; }
    this.busy = true; clearTimeout(this.timer);
    try {
      const blobs = cloudBlobs();
      const keys = Object.keys(blobs).filter(k => k !== 'm');
      for (const k of keys) if (this.written[k] !== blobs[k]) { await this.call('setItem', k, blobs[k]); this.written[k] = blobs[k]; }
      const stale = Object.keys(this.written).filter(k => !(k in blobs));
      if (stale.length) { await this.call('removeItems', stale); for (const k of stale) delete this.written[k]; }
      if (this.written.m !== blobs.m) { await this.call('setItem', 'm', blobs.m); this.written.m = blobs.m; } // служебный ключ пишем последним
    } catch (e) { /* сеть пропала: попробуем при следующем изменении */ }
    this.busy = false;
    if (this.again) { this.again = false; this.schedule(1000); }
  };

  // Загружает прогресс из облака и объединяет с тем, что есть на устройстве (побеждает более свежая запись).
  async function cloudLoad(tg) {
    if (!tg || !tg.CloudStorage || !tg.isVersionAtLeast || !tg.isVersionAtLeast('6.9')) return false;
    cloud.cs = tg.CloudStorage;
    const keys = await cloud.call('getKeys');
    const vals = keys.length ? await cloud.call('getItems', keys) : {};
    for (const k of keys) cloud.written[k] = vals[k];
    let changed = 0;
    if (vals.m) {
      const m = JSON.parse(vals.m);
      for (let i = 0; i < m.pb; i++) {
        if (!vals['p' + i]) continue;
        for (const [id, a] of Object.entries(JSON.parse(vals['p' + i]))) {
          const rec = unpackRec(a);
          if (!progress[id] || progress[id].u < rec.u) { progress[id] = rec; changed++; }
        }
      }
      let deckStr = ''; for (let i = 0; i < m.dn; i++) deckStr += vals['d' + i] || '';
      try {
        for (const d of JSON.parse(deckStr || '[]')) {
          const mine = userDecks.find(x => x.id === d.id);
          if (!mine) { userDecks.push(d); changed++; }
          else { const have = new Set(mine.cards.map(c => c.id)); for (const c of d.cards) if (!have.has(c.id)) { mine.cards.push(c); changed++; } }
        }
      } catch (e) {}
      if (vals.s) {
        const s = JSON.parse(vals.s);
        for (const [k, v] of Object.entries(s.y || {})) {
          const m2 = daily[k] || { n: 0, r: 0 }; daily[k] = { n: Math.max(m2.n, v.n || 0), r: Math.max(m2.r, v.r || 0) };
        }
        if (s.s && s.s.u && (!settings.u || s.s.u > settings.u)) { settings = Object.assign({}, DEFAULT_SETTINGS, s.s); changed++; }
      }
      store.set('progress', progress); store.set('userDecks', userDecks); store.set('daily', daily); store.set('settings', settings);
    }
    cloud.on = true;
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') cloud.flush(); });
    cloud.schedule(500); // догружаем в облако то, что было только на устройстве
    return changed;
  }

  // ---------- Запуск ----------
  const APP_VERSION = '1.9.0';
  // ---------- Сценки-диалоги ----------
  let scenes = [], allScenes = [];
  let sceneRun = 0; // номер текущего проигрывания: старые колбэки по нему понимают, что их отменили
  function stopSceneAudio() {
    sceneRun++;
    if (player) { player.onended = null; player.onerror = null; player.pause(); }
    if ('speechSynthesis' in window) speechSynthesis.cancel();
  }
  // Проигрывает одну реплику и вызывает done, когда она закончилась
  function playLine(ln, done) {
    const run = ++sceneRun;
    let finished = false;
    const end = () => { if (finished || run !== sceneRun) return; finished = true; if (player) player.onended = null; done && done(); };
    const tts = () => {
      if (!('speechSynthesis' in window)) { setTimeout(end, 1500); return; }
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(ln.en);
      const v = pickVoice(); if (v) { u.voice = v; u.lang = v.lang; } else u.lang = L().tts;
      u.rate = settings.rate; u.onend = end; u.onerror = end;
      speechSynthesis.speak(u);
      setTimeout(end, 2000 + ln.en.length * 120); // запасной таймер, если onend не придёт
    };
    if (ln.a && settings.neural !== false && player) {
      if ('speechSynthesis' in window) speechSynthesis.cancel();
      player.pause();
      player.onended = end;
      player.onerror = () => { if (!finished && run === sceneRun) tts(); };
      player.src = 'audio/' + ln.a + '.mp3';
      player.playbackRate = settings.rate; player.preservesPitch = true;
      const p = player.play();
      if (p && p.catch) p.catch(() => { if (!finished && run === sceneRun) tts(); });
    } else tts();
  }
  function sceneDone(id) { return (settings.scenes && settings.scenes[id]) || 0; }
  function bubble(ln, scene, opts) {
    const mine = ln.s === 'y';
    return h('div', { class: 'bub ' + (mine ? 'me' : 'them') + (opts && opts.cls ? ' ' + opts.cls : '') },
      h('div', { class: 'who' }, mine ? 'Ты' : scene.emoji + ' Собеседник'),
      h('div', { class: 'row' }, h('div', { class: 'en', style: 'flex:1' }, ln.en),
        h('button', { class: 'speak sm', 'aria-label': 'Озвучить', onclick: (e) => { e.stopPropagation(); playLine(ln); } }, icon('speak'))),
      h('div', { class: 'ru' }, ln.ru));
  }
  // Прокрутка к новой реплике так, чтобы она целиком была видна над нижней панелью с кнопками
  function scrollDown(el) {
    if (!el || !el.getBoundingClientRect) return;
    const dock = document.querySelector('.dock');
    const dockH = dock ? dock.getBoundingClientRect().height : 0;
    const chat = el.closest && el.closest('.chat');
    if (chat) chat.style.paddingBottom = Math.round(dockH + 24) + 'px';
    const r = el.getBoundingClientRect();
    const visTop = 70, visBottom = window.innerHeight - dockH - 12;
    let dy = 0;
    if (r.bottom > visBottom) dy = r.bottom - visBottom;
    if (r.top - dy < visTop) dy = r.top - visTop; // высокая реплика: показываем её начало
    if (Math.abs(dy) > 2) window.scrollTo({ top: window.scrollY + dy, behavior: 'smooth' });
  }
  const SCROLL_PAUSE = 350; // озвучка начинается, когда реплика уже на экране

  function viewScenes() {
    stopSceneAudio();
    document.body.classList.add('studying');
    studyKeys = null;
    render(
      h('div', { class: 'study-top' },
        h('button', { class: 'close', 'aria-label': 'Выйти', onclick: () => setTab('home') }, icon('close')),
        h('h2', { style: 'margin:0;flex:1' }, 'Сценки')),
      h('p', { class: 'muted' }, 'Короткие разговоры из жизни. Сначала послушай, потом сыграй свою роль: говори свои реплики вслух.'),
      scenes.map(sc => {
        const n = sceneDone(sc.id);
        return h('button', { class: 'deck scene-row', onclick: () => viewScene(sc) },
          h('div', { class: 'ico' }, sc.emoji),
          h('div', { class: 'info' }, h('div', { class: 'name' }, sc.title),
            h('div', { class: 'meta' }, sc.lines.length + ' реплик' + (n ? ' · сыграно ' + n + ' ' + plural(n, 'раз', 'раза', 'раз') + ' ✓' : ''))),
          h('span', { class: 'wb-go' }, '›'));
      }));
  }

  function viewScene(sc, mode) {
    stopSceneAudio();
    document.body.classList.add('studying');
    const header = h('div', { class: 'study-top' },
      h('button', { class: 'close', 'aria-label': 'К списку сценок', onclick: viewScenes }, icon('close')),
      h('h2', { style: 'margin:0;flex:1' }, sc.emoji + ' ' + sc.title));
    const chat = h('div', { class: 'chat' });
    const dock = h('div', { class: 'dock' });
    if (!mode) {
      dock.append(h('div', { class: 'row' },
        h('button', { onclick: () => viewScene(sc, 'listen') }, '🎧 Послушать'),
        h('button', { class: 'btn-main', onclick: () => viewScene(sc, 'role') }, '🗣️ Сыграть свою роль')));
      render(header,
        h('p', { class: 'muted' }, 'Сначала послушай весь диалог с переводом. Потом нажми «Сыграть свою роль»: собеседник говорит сам, а ты отвечаешь вслух по подсказке на русском.'),
        chat, dock);
      sc.lines.forEach(ln => chat.append(bubble(ln, sc, { cls: 'dim' })));
      return;
    }
    render(header, chat, dock);
    if (mode === 'listen') {
      const stopBtn = h('button', { onclick: () => { stopSceneAudio(); viewScene(sc); } }, '⏹ Стоп');
      dock.append(h('div', { class: 'row' }, stopBtn, h('button', { class: 'btn-main', onclick: () => viewScene(sc, 'role') }, '🗣️ Сыграть свою роль')));
      let i = 0;
      const next = () => {
        if (i >= sc.lines.length) { stopBtn.replaceWith(h('button', { onclick: () => viewScene(sc, 'listen') }, '↺ Ещё раз')); return; }
        const ln = sc.lines[i++]; const b = bubble(ln, sc); chat.append(b); scrollDown(b);
        const run = sceneRun;
        setTimeout(() => {
          if (run !== sceneRun || !document.body.contains(chat)) return;
          playLine(ln, () => setTimeout(() => { if (document.body.contains(chat)) next(); }, 450));
        }, SCROLL_PAUSE);
      };
      next();
      return;
    }
    // Своя роль: реплики собеседника звучат сами, свою говоришь вслух, потом проверяешь
    let i = 0;
    const step = () => {
      if (!document.body.contains(chat)) return;
      if (i >= sc.lines.length) return finishScene(sc, chat, dock);
      const ln = sc.lines[i];
      if (ln.s === 'p') {
        i++;
        dock.replaceChildren(h('div', { class: 'row' }, h('button', { onclick: () => playLine(ln, () => {}) }, '🔁 Повторить собеседника')));
        const b = bubble(ln, sc); chat.append(b); scrollDown(b);
        const run = sceneRun;
        setTimeout(() => {
          if (run !== sceneRun || !document.body.contains(chat)) return;
          playLine(ln, () => setTimeout(step, 400));
        }, SCROLL_PAUSE);
        return;
      }
      // моя реплика
      const words = ln.en.split(' ');
      const hint = h('div', { class: 'hint' });
      const turn = h('div', { class: 'bub me turn' },
        h('div', { class: 'who' }, 'Твоя очередь, скажи вслух:'),
        h('div', { class: 'q' }, ln.ru), hint);
      chat.append(turn);
      let hints = 0;
      const reveal = () => {
        i++;
        dock.replaceChildren(h('div', { class: 'row' },
          h('button', { onclick: () => playLine(ln, () => {}) }, '🔁 Ещё раз'),
          h('button', { class: 'btn-main', onclick: () => { stopSceneAudio(); step(); } }, i >= sc.lines.length ? 'Готово' : 'Дальше')));
        const b = bubble(ln, sc); turn.replaceWith(b); scrollDown(b);
        // после своей реплики послушай, как она звучит, и повтори за диктором
        const run = sceneRun;
        setTimeout(() => { if (run === sceneRun && document.body.contains(chat)) playLine(ln, () => {}); }, SCROLL_PAUSE);
      };
      dock.replaceChildren(h('div', { class: 'row' },
        h('button', { onclick: () => { hints = Math.min(words.length, hints + 2); hint.textContent = words.slice(0, hints).join(' ') + (hints < words.length ? ' …' : ''); } }, '💡 Подсказка'),
        h('button', { class: 'btn-main', onclick: reveal }, 'Показать ответ')));
      scrollDown(turn);
    };
    step();
  }
  function finishScene(sc, chat, dock) {
    settings.scenes = Object.assign({}, settings.scenes || {});
    settings.scenes[sc.id] = (settings.scenes[sc.id] || 0) + 1;
    saveSettings(); cloud.flush();
    const done = h('div', { class: 'hero center' }, h('div', { style: 'font-size:40px' }, '🎉'), h('div', { class: 'done' }, 'Сценка пройдена'),
      h('div', { class: 'label' }, 'Сыграй её ещё раз завтра: с каждым разом фразы будут вылетать быстрее.'));
    chat.append(done); scrollDown(done);
    dock.replaceChildren(h('div', { class: 'row' },
      h('button', { onclick: () => viewScene(sc, 'role') }, '↺ Ещё раз'),
      h('button', { class: 'btn-main', onclick: viewScenes }, 'Другие сценки')));
  }

  // ---------- Диктант: слышишь фразу и набираешь её ----------
  let dict = null;
  const CONTR = [[/\bcan't\b/g, 'can not'], [/\bcannot\b/g, 'can not'], [/\bwon't\b/g, 'will not'], [/\bshan't\b/g, 'shall not'],
    [/n't\b/g, ' not'], [/'m\b/g, ' am'], [/'re\b/g, ' are'], [/'ll\b/g, ' will'], [/'ve\b/g, ' have']];
  function dictNorm(s) {
    // ударения и ñ не обязательны: «cafe» засчитывается как «café», «manana» как «mañana»
    s = String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[‘’ʼ`´]/g, "'").replace(/[^a-z0-9' ]+/g, ' ');
    for (const [re, to] of CONTR) s = s.replace(re, to);
    return s.split(/\s+/).map(w => w.replace(/^'+|'+$/g, '')).filter(Boolean);
  }
  function lev(a, b) {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length];
  }
  // Сравнение по словам: для каждого слова правильной фразы ok / typo / miss, плюс лишние слова пользователя
  function dictCompare(answer, typed) {
    const parts = answer.split(/\s+/).filter(Boolean).map(w => ({ w, n: dictNorm(w) }));
    const A = []; parts.forEach((p, i) => p.n.forEach(t => A.push({ t, i })));
    const B = dictNorm(typed);
    const L = Array.from({ length: A.length + 1 }, () => new Array(B.length + 1).fill(0));
    for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--)
      L[i][j] = A[i].t === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    const st = new Array(A.length).fill('miss'); const extra = [];
    let i = 0, j = 0; const pendA = [], pendB = [];
    const flush = () => {
      while (pendA.length && pendB.length) {
        const a = pendA.shift(), b = pendB.shift();
        const lim = A[a].t.length >= 8 ? 2 : A[a].t.length >= 4 ? 1 : 0;
        if (lim && lev(A[a].t, b) <= lim) st[a] = 'typo'; else { st[a] = 'miss'; extra.push(b); }
      }
      pendA.length = 0; extra.push(...pendB.splice(0));
    };
    while (i < A.length || j < B.length) {
      if (i < A.length && j < B.length && A[i].t === B[j]) { flush(); st[i] = 'ok'; i++; j++; }
      else if (j < B.length && (i >= A.length || L[i][j + 1] >= L[i + 1][j])) pendB.push(B[j++]);
      else pendA.push(i++);
    }
    flush();
    const words = parts.map((p, k) => {
      const mine = A.map((x, n) => x.i === k ? st[n] : null).filter(Boolean);
      return { w: p.w, s: !mine.length || mine.every(x => x === 'ok') ? 'ok' : mine.includes('miss') ? 'miss' : 'typo' };
    });
    const result = words.every(x => x.s === 'ok') && !extra.length ? 'ok' : words.every(x => x.s !== 'miss') && !extra.length ? 'typo' : 'bad';
    return { words, extra, result };
  }
  function dictPick(n, only) {
    const started = [], fresh = [];
    const cur = curLevel();
    for (const d of only ? [only] : allDecks().filter(inMainPath)) {
      for (const c of d.cards) {
        if (!c.a) continue;
        if (progress[c.id]) started.push(c); else if (only || !d.level || d === cur) fresh.push(c);
      }
    }
    for (let k = started.length - 1; k > 0; k--) { const r = Math.floor(Math.random() * (k + 1)); [started[k], started[r]] = [started[r], started[k]]; }
    return started.slice(0, n).concat(fresh.slice(0, Math.max(0, n - started.length)));
  }
  function startDictation(only) {
    only = only && only.cards ? only : null;
    const cards = dictPick(10, only);
    if (!cards.length) { toast('Пока нет фраз для диктанта'); return; }
    dict = { cards, i: 0, ok: 0, only };
    document.body.classList.add('studying');
    studyKeys = null;
    showDict(true);
  }
  function showDict(play) {
    if (!dict) return;
    if (dict.i >= dict.cards.length) return finishDict();
    const c = dict.cards[dict.i];
    const header = h('div', { class: 'study-top' },
      h('button', { class: 'close', 'aria-label': 'Выйти', onclick: () => { dict = null; setTab('home'); } }, icon('close')),
      bar(dict.i, dict.cards.length),
      h('span', { class: 'count' }, (dict.i + 1) + '/' + dict.cards.length));
    const input = h('textarea', { class: 'dict-input', rows: 2, placeholder: 'Напиши, что услышал', autocapitalize: 'off', autocomplete: 'off', spellcheck: false, 'aria-label': 'Что ты услышал' });
    input.setAttribute('autocorrect', 'off');
    const result = h('div');
    let checked = false;
    const next = () => { dict.i++; showDict(true); };
    const check = () => {
      if (checked) return next();
      checked = true;
      const r = dictCompare(c.en, input.value);
      if (r.result === 'ok') dict.ok++;
      input.readOnly = true;
      result.append(h('div', { class: 'dict-res ' + r.result },
        h('div', { class: 'dict-verdict' }, r.result === 'ok' ? 'Без ошибок ✅' : r.result === 'typo' ? 'Почти: проверь выделенные слова' : 'Есть ошибки'),
        h('div', { class: 'row' }, h('div', { class: 'dict-ans', style: 'flex:1' }, r.words.map(x => [h('span', { class: 'w ' + x.s }, x.w), ' '])), speakBtn(c, true)),
        r.extra.length ? h('div', { class: 'muted small' }, 'Лишнее: ' + r.extra.join(' ')) : null,
        h('div', { class: 'dict-ru' }, c.ru)));
      btn.textContent = dict.i + 1 < dict.cards.length ? 'Дальше' : 'Готово';
    };
    const btn = h('button', { class: 'btn-main', onclick: check }, 'Проверить');
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); check(); } });
    render(header,
      h('div', { class: 'dict' },
        h('p', { class: 'muted' }, 'Послушай фразу и напиши её ' + L().adv + '.'),
        h('div', { class: 'row dict-play' },
          h('button', { class: 'btn-main', onclick: () => speak(c) }, icon('speak'), ' Ещё раз'),
          h('button', { onclick: () => speak(c, 0.7) }, '🐢 Медленно')),
        input, btn, result));
    if (play) speak(c);
  }
  function finishDict() {
    const d = dict; dict = null;
    document.body.classList.remove('studying');
    render(
      h('div', { class: 'hero center' },
        h('div', { style: 'font-size:48px' }, '✍️'),
        h('div', { class: 'done' }, 'Диктант готов'),
        h('div', { class: 'label' }, 'Без ошибок: ' + d.ok + ' из ' + d.cards.length + '.')),
      h('button', { class: 'btn-main', onclick: () => startDictation(dict && dict.only) }, 'Ещё 10 фраз'),
      h('p', null, h('button', { class: 'btn-ghost', onclick: () => setTab('home') }, 'На главную')));
  }

  // ---------- Инструкция и «Что нового» ----------
  // При каждой новой функции добавляй запись в начало WHATS_NEW и поднимай APP_VERSION (см. CLAUDE.md).
  const WHATS_NEW = [
    { v: '1.9.0', items: [
      'Новый язык: испанский! Переключить язык можно кнопкой с флагом справа вверху на главной или в Настройках.',
      'Всё как в английском: 6 уровней примерно от A1 до C2, 18 тем, 12 сценок-диалогов и диктант. Фразы читает нейросетевой голос.',
      'У каждого языка свой прогресс, свой уровень и своя серия дней. Английский прогресс никуда не делся.'
    ] },
    { v: '1.8.0', items: [
      'Зимнее оформление: на фоне тихо падают снежинки, а до 15 января над названием новогодняя шапка. Потом шапка уйдёт сама, снежинки останутся до конца февраля.',
      'Во время тренировки снежинок нет, чтобы не отвлекали. Выключить их можно в Настройках → «Оформление».'
    ] },
    { v: '1.7.1', items: [
      'Сценки: новая реплика теперь сразу появляется на экране над кнопками, а озвучка начинается, когда её уже видно.'
    ] },
    { v: '1.7.0', items: [
      'Главная кнопка теперь ведёт по уровням: с выбранного и выше. Когда начаты все фразы уровня, сам открывается следующий.',
      'Фразы по ситуациям переехали в раздел «Темы» на главной: выбираешь тему и тренируешь её, есть и диктант по теме.',
      'Свой уровень можно поменять в любой момент: плитка «мой уровень» на главной или «Настройки».',
      'Если новые фразы на сегодня закончились, под главной кнопкой есть «Добавить 5 новых фраз».'
    ] },
    { v: '1.6.0', items: [
      'Три новых уровня во вкладке «Колоды»: 4 (примерно B2), 5 (примерно C1) и 6 (примерно C1–C2). В каждом 1000 фраз с тем же голосом.',
      'Новые уровни сначала выключены. Включай их по одному, когда текущий станет лёгким.',
      'Уровни примерные: они подобраны по редкости слов, длине фразы и грамматике.',
      'Новичок сначала выбирает свой уровень, от «почти с нуля» до C2, и приложение само включает подходящие фразы. Поменять уровень: Настройки → «Мой уровень».'
    ] },
    { v: '1.5.0', items: [
      'Новое на главной: «Сценки». 12 коротких диалогов: кафе, такси, аптека, врач, отель, аэропорт, созвон с клиентом и другие.',
      'Сначала слушаешь диалог с переводом. Потом играешь свою роль: собеседник говорит сам, а ты отвечаешь вслух по подсказке на русском и сверяешься с ответом.',
      'У собеседника свой голос, твои реплики звучат тем же голосом, что и карточки.'
    ] },
    { v: '1.4.0', items: [
      'Новый режим «Диктант» на главной: слушаешь фразу и набираешь её по-английски.',
      'Можно послушать ещё раз или медленнее. После проверки видно, какие слова верные, где опечатка, а что пропущено.',
      'Фразы для диктанта берутся из включённых колод, сначала те, что ты уже учишь. На повторения карточек диктант не влияет.'
    ] },
    { v: '1.3.0', items: [
      'Фразы Tatoeba теперь в трёх колодах по уровням: примерно A1, A2 и A2–B1. Внутри колоды фразы идут от простых к сложным.',
      'Сразу включён только первый уровень. Следующие включай во вкладке «Колоды», когда станет легко.',
      'Фразы, которые ты уже начал учить, продолжают повторяться, даже если их уровень выключен.',
      'При первом открытии появилась короткая инструкция. Открыть её снова: Настройки → «Как пользоваться».'
    ] }
  ];
  const INTRO = [
    { e: '👋', t: 'Привет! Это «Фразы»', p: ['Здесь учат английский или испанский целыми фразами, которые нужны в жизни: в кафе, в такси, у врача, в разговоре с клиентом.', 'Каждый день: немного новых фраз и повторение старых. Хватает 10–15 минут.'] },
    { e: '🗣️', t: 'Как заниматься', p: ['Видишь фразу по-русски. Скажи её вслух на изучаемом языке, даже если не уверен.', 'Нажми на карточку, сравни с ответом и послушай голос. Повтори фразу вслух вслед за ним.'] },
    { e: '✅', t: 'Честно оцени себя', p: ['«Снова»: не вспомнил. «Трудно»: вспомнил с трудом. «Хорошо»: вспомнил. «Легко»: сразу.', 'По оценке приложение само решает, когда показать фразу снова: трудные чаще, лёгкие реже.'] },
    { e: '🗂️', t: 'Уровни и темы', p: ['Главная кнопка ведёт по уровням: с выбранного и выше, следующий открывается сам. В «Темы» тренируешь фразы для ситуаций: кафе, такси, работа.', 'Ещё на главной: «Диктант» (слушаешь фразу и пишешь её) и «Сценки» (диалоги, где ты отвечаешь вслух). Во вкладке «Добавить» можно записать свои фразы.'] },
    { e: '☁️', t: 'Прогресс сохраняется', p: ['В Телеграме прогресс хранится в твоём аккаунте: можно удалить чат с ботом, вернуться и продолжить.', 'В браузере прогресс живёт на этом устройстве. Резервную копию можно сохранить в «Настройках».'] }
  ];
  function verNum(v) { return String(v || '0').split('.').reduce((a, x) => a * 1000 + (+x || 0), 0); }
  function closeModal() { document.querySelectorAll('.modal').forEach(m => m.remove()); }
  function modal(content) {
    closeModal();
    const m = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' }, h('div', { class: 'sheet' }, content));
    document.body.append(m);
    return m;
  }
  function showIntro(onDone) {
    let i = 0;
    const finish = () => { closeModal(); if (onDone) onDone(); };
    const render = () => {
      const sl = INTRO[i]; const last = i === INTRO.length - 1;
      modal([
        h('div', { class: 'm-top' }, h('span', { class: 'm-step' }, (i + 1) + ' из ' + INTRO.length),
          last ? null : h('button', { class: 'btn-ghost', onclick: finish }, 'Пропустить')),
        h('div', { class: 'm-emoji' }, sl.e), h('h2', null, sl.t), sl.p.map(t => h('p', null, t)),
        h('div', { class: 'dots' }, INTRO.map((_, k) => h('i', { class: k === i ? 'on' : '' }))),
        h('div', { class: 'row' },
          i > 0 ? h('button', { onclick: () => { i--; render(); } }, 'Назад') : null,
          h('button', { class: 'btn-main', onclick: () => { if (last) finish(); else { i++; render(); } } }, last ? 'Начать' : 'Дальше'))
      ]);
    };
    render();
  }
  function showNews(since, onDone) {
    const list = WHATS_NEW.filter(n => verNum(n.v) > verNum(since));
    if (!list.length) { if (onDone) onDone(); return; }
    modal([
      h('div', { class: 'm-emoji' }, '✨'), h('h2', null, 'Что нового'),
      list.map(n => [h('p', { class: 'muted small' }, 'Версия ' + n.v), h('ul', { class: 'news' }, n.items.map(t => h('li', null, t)))]),
      h('button', { class: 'btn-main', onclick: () => { closeModal(); if (onDone) onDone(); } }, 'Понятно')
    ]);
  }
  // Выбор уровня: включает подходящие колоды, остальные выключает. Прогресс не трогает.
  const LEVELS = [
    { k: 'a0', t: 'Почти с нуля', s: 'Знаю пару слов, хочу начать с самого простого', on: ['starter', 'lv1'], perDay: 10 },
    { k: 'a1', t: 'A1 · начальный', s: 'Понимаю простые фразы, говорю с трудом', on: ['starter', 'lv1'] },
    { k: 'a2', t: 'A2 · ниже среднего', s: 'Объяснюсь в кафе, в магазине, в дороге', on: ['starter', 'lv2'] },
    { k: 'b1', t: 'B1 · средний', s: 'Говорю на бытовые темы, но с ошибками', on: ['lv3'] },
    { k: 'b2', t: 'B2 · выше среднего', s: 'Свободно общаюсь на большинство тем', on: ['lv4'] },
    { k: 'c1', t: 'C1 · продвинутый', s: 'Понимаю почти всё, хочу богаче словарь', on: ['lv5'] },
    { k: 'c2', t: 'C2 · почти как носитель', s: 'Нужны самые редкие слова и обороты', on: ['lv6'] }
  ];
  function levelName(k) { const L = LEVELS.find(x => x.k === k); return L ? L.t : 'не выбран'; }
  function applyLevel(L) {
    settings.level = L.k; settings.curLv = null;
    if (L.perDay) settings.newPerDay = L.perDay;
    saveSettings(); cloud.flush();
  }
  function showLevel(onDone, opts) {
    opts = opts || {};
    const done = () => { closeModal(); if (onDone) onDone(); };
    modal([
      h('div', { class: 'm-emoji' }, '🎯'), h('h2', null, 'Какой у тебя уровень ' + L().gen + '?'),
      h('p', { class: 'muted' }, 'Главная кнопка поведёт по фразам с этого уровня и выше, следующий уровень откроется сам. Фразы, которые ты уже учишь, продолжат повторяться.'),
      LEVELS.map(L => h('button', { class: 'lvl-opt' + (settings.level === L.k ? ' on' : ''), onclick: () => {
        applyLevel(L); toast('Уровень: ' + L.t); done();
      } }, h('b', null, L.t), h('small', null, L.s))),
      h('p', { class: 'muted small' }, 'Не уверен? Выбери уровень пониже: если будет легко, поднимешь.'),
      opts.keep ? h('button', { class: 'btn-ghost', onclick: () => { settings.level = 'keep'; saveSettings(); done(); } }, 'Оставить мои колоды как есть') : null,
      opts.cancel ? h('button', { class: 'btn-ghost', onclick: () => { closeModal(); } }, 'Отмена') : null
    ]);
  }
  function showLangPicker(onDone, opts) {
    opts = opts || {};
    modal([
      h('div', { class: 'm-emoji' }, '🌍'), h('h2', null, 'Какой язык учим?'),
      h('p', { class: 'muted' }, 'У каждого языка свой прогресс, уровень и серия дней. Переключаться можно в любой момент кнопкой с флагом на главной.'),
      Object.keys(LANGS).map(k => h('button', { class: 'lvl-opt' + (lang() === k ? ' on' : ''), onclick: () => {
        const changed = k !== lang();
        switchLang(k); closeModal();
        if (changed) toast(LANGS[k].flag + ' ' + LANGS[k].name);
        if (!settings.level) showLevel(onDone); else if (onDone) onDone();
      } }, h('b', null, LANGS[k].flag + ' ' + LANGS[k].name), h('small', null, k === 'en' ? 'Фразы для жизни и работы, 6 уровней' : 'Фразы для жизни и поездок, 6 уровней'))),
      opts.cancel ? h('button', { class: 'btn-ghost', onclick: () => closeModal() }, 'Отмена') : null
    ]);
  }
  function maybeShowGuide() {
    const latest = WHATS_NEW.length ? WHATS_NEW[0].v : APP_VERSION;
    const mark = () => { settings.intro = 1; settings.seenNews = latest; saveSettings(); };
    const refresh = () => setTab('home');
    if (!settings.intro) { showIntro(() => { mark(); showLangPicker(refresh); }); return; }
    const askLevel = () => { if (!settings.level) showLevel(refresh); };
    if (verNum(settings.seenNews) < verNum(latest)) showNews(settings.seenNews || '1.2.0', () => { mark(); askLevel(); });
    else askLevel();
  }

  // 1.3: шесть частей Tatoeba заменили три колоды по уровням (id фраз те же, прогресс не трогаем)
  function migrateLevels() {
    if (settings.lvl) return;
    const dis = settings.disabled || {};
    if (!Object.keys(dis).some(id => /^tat\d$/.test(id))) { settings.lvl = 1; saveSettings(); return; }
    const more = ['tat2', 'tat3', 'tat4', 'tat5', 'tat6'].some(id => !dis[id]);
    for (const id of ['tat1', 'tat2', 'tat3', 'tat4', 'tat5', 'tat6']) delete dis[id];
    delete dis.lv1;
    if (more) { delete dis.lv2; delete dis.lv3; } else { dis.lv2 = true; dis.lv3 = true; }
    settings.disabled = dis; settings.lvl = 1;
    saveSettings();
  }

  // 1.6: новые уровни 4–6 (примерно B2, C1, C1–C2) у всех сначала выключены, включаются во вкладке «Колоды»
  function migrateAdvanced() {
    if ((settings.lvl || 0) >= 2) return;
    const dis = settings.disabled || {};
    dis.lv4 = true; dis.lv5 = true; dis.lv6 = true;
    settings.disabled = dis; settings.lvl = 2;
    saveSettings();
  }

  // Свежая версия: version.json с уникальным адресом обходит кэш GitHub и телефона.
  // Если на сайте версия новее, один раз перезагружаемся на адрес с ?v=..., чтобы подтянуть новые файлы.
  async function checkUpdate() {
    try {
      const res = await Promise.race([fetch('version.json?t=' + Date.now(), { cache: 'no-store' }), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 2500))]);
      const v = (await res.json()).v;
      if (!v || verNum(v) <= verNum(APP_VERSION)) return false;
      const key = 'ea.reloaded.' + v;
      if (sessionStorage.getItem(key)) return false; // уже пробовали, не зацикливаемся
      sessionStorage.setItem(key, '1');
      const qs = new URLSearchParams(location.search); qs.set('v', v);
      location.replace(location.pathname + '?' + qs.toString() + location.hash);
      return true;
    } catch (e) { return false; }
  }

  async function boot() {
    if (await checkUpdate()) return;
    const tgReady = setupTelegram();
    for (const file of ['data/scenes.json', 'data/es/scenes.json']) {
      try { allScenes = allScenes.concat((await (await fetch(file, { cache: 'no-cache' })).json()).scenes || []); } catch (e) { /* без сценок */ }
    }
    for (const file of ['data/starter.json', 'data/tatoeba.json', 'data/advanced.json', 'data/es/starter.json', 'data/es/levels.json']) {
      try {
        const res = await fetch(file, { cache: 'no-cache' });
        allData = allData.concat((await res.json()).decks);
      } catch (e) {
        toast('Не удалось загрузить ' + file);
      }
    }
    const tg = await Promise.race([tgReady, new Promise(r => setTimeout(() => r(null), 5000))]);
    try { await Promise.race([cloudLoad(tg), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 6000))]); }
    catch (e) { if (tg) toast('Не удалось связаться с облаком Телеграма, прогресс пока только на устройстве'); }
    applyLangData();
    migrateLevels();
    migrateAdvanced();
    setTab('home');
    maybeShowGuide();
    if ('serviceWorker' in navigator && location.protocol === 'https:') {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  }
  boot();
})();
