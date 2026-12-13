// Tiny synthesised sound kit: no audio files, works offline.
export const sfx = (() => {
  let ctx = null, noise = null, crowd = null, master = null;
  const env = (g, t, a, peak, dec) => { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec); };
  const osc = (type, f0, f1, dur, peak, t0 = 0) => {
    if (!ctx) return; const t = ctx.currentTime + t0;
    const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    env(g, t, 0.005, peak, dur); o.connect(g).connect(master); o.start(t); o.stop(t + dur + 0.05);
  };
  const burst = (type, freq, q, dur, peak) => {
    if (!ctx) return; const t = ctx.currentTime;
    const n = ctx.createBufferSource(); n.buffer = noise;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); env(g, t, 0.01, peak, dur); n.connect(f).connect(g).connect(master); n.start(t); n.stop(t + dur + 0.05);
  };
  return {
    init() {
      if (ctx) { ctx.resume(); return; }
      try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return; }
      master = ctx.createGain(); master.gain.value = 0.9; master.connect(ctx.destination);
      noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource(); src.buffer = noise; src.loop = true;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 520; bp.Q.value = 0.6;
      crowd = ctx.createGain(); crowd.gain.value = 0.045; src.connect(bp).connect(crowd).connect(master); src.start();
    },
    suspend() { ctx?.suspend(); },
    resume() { ctx?.resume(); },
    boing() { osc('sine', 260 + Math.random() * 60, 720, 0.16, 0.22); },
    kick(perfect) { osc('sine', 160, 45, 0.15, perfect ? 0.9 : 0.55); burst('highpass', 1800, 0.7, 0.05, 0.25); if (perfect) burst('bandpass', 900, 0.4, 0.4, 0.3); },
    bump(s) { if (s > 2) osc('sine', 120, 60, 0.08, Math.min(0.4, s * 0.05)); },
    bonk() { osc('square', 520, 180, 0.12, 0.12); osc('sine', 900, 300, 0.1, 0.12); },
    post() { for (const f of [620, 1380, 2210]) osc('sine', f, f * 0.98, 0.6, 0.12); },
    beep(hi) { osc('square', hi ? 880 : 520, hi ? 880 : 520, hi ? 0.35 : 0.12, 0.12); },
    whistle() {
      if (!ctx) return; const t = ctx.currentTime;
      const o = ctx.createOscillator(), lfo = ctx.createOscillator(), lg = ctx.createGain(), g = ctx.createGain();
      o.frequency.value = 2900; lfo.frequency.value = 28; lg.gain.value = 120; lfo.connect(lg).connect(o.frequency);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.1, t + 0.02); g.gain.setValueAtTime(0.1, t + 0.35); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
      o.connect(g).connect(master); o.start(t); lfo.start(t); o.stop(t + 0.45); lfo.stop(t + 0.45);
    },
    roar() {
      if (!ctx) return; const t = ctx.currentTime;
      const n = ctx.createBufferSource(); n.buffer = noise; n.loop = true;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 700; bp.Q.value = 0.5;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t + 3.2);
      n.connect(bp).connect(g).connect(master); n.start(t); n.stop(t + 3.3);
    },
    laugh() { for (let i = 0; i < 4; i++) osc('triangle', 420 - i * 25, 300 - i * 20, 0.09, 0.08, i * 0.13); },
  };
})();
