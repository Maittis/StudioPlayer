import test from "node:test";
import assert from "node:assert/strict";
import { period, encode, match, promptSettings, tune } from "./src/audio.js";
const a = Float32Array.from(
  { length: 44100 },
  (_, i) => 0.5 * Math.sin((i * 2 * Math.PI * 452) / 44100),
);
const b = { length: a.length, sampleRate: 44100, getChannelData: () => a };
test("correct 452 Hz to A4", () => {
  const y = new Float32Array(a.length);
  tune({ createBuffer: () => ({ getChannelData: () => y }) }, b);
  assert.ok(Math.abs(44100 / period(y, 20000, 44100) - 440) < 3);
});
test("mastering", () => {
  assert.equal(promptSettings("warm and loud").volume, 6);
  assert.equal(match([-30, -30, -30, -20], [-25, -28, -28, -18]).low, 3);
  assert.throws(() => promptSettings("unknown"));
});
test("stereo encoders", async () => {
  const wave = new DataView(await encode(b, "wav").arrayBuffer());
  assert.equal(wave.getUint32(40, true), 176400);
  assert.equal(wave.getInt16(48, true), Math.round(a[1] * 32767));
  const mp3 = encode(b, "mp3");
  assert.ok(mp3.size > 20000);
});
import { measure } from "./src/mastering.js";
test("K-weighted gated loudness and phase at 48 kHz", () => {
  const tone = Float32Array.from(
    { length: 48000 },
    (_, i) => 0.1 * Math.sin((2 * Math.PI * 1000 * i) / 48000),
  );
  const buffer = {
    length: tone.length,
    sampleRate: 48000,
    numberOfChannels: 2,
    getChannelData: () => tone,
  };
  const stats = measure(buffer);
  assert.ok(Math.abs(stats.lufs + 20) < 0.1);
  assert.ok(Math.abs(stats.peak + 20) < 0.001);
  assert.equal(stats.correlation, 1);
  buffer.getChannelData = (i) => (i ? tone.map((x) => -x) : tone);
  assert.equal(measure(buffer).correlation, -1);
  tone.fill(0);
  assert.equal(measure(buffer).lufs, -Infinity);
});
