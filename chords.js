// Akkord-Logik für Songbook: Erkennen, Transponieren, Schreibweise, Griffbilder
(function (global) {
  'use strict';

  const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11, H: 11 };
  const SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
  const COMMON = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  const FLAT_KEYS = new Set(['F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb', 'Dm', 'Gm', 'Cm', 'Fm', 'Bbm', 'Ebm']);
  const SHARP_KEYS = new Set(['G', 'D', 'A', 'E', 'B', 'F#', 'C#', 'Em', 'Bm', 'F#m', 'C#m', 'G#m', 'D#m']);

  const mod = (n, m = 12) => ((n % m) + m) % m;

  // germanB: in deutschen Dateien bedeutet "B" = Bb (H = B)
  function parseNote(letter, acc, germanB) {
    let pc = PC[letter];
    if (germanB && letter === 'B' && !acc) pc = 10;
    if (acc === '#') pc++;
    if (acc === 'b') pc--;
    return mod(pc);
  }

  // "F#m7/C#" → { root, suffix, bass } (Tonhöhen 0–11) oder null
  function parse(name, germanB) {
    const m = String(name).trim().match(/^([A-H])(#|b)?(.*?)(?:\/([A-H])(#|b)?)?$/);
    if (!m) return null;
    // "Bb" mit deutschem b-Vorzeichen ist eindeutig; "Hb" selten, aber erlaubt
    return {
      root: parseNote(m[1], m[2], germanB),
      suffix: m[3] || '',
      bass: m[4] ? parseNote(m[4], m[5], germanB) : null
    };
  }

  function isGermanFile(chordNames) {
    return chordNames.some(c => /^H/.test(c) || /\/H/.test(c));
  }

  // Schreibweise je nach Zieltonart
  function spellingFor(keyName) {
    if (!keyName) return COMMON;
    if (FLAT_KEYS.has(keyName)) return FLAT;
    if (SHARP_KEYS.has(keyName)) return SHARP;
    return COMMON;
  }

  function noteName(pc, table, notation) {
    let n = table[mod(pc)];
    if (notation === 'de') {
      if (n === 'B') n = 'H';
      else if (n === 'Bb') n = 'B';
    }
    return n;
  }

  function format(ch, table, notation) {
    if (!ch) return '';
    let s = noteName(ch.root, table, notation) + ch.suffix;
    if (ch.bass !== null) s += '/' + noteName(ch.bass, table, notation);
    return s;
  }

  function shiftChord(ch, semis) {
    return { root: mod(ch.root + semis), suffix: ch.suffix, bass: ch.bass === null ? null : mod(ch.bass + semis) };
  }

  // Tonart verschieben, z. B. "Em" +2 → "F#m"
  function shiftKey(keyName, semis, germanB) {
    const ch = parse(keyName, germanB);
    if (!ch) return keyName;
    const minor = /^m(?!aj)/.test(ch.suffix);
    const pc = mod(ch.root + semis);
    // passende Schreibweise für die neue Tonart finden
    for (const t of [COMMON, SHARP, FLAT]) {
      const k = t[pc] + (minor ? 'm' : '');
      if (FLAT_KEYS.has(k) || SHARP_KEYS.has(k) || k === 'C' || k === 'Am') return k;
    }
    return COMMON[pc] + (minor ? 'm' : '');
  }

  // ---------- Griffbilder ----------
  // Saiten: tiefes E, A, D, G, H, hohes e. null = nicht spielen
  const OPEN = {
    'C': [null, 3, 2, 0, 1, 0], 'Cmaj7': [null, 3, 2, 0, 0, 0], 'C7': [null, 3, 2, 3, 1, 0],
    'Cadd9': [null, 3, 2, 0, 3, 0], 'Csus2': [null, 3, 0, 0, 1, 3], 'Csus4': [null, 3, 3, 0, 1, 1],
    'D': [null, null, 0, 2, 3, 2], 'Dm': [null, null, 0, 2, 3, 1], 'D7': [null, null, 0, 2, 1, 2],
    'Dm7': [null, null, 0, 2, 1, 1], 'Dmaj7': [null, null, 0, 2, 2, 2], 'Dsus2': [null, null, 0, 2, 3, 0],
    'Dsus4': [null, null, 0, 2, 3, 3], 'D6': [null, null, 0, 2, 0, 2],
    'E': [0, 2, 2, 1, 0, 0], 'Em': [0, 2, 2, 0, 0, 0], 'E7': [0, 2, 0, 1, 0, 0], 'Em7': [0, 2, 0, 0, 0, 0],
    'Emaj7': [0, 2, 1, 1, 0, 0], 'Esus4': [0, 2, 2, 2, 0, 0], 'E5': [0, 2, 2, null, null, null],
    'Fmaj7': [null, null, 3, 2, 1, 0],
    'G': [3, 2, 0, 0, 0, 3], 'G7': [3, 2, 0, 0, 0, 1], 'Gmaj7': [3, 2, 0, 0, 0, 2],
    'Gsus4': [3, 3, 0, 0, 1, 3], 'Gadd9': [3, 0, 0, 2, 0, 3], 'G6': [3, 2, 0, 0, 0, 0],
    'A': [null, 0, 2, 2, 2, 0], 'Am': [null, 0, 2, 2, 1, 0], 'A7': [null, 0, 2, 0, 2, 0],
    'Am7': [null, 0, 2, 0, 1, 0], 'Amaj7': [null, 0, 2, 1, 2, 0], 'Asus2': [null, 0, 2, 2, 0, 0],
    'Asus4': [null, 0, 2, 2, 3, 0], 'A7sus4': [null, 0, 2, 0, 3, 0], 'A6': [null, 0, 2, 2, 2, 2],
    'A5': [null, 0, 2, 2, null, null], 'Am6': [null, 0, 2, 2, 1, 2],
    'B7': [null, 2, 1, 2, 0, 2]
  };

  // Verschiebbare Griffe relativ zum Grundton-Bund
  const E_SHAPE = {
    '': [0, 2, 2, 1, 0, 0], 'm': [0, 2, 2, 0, 0, 0], '7': [0, 2, 0, 1, 0, 0], 'm7': [0, 2, 0, 0, 0, 0],
    'maj7': [0, 2, 1, 1, 0, 0], 'sus4': [0, 2, 2, 2, 0, 0], '6': [0, 2, 2, 1, 2, 0], 'm6': [0, 2, 2, 0, 2, 0],
    '7sus4': [0, 2, 0, 2, 0, 0], '9': [0, 2, 0, 1, 0, 2], 'dim': [0, 1, 2, 0, null, null],
    'aug': [0, 3, 2, 1, 1, 0], '5': [0, 2, 2, null, null, null]
  };
  const A_SHAPE = {
    '': [null, 0, 2, 2, 2, 0], 'm': [null, 0, 2, 2, 1, 0], '7': [null, 0, 2, 0, 2, 0], 'm7': [null, 0, 2, 0, 1, 0],
    'maj7': [null, 0, 2, 1, 2, 0], 'sus2': [null, 0, 2, 2, 0, 0], 'sus4': [null, 0, 2, 2, 3, 0],
    '6': [null, 0, 2, 2, 2, 2], 'm6': [null, 0, 2, 2, 1, 2], '7sus4': [null, 0, 2, 0, 3, 0],
    '9': [null, 0, -1, 0, 0, 0], 'add9': [null, 0, 2, 4, 2, 0], 'dim': [null, 0, 1, 2, 1, null],
    'dim7': [null, 0, 1, -1, 1, null], 'aug': [null, 0, 3, 2, 2, 1], 'm7b5': [null, 0, 1, 0, 1, null],
    '5': [null, 0, 2, 2, null, null]
  };

  // Zusatz auf eine bekannte Griffart zurückführen
  function quality(suffix) {
    const s = suffix.replace(/[()]/g, '');
    const map = [
      [/^(maj7|M7|Δ7?|j7)$/, 'maj7'], [/^(maj9|M9)$/, 'maj7'],
      [/^(m7b5|ø7?|min7b5|-7b5)$/, 'm7b5'],
      [/^(dim7|°7|o7)$/, 'dim7'], [/^(dim|°|o)$/, 'dim'],
      [/^(aug|\+|\+5|#5)$/, 'aug'],
      [/^(m|min|-)$/, 'm'], [/^(m7|min7|-7)$/, 'm7'], [/^(m9|m11|min9)$/, 'm7'],
      [/^(m6|min6)$/, 'm6'], [/^(madd9|m\(add9\))$/, 'm'],
      [/^7sus4?$/, '7sus4'], [/^sus4?$/, 'sus4'], [/^sus2$/, 'sus2'],
      [/^(add9|add2|2)$/, 'add9'], [/^9$/, '9'], [/^(11)$/, '7sus4'], [/^(13|7#9|7b9|7#5|7b5)$/, '7'],
      [/^6$/, '6'], [/^(6\/9|69)$/, '6'], [/^7$/, '7'], [/^5$/, '5'], [/^(maj|M)?$/, '']
    ];
    for (const [re, q] of map) if (re.test(s)) return q;
    if (/^(m|min|-)/.test(s)) return /7/.test(s) ? 'm7' : 'm';
    if (/maj7|M7/.test(s)) return 'maj7';
    if (/7/.test(s)) return '7';
    return '';
  }

  function movable(template, rootFret) {
    const rels = template.filter(v => v !== null);
    let r = rootFret;
    if (Math.min(...rels) + r < 0 || (r === 0 && Math.min(...rels) < 0)) r += 12;
    if (r > 12) r -= 12;
    const frets = template.map(v => v === null ? null : v + r);
    const rootString = template.findIndex(v => v !== null);
    // Barré, wenn der Grundton nicht leer gespielt wird
    let barre = null;
    if (r > 0) {
      const onR = frets.map((f, i) => f === r ? i : -1).filter(i => i >= rootString);
      if (onR.length >= 2) barre = { fret: r, from: Math.min(...onR), to: Math.max(...onR) };
    }
    return { frets, barre };
  }

  // Liefert eine Liste möglicher Griffe für einen Akkord (englische Namen intern)
  function voicings(ch, defineLine) {
    const list = [];
    const seen = new Set();
    const add = v => {
      if (!v) return;
      const k = v.frets.join(',');
      if (seen.has(k)) return;
      seen.add(k); list.push(v);
    };
    if (defineLine) add(parseDefine(defineLine));

    const q = quality(ch.suffix);
    const qName = q;
    for (const table of [SHARP, FLAT]) {
      const f = OPEN[table[ch.root] + qName];
      if (f) add({ frets: f, barre: null });
    }
    if (E_SHAPE[q]) add(movable(E_SHAPE[q], mod(ch.root - 4)));
    if (A_SHAPE[q]) add(movable(A_SHAPE[q], mod(ch.root - 9)));
    if (!list.length) {
      // Notlösung: Dur oder Moll
      const base = /^m/.test(q) ? 'm' : '';
      add(movable(E_SHAPE[base], mod(ch.root - 4)));
      add(movable(A_SHAPE[base], mod(ch.root - 9)));
    }
    // niedrigste Lage zuerst (offene Griffe stehen ohnehin vorn)
    const start = defineLine ? 1 : 0;
    const rest = list.slice(start).sort((a, b) => lowFret(a) - lowFret(b));
    return list.slice(0, start).concat(rest);
  }
  const lowFret = v => Math.max(...v.frets.filter(f => f !== null));

  // {define: Am base-fret 1 frets x 0 2 2 1 0}
  function parseDefine(line) {
    const base = parseInt((line.match(/base-fret\s+(\d+)/) || [])[1] || '1', 10);
    const fm = line.match(/frets\s+([0-9xXnN\-\s]+)/);
    if (!fm) return null;
    const parts = fm[1].trim().split(/\s+/).slice(0, 6);
    if (parts.length < 6) return null;
    const frets = parts.map(p => /^[xXnN\-]$/.test(p) ? null : (+p === 0 ? 0 : +p + base - 1));
    return { frets, barre: null };
  }

  // SVG-Griffbild
  function diagramSVG(v) {
    const played = v.frets.filter(f => f !== null && f > 0);
    const max = played.length ? Math.max(...played) : 0;
    const min = played.length ? Math.min(...played) : 0;
    const start = max <= 4 ? 1 : min;
    const W = 200, H = 270, x0 = 40, y0 = 50, dx = 24, dy = 36, n = 5;
    let s = `<svg viewBox="0 0 ${W} ${H}" width="200" height="270" xmlns="http://www.w3.org/2000/svg" font-family="-apple-system,sans-serif">`;
    // Sattel oder Bundzahl
    if (start === 1) s += `<rect x="${x0 - 2}" y="${y0 - 6}" width="${dx * 5 + 4}" height="6" fill="#222"/>`;
    else s += `<text x="${x0 - 10}" y="${y0 + dy / 2 + 6}" font-size="16" text-anchor="end" fill="#444">${start}</text>`;
    for (let i = 0; i <= n; i++) s += `<line x1="${x0}" y1="${y0 + i * dy}" x2="${x0 + dx * 5}" y2="${y0 + i * dy}" stroke="#888" stroke-width="2"/>`;
    for (let i = 0; i < 6; i++) s += `<line x1="${x0 + i * dx}" y1="${y0}" x2="${x0 + i * dx}" y2="${y0 + n * dy}" stroke="#555" stroke-width="${2.4 - i * 0.25}"/>`;
    if (v.barre && v.barre.fret >= start) {
      const y = y0 + (v.barre.fret - start + 0.5) * dy;
      s += `<rect x="${x0 + v.barre.from * dx - 10}" y="${y - 10}" width="${(v.barre.to - v.barre.from) * dx + 20}" height="20" rx="10" fill="var(--chord, #1565c0)"/>`;
    }
    v.frets.forEach((f, i) => {
      const x = x0 + i * dx;
      if (f === null) s += `<text x="${x}" y="${y0 - 14}" font-size="18" text-anchor="middle" fill="#c62828">×</text>`;
      else if (f === 0) s += `<circle cx="${x}" cy="${y0 - 20}" r="7" fill="none" stroke="#333" stroke-width="2"/>`;
      else if (!(v.barre && f === v.barre.fret && i >= v.barre.from && i <= v.barre.to)) {
        s += `<circle cx="${x}" cy="${y0 + (f - start + 0.5) * dy}" r="10" fill="var(--chord, #1565c0)"/>`;
      }
    });
    const labels = ['E', 'A', 'D', 'G', 'H', 'e'];
    labels.forEach((l, i) => { s += `<text x="${x0 + i * dx}" y="${y0 + n * dy + 22}" font-size="13" text-anchor="middle" fill="#888">${l}</text>`; });
    return s + '</svg>';
  }


  // ---------- Akkord aus Tönen bestimmen ----------
  // Reihenfolge = Vorrang bei Gleichstand (einfachere Akkorde zuerst)
  const FORMULAS = [
    ['', [0, 4, 7]], ['m', [0, 3, 7]], ['7', [0, 4, 7, 10]], ['m7', [0, 3, 7, 10]], ['maj7', [0, 4, 7, 11]],
    ['sus4', [0, 5, 7]], ['sus2', [0, 2, 7]], ['5', [0, 7]], ['6', [0, 4, 7, 9]], ['m6', [0, 3, 7, 9]],
    ['add9', [0, 2, 4, 7]], ['madd9', [0, 2, 3, 7]], ['7sus4', [0, 5, 7, 10]], ['9', [0, 2, 4, 7, 10]],
    ['m9', [0, 2, 3, 7, 10]], ['maj9', [0, 2, 4, 7, 11]], ['6/9', [0, 2, 4, 7, 9]], ['dim', [0, 3, 6]],
    ['dim7', [0, 3, 6, 9]], ['m7b5', [0, 3, 6, 10]], ['aug', [0, 4, 8]], ['mmaj7', [0, 3, 7, 11]],
    ['7b9', [0, 1, 4, 7, 10]], ['7#9', [0, 3, 4, 7, 10]], ['11', [0, 2, 4, 5, 7, 10]], ['13', [0, 4, 7, 9, 10]]
  ];
  const sameSet = (a, b) => a.length === b.length && a.every(x => b.includes(x));

  // pcs: Tonklassen (0–11), bass: tiefster Ton. Liefert sortierte Liste {root, suffix, bass, score}
  function identify(pcsIn, bass) {
    const pcs = [...new Set(pcsIn.map(p => mod(p)))];
    const out = [];
    if (pcs.length < 2) return out;
    for (const root of pcs) {
      const iv = pcs.map(p => mod(p - root)).sort((a, b) => a - b);
      FORMULAS.forEach(([suffix, f], order) => {
        let score = 0;
        if (sameSet(iv, f)) score = 100;
        else if (f.includes(7) && f.length >= 3 && sameSet(iv, f.filter(x => x !== 7)) && iv.length >= 2 && suffix !== '5') score = 85; // ohne Quinte
        if (!score) return;
        if (root === bass) score += 10;
        score -= order * 0.3;
        out.push({ root, suffix, bass: root === bass ? null : bass, score });
      });
    }
    return out.sort((a, b) => b.score - a.score);
  }

  global.Chords = { parse, format, shiftChord, shiftKey, spellingFor, isGermanFile, voicings, diagramSVG, noteName, quality, COMMON, SHARP, FLAT, identify };
  if (typeof module !== 'undefined') module.exports = global.Chords;
})(typeof window !== 'undefined' ? window : globalThis);
