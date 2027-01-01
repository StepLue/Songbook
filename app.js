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
        d.notes = d.notes || {};
        d.settings = Object.assign(defaultSettings(), d.settings || {});
        return d;
      }
    } catch (e) { /* leer */ }
    return { songs: [], songbooks: [], notes: {}, settings: defaultSettings() };
  }
  function defaultSettings() {
    return { showTranslation: true, fontSize: 20, chordColor: '#1565c0', translationColor: '#2e7d32', notation: 'de', pageStep: 'full', a4: 440 };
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
    if (state.view !== 'song') { stopScroll(); releaseWake(); state.notesMode = false; }
    if (state.view !== 'tools') stopAudio();
    if (notesCtl) { notesCtl.destroy(); notesCtl = null; }
    $('#notesPalette').classList.add('hidden');
    ({ library: renderLibrary, song: renderSong, editor: renderEditor, songbook: renderSongbook, paste: renderPaste, tools: renderTools })[state.view]();
  }

  // ---------- Bibliothek ----------
  function renderLibrary() {
    history.length = 0;
    setHeader('Songbook', [
      btn('Importieren', () => $('#fileInput').click()),
      btn('Text einfügen', () => go('paste')),
      btn('+ Song', () => go('editor', { id: null })),
      btn('Werkzeuge', () => go('tools', { tab: state.lastTool || 'tuner' })),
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
      btn('✏︎ Notizen', () => setNotesMode(!state.notesMode), state.notesMode ? 'on' : ''),
      btn('Werkzeuge', () => go('tools', { tab: state.lastTool || 'tuner' })),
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
    const body = renderSongBody(parsed, ctx);
    app.appendChild(body);
    attachNotes(body, s);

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
    if (document.visibilityState === 'visible' && state.view === 'tools') AudioTools.resume();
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

    const ta = el('textarea');
    ta.value = s ? s.content : TEMPLATE;
    ta.spellcheck = false;
    ta.setAttribute('autocapitalize', 'off');
    ta.setAttribute('autocorrect', 'off');

    const doSave = () => {
      const data = makeSong(ta.value);
      if (s) { Object.assign(s, data); save(); toast('Gespeichert'); back(); }
      else {
        const ns = Object.assign({ id: uid() }, data);
        db.songs.push(ns); save(); toast('Song angelegt');
        go('song', { id: ns.id }, false);
      }
    };
    const doCancel = async () => {
      const orig = s ? s.content : TEMPLATE;
      if (ta.value !== orig && !await confirmBox('Änderungen verwerfen?', 'Deine Änderungen an diesem Song gehen verloren.', 'Verwerfen')) return;
      back();
    };
    setHeader(s ? 'Bearbeiten' : 'Neuer Song', [btn('Abbrechen', doCancel), btn('Speichern', doSave, 'on')], null);

    const wrap = el('div', 'editor');
    wrap.appendChild(chordBar(ta));
    wrap.appendChild(ta);

    const help = el('div', 'help');
    help.innerHTML =
      'Cursor an die Stelle setzen, dann Akkord antippen: erst Grundton, dann Art (Dur, m, 7 …). ' +
      'Die Zeile „Im Song“ fügt bereits benutzte Akkorde mit einem Tipp ein. · ' +
      'Übersetzung als eigene Zeile mit <code>~</code> am Anfang · ' +
      'Angaben: <code>{title: }</code> <code>{artist: }</code> <code>{album: }</code> <code>{key: }</code> <code>{capo: }</code> · ' +
      'Markierten Text kannst du mit „Strophe“, „Refrain“ oder „Bridge“ als Abschnitt einrahmen.';
    wrap.appendChild(help);

    if (s) {
      const row = el('div', 'btnRow');
      row.appendChild(btn('Als .cho exportieren', () => exportSong(s)));
      row.appendChild(btn('Song löschen', async () => {
        if (!await confirmBox('Song löschen?', `„${s.title}“ wird endgültig gelöscht.`, 'Löschen')) return;
        db.songs = db.songs.filter(x => x !== s);
        db.songbooks.forEach(b => b.songIds = b.songIds.filter(id => id !== s.id));
        Object.keys(db.notes).forEach(k => { if (k.endsWith(':' + s.id)) delete db.notes[k]; });
        save(); toast('Gelöscht'); go('library', {}, false);
      }, 'danger'));
      wrap.appendChild(row);
    }
    app.appendChild(wrap);
  }

  // ---------- Akkordleiste im Editor ----------
  const ROOTS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  const SUFFIXES = [['', 'Dur'], ['m', 'm'], ['7', '7'], ['m7', 'm7'], ['maj7', 'maj7'],
    ['sus2', 'sus2'], ['sus4', 'sus4'], ['add9', 'add9'], ['6', '6'], ['dim', 'dim'], ['aug', 'aug']];

  function chordBar(ta) {
    const de = db.settings.notation === 'de';
    // Was in die Datei geschrieben wird (H bei deutscher Schreibweise, Bb immer eindeutig)
    const fileRoot = r => (de && r === 'B') ? 'H' : r;
    const label = r => de ? (r === 'B' ? 'H' : r === 'Bb' ? 'B' : r) : r;

    const bar = el('div', 'chordBar');
    let root = null;

    const insert = (text, caretOffset) => {
      const a = ta.selectionStart, b = ta.selectionEnd;
      ta.setRangeText(text, a, b, 'end');
      if (caretOffset !== undefined) ta.selectionStart = ta.selectionEnd = a + caretOffset;
      ta.dispatchEvent(new Event('input'));
    };
    const wrapSel = (type) => {
      const a = ta.selectionStart, b = ta.selectionEnd;
      const sel = ta.value.slice(a, b);
      const before = (a > 0 && ta.value[a - 1] !== '\n') ? '\n' : '';
      const text = before + '{start_of_' + type + '}\n' + (sel || '') + (sel.endsWith('\n') || !sel ? '' : '\n') + '{end_of_' + type + '}\n';
      ta.setRangeText(text, a, b, 'end');
      if (!sel) ta.selectionStart = ta.selectionEnd = a + before.length + ('{start_of_' + type + '}\n').length;
      ta.dispatchEvent(new Event('input'));
    };
    // Knopf, der der Textbox den Fokus nicht wegnimmt (Tastatur bleibt offen)
    const kbtn = (text, fn, cls) => {
      const b = el('button', cls || '', text);
      b.type = 'button';
      b.addEventListener('pointerdown', e => e.preventDefault());
      b.addEventListener('mousedown', e => e.preventDefault());
      b.addEventListener('click', fn);
      return b;
    };

    const rowUsed = el('div', 'cbRow');
    const rowRoots = el('div', 'cbRow');
    const rowSuf = el('div', 'cbRow sufRow');
    const rowTools = el('div', 'cbRow');

    const drawUsed = () => {
      rowUsed.innerHTML = '';
      rowUsed.appendChild(el('span', 'cbLabel', 'Im Song'));
      const used = [];
      const re = /\[([^\]\s]+)\]/g;
      let m;
      while ((m = re.exec(ta.value)) !== null) if (!used.includes(m[1])) used.push(m[1]);
      if (!used.length) rowUsed.appendChild(el('span', 'cbHint', 'noch keine Akkorde'));
      used.slice(0, 24).forEach(c => rowUsed.appendChild(kbtn(c, () => insert('[' + c + ']'), 'chordBtn')));
    };
    rowRoots.appendChild(el('span', 'cbLabel', 'Grundton'));
    const rootBtns = ROOTS.map(r => {
      const b = kbtn(label(r), () => {
        root = root === r ? null : r;
        rootBtns.forEach(x => x.classList.toggle('on', x === b && root !== null));
        rowSuf.classList.toggle('ready', root !== null);
      });
      rowRoots.appendChild(b);
      return b;
    });
    rowSuf.appendChild(el('span', 'cbLabel', 'Art'));
    SUFFIXES.forEach(([suf, lab]) => rowSuf.appendChild(kbtn(lab, () => {
      if (!root) { toast('Erst einen Grundton antippen'); return; }
      insert('[' + fileRoot(root) + suf + ']');
    })));
    rowTools.appendChild(el('span', 'cbLabel', 'Einfügen'));
    rowTools.appendChild(kbtn('Strophe', () => wrapSel('verse')));
    rowTools.appendChild(kbtn('Refrain', () => wrapSel('chorus')));
    rowTools.appendChild(kbtn('Bridge', () => wrapSel('bridge')));
    rowTools.appendChild(kbtn('Hinweis', () => insert('{comment: }', 10)));
    rowTools.appendChild(kbtn('~ Übersetzung', () => {
      const pos = ta.value.indexOf('\n', ta.selectionEnd);
      const at = pos < 0 ? ta.value.length : pos;
      ta.selectionStart = ta.selectionEnd = at;
      insert('\n~');
    }));
    rowTools.appendChild(kbtn('[ ]', () => insert('[]', 1)));

    bar.append(rowUsed, rowRoots, rowSuf, rowTools);
    ta.addEventListener('input', drawUsed);
    drawUsed();
    return bar;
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

  // ---------- Notizen (Pencil) ----------
  let notesCtl = null;
  const notesKey = s => state.params.book ? 'b:' + state.params.book + ':' + s.id : 's:' + s.id;

  function attachNotes(body, s) {
    const key = notesKey(s);
    const strokes = db.notes[key] ? db.notes[key] : [];
    notesCtl = Notes.attach(body, strokes, () => {
      if (strokes.length) db.notes[key] = strokes; else delete db.notes[key];
      save();
    });
    notesCtl.setFingerDraw(!!db.settings.fingerDraw);
    if (state.notesMode) { notesCtl.setActive(true); showPalette(); }
  }

  function setNotesMode(on) {
    state.notesMode = on;
    if (on) stopScroll();
    if (notesCtl) notesCtl.setActive(on);
    document.querySelectorAll('#topActions button').forEach(b => {
      if (b.textContent === '✏︎ Notizen') b.classList.toggle('on', on);
    });
    if (on) showPalette(); else $('#notesPalette').classList.add('hidden');
  }

  const PEN_COLORS = [['#d32f2f', 'Rot'], ['#1565c0', 'Blau'], ['#222222', 'Schwarz'], ['#2e7d32', 'Grün']];
  function showPalette() {
    const p = $('#notesPalette');
    p.innerHTML = '';
    const mark = () => p.querySelectorAll('[data-tool]').forEach(b => {
      const t = b.dataset.tool;
      b.classList.toggle('on', t === 'pen:' + notesCtl.color && notesCtl.tool === 'pen' || t === notesCtl.tool && t !== 'pen');
    });
    PEN_COLORS.forEach(([c, name]) => {
      const b = btn('', () => { notesCtl.setColor(c); mark(); }, 'swatch');
      b.style.background = c; b.title = name; b.dataset.tool = 'pen:' + c;
      p.appendChild(b);
    });
    const marker = btn('Marker', () => { notesCtl.setTool('marker'); mark(); }); marker.dataset.tool = 'marker';
    const eraser = btn('Radierer', () => { notesCtl.setTool('eraser'); mark(); }); eraser.dataset.tool = 'eraser';
    p.append(marker, eraser);
    const finger = btn('☝︎ Finger zeichnet', () => {
      db.settings.fingerDraw = !db.settings.fingerDraw; save();
      notesCtl.setFingerDraw(db.settings.fingerDraw);
      finger.classList.toggle('on', db.settings.fingerDraw);
    }, db.settings.fingerDraw ? 'on' : '');
    p.appendChild(finger);
    p.appendChild(btn('↶', () => notesCtl.undo()));
    p.appendChild(btn('Alles löschen', async () => {
      if (await confirmBox('Alle Notizen löschen?', 'Alle Notizen dieses Songs werden entfernt (mit ↶ rückgängig zu machen).', 'Löschen')) notesCtl.clear();
    }));
    p.appendChild(btn('Fertig', () => setNotesMode(false), 'primary'));
    p.classList.remove('hidden');
    mark();
  }

  // ---------- Stimmgerät & Akkorderkennung ----------
  let audioRaf = 0;
  function stopAudio() {
    cancelAnimationFrame(audioRaf);
    if (window.AudioTools && AudioTools.running()) AudioTools.stop();
  }
  const STRINGS = [['E', 40], ['A', 45], ['D', 50], ['G', 55], ['B', 59], ['E', 64]]; // MIDI-Nummern
  const midiToFreq = (m, a4) => a4 * Math.pow(2, (m - 69) / 12);
  const pcName = pc => Chords.noteName(pc, Chords.COMMON, db.settings.notation);

  function renderTools() {
    const tab = state.params.tab || 'tuner';
    const TABS = [['tuner', 'Stimmgerät'], ['chord', 'Akkord hören'], ['grip', 'Griff bestimmen']];
    setHeader(TABS.find(t => t[0] === tab)[1], [], back);

    const tabs = el('div', 'tabs');
    TABS.forEach(([k, l]) => {
      tabs.appendChild(btn(l, () => { state.params.tab = k; state.lastTool = k; AudioTools.resetChroma(); render(); }, tab === k ? 'on' : ''));
    });
    app.appendChild(tabs);

    const panel = el('div', 'toolPanel');
    app.appendChild(panel);

    // Griff bestimmen braucht kein Mikrofon
    if (tab === 'grip') { stopAudio(); runGrip(panel); return; }

    const startBox = el('div', 'empty');
    const startBtn = btn('🎤 Mikrofon starten', () => {
      startBtn.disabled = true;
      startBtn.textContent = 'Mikrofon wird gestartet …';
      // kein await davor – das iPad verlangt den Start direkt im Antippen
      AudioTools.start().then(() => {
        startBox.remove();
        tab === 'tuner' ? runTuner(panel) : runChord(panel);
      }).catch(e => {
        startBtn.disabled = false;
        startBtn.textContent = '🎤 Mikrofon starten';
        startBox.querySelector('.err').textContent =
          'Kein Zugriff aufs Mikrofon. Bitte erlauben: iPad-Einstellungen → Apps → Safari → Mikrofon → „Fragen“ oder „Erlauben“. (' + (e.name || '') + ' ' + (e.message || '') + ')';
      });
    }, 'primary');
    startBox.appendChild(startBtn);
    startBox.appendChild(el('p', 'err'));
    if (AudioTools.running()) { tab === 'tuner' ? runTuner(panel) : runChord(panel); }
    else panel.appendChild(startBox);
  }

  // Pegelanzeige + Hinweis, falls das iPad die Audioverarbeitung angehalten hat
  function levelBox() {
    const box = el('div', 'levelBox');
    box.appendChild(el('span', 'ctrlLabel', 'Mikrofon'));
    const bar = el('div', 'levelBar'); const fill = el('div'); bar.appendChild(fill);
    box.appendChild(bar);
    const warn = btn('▶ Antippen zum Fortsetzen', () => AudioTools.resume(), 'danger');
    warn.classList.add('hidden');
    box.appendChild(warn);
    let frames = 0;
    const tick = () => {
      if (!box.isConnected && frames++ > 2) return; // Ansicht verlassen
      requestAnimationFrame(tick);
      if (!box.isConnected) return;
      const lv = AudioTools.level();
      fill.style.width = Math.min(100, Math.round(Math.sqrt(lv) * 220)) + '%';
      warn.classList.toggle('hidden', AudioTools.contextState() === 'running');
    };
    tick();
    return box;
  }

  function runTuner(panel) {
    const a4ctl = el('div', 'ctrl a4');
    a4ctl.appendChild(el('span', 'ctrlLabel', 'Kammerton a¹'));
    const a4val = el('span', 'ctrlValue', db.settings.a4 + ' Hz');
    const setA4 = d => () => { db.settings.a4 = Math.min(450, Math.max(430, db.settings.a4 + d)); a4val.textContent = db.settings.a4 + ' Hz'; save(); };
    a4ctl.append(btn('−', setA4(-1)), a4val, btn('+', setA4(1)));

    const note = el('div', 'tunerNote', '–');
    const oct = el('span', 'tunerOct');
    const meter = el('div', 'tunerMeter');
    const needle = el('div', 'tunerNeedle');
    meter.appendChild(el('div', 'tunerZone'));
    for (let c = -50; c <= 50; c += 10) {
      const t = el('div', 'tick' + (c === 0 ? ' zero' : ''));
      t.style.left = (50 + c) + '%';
      meter.appendChild(t);
    }
    meter.appendChild(needle);
    const cents = el('div', 'tunerCents', 'Spiel eine Saite an');
    const strings = el('div', 'tunerStrings');
    const sBtns = STRINGS.map(([n, m], i) => {
      const b = el('div', 'tString', (i === 5 ? (db.settings.notation === 'de' ? 'e' : 'e') : (n === 'B' && db.settings.notation === 'de' ? 'H' : n)));
      strings.appendChild(b);
      return b;
    });
    panel.append(note, meter, cents, strings, levelBox(), a4ctl);
    note.appendChild(oct);

    const hist = [];
    let frame = 0, lastSeen = 0;
    const loop = () => {
      audioRaf = requestAnimationFrame(loop);
      if (frame++ % 2) return;
      const p = AudioTools.pitch();
      const now = performance.now();
      if (!p || p.clarity < 0.8) {
        if (now - lastSeen > 1200) {
          note.firstChild.textContent = '–'; oct.textContent = '';
          cents.textContent = 'Spiel eine Saite an';
          needle.style.left = '50%'; needle.className = 'tunerNeedle';
          sBtns.forEach(b => b.className = 'tString');
          hist.length = 0;
        }
        return;
      }
      lastSeen = now;
      hist.push(p.freq); if (hist.length > 5) hist.shift();
      const f = [...hist].sort((a, b) => a - b)[Math.floor(hist.length / 2)];
      const a4 = db.settings.a4;
      const midi = 69 + 12 * Math.log2(f / a4);
      const near = Math.round(midi);
      const c = Math.round((midi - near) * 100);
      note.firstChild.textContent = pcName(((near % 12) + 12) % 12);
      oct.textContent = Math.floor(near / 12) - 1;
      needle.style.left = (50 + Math.max(-50, Math.min(50, c))) + '%';
      const ok = Math.abs(c) <= 5;
      needle.className = 'tunerNeedle' + (ok ? ' ok' : '');
      cents.textContent = f.toFixed(1) + ' Hz  ·  ' + (ok ? 'gestimmt ✓' : (c < 0 ? c + ' Cent – höher stimmen ↑' : '+' + c + ' Cent – tiefer stimmen ↓'));
      // nächstliegende Gitarrensaite
      let bi = 0, bd = 99;
      STRINGS.forEach(([, m], i) => { const d = Math.abs(midi - m); if (d < bd) { bd = d; bi = i; } });
      sBtns.forEach((b, i) => b.className = 'tString' + (i === bi && bd < 2.5 ? (ok && near === STRINGS[i][1] ? ' hit ok' : ' hit') : ''));
    };
    loop();
    panel.appendChild(el('p', 'help', 'Saite einzeln anschlagen und ausklingen lassen. Grün = gestimmt (±5 Cent). Standardstimmung: E A D G ' + (db.settings.notation === 'de' ? 'H' : 'B') + ' e.'));
  }

  function runChord(panel) {
    // Kapo-Einstellung: Griff = klingender Akkord − Kapo
    const capoCtl = el('div', 'ctrl a4');
    capoCtl.appendChild(el('span', 'ctrlLabel', 'Ich spiele mit Kapo'));
    const capoVal = el('span', 'ctrlValue');
    const capoTxt = () => { const c = db.settings.detectCapo || 0; capoVal.textContent = c ? c + '. Bund' : 'ohne'; };
    const setCapo = d => () => {
      db.settings.detectCapo = Math.min(11, Math.max(0, (db.settings.detectCapo || 0) + d));
      save(); capoTxt(); if (shown) show(shown, lastAlts);
    };
    capoCtl.append(btn('−', setCapo(-1)), capoVal, btn('+', setCapo(1)));
    capoTxt();

    const lbl = el('div', 'chordLbl');
    const big = el('div', 'chordBig', '–');
    const sound = el('div', 'chordSound');
    const alts = el('div', 'chordAlts');
    const status = el('div', 'chordStatus', 'Akkord anschlagen …');
    const conf = el('div', 'confBar'); const confIn = el('div'); conf.appendChild(confIn);
    const bars = el('div', 'chromaBars');
    const barEls = [];
    for (let i = 0; i < 12; i++) {
      const col = el('div', 'cb');
      const fill = el('div', 'cbFill');
      col.appendChild(fill);
      col.appendChild(el('span', '', pcName(i)));
      bars.appendChild(col); barEls.push(fill);
    }
    panel.append(capoCtl, lbl, big, sound, alts, conf, status, bars, levelBox(),
      el('p', 'help', 'Akkord kräftig anschlagen und klingen lassen – nach etwa einer Sekunde steht er da. ' +
        'Tippe auf den Akkord für das Griffbild. Erkannt werden Dur, Moll, 7, m7, maj7, sus2, sus4 und dim. ' +
        'Die Balken zeigen, welche Töne gerade gehört werden.'));

    const ctx = { germanB: false, shift: 0, table: Chords.COMMON, notation: db.settings.notation, defines: {} };
    let shown = null, lastAlts = [], cand = null, candCount = 0, frame = 0;
    const capo = () => db.settings.detectCapo || 0;
    const grip = c => ({ root: (c.root - capo() + 12) % 12, suffix: c.suffix });
    const name = c => pcName(c.root) + c.suffix;

    function show(b, others) {
      shown = b; lastAlts = others;
      if (capo()) {
        lbl.textContent = 'Griff';
        big.textContent = name(grip(b));
        sound.textContent = 'klingt: ' + name(b);
        alts.textContent = others.length ? 'oder Griff: ' + others.map(o => name(grip(o))).join(', ') : '';
      } else {
        lbl.textContent = '';
        big.textContent = name(b);
        sound.textContent = '';
        alts.textContent = others.length ? 'oder: ' + others.map(name).join(', ') : '';
      }
    }
    big.addEventListener('click', () => {
      if (!shown) return;
      const g = capo() ? grip(shown) : shown;
      showDiagram(Chords.COMMON[g.root] + g.suffix, ctx);
    });

    const loop = () => {
      audioRaf = requestAnimationFrame(loop);
      if (frame++ % 3) return;
      const r = AudioTools.detectChord(db.settings.a4);
      if (!r) return;
      const mx = Math.max(...r.chroma) || 1;
      r.chroma.forEach((v, i) => barEls[i].style.height = Math.round(100 * v / mx) + '%');
      if (r.silent) { status.textContent = 'zu leise – Akkord anschlagen …'; return; }
      const b = r.best[0];
      const key = b.root + b.suffix;
      if (cand === key) candCount++; else { cand = key; candCount = 1; }
      const pct = Math.max(0, Math.min(100, Math.round((b.score - 0.55) / 0.4 * 100)));
      status.textContent = candCount >= 2 && b.score > 0.62 ? '' : 'höre zu …';
      if (candCount >= 2 && b.score > 0.62) {
        show(b, r.best.slice(1));
        confIn.style.width = pct + '%';
      }
    };
    loop();
  }

  // ---------- Griff bestimmen (manuell) ----------
  // frets: null = nicht gespielt, 0 = leer, n = Bund (gezählt ab Kapo)
  const grip = { frets: [0, 0, 0, 0, 0, 0], start: 1 };
  const OPEN_MIDI = [40, 45, 50, 55, 59, 64];

  function runGrip(panel) {
    const capoCtl = el('div', 'ctrl a4');
    capoCtl.appendChild(el('span', 'ctrlLabel', 'Kapo'));
    const capoVal = el('span', 'ctrlValue');
    const capo = () => db.settings.detectCapo || 0;
    capoCtl.append(
      btn('−', () => { db.settings.detectCapo = Math.max(0, capo() - 1); save(); update(); }),
      capoVal,
      btn('+', () => { db.settings.detectCapo = Math.min(11, capo() + 1); save(); update(); }));

    const posCtl = el('div', 'ctrl a4');
    posCtl.appendChild(el('span', 'ctrlLabel', 'Lage'));
    const posVal = el('span', 'ctrlValue');
    posCtl.append(
      btn('−', () => { grip.start = Math.max(1, grip.start - 1); update(); }),
      posVal,
      btn('+', () => { grip.start = Math.min(12, grip.start + 1); update(); }));

    const ctlRow = el('div', 'gripCtls');
    ctlRow.append(capoCtl, posCtl);

    const lbl = el('div', 'chordLbl');
    const big = el('div', 'chordBig');
    const sound = el('div', 'chordSound');
    const alts = el('div', 'chordAlts');
    const board = el('div', 'gripBoard');
    const notesRow = el('div', 'gripNotes');
    const resetRow = el('div', 'btnRow gripReset');
    resetRow.append(
      btn('Alle Saiten leer', () => { grip.frets = [0, 0, 0, 0, 0, 0]; update(); }),
      btn('Alle Saiten ×', () => { grip.frets = [null, null, null, null, null, null]; update(); }));

    const result = el('div', 'gripResult');
    result.append(lbl, big, sound, alts);
    const layout = el('div', 'gripLayout');
    const left = el('div', 'gripLeft'); left.append(board, notesRow);
    layout.append(left, result);
    panel.append(ctlRow, layout, resetRow,
      el('p', 'help', 'Bund antippen = Finger setzen, nochmal antippen = wieder leer. Über dem Sattel antippen: ○ leer ↔ × nicht gespielt. ' +
        'Bei Kapo zählen die Bünde ab dem Kapo – so wie du greifst. „Lage“ verschiebt den sichtbaren Ausschnitt für höhere Griffe.'));

    const W = 330, x0 = 40, dx = 50, yTop = 34, yNut = 64, dy = 58, N = 5;
    function drawBoard() {
      let s = `<svg viewBox="0 0 ${W} ${yNut + N * dy + 12}" xmlns="http://www.w3.org/2000/svg" font-family="-apple-system,sans-serif">`;
      if (grip.start === 1) s += `<rect x="${x0 - 3}" y="${yNut - 7}" width="${dx * 5 + 6}" height="7" fill="#222"/>`;
      else s += `<text x="${x0 - 16}" y="${yNut + dy / 2 + 6}" font-size="17" text-anchor="end" fill="#444">${grip.start}</text>`;
      for (let k = 0; k <= N; k++) s += `<line x1="${x0}" y1="${yNut + k * dy}" x2="${x0 + dx * 5}" y2="${yNut + k * dy}" stroke="#999" stroke-width="2"/>`;
      for (let i = 0; i < 6; i++) s += `<line x1="${x0 + i * dx}" y1="${yNut}" x2="${x0 + i * dx}" y2="${yNut + N * dy}" stroke="#555" stroke-width="${2.8 - i * 0.3}"/>`;
      [3, 5, 7, 9, 12].forEach(m => {
        const k = m - grip.start;
        if (k >= 0 && k < N) s += `<circle cx="${x0 + dx * 2.5}" cy="${yNut + (k + 0.5) * dy}" r="5" fill="#ddd"/>`;
      });
      grip.frets.forEach((f, i) => {
        const x = x0 + i * dx;
        if (f === null) s += `<text x="${x}" y="${yTop + 8}" font-size="26" text-anchor="middle" fill="#c62828">×</text>`;
        else if (f === 0) s += `<circle cx="${x}" cy="${yTop}" r="10" fill="none" stroke="#333" stroke-width="2.5"/>`;
        else if (f >= grip.start && f < grip.start + N) s += `<circle cx="${x}" cy="${yNut + (f - grip.start + 0.5) * dy}" r="17" fill="var(--chord)"/>`;
        else s += `<text x="${x}" y="${yTop + 7}" font-size="15" text-anchor="middle" fill="var(--chord)">${f}</text>`;
        // Trefferflächen
        s += `<rect data-s="${i}" data-f="top" x="${x - dx / 2}" y="0" width="${dx}" height="${yNut - 4}" fill="transparent"/>`;
        for (let k = 0; k < N; k++) s += `<rect data-s="${i}" data-f="${grip.start + k}" x="${x - dx / 2}" y="${yNut + k * dy}" width="${dx}" height="${dy}" fill="transparent"/>`;
      });
      board.innerHTML = s + '</svg>';
    }
    board.addEventListener('click', e => {
      const r = e.target.closest('rect[data-s]');
      if (!r) return;
      const i = +r.dataset.s, f = r.dataset.f;
      const cur = grip.frets[i];
      if (f === 'top') grip.frets[i] = cur === 0 ? null : 0;
      else grip.frets[i] = cur === +f ? 0 : +f;
      update();
    });

    const fmt = c => Chords.format(c, Chords.COMMON, db.settings.notation);
    function update() {
      capoVal.textContent = capo() ? capo() + '. Bund' : 'ohne';
      posVal.textContent = grip.start + '. Bund';
      drawBoard();
      // Töne des Griffs (ohne Kapo) und klingend (mit Kapo)
      const midi = grip.frets.map((f, i) => f === null ? null : OPEN_MIDI[i] + f);
      notesRow.innerHTML = '';
      midi.forEach(m => notesRow.appendChild(el('span', '', m === null ? '–' : pcName((m + capo()) % 12))));
      const played = midi.filter(m => m !== null);
      if (played.length < 2) {
        lbl.textContent = ''; big.textContent = '–'; sound.textContent = '';
        alts.textContent = 'Mindestens zwei Saiten spielen';
        return;
      }
      const bass = Math.min(...played) % 12;
      const found = Chords.identify(played.map(m => m % 12), bass);
      if (!found.length) {
        lbl.textContent = ''; big.textContent = '?';
        sound.textContent = '';
        alts.textContent = 'Kein bekannter Akkord';
        return;
      }
      const best = found[0];
      const seen = new Set([fmt(best)]);
      const others = found.slice(1).map(fmt).filter(n => !seen.has(n) && seen.add(n)).slice(0, 3);
      if (capo()) {
        lbl.textContent = 'Griff';
        big.textContent = fmt(best);
        sound.textContent = 'klingt: ' + fmt(Chords.shiftChord(best, capo()));
        alts.textContent = others.length ? 'auch deutbar als: ' + others.join(', ') : '';
      } else {
        lbl.textContent = 'Akkord';
        big.textContent = fmt(best);
        sound.textContent = '';
        alts.textContent = others.length ? 'auch deutbar als: ' + others.join(', ') : '';
      }
    }
    update();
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
    const data = { app: 'Songbook', version: 1, exported: d.toISOString(), songs: db.songs, songbooks: db.songbooks, notes: db.notes, settings: db.settings };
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
      db.notes = data.notes || {};
      if (data.settings) db.settings = Object.assign(defaultSettings(), data.settings);
    } else {
      const ids = new Set(db.songs.map(s => s.id));
      let n = 0;
      data.songs.forEach(s => { if (!ids.has(s.id)) { db.songs.push(s); n++; } });
      const bids = new Set(db.songbooks.map(b => b.id));
      (data.songbooks || []).forEach(b => { if (!bids.has(b.id)) db.songbooks.push(b); });
      Object.entries(data.notes || {}).forEach(([k, v]) => { if (!db.notes[k]) db.notes[k] = v; });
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

  // ---------- Kein Zoomen ----------
  ['gesturestart', 'gesturechange', 'gestureend'].forEach(ev =>
    document.addEventListener(ev, e => e.preventDefault(), { passive: false }));
  document.addEventListener('touchmove', e => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });

  // ---------- Start ----------
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
  go('library', {}, false);
})();
