import test from "node:test";
import assert from "node:assert/strict";
import { truePeak, limitPeaks, wav } from "./src/delivery.js";
export function signal(fn, rate = 48000, duration = 1) {
  const channels = [0, 1].map((c) =>
    Float32Array.from({ length: rate * duration }, (_, i) => fn(i, c)),
  );
  return {
    numberOfChannels: 2,
    length: channels[0].length,
    sampleRate: rate,
    getChannelData: (i) => channels[i],
  };
}
test("4x detector sees intersample overs and lookahead bounds the stereo pair", () => {
  const b = signal(
    (i, c) =>
      Math.sin(Math.PI * 0.5 * i + Math.PI / 4) *
      (c ? -0.6 : 1.2) *
      Math.min(1, i / 200, (48000 - i) / 200),
  );
  assert.ok(b.getChannelData(0).every((x) => Math.abs(x) < 0.86));
  assert.ok(truePeak(b) > 1.19);
  limitPeaks(b, -1);
  assert.ok(truePeak(b) <= 10 ** (-1 / 20) + 1e-6);
  assert.ok(
    b.getChannelData(0).every((x, i) => x === -2 * b.getChannelData(1)[i]),
  );
});
test("lookahead starts before an impulse", () => {
  const b = signal((i) => (i === 1000 ? 2 : 0.2));
  limitPeaks(b, -1);
  assert.ok(b.getChannelData(0)[900] < 0.18);
});
test("24-bit signed PCM, float headroom and triangular dither", async () => {
  const b = signal((_, ch) => (ch ? 1.25 : -0.5), 96000, 0.01);
  const pcm = new DataView(await wav(b, 24).arrayBuffer());
  assert.equal(pcm.getUint32(24, true), 96000);
  assert.equal(pcm.getUint8(46), 192);
  assert.equal(pcm.getUint8(49), 127);
  const f = new DataView(await wav(b, 32, true).arrayBuffer());
  assert.equal(f.getUint16(20, true), 3);
  assert.equal(f.getFloat32(60, true), 1.25);
  const noise = new DataView(
    await wav(
      signal(() => 0),
      16,
      true,
    ).arrayBuffer(),
  );
  const levels = new Set(
    Array.from({ length: 10000 }, (_, i) => noise.getInt16(44 + i * 4, true)),
  );
  assert.deepEqual(levels, new Set([-1, 0, 1]));
});
