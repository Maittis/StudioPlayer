import assert from "node:assert/strict";
import { monitorChain, liveLimit, qualityMeter } from "./src/monitor.js";
import { createProcessor } from "./src/plugins.js";
import { six } from "./src/six.js";
import { toneFactory, findPeaks } from "./src/finishing.js";
import { kernel } from "./src/delivery.js";
import { transform } from "./src/reference.js";
import { character } from "./src/signature.js";
import { masterDefaults } from "./src/audio.js";

const rate = 48000;
const dsp = monitorChain(
  rate,
  createProcessor,
  six,
  toneFactory,
  liveLimit,
  kernel,
  transform,
  findPeaks,
  qualityMeter,
  character,
);
const [l, r, L, R] = Array.from({ length: 4 }, () => new Float32Array(128));
for (const tpFactor of [4, 8, 16]) {
  dsp.configure({
    ...masterDefaults(),
    playId: tpFactor,
    tube: true,
    tape: true,
    enhance: true,
    clarity: true,
    exciter: true,
    multi: true,
    msEq: true,
    dynamic: true,
    resonance: true,
    tpEnabled: true,
    tpFactor,
    deEss: true,
    bassComp: true,
    punch: true,
    limit: true,
  });
  const start = performance.now();
  let peak = 0;
  for (let n = 0; n < rate * 30; n += 128) {
    for (let i = 0; i < 128; i++) {
      const t = ((i + n) * 2 * Math.PI) / rate;
      l[i] = 0.35 * Math.sin(75 * t) + 0.2 * Math.sin(2600 * t);
      r[i] = 0.31 * Math.sin(75 * t) + 0.22 * Math.sin(7300 * t);
    }
    dsp.process(l, r, L, R);
    for (let i = 0; i < 128; i++)
      peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
    if (n % 4096 === 0) dsp.read();
  }
  assert(Number.isFinite(peak) && peak > 0);
  console.log(
    tpFactor,
    "× detector, peak",
    peak,
    "30 seconds processed in",
    (performance.now() - start) / 1000,
    "seconds",
  );
}
