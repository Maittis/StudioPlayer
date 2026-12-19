import { outputStage, masteringDefaults } from "./mastering.js";
import { Mp3Encoder } from "@breezystack/lamejs";
export const defaults = () => ({
  volume: 0,
  pan: 0,
  low: 0,
  mid: 0,
  high: 0,
  threshold: 0,
  ratio: 4,
  echo: 0,
  mute: false,
  solo: false,
  start: 0,
});
export function strip(c, t, out) {
  const input = c.createGain(),
    pan = c.createStereoPanner(),
    comp = c.createDynamicsCompressor(),
    delay = c.createDelay(),
    send = c.createGain(),
    gain = c.createGain();
  let end = input;
  const filters = ["lowshelf", "peaking", "highshelf"].map((type, i) => {
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.value = [180, 1200, 5500][i];
    end = end.connect(f);
    return f;
  });
  end.connect(comp).connect(pan).connect(gain).connect(out);
  delay.delayTime.value = 0.25;
  pan.connect(delay).connect(send).connect(gain);
  function update(audible = true) {
    filters.forEach((f, i) => (f.gain.value = t[["low", "mid", "high"][i]]));
    comp.threshold.value = t.threshold;
    comp.ratio.value = t.threshold === 0 ? 1 : t.ratio;
    pan.pan.value = t.pan;
    send.gain.value = t.echo;
    gain.gain.setTargetAtTime(
      t.mute || !audible ? 0 : 10 ** (t.volume / 20),
      c.currentTime,
      0.004,
    );
  }
  gain.gain.value = t.mute ? 0 : 10 ** (t.volume / 20);
  update();
  return { input, update };
}
export const masterDefaults = () => ({ ...defaults(), ...masteringDefaults() });
export function masterBus(c, settings, out) {
  const stage = outputStage(c, out),
    active = { ...masterDefaults(), ...settings },
    chain = strip(c, active, stage.input);
  function update(bypass = false) {
    Object.assign(active, masterDefaults(), bypass ? {} : settings);
    stage.update(active);
    chain.update();
  }
  update();
  return { input: chain.input, update };
}
export function render(tracks, master, seconds) {
  const c = new OfflineAudioContext(2, Math.ceil(seconds * 44100), 44100);
  const bus = masterBus(c, master, c.destination);
  for (const t of tracks) {
    if (!t.buffer || t.mute || (!t.solo && tracks.some((x) => x.solo)))
      continue;
    const s = c.createBufferSource();
    s.buffer = t.buffer;
    s.connect(strip(c, t, bus.input).input);
    s.start(t.start);
  }
  return c.startRendering();
}
export function profile(buffer) {
  const sums = [0, 0, 0, 0];
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    let bass = 0,
      body = 0;
    const a = buffer.getChannelData(ch);
    const [l, h] = [180, 5500].map(
      (f) => 1 - Math.exp((-2 * Math.PI * f) / buffer.sampleRate),
    );
    for (const x of a) {
      bass += l * (x - bass);
      body += h * (x - body);
      sums[0] += bass * bass;
      sums[1] += (body - bass) ** 2;
      sums[2] += (x - body) ** 2;
      sums[3] += x * x;
    }
  }
  return sums.map(
    (v) => 10 * Math.log10(1e-12 + v / buffer.length / buffer.numberOfChannels),
  );
}
const clamp = (x, m) => Math.max(-m, Math.min(m, x));
export function match(a, b) {
  const d = b.map((v, i) => v - a[i]);
  if (Math.min(a[3], b[3]) < -80) throw Error("Cannot match silence");
  return {
    low: clamp(d[0] - d[3], 9),
    mid: clamp(d[1] - d[3], 9),
    high: clamp(d[2] - d[3], 9),
    volume: clamp(d[3], 12),
  };
}
export function promptSettings(text) {
  const result = {};
  for (const [word, params] of Object.entries({
    warm: { low: 3, high: -1 },
    bright: { high: 3 },
    clear: { mid: 2, high: 2 },
    bass: { low: 4 },
    punchy: { threshold: -16, ratio: 3, volume: 3 },
    loud: { threshold: -20, ratio: 5, volume: 6 },
    soft: { high: -3, volume: -3 },
    wide: { width: 130 },
    mono: { width: 0 },
    vocal: { mid: 2, high: 1 },
    smooth: { threshold: -18, ratio: 2, high: -1 },
    protect: { protect: true },
    reset: masterDefaults(),
  })) {
    if (text.toLowerCase().includes(word)) Object.assign(result, params);
  }
  if (!Object.keys(result).length)
    throw Error("Use a listed mastering keyword");
  return result;
}
// Normalized autocorrelation on decimated frames. Choose the first strong peak.
export function period(a, start, sr) {
  const step = Math.max(1, Math.floor(sr / 6000)),
    max = Math.floor(sr / 75 / step);
  let last = 0,
    prev = 0;
  for (let k = Math.floor(sr / 900 / step); k <= max; k++) {
    let xy = 0,
      xx = 0,
      yy = 0;
    for (let j = 0; j < max * 2; j++) {
      const x = a[start + j * step],
        y = a[start + (j + k) * step];
      xy += x * y;
      xx += x * x;
      yy += y * y;
    }
    const corr = xy / Math.sqrt(xx * yy + 1e-10);
    if (prev > 0.8 && prev > last && prev >= corr) {
      const offset = (0.5 * (last - corr)) / (last - 2 * prev + corr);
      return (k - 1 + offset) * step;
    }
    last = prev;
    prev = corr;
  }
  return 0;
}
// Overlap-add grains at chromatic target periods, aligned to source cycles.
export function tune(c, b) {
  const sr = b.sampleRate,
    a = b.getChannelData(0),
    out = c.createBuffer(1, a.length, sr),
    y = out.getChannelData(0),
    weights = new Float32Array(a.length);
  let src = 0;
  for (let i = 0; i < a.length;) {
    const p = period(
      a,
      Math.max(
        0,
        Math.min(Math.round(i) - 900, a.length - Math.ceil(sr * 0.041)),
      ),
      sr,
    );
    const hop = p
      ? sr / (440 * 2 ** (Math.round(12 * Math.log2(sr / p / 440)) / 12))
      : sr * 0.01;
    if (!p) src = i;
    else src += Math.round((i - src) / p) * p;
    const width = Math.round(hop * 1.5);
    for (let j = -width; j <= width; j++) {
      const k = Math.round(i) + j,
        l = Math.round(src) + j;
      if (k < 0 || l < 0 || k >= a.length || l >= a.length) continue;
      const w = 0.5 + 0.5 * Math.cos((Math.PI * j) / width);
      y[k] += a[l] * w;
      weights[k] += w;
    }
    i += hop;
  }
  for (let i = 0; i < a.length; i++)
    y[i] = weights[i] ? y[i] / weights[i] : a[i];
  return out;
}
export function encode(b, format) {
  const channels = [0, 1].map((i) =>
    Int16Array.from(b.getChannelData(i), (v) =>
      Math.round(clamp(v, 1) * 32767),
    ),
  );
  if (format === "mp3") {
    const enc = new Mp3Encoder(2, b.sampleRate, 192),
      chunks = [];
    for (let i = 0; i < b.length; i += 1152)
      chunks.push(
        enc.encodeBuffer(...channels.map((a) => a.subarray(i, i + 1152))),
      );
    return new Blob([...chunks, enc.flush()], { type: "audio/mpeg" });
  }
  const data = new DataView(new ArrayBuffer(44 + b.length * 4));
  function str(i, s) {
    for (const ch of s) data.setUint8(i++, ch.charCodeAt(0));
  }
  str(0, "RIFF");
  str(8, "WAVEfmt ");
  str(36, "data");
  for (const [i, v] of [
    [4, 36 + b.length * 4],
    [16, 16],
    [24, b.sampleRate],
    [28, b.sampleRate * 4],
    [40, b.length * 4],
  ])
    data.setUint32(i, v, true);
  for (const [i, v] of [
    [20, 1],
    [22, 2],
    [32, 4],
    [34, 16],
  ])
    data.setUint16(i, v, true);
  channels.forEach((a, ch) =>
    a.forEach((v, i) => data.setInt16(44 + i * 4 + ch * 2, v, true)),
  );
  return new Blob([data], { type: "audio/wav" });
}
