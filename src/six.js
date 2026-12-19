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
  let bands;
  function configure(s) {
    if (!s.multi) {
      bands = null;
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
        const a = lo - prevL,
          c = ro - prevR;
        prevL = lo;
        prevR = ro;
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
