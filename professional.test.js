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
