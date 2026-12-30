// ChordPro-Parser für Songbook
// Liefert { meta, items } – items ist eine flache Liste zum Rendern.
(function (global) {
  'use strict';

  const ALIAS = {
    t: 'title', st: 'subtitle', a: 'artist',
    c: 'comment', ci: 'comment_italic', cb: 'comment_box',
    soc: 'start_of_chorus', eoc: 'end_of_chorus',
    sov: 'start_of_verse', eov: 'end_of_verse',
    sob: 'start_of_bridge', eob: 'end_of_bridge',
    sot: 'start_of_tab', eot: 'end_of_tab'
  };

  const SECTION_NAMES = { chorus: 'Refrain', verse: 'Strophe', bridge: 'Bridge', tab: 'Tab' };

  function parseDirective(line) {
    const m = line.match(/^\{\s*([a-zA-Z_]+)\s*(?:[:\s]\s*(.*?))?\s*\}\s*$/);
    if (!m) return null;
    let name = m[1].toLowerCase();
    name = ALIAS[name] || name;
    return { name, value: (m[2] || '').trim() };
  }

  function parseSegments(text) {
    const segs = [];
    const re = /\[([^\]]*)\]/g;
    let last = 0, chord = '', m;
    while ((m = re.exec(text)) !== null) {
      const before = text.slice(last, m.index);
      if (before !== '' || chord !== '') segs.push({ chord, text: before });
      chord = m[1].trim();
      last = re.lastIndex;
    }
    const rest = text.slice(last);
    if (rest !== '' || chord !== '') segs.push({ chord, text: rest });
    return segs;
  }

  function parse(source) {
    const meta = { title: '', subtitle: '', artist: '', album: '', key: '', capo: 0, defines: {} };
    const items = [];
    let inTab = false;
    let lastLine = null;
    const lines = String(source || '').replace(/\r\n?/g, '\n').split('\n');

    for (const raw of lines) {
      const line = raw.replace(/\s+$/, '');

      if (inTab) {
        const d = parseDirective(line.trim());
        if (d && d.name === 'end_of_tab') { inTab = false; items.push({ kind: 'sectionEnd' }); continue; }
        items.push({ kind: 'tab', text: line });
        continue;
      }

      const trimmed = line.trim();
      if (trimmed.startsWith('#')) continue; // Kommentar in der Datei

      if (trimmed.startsWith('{')) {
        const d = parseDirective(trimmed);
        if (d) {
          lastLine = null;
          switch (d.name) {
            case 'title': case 'subtitle': case 'artist': case 'album': case 'key':
              meta[d.name] = d.value; break;
            case 'capo': meta.capo = parseInt(d.value, 10) || 0; break;
            case 'comment': case 'comment_italic': case 'comment_box':
              items.push({ kind: 'comment', text: d.value }); break;
            case 'define': {
              const n = d.value.split(/\s+/)[0];
              if (n) meta.defines[n] = d.value; break;
            }
            default: {
              const s = d.name.match(/^(start|end)_of_(\w+)$/);
              if (s) {
                const type = s[2];
                if (s[1] === 'start') {
                  items.push({ kind: 'sectionStart', type, label: d.value || SECTION_NAMES[type] || '' });
                  if (type === 'tab') inTab = true;
                } else {
                  items.push({ kind: 'sectionEnd' });
                }
              }
            }
          }
          continue;
        }
      }

      if (trimmed.startsWith('~')) {
        const text = trimmed.slice(1).replace(/\[[^\]]*\]/g, '').trim();
        if (lastLine && !lastLine.translation) lastLine.translation = text;
        else items.push({ kind: 'translation', text });
        continue;
      }

      if (trimmed === '') { items.push({ kind: 'empty' }); lastLine = null; continue; }

      const item = { kind: 'line', segments: parseSegments(line), translation: '' };
      items.push(item);
      lastLine = item;
    }
    return { meta, items };
  }

  // ---------- Import „Akkorde über dem Text“ ----------
  const CHORD_RE = /^\(?[A-H](#|b)?(m|min|maj|dim|aug|sus|add|M|°|ø|\+|-)?[0-9]*((sus|add|maj|b|#)[0-9]+)*(\/[A-H](#|b)?)?\)?$/;
  const FILLER_RE = /^(\||\/|-|\.\.\.?|x\d+|\(x\d+\)|\d+x|N\.?C\.?)$/i;
  const HEADER_RE = /^\[?\s*(intro|vers|verse|strophe|chorus|refrain|pre-?chorus|pre-?refrain|bridge|outro|interlude|zwischenspiel|solo|instrumental|ending|schluss)\b([^\]:]*)\]?\s*:?\s*$/i;

  const expandTabs = s => s.replace(/[^\t\n]*\t/g, m => {
    const pre = m.slice(0, -1);
    return pre + ' '.repeat(8 - (pre.length % 8));
  });

  function isChordLine(line) {
    const tokens = line.trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) return false;
    let chords = 0;
    for (const t of tokens) {
      if (CHORD_RE.test(t)) chords++;
      else if (!FILLER_RE.test(t)) return false;
    }
    return chords > 0;
  }

  // Akkordpositionen (Spalten) einer Akkordzeile
  function chordPositions(line) {
    const out = [];
    const re = /\S+/g;
    let m;
    while ((m = re.exec(line)) !== null) {
      const tok = m[0].replace(/^\(|\)$/g, '');
      if (CHORD_RE.test(m[0])) out.push({ col: m.index, chord: tok });
    }
    return out;
  }

  function merge(chordLine, lyric) {
    const pos = chordPositions(chordLine);
    let text = lyric;
    const need = pos.length ? pos[pos.length - 1].col : 0;
    if (text.length < need) text = text + ' '.repeat(need - text.length);
    // von hinten einsetzen, damit die Spalten stimmen
    for (let i = pos.length - 1; i >= 0; i--) {
      text = text.slice(0, pos[i].col) + '[' + pos[i].chord + ']' + text.slice(pos[i].col);
    }
    return text.replace(/\s+$/, '');
  }

  function sectionType(name) {
    const n = name.toLowerCase();
    if (/chorus|refrain/.test(n) && !/pre/.test(n)) return 'chorus';
    if (/bridge/.test(n)) return 'bridge';
    return 'verse';
  }

  // Liefert { chordpro, meta } – meta enthält gefundene Angaben (Kapo, Tonart)
  function fromChordsOverText(input) {
    const lines = expandTabs(String(input || '').replace(/\r\n?/g, '\n')).split('\n');
    const meta = {};
    const out = [];
    let open = null;
    const close = () => { if (open) { out.push('{end_of_' + open + '}'); open = null; } };

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].replace(/\s+$/, '');
      const t = line.trim();

      let m;
      if ((m = t.match(/^(capo|kapo)\s*:?\s*(\d+)/i))) { meta.capo = parseInt(m[2], 10); continue; }
      if ((m = t.match(/^(key|tonart)\s*:\s*([A-H](#|b)?m?)\s*$/i))) { meta.key = m[2]; continue; }

      if ((m = t.match(HEADER_RE)) && !isChordLine(t)) {
        close();
        open = sectionType(m[1]);
        const label = t.replace(/^\[|\]$/g, '').replace(/:$/, '').trim();
        out.push('{start_of_' + open + ': ' + label + '}');
        continue;
      }

      if (t === '') {
        // Leerzeile beendet keinen Abschnitt, wenn direkt ein Header folgt – einfach übernehmen
        out.push('');
        continue;
      }

      if (isChordLine(line)) {
        const next = lines[i + 1] !== undefined ? lines[i + 1].replace(/\s+$/, '') : '';
        const nt = next.trim();
        if (nt !== '' && !isChordLine(next) && !nt.startsWith('~') && !HEADER_RE.test(nt) && !nt.startsWith('{')) {
          out.push(merge(line, next));
          i++;
        } else {
          out.push(chordPositions(line).map(p => '[' + p.chord + ']').join(' '));
        }
        continue;
      }

      out.push(t.startsWith('~') ? t : line);
    }
    close();

    // überflüssige Leerzeilen vor Abschnittsenden entfernen
    const text = out.join('\n').replace(/\n+(\{end_of_\w+\})/g, '\n$1').replace(/\n{3,}/g, '\n\n').trim();
    return { chordpro: text, meta };
  }

  function looksLikeChordPro(text) {
    return /\{\s*(title|t|artist|start_of_\w+|soc|sov)\s*[:}]/i.test(text) || /\[[A-H][^\]\s]{0,8}\][a-zäöüß]/i.test(text);
  }

  global.ChordPro = { parse, parseSegments, fromChordsOverText, looksLikeChordPro, isChordLine };
  if (typeof module !== 'undefined') module.exports = global.ChordPro;
})(typeof window !== 'undefined' ? window : globalThis);
