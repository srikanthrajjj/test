// Synthesised sounds: classic single-cylinder "thump" engine, city ambience, horns, camera shutter, coins, crash.
export const sfx = (() => {
  let ctx = null, master = null, noise = null, eng = null, muted = false;
  const env = (g, t, a, peak, dec) => { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec); };
  const tone = (type, f0, f1, dur, peak, delay = 0) => {
    if (!ctx) return; const t = ctx.currentTime + delay;
    const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    env(g, t, 0.006, peak, dur); o.connect(g).connect(master); o.start(t); o.stop(t + dur + 0.05);
  };
  const burst = (type, freq, q, dur, peak, delay = 0) => {
    if (!ctx) return; const t = ctx.currentTime + delay;
    const n = ctx.createBufferSource(); n.buffer = noise;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); env(g, t, 0.004, peak, dur); n.connect(f).connect(g).connect(master); n.start(t); n.stop(t + dur + 0.05);
  };
  return {
    init() {
      if (ctx) { ctx.resume(); return; }
      try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return; }
      master = ctx.createGain(); master.gain.value = muted ? 0 : 0.85; master.connect(ctx.destination);
      noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      // city ambience
      const amb = ctx.createBufferSource(); amb.buffer = noise; amb.loop = true;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
      const ag = ctx.createGain(); ag.gain.value = 0.05; amb.connect(lp).connect(ag).connect(master); amb.start();
      // engine: low sawtooth chopped by a pulse = single-cylinder thump
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 48;
      const o2 = ctx.createOscillator(); o2.type = 'square'; o2.frequency.value = 96;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 420; f.Q.value = 3;
      const chop = ctx.createGain(); chop.gain.value = 0.5;
      const lfo = ctx.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 9;
      const lfoG = ctx.createGain(); lfoG.gain.value = 0.45; lfo.connect(lfoG).connect(chop.gain);
      const eg = ctx.createGain(); eg.gain.value = 0;
      const o2g = ctx.createGain(); o2g.gain.value = 0.25;
      o.connect(f); o2.connect(o2g).connect(f); f.connect(chop).connect(eg).connect(master);
      o.start(); o2.start(); lfo.start();
      eng = { o, o2, f, lfo, eg };
    },
    setMuted(m) { muted = m; if (master) master.gain.value = m ? 0 : 0.85; },
    isMuted() { return muted; },
    suspend() { ctx?.suspend(); },
    resume() { ctx?.resume(); },
    engine(speed01, on) {
      if (!eng) return; const t = ctx.currentTime;
      eng.eg.gain.setTargetAtTime(on ? 0.16 : 0, t, 0.15);
      eng.o.frequency.setTargetAtTime(42 + speed01 * 38, t, 0.2);
      eng.o2.frequency.setTargetAtTime(84 + speed01 * 76, t, 0.2);
      eng.lfo.frequency.setTargetAtTime(7 + speed01 * 9, t, 0.2);
      eng.f.frequency.setTargetAtTime(300 + speed01 * 500, t, 0.2);
    },
    coin() { tone('sine', 1320, 1320, 0.09, 0.16); tone('sine', 1760, 1760, 0.14, 0.13, 0.05); },
    shutter() { burst('highpass', 3000, 0.7, 0.03, 0.35); burst('bandpass', 1400, 2, 0.05, 0.25, 0.07); },
    whoosh() { burst('bandpass', 800, 0.8, 0.3, 0.3); },
    honk(kind = 0) {
      const f = [410, 520, 300][kind % 3];
      for (const k of [0, 0.18]) { tone('square', f, f, 0.14, 0.06, k); tone('square', f * 1.26, f * 1.26, 0.14, 0.05, k); }
    },
    bump() { tone('sine', 110, 50, 0.18, 0.5); burst('lowpass', 300, 0.5, 0.12, 0.3); },
    jump() { burst('bandpass', 600, 0.6, 0.18, 0.15); },
    crash() { burst('lowpass', 900, 0.4, 0.7, 0.8); tone('sine', 80, 30, 0.5, 0.7); for (let i = 0; i < 5; i++) tone('triangle', 2000 + Math.random() * 2500, 1800, 0.12, 0.05, 0.05 + i * 0.05); },
    cheer() { burst('bandpass', 700, 0.5, 2.2, 0.35); for (let i = 0; i < 3; i++) tone('sine', 660 * (1 + i * 0.25), 660 * (1 + i * 0.25), 0.18, 0.12, i * 0.12); },
    siren() { for (let i = 0; i < 4; i++) { tone('sine', 700, 1000, 0.25, 0.08, i * 0.5); tone('sine', 1000, 700, 0.25, 0.08, i * 0.5 + 0.25); } },
  };
})();
