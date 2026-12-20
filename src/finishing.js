import { names, splits, six, edges } from "./six.js";
import { spectrum } from "./reference.js";

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const stages = [
  [
    "multi",
    "Multiband compression",
    "Solo a band to listen, then open Clean to cut spill or ringing before compression. Solo and mute are for monitoring only. Bypass also skips cleanup on export.",
    [
      ...names.flatMap((band, i) => [
        [
          "threshold" + i,
          band + " threshold dB",
          -48,
          0,
          1,
          [-20, -16, -18, -20, -24, -26][i],
        ],
        ["ratio" + i, band + " ratio", 1, 6, 0.1, 1.5],
        [
          "attackBand" + i,
          band + " attack ms",
          1,
          150,
          1,
          [35, 18, 12, 9, 5, 3][i],
        ],
        [
          "releaseBand" + i,
          band + " release ms",
          10,
          800,
          5,
          [250, 180, 140, 110, 90, 75][i],
        ],
        ["image" + i, band + " width %", 0, 200, 1, 100],
        ["trim" + i, band + " trim dB", -6, 6, 0.5, 0],
      ]),
    ],
  ],
  [
    "dynamic",
    "Dynamic EQ",
    "Cut only when energy in this band exceeds the threshold.",
    [
      ["dynHz", "Frequency Hz", 40, 16000, 10, 3200],
      ["dynQ", "Q", 0.5, 14, 0.5, 3],
      ["dynThreshold", "Threshold dB", -60, 0, 1, -30],
      ["dynMax", "Max cut dB", 0, 12, 0.5, 3],
    ],
  ],
  [
    "resonance",
    "Resonance suppression",
    "Detect up to four narrow peaks and attenuate them dynamically. Check sustained notes by ear.",
    [
      ["prominence", "Prominence dB", 6, 24, 1, 12],
      ["resMax", "Max cut dB", 0, 9, 0.5, 2.5],
    ],
  ],
  [
    "msEq",
    "Mid / side EQ",
    "Shape the center and stereo edges independently.",
    [
      ...["Mid", "Side"].flatMap((name, i) =>
        [120, 2500, 9000].map((hz, j) => [
          "ms" + i + j,
          name + " " + hz + " Hz",
          -6,
          6,
          0.5,
          0,
        ]),
      ),
    ],
  ],
];
export function finishingDefaults() {
  const settings = {};
  for (const [key, , , controls] of stages) {
    settings[key] = false;
    for (const [id, , , , , value] of controls) settings[id] = value;
  }
  splits.forEach((hz, i) => (settings["split" + i] = hz));
  names.forEach((_, i) => {
    settings["bypassBand" + i] = false;
    settings["cleanBand" + i] = null;
  });
  return settings;
}
export function toneFactory(rate) {
  const db = (x) => 10 ** (x / 20);
  // Constant-peak bandpass. Adding a scaled band to dry leaves other frequencies intact.
  function bandpass(rate, hz, q) {
    const w = 2 * Math.PI * Math.min(hz / rate, 0.46),
      alpha = Math.sin(w) / (2 * q);
    const b = alpha / (1 + alpha),
      a1 = (-2 * Math.cos(w)) / (1 + alpha),
      a2 = (1 - alpha) / (1 + alpha);
    let z1 = 0,
      z2 = 0;
    return (x) => {
      const y = b * x + z1;
      z1 = z2 - a1 * y;
      z2 = -b * x - a2 * y;
      return y;
    };
  }
  function compressor(rate, threshold, ratio, depth, attack, release) {
    const a = 1 - Math.exp(-1000 / (rate * attack)),
      r = 1 - Math.exp(-1000 / (rate * release)),
      floor = db(-depth),
      limit = db(threshold);
    let envelope = 0;
    return (l, right) => {
      const peak = Math.max(Math.abs(l), Math.abs(right));
      envelope += (peak - envelope) * (peak > envelope ? a : r);
      return envelope <= limit
        ? 1
        : Math.max(floor, (envelope / limit) ** (1 / ratio - 1));
    };
  }
  function reduceBand(hz, q, threshold, depth) {
    const left = bandpass(rate, hz, q),
      right = bandpass(rate, hz, q),
      gain = compressor(rate, threshold, 4, depth, 4, 110);
    return (l, r) => {
      for (let i = 0; i < l.length; i++) {
        const x = left(l[i]),
          y = right(r[i]),
          change = gain(x, y) - 1;
        l[i] += x * change;
        r[i] += y * change;
      }
    };
  }
  function midSide(s) {
    const filters = [0, 1].map((i) =>
      [120, 2500, 9000].map((hz, j) => {
        const filter = bandpass(rate, hz, 1),
          scale = db(s["ms" + i + j]) - 1;
        return (x) => x + scale * filter(x);
      }),
    );
    return (l, r) => {
      for (let i = 0; i < l.length; i++) {
        let mid = (l[i] + r[i]) * 0.5,
          side = (l[i] - r[i]) * 0.5;
        for (let j = 0; j < 3; j++) {
          mid = filters[0][j](mid);
          side = filters[1][j](side);
        }
        l[i] = mid + side;
        r[i] = mid - side;
      }
    };
  }
  return { reduceBand, midSide };
}
function multiband(buffer, s) {
  const dsp = six(buffer.sampleRate),
    l = buffer.getChannelData(0),
    r = buffer.getChannelData(1);
  const config = { ...s };
  edges(s).forEach((v, i) => (config["split" + i] = v));
  names.forEach(
    (_, i) => (config["soloBand" + i] = config["muteBand" + i] = false),
  );
  dsp.configure(config);
  const step = Math.round(buffer.sampleRate / 24);
  buffer.bandRate = buffer.sampleRate / step;
  buffer.bandHistory = [];
  buffer.bandReduction = Array(6).fill(0);
  for (let i = 0; i < l.length; i += step) {
    dsp.process(l, r, l, r, i, Math.min(i + step, l.length));
    const gains = dsp.read();
    buffer.bandHistory.push(gains);
    gains.forEach(
      (g, j) =>
        (buffer.bandReduction[j] = Math.max(buffer.bandReduction[j], g)),
    );
  }
}
export function resonances(buffer, minimum) {
  const bins = new Float64Array(2048);
  spectrum(buffer, [], bins);
  return findPeaks(bins, buffer.sampleRate, minimum);
}
export function findPeaks(bins, rate, minimum) {
  const peaks = [],
    largest = Math.max(...bins);
  for (let i = 10; i < bins.length - 10; i++) {
    const hz = (i * rate) / 4096;
    if (
      hz < 160 ||
      hz > 15000 ||
      bins[i] <= largest * 1e-5 ||
      bins[i] < bins[i + 1] ||
      bins[i] <= bins[i - 1]
    )
      continue;
    let local = 0;
    for (let j = 3; j <= 10; j++) local += bins[i - j] + bins[i + j];
    const contrast = 10 * Math.log10(bins[i] / (local / 16 + 1e-20));
    if (contrast >= minimum)
      peaks.push({ hz: Math.round(hz), score: contrast * Math.sqrt(bins[i]) });
  }
  const result = [];
  for (const p of peaks.sort((a, b) => b.score - a.score)) {
    if (result.every((hz) => Math.abs(Math.log2(hz / p.hz)) > 0.15))
      result.push(p.hz);
    if (result.length === 4) break;
  }
  return result;
}
export function finish(buffer, s) {
  const { midSide, reduceBand } = toneFactory(buffer.sampleRate),
    l = buffer.getChannelData(0),
    r = buffer.getChannelData(1);
  if (s.msEq) midSide(s)(l, r);
  if (s.multi) multiband(buffer, s);
  if (s.dynamic) reduceBand(s.dynHz, s.dynQ, s.dynThreshold, s.dynMax)(l, r);
  if (s.resonance) {
    buffer.resonances = resonances(buffer, s.prominence);
    for (const hz of buffer.resonances) reduceBand(hz, 9, -38, s.resMax)(l, r);
  }
}
export function suggest(profile) {
  const [bass, body, presence, air, sub, mud] = profile.regions;
  const harsh = air > -12 || presence > -5;
  const crest = profile.peak - profile.rms;
  const s = {
    tpEnabled: true,
    tpCeiling: -1.2,
    rumble: sub > -18 ? 32 : 20,
    mudCut: mud > -8 ? 2 : 0,
    mudHz: 270,
    multi: crest > 11 || bass > -3,
    dynamic: harsh || mud > -8,
    dynHz: harsh ? (air > -12 ? 7200 : 3200) : 270,
    dynMax: harsh ? 2.5 : 1.5,
    dynThreshold: clamp(Math.round(profile.rms - 9), -50, -12),
    centerBass: profile.correlation < 0.2 ? 65 : 0,
  };
  for (const [i, level] of [
    sub,
    bass,
    Math.max(mud, body),
    presence,
    presence,
    air,
  ].entries()) {
    s["threshold" + i] = clamp(Math.round(profile.rms + level + 5), -44, -8);
    s["ratio" + i] = i <= 1 && bass > -3 ? 1.8 : crest > 11 ? 1.4 : 1.2;
  }
  return s;
}
