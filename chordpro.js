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

  global.ChordPro = { parse, parseSegments };
  if (typeof module !== 'undefined') module.exports = global.ChordPro;
})(typeof window !== 'undefined' ? window : globalThis);
