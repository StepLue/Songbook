// Songbook – Etappe 1
(function () {
  'use strict';

  // ---------- Speicher ----------
  const KEY = 'songbook.v1';
  const db = load();

  function load() {
    try {
      const d = JSON.parse(localStorage.getItem(KEY));
      if (d && d.songs) {
        d.songbooks = d.songbooks || [];
        d.settings = Object.assign(defaultSettings(), d.settings || {});
        return d;
      }
    } catch (e) { /* leer */ }
    return { songs: [], songbooks: [], settings: defaultSettings() };
  }
  function defaultSettings() {
    return { showTranslation: true, fontSize: 20, chordColor: '#1565c0', translationColor: '#2e7d32', notation: 'de', pageStep: 'full' };
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(db)); }
    catch (e) { alert('Speichern fehlgeschlagen: ' + e.message); }
  }
  // Safari soll die Daten nicht automatisch löschen
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const cmp = (a, b) => (a || '').localeCompare(b || '', 'de', { sensitivity: 'base', numeric: true });
  const songById = id => db.songs.find(s => s.id === id);

  function makeSong(content, fallbackTitle) {
    const { meta } = ChordPro.parse(content);
    return {
      title: meta.title || fallbackTitle || 'Ohne Titel',
      artist: meta.artist || '',
      album: meta.album || '',
      key: meta.key || '',
      capo: meta.capo || 0,
      content,
      updated: Date.now()
    };
  }

  // ---------- Hilfen ----------
  const $ = s => document.querySelector(s);
  const app = $('#app');
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function btn(text, onClick, cls) {
    const b = el('button', cls || '', text);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  }
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => t.classList.add('hidden'), 2200);
  }
  function setHeader(title, actions, onBack) {
    $('#viewTitle').textContent = title;
    const back = $('#btnBack');
    back.classList.toggle('hidden', !onBack);
    back.onclick = onBack || null;
    const box = $('#topActions');
    box.innerHTML = '';
    (actions || []).forEach(a => box.appendChild(a));
  }
  function applySettings() {
    const s = db.settings, r = document.documentElement.style;
    r.setProperty('--lyricSize', s.fontSize + 'px');
    r.setProperty('--chord', s.chordColor);
    r.setProperty('--translation', s.translationColor);
    document.body.classList.toggle('noTranslation', !s.showTranslation);
  }

  // Dialog: liefert Promise mit dem gewählten Button-Wert
  function dialog(title, bodyEl, buttons) {
    return new Promise(resolve => {
      const d = $('#dlg');
      $('#dlgTitle').textContent = title;
      const body = $('#dlgBody'); body.innerHTML = '';
      if (bodyEl) body.appendChild(bodyEl);
      const box = $('#dlgButtons'); box.innerHTML = '';
      buttons.forEach(([label, value, cls]) => {
        box.appendChild(btn(label, () => { d.close(); resolve(value); }, cls));
      });
      d.oncancel = () => resolve(null);
      d.showModal();
    });
  }
  async function askText(title, value) {
    const inp = el('input'); inp.type = 'text'; inp.value = value || '';
    setTimeout(() => inp.focus(), 50);
    const r = await dialog(title, inp, [['Abbrechen', null], ['OK', 'ok', 'primary']]);
    return r === 'ok' ? inp.value.trim() : null;
  }
  async function confirmBox(title, text, okLabel) {
    const r = await dialog(title, el('p', '', text), [['Abbrechen', null], [okLabel || 'OK', 'ok', 'danger']]);
    return r === 'ok';
  }

  // ---------- Navigation ----------
  let state = { tab: 'songs', search: '' };
  const history = [];
  function go(view, params, push = true) {
    if (push && state.view) history.push({ view: state.view, params: state.params });
    state.view = view; state.params = params || {};
    window.scrollTo(0, 0);
    render();
  }
  function back() {
    const h = history.pop();
    if (h) { state.view = h.view; state.params = h.params; render(); }
    else go('library', {}, false);
  }
  function render() {
    applySettings();
    app.innerHTML = '';
    if (state.view !== 'song') { stopScroll(); releaseWake(); }
    ({ library: renderLibrary, song: renderSong, editor: renderEditor, songbook: renderSongbook, paste: renderPaste })[state.view]();
  }

  // ---------- Bibliothek ----------
  function renderLibrary() {
    history.length = 0;
    setHeader('Songbook', [
      btn('Importieren', () => $('#fileInput').click()),
      btn('Text einfügen', () => go('paste')),
      btn('+ Song', () => go('editor', { id: null })),
      btn('⚙︎', openSettings)
    ]);

    const tabs = el('div', 'tabs');
    [['songs', 'Songs'], ['books', 'Songbooks']].forEach(([k, l]) => {
      tabs.appendChild(btn(l, () => { state.tab = k; render(); }, state.tab === k ? 'on' : ''));
    });
    app.appendChild(tabs);

    if (state.tab === 'songs') renderSongList(); else renderBookList();
  }

  function renderSongList() {
    const search = el('input', 'search');
    search.type = 'search';
    search.placeholder = 'Suchen nach Titel, Künstler, Album …';
    search.value = state.search;
    app.appendChild(search);
    const box = el('div');
    app.appendChild(box);

    const draw = () => {
      box.innerHTML = '';
      const q = state.search.toLowerCase();
      const songs = db.songs.filter(s => !q ||
        [s.title, s.artist, s.album].some(v => (v || '').toLowerCase().includes(q)));

      if (!db.songs.length) {
        box.appendChild(el('div', 'empty',
          'Noch keine Songs.\nTippe auf „Importieren“, um .cho- oder .txt-Dateien zu laden,\noder auf „+ Song“, um einen Song einzugeben.'));
        box.firstChild.style.whiteSpace = 'pre-line';
        return;
      }
      if (!songs.length) { box.appendChild(el('div', 'empty', 'Nichts gefunden.')); return; }

      // Künstler → Album → Titel
      songs.sort((a, b) => cmp(a.artist, b.artist) || cmp(a.album, b.album) || cmp(a.title, b.title));
      let artist = null, album = null, list = null;
      for (const s of songs) {
        if (s.artist !== artist) {
          artist = s.artist; album = undefined;
          box.appendChild(el('h3', 'artist', artist || 'Unbekannter Künstler'));
        }
        if (s.album !== album) {
          album = s.album;
          if (album) box.appendChild(el('div', 'album', album));
          list = el('div', 'list');
          box.appendChild(list);
        }
        list.appendChild(songRow(s, () => go('song', { id: s.id })));
      }
    };
    search.addEventListener('input', () => { state.search = search.value; draw(); });
    draw();
  }

  function songRow(s, onClick, extra) {
    const r = el('div', 'row');
    const m = el('div', 'main');
    m.appendChild(el('div', 'title', s.title));
    if (extra) m.appendChild(el('div', 'sub', [s.artist, s.album].filter(Boolean).join(' · ')));
    r.appendChild(m);
    const tags = [s.key && 'Tonart ' + s.key, s.capo && 'Kapo ' + s.capo].filter(Boolean).join(' · ');
    if (tags) r.appendChild(el('span', 'tag', tags));
    if (extra) extra.forEach(b => r.appendChild(b));
    r.addEventListener('click', e => { if (e.target.tagName !== 'BUTTON') onClick(); });
    return r;
  }

  function renderBookList() {
    app.appendChild(btn('+ Neues Songbook', async () => {
      const name = await askText('Neues Songbook');
      if (!name) return;
      db.songbooks.push({ id: uid(), name, songIds: [] });
      save(); render();
    }, 'primary'));
    app.appendChild(el('div', 'spacer'));

    if (!db.songbooks.length) {
      app.appendChild(el('div', 'empty', 'Noch keine Songbooks. Lege eins an und füge dann Songs über die Song-Ansicht hinzu.'));
      return;
    }
    const list = el('div', 'list');
    [...db.songbooks].sort((a, b) => cmp(a.name, b.name)).forEach(b => {
      const r = el('div', 'row');
      const m = el('div', 'main');
      m.appendChild(el('div', 'title', b.name));
      r.appendChild(m);
      r.appendChild(el('span', 'tag', b.songIds.length + ' Songs'));
      r.addEventListener('click', () => go('songbook', { id: b.id }));
      list.appendChild(r);
    });
    app.appendChild(list);
  }

  // ---------- Songbook ----------
  function renderSongbook() {
    const book = db.songbooks.find(b => b.id === state.params.id);
    if (!book) return go('library', {}, false);
    book.songIds = book.songIds.filter(id => songById(id));

    setHeader(book.name, [
      btn('Umbenennen', async () => {
        const n = await askText('Songbook umbenennen', book.name);
        if (n) { book.name = n; save(); render(); }
      }),
      btn('Löschen', async () => {
        if (await confirmBox('Songbook löschen?', `„${book.name}“ wird gelöscht. Die Songs selbst bleiben erhalten.`, 'Löschen')) {
          db.songbooks = db.songbooks.filter(b => b !== book); save(); back();
        }
      })
    ], back);

    if (!book.songIds.length) {
      app.appendChild(el('div', 'empty', 'Dieses Songbook ist leer. Öffne einen Song und tippe auf „+ Songbook“.'));
      return;
    }
    const list = el('div', 'list');
    book.songIds.forEach((id, i) => {
      const s = songById(id);
      const move = d => () => {
        const j = i + d;
        if (j < 0 || j >= book.songIds.length) return;
        [book.songIds[i], book.songIds[j]] = [book.songIds[j], book.songIds[i]];
        save(); render();
      };
      const nr = el('span', 'tag', (i + 1) + '.');
      const row = songRow(s, () => go('song', { id, book: book.id }), [
        btn('↑', move(-1)), btn('↓', move(1)),
        btn('✕', () => { book.songIds.splice(i, 1); save(); render(); })
      ]);
      row.insertBefore(nr, row.firstChild);
      list.appendChild(row);
    });
    app.appendChild(list);
  }

  // ---------- Song-Ansicht ----------
  function renderSong() {
    const s = songById(state.params.id);
    if (!s) return back();
    const parsed = ChordPro.parse(s.content);
    const hasTranslation = parsed.items.some(i => i.translation || i.kind === 'translation');

    const actions = [];
    if (hasTranslation) {
      actions.push(btn('Übersetzung', () => {
        db.settings.showTranslation = !db.settings.showTranslation; save(); render();
      }, db.settings.showTranslation ? 'on' : ''));
    }
    actions.push(
      btn('A−', () => { db.settings.fontSize = Math.max(12, db.settings.fontSize - 2); save(); applySettings(); }),
      btn('A+', () => { db.settings.fontSize = Math.min(44, db.settings.fontSize + 2); save(); applySettings(); }),
      btn('+ Songbook', () => addToSongbook(s)),
      btn('Bearbeiten', () => go('editor', { id: s.id }))
    );
    setHeader(s.title, actions, back);

    const head = el('div', 'songHead');
    head.appendChild(el('h2', '', s.title));
    const by = [s.artist, s.album].filter(Boolean).join(' · ');
    if (by) head.appendChild(el('div', 'by', by));
    if (parsed.meta.subtitle) head.appendChild(el('div', 'by', parsed.meta.subtitle));
    app.appendChild(head);

    keepAwake();
    if (scroll.on && scroll.song !== s) stopScroll();
    const ctx = chordContext(s, parsed);
    app.appendChild(renderControls(s, ctx));
    app.appendChild(renderSongBody(parsed, ctx));

    // Blättern innerhalb eines Songbooks
    const book = state.params.book && db.songbooks.find(b => b.id === state.params.book);
    if (book) {
      const idx = book.songIds.indexOf(s.id);
      const nav = el('div', 'songNav');
      const prev = book.songIds[idx - 1], next = book.songIds[idx + 1];
      const b1 = btn(prev ? '‹ ' + songById(prev).title : '', () => go('song', { id: prev, book: book.id }, false));
      const b2 = btn(next ? songById(next).title + ' ›' : '', () => go('song', { id: next, book: book.id }, false));
      b1.style.visibility = prev ? 'visible' : 'hidden';
      b2.style.visibility = next ? 'visible' : 'hidden';
      nav.append(b1, b2);
      app.appendChild(nav);
    }
  }

  // ---------- Transponieren / Kapo ----------
  // In der Datei stehen Griffe für {capo}. Klang = Griff + Kapo.
  // Angezeigte Griffe = Datei-Griffe + Kapo(Datei) + Transponierung − Kapo(aktuell)
  function chordContext(s, parsed) {
    const names = [];
    parsed.items.forEach(it => it.segments && it.segments.forEach(g => g.chord && names.push(g.chord)));
    const germanB = Chords.isGermanFile(names);
    const c0 = parsed.meta.capo || 0;
    const t = s.transpose || 0;
    const c = (s.capoNow === undefined || s.capoNow === null) ? c0 : s.capoNow;
    const shift = c0 + t - c;
    const key = parsed.meta.key;
    const shapeKey = key ? Chords.shiftKey(key, shift, germanB) : '';
    const soundKey = key ? Chords.shiftKey(key, c0 + t, germanB) : '';
    return {
      germanB, c0, t, c, shift, shapeKey, soundKey,
      table: Chords.spellingFor(shapeKey || null),
      notation: db.settings.notation,
      defines: parsed.meta.defines || {}
    };
  }

  function keyLabel(k) {
    if (!k || db.settings.notation !== 'de') return k;
    return k.replace(/^Bb/, '\u0000').replace(/^B/, 'H').replace('\u0000', 'B');
  }

  function displayChord(raw, ctx) {
    const ch = Chords.parse(raw, ctx.germanB);
    if (!ch) return { text: raw, ch: null };
    let table = ctx.table;
    if (ctx.shift === 0) {
      // unverändert: Schreibweise der Datei beibehalten
      table = /^[A-H]b/.test(raw) ? Chords.FLAT : /^[A-H]#/.test(raw) ? Chords.SHARP : Chords.COMMON;
    }
    const sh = Chords.shiftChord(ch, ctx.shift);
    return { text: Chords.format(sh, table, ctx.notation), ch: sh, table };
  }

  function renderControls(s, ctx) {
    const bar = el('div', 'controls');
    const change = fn => () => {
      const y = window.scrollY;
      fn(); save(); render(); window.scrollTo(0, y);
    };
    const group = (label, value, minus, plus) => {
      const g = el('div', 'ctrl');
      g.appendChild(el('span', 'ctrlLabel', label));
      g.appendChild(btn('−', minus));
      g.appendChild(el('span', 'ctrlValue', value));
      g.appendChild(btn('+', plus));
      return g;
    };
    const tLabel = ctx.t > 0 ? '+' + ctx.t : String(ctx.t);
    bar.appendChild(group('Transponieren', tLabel,
      change(() => { s.transpose = Math.max(-11, ctx.t - 1); }),
      change(() => { s.transpose = Math.min(11, ctx.t + 1); })));
    bar.appendChild(group('Kapo', ctx.c ? ctx.c + '. Bund' : 'ohne',
      change(() => { s.capoNow = Math.max(0, ctx.c - 1); }),
      change(() => { s.capoNow = Math.min(11, ctx.c + 1); })));
    if (ctx.t !== 0 || ctx.c !== ctx.c0) {
      bar.appendChild(btn('Zurücksetzen', change(() => { s.transpose = 0; s.capoNow = null; })));
    }
    const info = [];
    if (ctx.shapeKey) info.push('Griffe in ' + keyLabel(ctx.shapeKey));
    if (ctx.soundKey) info.push('klingt in ' + keyLabel(ctx.soundKey));
    if (ctx.c0) info.push('Original: Kapo ' + ctx.c0);

    // Autoscroll
    const sp = el('div', 'ctrl');
    sp.appendChild(el('span', 'ctrlLabel', 'Autoscroll'));
    const play = btn(scroll.on ? '⏸' : '▶', () => {
      if (scroll.on) stopScroll(); else startScroll(s);
      play.textContent = scroll.on ? '⏸' : '▶';
      play.classList.toggle('on', scroll.on);
    }, scroll.on ? 'on' : '');
    sp.appendChild(play);
    const spVal = el('span', 'ctrlValue', 'Tempo ' + (s.scrollSpeed || 3));
    const setSpeed = d => () => {
      s.scrollSpeed = Math.min(10, Math.max(1, (s.scrollSpeed || 3) + d));
      spVal.textContent = 'Tempo ' + s.scrollSpeed; save();
    };
    sp.appendChild(btn('−', setSpeed(-1)));
    sp.appendChild(spVal);
    sp.appendChild(btn('+', setSpeed(1)));
    bar.appendChild(sp);

    if (info.length) bar.appendChild(el('div', 'ctrlInfo', info.join('  ·  ')));
    return bar;
  }

  // ---------- Autoscroll ----------
  const scroll = { on: false, song: null, last: 0, acc: 0, raf: 0 };
  function startScroll(song) {
    scroll.on = true; scroll.song = song; scroll.last = 0; scroll.acc = 0;
    const step = ts => {
      if (!scroll.on) return;
      if (scroll.last) {
        const pxPerSec = 6 + (scroll.song.scrollSpeed || 3) * 7; // Tempo 1 ≈ 13 px/s, 10 ≈ 76 px/s
        scroll.acc += pxPerSec * (ts - scroll.last) / 1000;
        const whole = Math.floor(scroll.acc);
        if (whole >= 1) { window.scrollBy(0, whole); scroll.acc -= whole; }
        if (atBottom()) { stopScroll(); updatePlayButton(); return; }
      }
      scroll.last = ts;
      scroll.raf = requestAnimationFrame(step);
    };
    scroll.raf = requestAnimationFrame(step);
  }
  function stopScroll() { scroll.on = false; cancelAnimationFrame(scroll.raf); }
  function updatePlayButton() {
    document.querySelectorAll('.controls .ctrl button').forEach(b => {
      if (b.textContent === '⏸') { b.textContent = '▶'; b.classList.remove('on'); }
    });
  }
  const atBottom = () => window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
  const atTop = () => window.scrollY <= 2;

  // Bildschirm während der Songansicht wach halten
  let wake = null;
  async function keepAwake() {
    try { if ('wakeLock' in navigator && !wake) wake = await navigator.wakeLock.request('screen'); }
    catch (e) { wake = null; }
  }
  function releaseWake() { if (wake) { wake.release().catch(() => {}); wake = null; } }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.view === 'song') { wake = null; keepAwake(); }
  });

  // ---------- Blätterpedal / Tastatur ----------
  const NEXT_KEYS = ['ArrowDown', 'ArrowRight', 'PageDown', ' ', 'Spacebar', 'Enter'];
  const PREV_KEYS = ['ArrowUp', 'ArrowLeft', 'PageUp'];
  document.addEventListener('keydown', e => {
    if (state.view !== 'song') return;
    if ($('#dlg').open) return;
    const tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    const next = NEXT_KEYS.includes(e.key), prev = PREV_KEYS.includes(e.key);
    if (!next && !prev) return;
    e.preventDefault();
    stopScroll(); updatePlayButton();
    pageTurn(next ? 1 : -1);
  });

  function pageTurn(dir) {
    const book = state.params.book && db.songbooks.find(b => b.id === state.params.book);
    if (book) {
      const idx = book.songIds.indexOf(state.params.id);
      if (dir > 0 && atBottom() && book.songIds[idx + 1]) {
        return go('song', { id: book.songIds[idx + 1], book: book.id }, false);
      }
      if (dir < 0 && atTop() && book.songIds[idx - 1]) {
        go('song', { id: book.songIds[idx - 1], book: book.id }, false);
        // beim Zurückblättern ans Ende des vorigen Songs springen
        requestAnimationFrame(() => window.scrollTo(0, document.documentElement.scrollHeight));
        return;
      }
    }
    const factor = db.settings.pageStep === 'half' ? 0.45 : 0.85;
    window.scrollBy({ top: dir * window.innerHeight * factor, behavior: 'smooth' });
  }

  // ---------- Griffbild ----------
  function showDiagram(raw, ctx) {
    const d = displayChord(raw, ctx);
    if (!d.ch) { toast('Akkord „' + raw + '“ nicht erkannt'); return; }
    const def = ctx.shift === 0 ? ctx.defines[raw] : null;
    const list = Chords.voicings(d.ch, def);
    let i = 0;
    const box = el('div', 'diagramBox');
    const pic = el('div', 'diagram');
    const nav = el('div', 'diagramNav');
    const prev = btn('‹', () => { i = (i - 1 + list.length) % list.length; draw(); });
    const next = btn('›', () => { i = (i + 1) % list.length; draw(); });
    const label = el('span', 'ctrlValue');
    nav.append(prev, label, next);
    box.appendChild(pic);
    if (list.length > 1) box.appendChild(nav);
    if (d.ch.bass !== null) {
      box.appendChild(el('div', 'ctrlInfo',
        'Basston: ' + Chords.noteName(d.ch.bass, d.table, ctx.notation) + ' (tiefste Saite)'));
    }
    function draw() {
      pic.innerHTML = Chords.diagramSVG(list[i]);
      label.textContent = 'Griff ' + (i + 1) + ' von ' + list.length;
    }
    draw();
    dialog(d.text, box, [['Schließen', null, 'primary']]);
  }

  function renderSongBody(parsed, ctx) {
    const root = el('div', 'song');
    let target = root;
    for (const it of parsed.items) {
      switch (it.kind) {
        case 'sectionStart': {
          const sec = el('div', 'section ' + it.type);
          if (it.label) sec.appendChild(el('div', 'label', it.label));
          root.appendChild(sec);
          target = sec;
          break;
        }
        case 'sectionEnd': target = root; break;
        case 'empty': target.appendChild(el('div', 'spacer')); break;
        case 'comment': target.appendChild(el('div', 'comment', it.text)); break;
        case 'tab': target.appendChild(el('pre', 'tab', it.text)); break;
        case 'translation': target.appendChild(el('div', 'translation', it.text)); break;
        case 'line':
          target.appendChild(renderLine(it.segments, ctx));
          if (it.translation) target.appendChild(el('div', 'translation', it.translation));
          break;
      }
    }
    return root;
  }

  // Jeder Akkord bleibt mit dem ersten Wort danach verbunden,
  // die übrigen Wörter dürfen frei umbrechen.
  function renderLine(segments, ctx) {
    const line = el('div', 'line');
    if (!segments.some(s => s.chord)) line.classList.add('nochords');
    for (const seg of segments) {
      const words = seg.text.match(/\S*\s*/g).filter(w => w !== '');
      const first = words.shift() || '';
      line.appendChild(segment(seg.chord, first, ctx));
      words.forEach(w => line.appendChild(segment('', w, ctx)));
    }
    return line;
  }
  function segment(chord, text, ctx) {
    const s = el('span', 'seg');
    const c = el('span', chord ? 'chord' : 'chord none', chord ? displayChord(chord, ctx).text : '\u200b');
    if (chord) c.addEventListener('click', () => showDiagram(chord, ctx));
    s.appendChild(c);
    s.appendChild(el('span', 'lyric', text || '\u00a0'));
    return s;
  }

  async function addToSongbook(song) {
    const box = el('div', 'pick');
    if (!db.songbooks.length) box.appendChild(el('p', '', 'Noch kein Songbook vorhanden.'));
    const checks = [];
    [...db.songbooks].sort((a, b) => cmp(a.name, b.name)).forEach(b => {
      const lab = el('label');
      lab.appendChild(el('span', '', b.name));
      const cb = el('input'); cb.type = 'checkbox'; cb.checked = b.songIds.includes(song.id);
      lab.appendChild(cb);
      box.appendChild(lab);
      checks.push([b, cb]);
    });
    const r = await dialog('Zu Songbook hinzufügen', box,
      [['Neues Songbook …', 'new'], ['Abbrechen', null], ['Übernehmen', 'ok', 'primary']]);
    if (r === 'new') {
      const name = await askText('Neues Songbook');
      if (name) {
        db.songbooks.push({ id: uid(), name, songIds: [song.id] });
        save(); toast('Zu „' + name + '“ hinzugefügt');
      }
      return;
    }
    if (r !== 'ok') return;
    checks.forEach(([b, cb]) => {
      const has = b.songIds.includes(song.id);
      if (cb.checked && !has) b.songIds.push(song.id);
      if (!cb.checked && has) b.songIds = b.songIds.filter(id => id !== song.id);
    });
    save(); toast('Songbooks aktualisiert');
  }

  // ---------- Editor ----------
  const TEMPLATE = `{title: }
{artist: }
{album: }
{key: }
{capo: 0}

{start_of_verse: Strophe 1}
[G]Erste Zeile mit [D]Akkorden
~Übersetzung (optional)
{end_of_verse}

{start_of_chorus}
[C]Refrain [G]hier
{end_of_chorus}
`;

  function renderEditor() {
    const s = state.params.id ? songById(state.params.id) : null;
    setHeader(s ? 'Bearbeiten' : 'Neuer Song', [], back);

    const wrap = el('div', 'editor');
    const ta = el('textarea');
    ta.value = s ? s.content : TEMPLATE;
    ta.spellcheck = false;
    ta.setAttribute('autocapitalize', 'off');
    ta.setAttribute('autocorrect', 'off');
    wrap.appendChild(ta);

    const help = el('div', 'help');
    help.innerHTML =
      'Akkorde in eckigen Klammern direkt vor die Silbe: <code>[Am]Text</code> · ' +
      'Übersetzung als eigene Zeile mit <code>~</code> am Anfang · ' +
      'Angaben in geschweiften Klammern: <code>{title: }</code> <code>{artist: }</code> <code>{album: }</code> ' +
      '<code>{key: }</code> <code>{capo: }</code> · Abschnitte: <code>{start_of_chorus}</code> … <code>{end_of_chorus}</code>, ' +
      'ebenso <code>verse</code>, <code>bridge</code>, <code>tab</code> · Hinweis: <code>{comment: }</code>';
    wrap.appendChild(help);

    const row = el('div', 'btnRow');
    row.appendChild(btn('Speichern', () => {
      const data = makeSong(ta.value);
      if (s) { Object.assign(s, data); save(); toast('Gespeichert'); back(); }
      else {
        const ns = Object.assign({ id: uid() }, data);
        db.songs.push(ns); save(); toast('Song angelegt');
        go('song', { id: ns.id }, false);
      }
    }, 'primary'));
    row.appendChild(btn('Abbrechen', back));
    if (s) {
      row.appendChild(btn('Als .cho exportieren', () => exportSong(s)));
      row.appendChild(btn('Song löschen', async () => {
        if (!await confirmBox('Song löschen?', `„${s.title}“ wird endgültig gelöscht.`, 'Löschen')) return;
        db.songs = db.songs.filter(x => x !== s);
        db.songbooks.forEach(b => b.songIds = b.songIds.filter(id => id !== s.id));
        save(); toast('Gelöscht'); go('library', {}, false);
      }, 'danger'));
    }
    wrap.appendChild(row);
    app.appendChild(wrap);
  }

  // ---------- Text einfügen („Akkorde über dem Text“) ----------
  function renderPaste() {
    setHeader('Text einfügen', [], back);
    const wrap = el('div', 'editor');

    const fields = el('div', 'metaFields');
    const field = (label, ph, type) => {
      const l = el('label', 'metaField');
      l.appendChild(el('span', '', label));
      const i = el('input'); i.type = type || 'text'; i.placeholder = ph || '';
      l.appendChild(i); fields.appendChild(l);
      return i;
    };
    const fTitle = field('Titel'), fArtist = field('Künstler'), fAlbum = field('Album');
    const fKey = field('Tonart', 'z. B. G'), fCapo = field('Kapo', '0', 'number');
    fCapo.min = 0; fCapo.max = 11;
    wrap.appendChild(fields);

    const ta = el('textarea');
    ta.placeholder = 'Hier den Song einfügen – Akkordzeilen über den Textzeilen.\nÜbersetzungen als Zeile mit ~ am Anfang.\n\nG              D        Em\nAbends sitz ich unten am See,';
    ta.spellcheck = false;
    ta.setAttribute('autocapitalize', 'off');
    ta.setAttribute('autocorrect', 'off');
    ta.style.minHeight = '35vh';
    wrap.appendChild(ta);
    wrap.appendChild(el('div', 'help',
      'Tipp: Akkord- und Textzeilen müssen spaltengenau übereinander stehen (so wie auf den meisten Songseiten). ' +
      'Abschnitte wie [Chorus], Refrain:, Strophe 1 werden erkannt, ebenso eine Zeile „Capo 2“. ' +
      'Text, der schon im ChordPro-Format ist, wird unverändert übernommen.'));

    const prevHead = el('h3', 'album', 'Vorschau');
    const preview = el('div', 'previewBox');
    wrap.appendChild(prevHead);
    wrap.appendChild(preview);

    let result = '';
    const build = () => {
      const raw = ta.value;
      let body, found = {};
      if (ChordPro.looksLikeChordPro(raw)) body = raw.trim();
      else { const r = ChordPro.fromChordsOverText(raw); body = r.chordpro; found = r.meta; }
      // gefundene Angaben vorschlagen, ohne Eingaben zu überschreiben
      if (found.capo !== undefined && fCapo.value === '') fCapo.value = found.capo;
      if (found.key && fKey.value === '') fKey.value = found.key;
      const m = ChordPro.parse(body).meta;
      const head = [];
      const put = (k, v) => { if (v !== '' && v !== undefined && !new RegExp('\\{\\s*' + k + '\\s*:', 'i').test(body)) head.push('{' + k + ': ' + v + '}'); };
      put('title', fTitle.value.trim() || m.title);
      put('artist', fArtist.value.trim());
      put('album', fAlbum.value.trim());
      put('key', fKey.value.trim());
      if (+fCapo.value > 0) put('capo', +fCapo.value);
      result = (head.length ? head.join('\n') + '\n\n' : '') + body;
      const parsed = ChordPro.parse(result);
      preview.innerHTML = '';
      if (!body) { preview.appendChild(el('div', 'empty', 'Noch kein Text eingefügt.')); return; }
      const fake = { transpose: 0, capoNow: null };
      preview.appendChild(renderSongBody(parsed, chordContext(fake, parsed)));
    };
    [ta, fTitle, fArtist, fAlbum, fKey, fCapo].forEach(i => i.addEventListener('input', build));
    build();

    const row = el('div', 'btnRow');
    row.appendChild(btn('Als Song speichern', () => {
      if (!ta.value.trim()) { toast('Bitte zuerst Text einfügen'); return; }
      build();
      const data = makeSong(result, fTitle.value.trim() || 'Ohne Titel');
      const ns = Object.assign({ id: uid() }, data);
      db.songs.push(ns); save(); toast('Song angelegt');
      go('song', { id: ns.id }, false);
    }, 'primary'));
    row.appendChild(btn('Im Editor nachbearbeiten', () => {
      if (!ta.value.trim()) { toast('Bitte zuerst Text einfügen'); return; }
      build();
      const ns = Object.assign({ id: uid() }, makeSong(result, fTitle.value.trim() || 'Ohne Titel'));
      db.songs.push(ns); save();
      go('editor', { id: ns.id }, false);
    }));
    row.appendChild(btn('Abbrechen', back));
    wrap.appendChild(row);
    app.appendChild(wrap);
    setTimeout(() => fTitle.focus(), 50);
  }

  // ---------- Export / Backup ----------
  const safeName = s => (s || 'Song').replace(/[\\/:*?"<>|#&']/g, '').replace(/\s+/g, ' ').trim();
  async function shareOrDownload(filename, text, mime) {
    const blob = new Blob([text], { type: mime });
    try {
      const file = new File([blob], filename, { type: mime });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: filename });
        return;
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  function exportSong(s) {
    const name = safeName([s.artist, s.title].filter(Boolean).join(' - ')) + '.cho';
    shareOrDownload(name, s.content, 'text/plain');
  }

  function exportBackup() {
    const d = new Date();
    const stamp = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const data = { app: 'Songbook', version: 1, exported: d.toISOString(), songs: db.songs, songbooks: db.songbooks, settings: db.settings };
    shareOrDownload('Songbook-Backup-' + stamp + '.json', JSON.stringify(data, null, 1), 'application/json');
  }

  const backupInput = document.createElement('input');
  backupInput.type = 'file';
  backupInput.accept = '.json,application/json';
  backupInput.hidden = true;
  document.body.appendChild(backupInput);
  backupInput.addEventListener('change', async e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    let data;
    try { data = JSON.parse(await f.text()); } catch (err) { alert('Die Datei ist kein gültiges Backup.'); return; }
    if (!data || data.app !== 'Songbook' || !Array.isArray(data.songs)) { alert('Die Datei ist kein Songbook-Backup.'); return; }
    const r = await dialog('Backup laden',
      el('p', '', `Im Backup: ${data.songs.length} Songs, ${(data.songbooks || []).length} Songbooks.\n\n` +
        '„Ergänzen“ fügt fehlende Songs hinzu und behält deine aktuellen. „Ersetzen“ löscht alles Aktuelle und lädt nur das Backup.'),
      [['Abbrechen', null], ['Ersetzen', 'replace', 'danger'], ['Ergänzen', 'merge', 'primary']]);
    if (!r) return;
    if (r === 'replace') {
      db.songs = data.songs;
      db.songbooks = data.songbooks || [];
      if (data.settings) db.settings = Object.assign(defaultSettings(), data.settings);
    } else {
      const ids = new Set(db.songs.map(s => s.id));
      let n = 0;
      data.songs.forEach(s => { if (!ids.has(s.id)) { db.songs.push(s); n++; } });
      const bids = new Set(db.songbooks.map(b => b.id));
      (data.songbooks || []).forEach(b => { if (!bids.has(b.id)) db.songbooks.push(b); });
      toast(n + ' Songs ergänzt');
    }
    save(); go('library', {}, false);
  });

  // ---------- Import ----------
  $('#fileInput').addEventListener('change', async e => {
    const files = [...e.target.files];
    e.target.value = '';
    let added = 0, replaced = 0, skipped = 0;
    for (const f of files) {
      let text;
      try { text = await f.text(); } catch (err) { skipped++; continue; }
      const data = makeSong(text, f.name.replace(/\.[^.]+$/, ''));
      const existing = db.songs.find(x => cmp(x.title, data.title) === 0 && cmp(x.artist, data.artist) === 0);
      if (existing) {
        const ok = await confirmBox('Song schon vorhanden',
          `„${data.title}“${data.artist ? ' von ' + data.artist : ''} gibt es bereits. Ersetzen?`, 'Ersetzen');
        if (ok) { Object.assign(existing, data); replaced++; } else skipped++;
      } else {
        db.songs.push(Object.assign({ id: uid() }, data)); added++;
      }
    }
    save();
    toast([added && added + ' neu', replaced && replaced + ' ersetzt', skipped && skipped + ' übersprungen']
      .filter(Boolean).join(', ') || 'Nichts importiert');
    state.tab = 'songs';
    render();
  });

  // ---------- Einstellungen ----------
  async function openSettings() {
    const s = db.settings;
    const box = el('div');
    const color = (label, keyName) => {
      const lab = el('label'); lab.appendChild(el('span', '', label));
      const inp = el('input'); inp.type = 'color'; inp.value = s[keyName];
      lab.appendChild(inp); box.appendChild(lab);
      return () => { s[keyName] = inp.value; };
    };
    const apply = [color('Farbe Akkorde', 'chordColor'), color('Farbe Übersetzung', 'translationColor')];
    const lab = el('label'); lab.appendChild(el('span', '', 'Übersetzung anzeigen'));
    const cb = el('input'); cb.type = 'checkbox'; cb.checked = s.showTranslation;
    lab.appendChild(cb); box.appendChild(lab);
    const nl = el('label'); nl.appendChild(el('span', '', 'Schreibweise'));
    const sel = el('select');
    [['de', 'Deutsch (H, B)'], ['en', 'Englisch (B, Bb)']].forEach(([v, t]) => {
      const o = el('option', '', t); o.value = v; o.selected = s.notation === v; sel.appendChild(o);
    });
    nl.appendChild(sel); box.appendChild(nl);
    const pl = el('label'); pl.appendChild(el('span', '', 'Blätterpedal'));
    const psel = el('select');
    [['full', 'ganze Seite'], ['half', 'halbe Seite']].forEach(([v, t]) => {
      const o = el('option', '', t); o.value = v; o.selected = (s.pageStep || 'full') === v; psel.appendChild(o);
    });
    pl.appendChild(psel); box.appendChild(pl);

    box.appendChild(el('h3', 'album', 'Datensicherung'));
    box.appendChild(el('p', 'sub', db.songs.length + ' Songs · ' + db.songbooks.length + ' Songbooks gespeichert'));
    const brow = el('div', 'btnRow');
    brow.appendChild(btn('Backup sichern', () => { $('#dlg').close(); exportBackup(); }));
    brow.appendChild(btn('Backup laden', () => { $('#dlg').close(); backupInput.click(); }));
    box.appendChild(brow);

    const r = await dialog('Einstellungen', box,
      [['Standardfarben', 'reset'], ['Abbrechen', null], ['Übernehmen', 'ok', 'primary']]);
    if (r === 'reset') {
      const d = defaultSettings();
      s.chordColor = d.chordColor; s.translationColor = d.translationColor;
    } else if (r === 'ok') {
      apply.forEach(f => f()); s.showTranslation = cb.checked; s.notation = sel.value; s.pageStep = psel.value;
    } else return;
    save(); render();
  }

  // ---------- Start ----------
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
  go('library', {}, false);
})();
