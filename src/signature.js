export const units = [
  [
    "tube",
    "Valve compressor",
    "Linked soft-knee gain control with asymmetric saturation.",
    [
      ["valveThreshold", "Threshold dB", -42, 0, 1, -18],
      ["valveRatio", "Ratio", 1, 6, 0.1, 2],
      ["valveDrive", "Drive %", 0, 100, 1, 20],
    ],
  ],
  [
    "tape",
    "Tape saturation",
    "Rounds peaks with a soft magnetic curve and adjustable treble damping.",
    [
      ["tapeDrive", "Drive %", 0, 100, 1, 35],
      ["damping", "Damping %", 0, 100, 1, 20],
      ["tapeMix", "Blend %", 0, 100, 1, 50],
    ],
  ],
  [
    "exciter",
    "Harmonic exciter",
    "Mixes high-frequency harmonics back into the original.",
    [
      ["brightHz", "Crossover Hz", 1500, 10000, 100, 4000],
      ["spark", "Amount %", 0, 100, 1, 25],
    ],
  ],
  [
    "enhance",
    "Bass enhancer",
    "Adds weight and low-order harmonics below the crossover.",
    [
      ["weightHz", "Crossover Hz", 50, 220, 5, 110],
      ["weightDb", "Weight dB", 0, 6, 0.1, 1.5],
      ["overtone", "Harmonics %", 0, 100, 1, 20],
    ],
  ],
  [
    "clarity",
    "Vocal clarity",
    "Lifts quiet center presence and backs off as it gets loud. Also affects centered instruments.",
    [
      ["voiceHz", "Center Hz", 1200, 4500, 50, 2400],
      ["liftDb", "Lift dB", 0, 6, 0.1, 2],
      ["guardDb", "Guard dB", -48, -6, 1, -24],
    ],
  ],
  [
    "tpEnabled",
    "Transparent limiter",
    "Final lookahead true-peak stage. Enabling here turns off soft clipping and the sample limiter.",
    [
      ["tpCeiling", "Ceiling dB", -12, 0, 0.1, -1],
      ["tpLook", "Lookahead ms", 1, 20, 1, 5],
      ["tpRelease", "Release ms", 10, 500, 5, 100],
    ],
  ],
];
export function characterDefaults() {
  const out = {};
  for (const [key, , , fields] of units) {
    out[key] = false;
    for (const [id, , , , , value] of fields) out[id] = value;
  }
  return out;
}
// Shared by worklets, older WebViews and offline rendering. No per-sample allocations.
export function character(rate) {
  const alpha = (hz) => 1 - Math.exp((-2 * Math.PI * hz) / rate);
  const amp = (db) => 10 ** (db / 20);
  const attack = alpha(14),
    release = alpha(1.2),
    head = alpha(7200),
    dc = alpha(12);
  let s,
    drive,
    weightGain,
    treble,
    low,
    body,
    top,
    guard,
    lift,
    tapeGain,
    tapeMix,
    damp,
    bias,
    env = 0,
    vEnv = 0,
    upper = 0,
    lower = 0;
  const channels = [0, 1].map(() => ({ mag: 0, bass: 0, bright: 0, bias: 0 }));
  function configure(next) {
    s = next;
    drive = 1 + s.valveDrive * 0.035;
    bias = 0.12;
    weightGain = amp(s.weightDb) - 1;
    low = alpha(s.weightHz);
    treble = alpha(s.brightHz);
    body = alpha(s.voiceHz * 0.68);
    top = alpha(s.voiceHz * 1.5);
    guard = amp(s.guardDb);
    lift = amp(s.liftDb) - 1;
    tapeGain = 1 + s.tapeDrive * 0.045;
    tapeMix = s.tapeMix / 100;
    damp = s.damping / 100;
  }
  function color(x, ch) {
    if (s.tube && s.valveDrive) {
      const nonlinear =
        (Math.tanh(drive * x + bias) - Math.tanh(bias)) /
        (drive * (1 - Math.tanh(bias) ** 2));
      ch.bias += dc * (nonlinear - ch.bias);
      x += ((nonlinear - ch.bias - x) * s.valveDrive) / 100;
    }
    if (s.tape && tapeMix) {
      const sat = Math.tanh(x * tapeGain) / tapeGain;
      ch.mag += head * (sat - ch.mag);
      x += tapeMix * (sat + damp * (ch.mag - sat) - x);
    }
    if (s.enhance) {
      ch.bass += low * (x - ch.bass);
      x +=
        weightGain * ch.bass +
        ((ch.bass - Math.tanh(4 * ch.bass) / 4) * s.overtone) / 100;
    }
    if (s.exciter) {
      ch.bright += treble * (x - ch.bright);
      const hi = x - ch.bright;
      x += ((hi - Math.tanh(8 * hi) / 8) * s.spark) / 100;
    }
    return x;
  }
  function process(l, r) {
    if (!(s.tube || s.tape || s.enhance || s.exciter || s.clarity)) return;
    for (let i = 0; i < l.length; i++) {
      let a = l[i],
        b = r[i];
      if (s.tube) {
        const peak = Math.max(Math.abs(a), Math.abs(b));
        env += (peak - env) * (peak > env ? attack : release);
        const over = 20 * Math.log10(env + 1e-12) - s.valveThreshold;
        const knee = over <= -3 ? 0 : over >= 3 ? over : (over + 3) ** 2 / 12;
        const g = amp(-knee * (1 - 1 / s.valveRatio));
        a *= g;
        b *= g;
      }
      a = color(a, channels[0]);
      b = color(b, channels[1]);
      if (s.clarity) {
        const center = (a + b) / 2;
        upper += top * (center - upper);
        lower += body * (center - lower);
        const band = upper - lower;
        vEnv +=
          (Math.abs(band) - vEnv) * (Math.abs(band) > vEnv ? attack : release);
        const add = (band * lift) / (1 + (vEnv / guard) ** 2);
        a += add;
        b += add;
      }
      l[i] = a;
      r[i] = b;
    }
  }
  return { configure, process };
}
