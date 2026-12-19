export const names = ["Kick", "Snare", "Hat", "Bass"];
export function synth(c, rows, bpm, bars = 4) {
  const step = 15 / bpm,
    b = c.createBuffer(
      1,
      Math.ceil(c.sampleRate * step * 16 * bars),
      c.sampleRate,
    ),
    a = b.getChannelData(0);
  rows.forEach((row, k) =>
    row.forEach((on, j) => {
      if (!on) return;
      for (let bar = 0; bar < bars; bar++) {
        const start = Math.round((bar * 16 + j) * step * c.sampleRate);
        let last = 0;
        for (let i = 0; i < c.sampleRate * 0.38 && i + start < a.length; i++) {
          const t = i / c.sampleRate,
            n = Math.random() * 2 - 1;
          const f = [55, 65.406, 49, 41.203][bar % 4];
          a[i + start] += [
            0.72 *
              Math.sin(2 * Math.PI * (48 * t + 2 * (1 - Math.exp(-65 * t)))) *
              Math.exp(-13 * t),
            (0.32 * n + 0.2 * Math.sin(1170 * t)) * Math.exp(-20 * t),
            0.13 * (n - last) * Math.exp(-56 * t),
            0.33 *
              Math.sin(2 * Math.PI * f * t) *
              Math.min(1, t * 160) *
              Math.exp(-6 * t),
          ][k];
          last = n;
        }
      }
    }),
  );
  return b;
}
export function instrument(c, out, n, v, start, end) {
  const osc = c.createOscillator(),
    g = c.createGain();
  osc.type = "triangle";
  osc.frequency.value = 440 * 2 ** ((n - 69) / 12);
  g.gain.setValueAtTime(0, start);
  g.gain.linearRampToValueAtTime(v * 0.33, start + 0.008);
  osc.connect(g).connect(out);
  osc.start(start);
  function release(t) {
    g.gain.setTargetAtTime(0, t, 0.03);
    osc.stop(t + 0.18);
  }
  if (end != null) release(end);
  return release;
}
