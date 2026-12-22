import { connectClip, fadeOutput } from "./fades.js";
import { characterDefaults } from "./signature.js";
import { finish, finishingDefaults } from "./finishing.js";
import { wav, finishOutput } from "./delivery.js";
import { rackDefaults, processMaster } from "./plugins.js";
import { corrections, correctionStage, latency } from "./reference.js";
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
    f.frequency.value = (t.eq ? [100, 2500, 8500] : [180, 1200, 5500])[i];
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
export const masterDefaults = () => ({
  ...defaults(),
  ...masteringDefaults(),
  ...corrections(),
  ...rackDefaults(),
  ...finishingDefaults(),
  ...characterDefaults(),
  finalGain: 0,
  tpFactor: 4,
  shapeFactor: 1,
  tpCeiling: -1,
  tpLook: 5,
  tpRelease: 100,
});
export function masterBus(c, settings, out) {
  const stage = outputStage(c, out),
    active = { ...masterDefaults(), ...settings },
    cleanup = correctionStage(c, stage.input),
    chain = strip(c, active, cleanup.input);
  function update(bypass = false, audition = settings) {
    Object.assign(active, masterDefaults(), bypass ? {} : audition);
    cleanup.update(active);
    stage.update(active);
    chain.update();
  }
  update();
  return { input: chain.input, update };
}
export function render(tracks, master, seconds, rate = 44100, startAt = 0) {
  const size = Math.ceil(seconds * rate),
    delay = master.linearEQ ? latency(rate) : 0;
  const c = new OfflineAudioContext(2, size + delay, rate);
  const bus = masterBus(c, master, c.destination);
  for (const t of tracks) {
    if (!t.buffer || t.mute || (!t.solo && tracks.some((x) => x.solo)))
      continue;
    const s = c.createBufferSource();
    s.buffer = t.buffer;
    const offset = Math.max(0, startAt - t.start);
    if (offset >= t.buffer.duration || t.start >= startAt + seconds) continue;
    connectClip(
      c,
      s,
      t,
      strip(c, t, bus.input).input,
      Math.max(0, t.start - startAt),
      offset,
    );
  }
  const snapshot = { ...master };
  return c.startRendering().then((buffer) => {
    if (delay) {
      const trimmed = c.createBuffer(2, size, rate);
      for (let i = 0; i < 2; i++)
        trimmed.copyToChannel(buffer.getChannelData(i).subarray(delay), i);
      buffer = trimmed;
    }
    finish(buffer, snapshot);
    buffer.rackMeters = processMaster(buffer, snapshot);
    finishOutput(buffer, snapshot);
    fadeOutput(buffer, snapshot);
    return buffer;
  });
}
const clamp = (x, m) => Math.max(-m, Math.min(m, x));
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
export function encode(b, format, bits = 16, dither = false, mp3Gain = 1) {
  if (format === "wav") return wav(b, bits, dither);
  const channels = [b.getChannelData(0), b.getChannelData(1)];
  const pcm = [new Int16Array(1152), new Int16Array(1152)];
  if (format === "mp3") {
    const enc = new Mp3Encoder(2, b.sampleRate, 192),
      chunks = [];
    for (let i = 0; i < b.length; i += 1152) {
      const count = Math.min(b.length - i, 1152);
      for (let ch = 0; ch < 2; ch++)
        for (let j = 0; j < count; j++)
          pcm[ch][j] = Math.round(
            clamp(channels[ch][i + j] * mp3Gain, 1) * 32767,
          );
      chunks.push(
        enc.encodeBuffer(pcm[0].subarray(0, count), pcm[1].subarray(0, count)),
      );
    }
    return new Blob([...chunks, enc.flush()], { type: "audio/mpeg" });
  }
  throw Error("Unsupported audio format");
}
