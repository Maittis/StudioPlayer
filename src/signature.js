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
export const balanceFields = [
  ["balanceHP", "Rumble cut Hz", 0, 45, 1, 24],
  ["balanceMudHz", "Mud center Hz", 180, 480, 5, 300],
  ["balanceMud", "Max mud cut dB", 0, 6, 0.1, 2.5],
  ["balanceThreshold", "Mud trigger dBFS", -48, -12, 1, -32],
  ["balanceKick", "Kick punch dB", 0, 4, 0.1, 1.8],
  ["balanceBass", "Bass weight dB", 0, 4, 0.1, 1.2],
  ["balanceBassHz", "Bass center Hz", 45, 130, 1, 80],
  ["balanceVoice", "Vocal presence dB", 0, 3, 0.1, 0.8],
];
export const balanceDefaults = () =>
  Object.fromEntries(balanceFields.map(([id, , , , , v]) => [id, v]));
export const balancePresets = {
  Balanced: {},
  "Deep bass": {
    balanceHP: 20,
    balanceBassHz: 60,
    balanceBass: 2,
    balanceKick: 1.2,
    balanceMud: 2,
  },
  "Punchy kick": {
    balanceHP: 26,
    balanceKick: 3,
    balanceBass: 0.7,
    balanceBassHz: 85,
  },
  "Vocal forward": {
    balanceVoice: 1.6,
    balanceBass: 0.8,
    balanceKick: 1,
    balanceMud: 3,
  },
};
export function characterDefaults() {
  const out = {
    fullness: false,
    fullBass: 3,
    fullBody: 3.5,
    fullRound: 65,
    fullSpace: 12,
    balance: false,
    ...balanceDefaults(),
  };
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
  // Band-pass residuals keep the dry signal outside each working region.
  // Separate mid and side paths let us retain more centered low-mid body.
  function band(hz, q) {
    const w = (2 * Math.PI * hz) / rate,
      alpha = Math.sin(w) / (2 * q);
    const k = alpha / (1 + alpha),
      a1 = (-2 * Math.cos(w)) / (1 + alpha),
      a2 = (1 - alpha) / (1 + alpha);
    let z1 = 0,
      z2 = 0;
    return (x) => {
      const y = k * x + z1;
      z1 = z2 - a1 * y;
      z2 = -k * x - a2 * y;
      return y;
    };
  }
  const follow = (ms) => 1 - Math.exp(-1000 / (ms * rate));
  const snap = follow(2),
    hold = follow(32),
    sustain = follow(70),
    rise = follow(14),
    fall = follow(165);
  let balance;
  function configureBalance(cfg) {
    if (!cfg.balance) {
      balance = null;
      return;
    }
    const key = [cfg.balanceBassHz, cfg.balanceMudHz].join();
    if (balance?.key !== key) {
      const mudMid = band(cfg.balanceMudHz, 1.6),
        mudSide = band(cfg.balanceMudHz, 1.6);
      const weight = band(cfg.balanceBassHz, 1.15),
        kick = band(78, 1.05),
        voice = band(2550, 1.2);
      let fast = 0,
        slow = 0,
        mudLevel = 0;
      balance = {
        key,
        process(l, r) {
          for (let i = 0; i < l.length; i++) {
            let m = (l[i] + r[i]) * 0.5,
              side = (l[i] - r[i]) * 0.5;
            const midMud = mudMid(m),
              sideMud = mudSide(side);
            const energy = Math.max(Math.abs(midMud), Math.abs(sideMud));
            mudLevel += (energy - mudLevel) * (energy > mudLevel ? rise : fall);
            const over = Math.min(
              1,
              Math.max(0, (mudLevel - balance.threshold) / balance.threshold),
            );
            const cut = balance.cut * over;
            m -= midMud * cut * 0.65;
            side -= sideMud * cut;
            const hit = kick(m),
              level = Math.abs(hit);
            fast += (level - fast) * (level > fast ? snap : hold);
            slow += (level - slow) * sustain;
            const onset = Math.max(
              0,
              Math.min(1, (fast - 1.7 * slow) / (fast + 0.001)),
            );
            m +=
              weight(m) * balance.bass +
              hit * onset * balance.punch +
              voice(m) * balance.presence;
            l[i] = m + side;
            r[i] = m - side;
          }
        },
      };
    }
    balance.threshold = amp(cfg.balanceThreshold);
    balance.cut = 1 - amp(-cfg.balanceMud);
    balance.bass = amp(cfg.balanceBass) - 1;
    balance.punch = amp(cfg.balanceKick) - 1;
    balance.presence = amp(cfg.balanceVoice) - 1;
  }
  let full;
  function configure(next) {
    if (!next.fullness) full = null;
    else {
      if (!full) {
        const bass = band(65, 1.25),
          body = band(133, 1.3);
        // Keep the dry attack. Lift quieter bass tails and translate the
        // fundamental up an octave for speakers with limited low extension.
        const sustainGuard = band(100, 0.5),
          sustainBand = band(105, 1.05),
          isolate = band(70, 1.25),
          octave = band(145, 1.25),
          smooth = band(145, 1.25);
        let envelope = 0,
          bassPeak = 0;
        const catchPeak = follow(1),
          relax = follow(115);
        // First-order side shelf with unity DC gain. Side changes cancel in mono.
        const k = Math.tan((Math.PI * 500) / rate),
          b = 1 / (1 + k),
          a = (1 - k) / (1 + k);
        let prev = 0,
          high = 0;
        full = {
          process(l, r) {
            for (let i = 0; i < l.length; i++) {
              const mid = (l[i] + r[i]) / 2,
                side = (l[i] - r[i]) / 2;
              high = b * (side - prev) + a * high;
              prev = side;
              const low = bass(mid),
                core = sustainBand(sustainGuard(mid));
              const fundamental = isolate(low);
              envelope +=
                (Math.abs(core) - envelope) *
                (Math.abs(core) > envelope ? catchPeak : relax);
              bassPeak +=
                (Math.abs(fundamental) - bassPeak) *
                (Math.abs(fundamental) > bassPeak ? catchPeak : relax);
              // Squaring generates the second harmonic. Two bandpasses reject
              // DC and reduce intermodulation outside the upper bass range.
              const harmonic = smooth(
                octave((fundamental * fundamental) / (0.045 + bassPeak)),
              );
              const round =
                (core * 0.95) / (1 + envelope * 6) + harmonic * 0.85;
              const weight =
                low * full.bass + body(mid) * full.body + full.round * round;
              const space = high * full.space;
              l[i] += weight + space;
              r[i] += weight - space;
            }
          },
        };
      }
      full.bass = amp(next.fullBass) - 1;
      full.body = amp(next.fullBody) - 1;
      full.space = next.fullSpace / 100;
      full.round = (next.fullRound ?? 0) / 100;
    }
    configureBalance(next);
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
    balance?.process(l, r);
    full?.process(l, r);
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
