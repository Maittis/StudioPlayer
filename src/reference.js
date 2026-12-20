import { measure } from "./mastering.js";
export const frequencies = [
  31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000,
];
export const cleanDefaults = () => ({
  bypassCuts: false,
  rumble: 0,
  mudHz: 300,
  mudCut: 0,
  reject: [],
});
export const points = [80, 270, 1000, 3500, 10000];
export const filterNames = {
  peaking: "Bell",
  highpass: "Low cut",
  lowshelf: "Low shelf",
  highshelf: "High shelf",
  lowpass: "High cut",
  notch: "Notch",
  bandpass: "Band pass",
  off: "Off",
};
export const parametricDefaults = () =>
  Object.assign(
    {},
    ...points.map((hz, i) => ({
      ["freq" + i]: hz,
      ["gain" + i]: 0,
      ["quality" + i]: 1,
      ["shape" + i]: "peaking",
      ["slope" + i]: 12,
    })),
  );
export function bandType(s, i) {
  const type = s["shape" + i];
  return Object.hasOwn(filterNames, type) ? type : "peaking";
}
export const isCut = (type) => type === "highpass" || type === "lowpass";
export const usesGain = (type) =>
  type === "peaking" || type === "lowshelf" || type === "highshelf";
export const usesQ = (type) =>
  type === "peaking" || type === "notch" || type === "bandpass";

// Shared by the plot, monitor and offline graph. Only connect the extra
// Butterworth sections when a steeper roll-off is selected.
export function eqBand(c, input) {
  const output = c.createGain(),
    nodes = [];
  function update(s, i) {
    const type = bandType(s, i),
      cut = isCut(type);
    const count =
      cut && [24, 36, 48].includes(s["slope" + i]) ? s["slope" + i] / 12 : 1;
    if (nodes.length !== count) {
      for (const node of nodes) node.disconnect();
      if (input && nodes.length) input.disconnect(nodes[0]);
      nodes.length = 0;
      for (let j = 0; j < count; j++) nodes.push(c.createBiquadFilter());
      if (input) {
        let tail = input;
        for (const node of nodes) tail = tail.connect(node);
        tail.connect(output);
      }
    }
    nodes.forEach((node, j) => {
      node.type = type === "off" ? "peaking" : type;
      node.frequency.value = Math.min(c.sampleRate * 0.4999, s["freq" + i]);
      node.gain.value = usesGain(type) ? s["gain" + i] : 0;
      // Web Audio uses dB for the Q of low/high passes only.
      node.Q.value = cut
        ? -20 * Math.log10(2 * Math.cos(((2 * j + 1) * Math.PI) / (4 * count)))
        : s["quality" + i];
    });
  }
  return { nodes, output, update };
}
export const corrections = () => ({
  regionGains: Array(2).fill(0),
  eq: frequencies.map(() => 0),
  linearEQ: false,
  ...parametricDefaults(),
  ...cleanDefaults(),
});
const bound = (v, min, max) => Math.min(max, Math.max(min, v));

export function transform(n) {
  const half = n / 2;
  const cos = Array.from({ length: half }, (_, i) =>
    Math.cos((-2 * Math.PI * i) / n),
  );
  const sin = Array.from({ length: half }, (_, i) =>
    Math.sin((-2 * Math.PI * i) / n),
  );
  return (re, im) => {
    for (let i = 0, j = 0; i < n; i++) {
      if (i < j) {
        const a = re[j],
          b = im[j];
        re[j] = re[i];
        im[j] = im[i];
        re[i] = a;
        im[i] = b;
      }
      let bit = half;
      while (j & bit) {
        j ^= bit;
        bit >>= 1;
      }
      j ^= bit;
    }
    for (let size = 2; size <= n; size *= 2) {
      for (let i = 0; i < n; i += size)
        for (let j = 0; j < size / 2; j++) {
          const a = i + j,
            b = a + size / 2,
            k = (j * n) / size;
          const x = re[b] * cos[k] - im[b] * sin[k],
            y = re[b] * sin[k] + im[b] * cos[k];
          re[b] = re[a] - x;
          im[b] = im[a] - y;
          re[a] += x;
          im[a] += y;
        }
    }
  };
}
// Integrate octave bands from Hann-windowed FFTs spread over the entire track.
export function spectrum(buffer, regions = [], detail) {
  const sums = [0, 0, 0, 0, 0, 0];
  const n = 4096,
    half = n / 2,
    frames = Math.min(160, Math.ceil(buffer.length / half));
  const powers = frequencies.map(() => 0),
    re = new Float64Array(n),
    im = new Float64Array(n);
  const window = Float64Array.from(
    re,
    (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n),
  );
  const bins = Array.from({ length: half }, (_, i) =>
    Math.round(Math.log2((i * buffer.sampleRate) / n / 31.5)),
  );
  const fft = transform(n);
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const data = buffer.getChannelData(ch);
    for (let f = 0; f < frames; f++) {
      const start = Math.floor(
        (Math.max(0, data.length - n) * f) / Math.max(1, frames - 1),
      );
      im.fill(0);
      for (let i = 0; i < n; i++) re[i] = (data[start + i] || 0) * window[i];
      fft(re, im);
      for (let i = 1; i < half; i++) {
        const band = bins[i];
        const freq = (i * buffer.sampleRate) / n,
          power = re[i] ** 2 + im[i] ** 2;
        if (detail) detail[i] += power;
        sums[freq < 150 ? 0 : freq < 1000 ? 1 : freq < 6000 ? 2 : 3] += power;
        if (freq < 32) sums[4] += power;
        if (freq >= 180 && freq < 380) sums[5] += power;
        if (band >= 0 && band < powers.length)
          powers[band] += re[i] ** 2 + im[i] ** 2;
      }
    }
  }
  const total = powers.reduce((a, b) => a + b, 0);
  const all = sums.slice(0, 4).reduce((a, b) => a + b, 0);
  regions.push(
    ...sums.map((x) => 10 * Math.log10(Math.max(1e-9, x / (all || 1)))),
  );
  return powers.map((p) => 10 * Math.log10(Math.max(1e-9, p / (total || 1))));
}
export function fingerprint(buffer, stats = measure(buffer)) {
  if (!Number.isFinite(stats.lufs))
    throw Error("No measurable signal. Check the source, mute and solo.");
  const regions = [];
  return { ...stats, bands: spectrum(buffer, regions), regions };
}
export function fit(source, ref, amount) {
  const difference = ref.peak - ref.lufs - (source.peak - source.lufs);
  const target = source.lufs + amount * (ref.lufs - source.lufs);
  const compression = bound(-difference * amount, 0, 12);
  const width =
    source.sideRatio > 1e-5 ? bound(ref.sideRatio / source.sideRatio, 0, 2) : 1;
  const eq = source.bands.map((level, i) => {
    // Avoid extreme boosts into missing material.
    if (level < -55) return 0;
    return amount * bound((ref.bands[i] - level) * 0.82, -12, 9);
  });
  return {
    eq,
    target,
    volume: bound(target - source.lufs, -60, 12),
    width: 100 * (1 + amount * (width - 1)),
    threshold:
      compression > 0.5 ? bound(source.peak - compression * 1.7, -50, 0) : 0,
    ratio: 1 + compression * 0.5,
    protect: amount > 0,
    ceiling: bound(source.peak + amount * (ref.peak - source.peak), -60, 0),
  };
}

// Sample the desired real, even spectrum and shift the inverse FFT to a causal FIR.
export const latency = (rate) => (rate > 64000 ? 8191 : 4095);
export function impulse(rate, gains) {
  const delay = latency(rate),
    n = (delay + 1) * 2,
    mag = new Float64Array(n);
  for (let i = 0; i <= n / 2; i++) {
    const pos = bound(
        Math.log2(Math.max(1, (i * rate) / n) / frequencies[0]),
        0,
        9,
      ),
      a = Math.floor(pos),
      b = Math.min(9, a + 1);
    const mix = (1 - Math.cos(Math.PI * (pos - a))) / 2;
    mag[i] = 10 ** ((gains[a] * (1 - mix) + gains[b] * mix) / 20);
    if (i) mag[n - i] = mag[i];
  }
  transform(n)(mag, new Float64Array(n));
  return Float32Array.from({ length: n - 1 }, (_, i) => {
    const j = Math.abs(i - delay);
    return (mag[j] / n) * (0.5 + 0.5 * Math.cos((Math.PI * j) / delay));
  });
}
export function correctionStage(c, out) {
  const input = c.createGain();
  let tail = input;
  function filter(type, frequency, q) {
    const node = c.createBiquadFilter();
    node.type = type;
    node.frequency.value = frequency;
    node.Q.value = q;
    tail = tail.connect(node);
    return node;
  }
  const bands = points.map(() => {
    const band = eqBand(c, tail);
    tail = band.output;
    return band;
  });
  const regions = [filter("lowshelf", 26, 1), filter("peaking", 270, 1.5)];
  const eq = frequencies.map((f) => filter("peaking", f, 1.41));
  const direct = c.createGain(),
    sum = c.createGain(),
    feed = tail;
  feed.connect(direct).connect(sum);
  tail = sum;
  let convolution, signature;
  // Eighth-order Butterworth high-pass. Web Audio expresses high-pass Q in dB.
  const rumble = Array.from({ length: 4 }, (_, i) =>
    filter(
      "highpass",
      0,
      20 * Math.log10(1 / (2 * Math.cos(((2 * i + 1) * Math.PI) / 16))),
    ),
  );
  const body = filter("peaking", 440, 1),
    custom = filter("peaking", 440, 2),
    hum = filter("peaking", 60, 24);
  const mud = filter("peaking", 300, 1);
  const notches = Array.from({ length: 6 }, () =>
    Array.from({ length: 4 }, () => filter("notch", 0, 10)),
  );
  tail.connect(out);
  function update(s) {
    bands.forEach((band, i) => band.update(s, i));
    regions.forEach((node, i) => (node.gain.value = s.regionGains[i]));
    eq.forEach((filter, i) => (filter.gain.value = s.linearEQ ? 0 : s.eq[i]));
    const next = s.linearEQ ? s.eq.join(",") : "off";
    if (signature !== next) {
      signature = next;
      if (convolution) {
        feed.disconnect(convolution);
        convolution.disconnect();
        convolution = null;
      }
      direct.gain.value = s.linearEQ ? 0 : 1;
      if (s.linearEQ) {
        const taps = impulse(c.sampleRate, s.eq),
          ir = c.createBuffer(1, taps.length, c.sampleRate);
        ir.copyToChannel(taps, 0);
        convolution = c.createConvolver();
        convolution.normalize = false;
        convolution.buffer = ir;
        feed.connect(convolution).connect(sum);
      }
    }
    const cuts = s.bypassCuts ? { ...cleanDefaults(), depth: 0 } : s;
    // Share one high-pass so the two cleanup tools never double the slope.
    const highpass = Math.max(cuts.rumble, s.balance ? s.balanceHP : 0);
    rumble.forEach((node) => (node.frequency.value = highpass));
    body.gain.value = s.body;
    custom.frequency.value = s.customHz;
    custom.gain.value = s.customGain;
    hum.frequency.value = s.notchHz;
    hum.gain.value = -cuts.depth;
    mud.frequency.value = s.mudHz;
    mud.gain.value = -cuts.mudCut;
    notches.forEach((group, i) => {
      const band = cuts.reject[i];
      for (const node of group) {
        node.frequency.value = band?.hz ?? 0;
        node.Q.value = band ? bound(band.hz / band.span, 0.1, 1000) : 10;
      }
    });
  }
  return { input, update };
}

// Four overlapping Hann windows sum to 1.5 after analysis and synthesis.
export function eraseBand(context, buffer, low, high) {
  const n = 16384,
    hop = n / 4,
    fft = transform(n);
  const first = Math.ceil((low * n) / buffer.sampleRate),
    last = Math.min(n / 2, Math.floor((high * n) / buffer.sampleRate));
  if (first > last || low < 0 || high <= low)
    throw Error("Select a wider range below Nyquist");
  const result = context.createBuffer(
    buffer.numberOfChannels,
    buffer.length,
    buffer.sampleRate,
  );
  const re = new Float64Array(n),
    im = new Float64Array(n);
  const win = Float64Array.from(
    re,
    (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n),
  );
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const data = buffer.getChannelData(ch),
      out = result.getChannelData(ch);
    for (let start = hop - n; start < data.length; start += hop) {
      im.fill(0);
      for (let i = 0; i < n; i++) re[i] = (data[start + i] || 0) * win[i];
      fft(re, im);
      for (let i = first; i <= last; i++) {
        re[i] = im[i] = 0;
        if (i) re[n - i] = im[n - i] = 0;
      }
      // Inverse via conjugation. Only the real component is needed.
      for (let i = 0; i < n; i++) im[i] *= -1;
      fft(re, im);
      for (
        let i = Math.max(0, -start);
        i < Math.min(n, data.length - start);
        i++
      )
        out[start + i] += (re[i] * win[i]) / (1.5 * n);
    }
  }
  return result;
}
