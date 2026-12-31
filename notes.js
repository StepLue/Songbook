// Handschriftliche Notizen und Markierungen über dem Songtext (Apple Pencil / Finger)
// Striche werden an der Textzeile verankert, damit sie bei anderer Schriftgröße
// oder Umbruch ungefähr mitwandern.
(function (global) {
  'use strict';

  const ANCHORS = '.line, .translation, .comment, .spacer, .tab, .section > .label';

  function attach(container, strokes, onChange) {
    container.classList.add('notesHost');
    const canvas = document.createElement('canvas');
    canvas.className = 'notesCanvas';
    container.appendChild(canvas);
    const g = canvas.getContext('2d');

    const state = {
      active: false, tool: 'pen', color: '#d32f2f', fingerDraw: false,
      current: null, undo: [], scrollY: null
    };

    const anchors = () => [...container.querySelectorAll(ANCHORS)];
    const fontPx = () => parseFloat(getComputedStyle(container).fontSize) || 20;
    const crect = () => container.getBoundingClientRect();

    function anchorBox(el, cr) {
      const r = el.getBoundingClientRect();
      return { x: r.left - cr.left, y: r.top - cr.top, h: r.height };
    }

    // Stift-Einstellungen
    function style(tool, color) {
      if (tool === 'marker') return { color: '#ffd600', width: 0.9, alpha: 0.38 };
      return { color, width: 0.13, alpha: 1 };
    }

    function strokeToPx(s, list, cr, fp) {
      const el = list[s.a];
      let ox = 0, oy = 0;
      if (el) { const b = anchorBox(el, cr); ox = b.x; oy = b.y; }
      else if (s.fy !== undefined) { oy = s.fy * fp; }
      return s.p.map(([x, y]) => [ox + x * fp, oy + y * fp]);
    }

    function resize() {
      const w = container.scrollWidth, h = container.scrollHeight;
      const dpr = window.devicePixelRatio || 1;
      canvas.style.width = w + 'px';
      canvas.style.height = h + 'px';
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      redraw();
    }

    function drawPath(pts, st, fp) {
      if (!pts.length) return;
      g.save();
      g.globalAlpha = st.alpha;
      g.strokeStyle = st.color;
      g.lineWidth = st.width * fp;
      g.lineCap = 'round';
      g.lineJoin = 'round';
      if (st.alpha < 1) g.globalCompositeOperation = 'multiply';
      g.beginPath();
      g.moveTo(pts[0][0], pts[0][1]);
      if (pts.length === 1) g.lineTo(pts[0][0] + 0.1, pts[0][1]);
      for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
      g.stroke();
      g.restore();
    }

    function redraw() {
      const cr = crect(), list = anchors(), fp = fontPx();
      g.clearRect(0, 0, canvas.width, canvas.height);
      for (const s of strokes) drawPath(strokeToPx(s, list, cr, fp), style(s.t, s.c), fp);
      if (state.current) drawPath(state.current.pts, style(state.current.t, state.current.c), fp);
    }

    function localPoint(e) {
      const cr = crect();
      return [e.clientX - cr.left, e.clientY - cr.top];
    }

    function nearestAnchor(y, list, cr) {
      let best = -1, bestD = Infinity;
      list.forEach((el, i) => {
        const b = anchorBox(el, cr);
        const d = y < b.y ? b.y - y : y > b.y + b.h ? y - (b.y + b.h) : 0;
        if (d < bestD) { bestD = d; best = i; }
      });
      return best;
    }

    function finishStroke() {
      const cur = state.current;
      state.current = null;
      if (!cur || !cur.pts.length) return;
      const cr = crect(), list = anchors(), fp = fontPx();
      const a = nearestAnchor(cur.pts[0][1], list, cr);
      let ox = 0, oy = 0;
      if (a >= 0) { const b = anchorBox(list[a], cr); ox = b.x; oy = b.y; }
      const s = {
        t: cur.t, c: cur.c, a,
        fy: oy / fp,
        p: cur.pts.map(([x, y]) => [+((x - ox) / fp).toFixed(3), +((y - oy) / fp).toFixed(3)])
      };
      strokes.push(s);
      state.undo.push({ type: 'add', stroke: s });
      onChange();
      redraw();
    }

    function eraseAt(pt) {
      const cr = crect(), list = anchors(), fp = fontPx();
      const r = Math.max(12, fp * 0.6);
      for (let i = strokes.length - 1; i >= 0; i--) {
        const pts = strokeToPx(strokes[i], list, cr, fp);
        if (pts.some(([x, y]) => Math.hypot(x - pt[0], y - pt[1]) < r)) {
          const [s] = strokes.splice(i, 1);
          state.undo.push({ type: 'del', stroke: s, index: i });
          onChange(); redraw();
          return;
        }
      }
    }

    // ---------- Eingabe ----------
    let pointerId = null;
    canvas.addEventListener('pointerdown', e => {
      if (!state.active) return;
      const drawing = e.pointerType !== 'touch' || state.fingerDraw;
      pointerId = e.pointerId;
      canvas.setPointerCapture(e.pointerId);
      e.preventDefault();
      if (!drawing) { state.scrollY = e.clientY; return; }
      const pt = localPoint(e);
      if (state.tool === 'eraser') { eraseAt(pt); return; }
      state.current = { t: state.tool, c: state.color, pts: [pt] };
      redraw();
    });
    canvas.addEventListener('pointermove', e => {
      if (!state.active || e.pointerId !== pointerId) return;
      e.preventDefault();
      if (state.scrollY !== null) {
        window.scrollBy(0, state.scrollY - e.clientY);
        state.scrollY = e.clientY;
        return;
      }
      const pt = localPoint(e);
      if (state.tool === 'eraser') { if (e.buttons || e.pressure) eraseAt(pt); return; }
      if (state.current) {
        const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
        for (const ev of evs) state.current.pts.push(localPoint(ev));
        redraw();
      }
    });
    const end = e => {
      if (e.pointerId !== pointerId) return;
      pointerId = null;
      state.scrollY = null;
      if (state.current) finishStroke();
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);

    const ro = new ResizeObserver(() => resize());
    ro.observe(container);
    resize();

    return {
      setActive(on) {
        state.active = on;
        canvas.classList.toggle('active', on);
      },
      setTool(t) { state.tool = t; },
      setColor(c) { state.color = c; state.tool = 'pen'; },
      setFingerDraw(on) { state.fingerDraw = on; },
      get fingerDraw() { return state.fingerDraw; },
      get tool() { return state.tool; },
      get color() { return state.color; },
      undo() {
        const u = state.undo.pop();
        if (!u) return;
        if (u.type === 'add') { const i = strokes.indexOf(u.stroke); if (i >= 0) strokes.splice(i, 1); }
        else if (u.type === 'clear') strokes.push(...u.list);
        else strokes.splice(Math.min(u.index, strokes.length), 0, u.stroke);
        onChange(); redraw();
      },
      clear() {
        if (!strokes.length) return;
        state.undo.push({ type: 'clear', list: strokes.splice(0, strokes.length) });
        onChange(); redraw();
      },
      redraw: resize,
      destroy() { ro.disconnect(); canvas.remove(); }
    };
  }

  global.Notes = { attach };
})(window);
