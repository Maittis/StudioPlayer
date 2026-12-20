export const names = [
  "Sub-bass",
  "Bass",
  "Low-mid",
  "High-mid",
  "Presence",
  "Air",
];
export const splits = [60, 250, 1000, 4000, 9000];
export const paint = [
  "#ffbb69",
  "#ffd87f",
  "#73e6c2",
  "#73caff",
  "#baa4ff",
  "#ff95bb",
];
export function edges(s) {
  const f = splits.map((v, i) => Number(s["split" + i] ?? v));
  return f.every((v, i) => v >= 30 && v <= 16000 && (!i || v > f[i - 1]))
    ? f
    : [...splits];
}
// Self-contained so offline renders and the audio worklet run identical filters.
export function six(rate) {
  const left = new Float64Array(5),
    right = new Float64Array(5),
    min = new Float64Array(6).fill(1);
  let bands,
    keyed,
    bassL = 0,
    bassR = 0,
    envelope = 0;
  const attack = 1 - Math.exp(-1 / (rate * 0.005)),
    release = 1 - Math.exp(-1 / (rate * 0.14));
  // One stereo biquad per enabled band. Mix the rejected signal back in
  // proportion to the requested depth, optionally keyed by sub + bass.
  function cleanup(cfg, previous) {
    if (!cfg?.enabled) return null;
    const hz = Math.min(rate * 0.49, Math.max(20, cfg.hz));
    const angle = (2 * Math.PI * hz) / rate,
      cos = Math.cos(angle);
    const bell = cfg.mode === "notch";
    const highpass = cfg.mode === "lowCut";
    const q = bell
      ? Math.max(0.25, Math.min(100, hz / cfg.width))
      : Math.SQRT1_2;
    const alpha = Math.sin(angle) / (2 * q),
      norm = 1 / (1 + alpha);
    const b0 = norm * (bell ? 1 : (1 + (highpass ? cos : -cos)) / 2);
    const b1 = bell ? -2 * cos * norm : (highpass ? -2 : 2) * b0;
    const a1 = -2 * cos * norm,
      a2 = (1 - alpha) * norm;
    const state = previous?.state ?? new Float64Array(4);
    return {
      state,
      depth: 1 - 10 ** (-cfg.depth / 20),
      trigger: cfg.keyed ? 10 ** (cfg.threshold / 20) : 0,
      filter(x, j) {
        const y = b0 * x + state[j];
        state[j] = b1 * x - a1 * y + state[j + 1];
        state[j + 1] = b0 * x - a2 * y;
        return y;
      },
    };
  }
  function configure(s) {
    if (!s.multi) {
      bands = null;
      bassL = bassR = envelope = 0;
      left.fill(0);
      right.fill(0);
      return;
    }
    const solo = Array.from({ length: 6 }, (_, i) => s["soloBand" + i]).some(
      Boolean,
    );
    bands = Array.from({ length: 6 }, (_, i) => {
      const w = Math.tan(Math.PI * Math.min(0.49, s["split" + i] / rate));
      return {
        k: i === 5 ? 1 : w / (1 + w),
        clean: cleanup(s["cleanBand" + i], bands?.[i].clean),
        env: bands?.[i].env ?? 0,
        attack: 1 - Math.exp(-1000 / (rate * s["attackBand" + i])),
        release: 1 - Math.exp(-1000 / (rate * s["releaseBand" + i])),
        limit: 10 ** (s["threshold" + i] / 20),
        exponent: 1 / s["ratio" + i] - 1,
        width: (s["image" + i] ?? 100) / 100,
        trim: 10 ** (s["trim" + i] / 20),
        bypass: s["bypassBand" + i],
        silent: s["muteBand" + i] || (solo && !s["soloBand" + i]),
      };
    });
    keyed = bands.some((b) => b.clean?.trigger);
    if (!keyed) bassL = bassR = envelope = 0;
  }
  function process(l, r, L, R, start = 0, end = l.length) {
    if (!bands) {
      L.set(l);
      R.set(r);
      return;
    }
    for (let n = start; n < end; n++) {
      const x = l[n],
        y = r[n];
      let prevL = 0,
        prevR = 0,
        outL = 0,
        outR = 0;
      for (let i = 0; i < 6; i++) {
        const b = bands[i];
        let lo = x,
          ro = y;
        // Differences of adjacent bilinear low passes telescope to the dry signal.
        if (i < 5) {
          const dl = b.k * (x - left[i]),
            dr = b.k * (y - right[i]);
          lo = left[i] + dl;
          ro = right[i] + dr;
          left[i] = lo + dl;
          right[i] = ro + dr;
        }
        // The second crossover already contains the sum of sub and bass.
        // A second low pass reduces false triggering by higher harmonics.
        if (keyed && i === 1) {
          const dl = b.k * (lo - bassL),
            dr = b.k * (ro - bassR);
          const level = Math.max(Math.abs(bassL + dl), Math.abs(bassR + dr));
          bassL += 2 * dl;
          bassR += 2 * dr;
          envelope +=
            (level - envelope) * (level > envelope ? attack : release);
        }
        let a = lo - prevL,
          c = ro - prevR;
        prevL = lo;
        prevR = ro;
        const cut = b.clean;
        if (cut) {
          // Run even when bypassed so re-enabling has a warm filter state.
          const amount = b.bypass
            ? 0
            : cut.depth *
              (cut.trigger
                ? Math.min(1, Math.max(0, envelope / cut.trigger - 1))
                : 1);
          a += amount * (cut.filter(a, 0) - a);
          c += amount * (cut.filter(c, 2) - c);
        }
        const peak = Math.max(Math.abs(a), Math.abs(c));
        b.env += (peak - b.env) * (peak > b.env ? b.attack : b.release);
        if (b.silent) continue;
        const g =
          b.bypass || b.env <= b.limit
            ? 1
            : Math.max(0.0316227766, (b.env / b.limit) ** b.exponent);
        min[i] = Math.min(min[i], g);
        const gain = b.bypass ? 1 : g * b.trim;
        const extra = b.bypass ? 0 : (a - c) * 0.5 * (b.width - 1);
        outL += (a + extra) * gain;
        outR += (c - extra) * gain;
      }
      L[n] = outL;
      R[n] = outR;
    }
  }
  function read() {
    const values = Array.from(min, (v) => Math.max(0, -20 * Math.log10(v)));
    min.fill(1);
    return values;
  }
  return { configure, process, read };
}
