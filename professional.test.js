import test from "node:test";
import assert from "node:assert/strict";
import { diagnose } from "./src/coach.js";
import { fingerprint } from "./src/reference.js";
const audio = (fn, rate = 44100) => {
  const channels = [0, 1].map((ch) =>
    Float32Array.from({ length: rate * 2 }, (_, i) => fn(i / rate, ch)),
  );
  return {
    sampleRate: rate,
    length: rate * 2,
    numberOfChannels: 2,
    getChannelData: (i) => channels[i],
  };
};
test("assistant locates late sibilance and recommends real de-essing", () => {
  const a = audio(
    (t) => 0.4 * Math.sin(Math.PI * 2 * t * (t < 1 ? 500 : 7200)),
  );
  const { hits, plan } = diagnose(a, fingerprint(a));
  const hit = hits.find((x) => x.label === "Sibilance");
  assert.ok(hit.time > 0.9 && Math.abs(hit.hz - 7200) < 12);
  assert.equal(plan.deEss, true);
  assert.equal(plan.essHz, 7200);
  assert.ok(!plan.mudCut);
});
import { character, characterDefaults, units } from "./src/signature.js";
import { processMaster } from "./src/plugins.js";
test("signature modules each change PCM and give identical block and full passes", () => {
  const input = () =>
    audio(
      (t, c) =>
        0.45 * Math.sin(t * 377 + c) +
        0.2 * Math.sin(t * 15100) +
        0.2 * Math.sin(t * 41000),
    );
  for (const [key] of units.slice(0, 5)) {
    const a = input(),
      b = input(),
      s = { ...characterDefaults(), [key]: true };
    processMaster(a, s);
    assert.notDeepEqual(a.getChannelData(0), b.getChannelData(0));
    const stage = character(44100);
    stage.configure(s);
    for (let j = 0; j < b.length; j += 128)
      stage.process(
        b.getChannelData(0).subarray(j, j + 128),
        b.getChannelData(1).subarray(j, j + 128),
      );
    for (const i of [0, 1]) {
      assert.deepEqual(a.getChannelData(i), b.getChannelData(i));
      assert.ok(b.getChannelData(i).every(Number.isFinite));
    }
  }
});
test("vocal clarity preserves pure side content", () => {
  const b = audio((t, i) => (i ? -1 : 1) * Math.sin(t * 15000) * 0.3);
  const before = b.getChannelData(0).slice();
  processMaster(b, { ...characterDefaults(), clarity: true });
  assert.deepEqual(before, b.getChannelData(0));
});
