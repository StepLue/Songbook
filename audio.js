// Mikrofon: Stimmgerät (Tonhöhe) und Akkorderkennung (Chroma)
(function (global) {
  'use strict';

  let ctx = null, stream = null, pitchAn = null, specAn = null;
  let timeBuf = null, freqBuf = null;

  // Wichtig fürs iPad: Der AudioContext muss direkt im Antippen entstehen und
  // fortgesetzt werden – erst danach darf auf die Mikrofonfreigabe gewartet werden.
  function start() {
    if (ctx && stream) return Promise.resolve();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return Promise.reject(new Error('Dieser Browser erlaubt keinen Mikrofonzugriff.'));
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!ctx) ctx = new AC();
    const resumed = ctx.resume().catch(() => {});
    return navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
    }).then(s => {
      stream = s;
      const src = ctx.createMediaStreamSource(stream);
      pitchAn = ctx.createAnalyser();
      pitchAn.fftSize = 4096;
      specAn = ctx.createAnalyser();
      specAn.fftSize = 16384;
      specAn.smoothingTimeConstant = 0.5;
      // stumm an den Ausgang hängen, damit Safari die Analyse sicher laufen lässt
      const mute = ctx.createGain();
      mute.gain.value = 0;
      src.connect(pitchAn);
      src.connect(specAn);
      pitchAn.connect(mute);
      mute.connect(ctx.destination);
      timeBuf = new Float32Array(pitchAn.fftSize);
      freqBuf = new Float32Array(specAn.frequencyBinCount);
      return Promise.race([resumed, new Promise(r => setTimeout(r, 800))]);
    }).catch(e => { stop(); throw e; });
  }

  // Fortsetzen nach Unterbrechung (z. B. App gewechselt) – muss aus einem Antippen kommen
  function resume() { if (ctx) return ctx.resume().catch(() => {}); return Promise.resolve(); }
  const contextState = () => ctx ? ctx.state : 'closed';

  // Eingangspegel 0–1 (für die Anzeige)
  function level() {
    if (!pitchAn) return 0;
    pitchAn.getFloatTimeDomainData(timeBuf);
    let rms = 0;
    for (let i = 0; i < timeBuf.length; i++) rms += timeBuf[i] * timeBuf[i];
    return Math.sqrt(rms / timeBuf.length);
  }

  function stop() {
    if (stream) stream.getTracks().forEach(t => t.stop());
    if (ctx) ctx.close().catch(() => {});
    ctx = stream = pitchAn = specAn = null;
  }

  const running = () => !!(ctx && stream);

  // ---------- Tonhöhe (YIN) ----------
  function pitch() {
    if (!pitchAn) return null;
    pitchAn.getFloatTimeDomainData(timeBuf);
    const sr = ctx.sampleRate;
    let rms = 0;
    for (let i = 0; i < timeBuf.length; i++) rms += timeBuf[i] * timeBuf[i];
    rms = Math.sqrt(rms / timeBuf.length);
    if (rms < 0.003) return null; // zu leise

    const minLag = Math.floor(sr / 1100), maxLag = Math.floor(sr / 65);
    const W = timeBuf.length - maxLag;
    const d = new Float32Array(maxLag + 1);
    for (let tau = 1; tau <= maxLag; tau++) {
      let sum = 0;
      for (let i = 0; i < W; i++) {
        const diff = timeBuf[i] - timeBuf[i + tau];
        sum += diff * diff;
      }
      d[tau] = sum;
    }
    // kumulativ normierte Differenz
    let run = 0, tauEst = -1;
    const cmnd = new Float32Array(maxLag + 1);
    cmnd[0] = 1;
    for (let tau = 1; tau <= maxLag; tau++) {
      run += d[tau];
      cmnd[tau] = run ? d[tau] * tau / run : 1;
    }
    for (let tau = minLag; tau <= maxLag; tau++) {
      if (cmnd[tau] < 0.12) {
        while (tau + 1 <= maxLag && cmnd[tau + 1] < cmnd[tau]) tau++;
        tauEst = tau;
        break;
      }
    }
    if (tauEst < 0) return null;
    // parabolische Verfeinerung
    let better = tauEst;
    if (tauEst > 1 && tauEst < maxLag) {
      const a = cmnd[tauEst - 1], b = cmnd[tauEst], c = cmnd[tauEst + 1];
      const den = a + c - 2 * b;
      if (den) better = tauEst + (a - c) / (2 * den);
    }
    return { freq: sr / better, clarity: 1 - cmnd[tauEst], rms };
  }

  // ---------- Akkorderkennung ----------
  const TYPES = [
    { suffix: '', iv: [0, 4, 7], prior: 1.0 },
    { suffix: 'm', iv: [0, 3, 7], prior: 1.0 },
    { suffix: '7', iv: [0, 4, 7, 10], prior: 0.97 },
    { suffix: 'm7', iv: [0, 3, 7, 10], prior: 0.96 },
    { suffix: 'maj7', iv: [0, 4, 7, 11], prior: 0.95 },
    { suffix: 'sus2', iv: [0, 2, 7], prior: 0.93 },
    { suffix: 'sus4', iv: [0, 5, 7], prior: 0.93 },
    { suffix: 'dim', iv: [0, 3, 6], prior: 0.9 }
  ];
  // Obertöne: 1, 2, 3 (Quinte), 4, 5 (Terz), 6 (Quinte)
  const HARM = [[0, 1], [0, 0.7], [7, 0.5], [0, 0.35], [4, 0.25], [7, 0.18]];

  const TEMPLATES = [];
  for (let root = 0; root < 12; root++) {
    for (const t of TYPES) {
      const v = new Float32Array(12);
      for (const i of t.iv) for (const [h, w] of HARM) v[(root + i + h) % 12] += w;
      let n = 0; for (let k = 0; k < 12; k++) n += v[k] * v[k];
      n = Math.sqrt(n);
      for (let k = 0; k < 12; k++) v[k] /= n;
      TEMPLATES.push({ root, suffix: t.suffix, prior: t.prior, v });
    }
  }

  let chromaAvg = new Float32Array(12);
  function resetChroma() { chromaAvg = new Float32Array(12); }

  function chroma(a4) {
    if (!specAn) return null;
    specAn.getFloatFrequencyData(freqBuf);
    const sr = ctx.sampleRate, n = specAn.fftSize;
    const c = new Float32Array(12);
    let energy = 0;
    for (let i = 1; i < freqBuf.length; i++) {
      const f = i * sr / n;
      if (f < 70) continue;
      if (f > 1800) break;
      const mag = Math.pow(10, freqBuf[i] / 20);
      // nur lokale Spitzen zählen
      if (freqBuf[i] < freqBuf[i - 1] || freqBuf[i] < freqBuf[i + 1]) continue;
      const midi = 69 + 12 * Math.log2(f / a4);
      const near = Math.round(midi);
      if (Math.abs(midi - near) > 0.4) continue;
      const w = f < 300 ? 1.0 : 0.8;
      c[((near % 12) + 12) % 12] += mag * w;
      energy += mag;
    }
    return { c, energy };
  }

  // Liefert die besten Akkorde (Wurzel als Tonhöhe 0–11, englischer Zusatz)
  function detectChord(a4) {
    const ch = chroma(a4 || 440);
    if (!ch) return null;
    if (ch.energy < 0.02) {
      for (let k = 0; k < 12; k++) chromaAvg[k] *= 0.9;
      return { silent: true, chroma: chromaAvg };
    }
    let n = 0; for (let k = 0; k < 12; k++) n += ch.c[k] * ch.c[k];
    n = Math.sqrt(n) || 1;
    for (let k = 0; k < 12; k++) chromaAvg[k] = chromaAvg[k] * 0.75 + (ch.c[k] / n) * 0.25;
    let m = 0; for (let k = 0; k < 12; k++) m += chromaAvg[k] * chromaAvg[k];
    m = Math.sqrt(m) || 1;
    const scored = TEMPLATES.map(t => {
      let s = 0; for (let k = 0; k < 12; k++) s += t.v[k] * chromaAvg[k] / m;
      return { root: t.root, suffix: t.suffix, score: s * t.prior };
    }).sort((a, b) => b.score - a.score);
    return { silent: false, best: scored.slice(0, 3), chroma: chromaAvg };
  }

  global.AudioTools = { start, stop, running, pitch, detectChord, resetChroma, resume, contextState, level };
})(window);
