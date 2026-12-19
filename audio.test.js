import { fingerprint, fit } from "./src/reference.js";
import test from "node:test";
import assert from "node:assert/strict";
import { period, encode, tune } from "./src/audio.js";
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
  assert.equal(parsePrompt("warm and loud").ratio, 3);

  assert.deepEqual(parsePrompt("unknown"), {});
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
test("reference fit tracks loudness, frequency tilt, dynamics and side energy", () => {
  function audio(gain) {
    const samples = Float32Array.from(
      { length: 44100 },
      (_, i) =>
        0.1 * Math.sin((2 * Math.PI * 125 * i) / 44100) +
        gain * Math.sin((2 * Math.PI * 4000 * i) / 44100),
    );
    return {
      numberOfChannels: 2,
      length: samples.length,
      sampleRate: 44100,
      getChannelData: () => samples,
    };
  }
  const mix = fingerprint(audio(0.1)),
    ref = fingerprint(audio(0.2));
  assert.ok(fit(mix, ref, 1).eq[7] > 0);
  assert.ok(fit(mix, ref, 1).eq[2] < 0);
  const settings = fit(
    { ...mix, sideRatio: 0.25 },
    { ...ref, sideRatio: 0.375, peak: ref.peak - 4 },
    1,
  );
  assert.equal(settings.target, ref.lufs);
  assert.equal(settings.width, 150);
  assert.ok(settings.threshold < 0);
  assert.equal(fit(mix, ref, 0).volume, 0);
});
import { eraseBand } from "./src/reference.js";
test("spectral erase removes 200–400 Hz while preserving 1 kHz", () => {
  const data = Float32Array.from(
    { length: 88200 },
    (_, i) =>
      0.2 * Math.sin((i * 2 * Math.PI * 300) / 44100) +
      0.4 * Math.sin((i * 2 * Math.PI * 1000) / 44100),
  );
  const output = new Float32Array(data.length);
  eraseBand(
    { createBuffer: () => ({ getChannelData: () => output }) },
    {
      sampleRate: 44100,
      length: data.length,
      numberOfChannels: 1,
      getChannelData: () => data,
    },
    200,
    400,
  );
  for (let i = 16384; i < data.length - 16384; i++)
    assert.ok(
      Math.abs(output[i] - 0.4 * Math.sin((i * 2 * Math.PI * 1000) / 44100)) <
        0.0001,
    );
});
import { parsePrompt } from "./src/assistant.js";
test("mastering prompt interprets numbers, direction and units", () => {
  const settings = parsePrompt(
    "Boost bass 4 dB, cut 440 Hz by 2 dB, widen stereo, target −12 LUFS",
  );
  assert.deepEqual(settings, { low: 4, body: -2, width: 130, target: -12 });
  assert.equal(parsePrompt("Cut 1.8 kHz by 5 dB").customHz, 1800);
  assert.equal(parsePrompt("saturation 20%, ceiling -1.2 dBFS").ceiling, -1.2);
});
