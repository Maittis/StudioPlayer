import test from "node:test";
import assert from "node:assert/strict";
import { createProcessor, processMaster, rackDefaults } from "./src/plugins.js";

function tone(hz, amount = 0.5) {
  return Float32Array.from(
    { length: 48000 },
    (_, i) => amount * Math.sin((i * 2 * Math.PI * hz) / 48000),
  );
}
function run(input, params) {
  const l = input.slice(),
    r = Float32Array.from(l, (x) => x * -0.5);
  const meters = processMaster(
    { sampleRate: 48000, getChannelData: (i) => (i ? r : l) },
    params,
  );
  return { l, r, meters };
}
function rms(samples) {
  return Math.sqrt(samples.reduce((a, x) => a + x * x, 0) / samples.length);
}
test("bypass leaves PCM unchanged with all four processors armed", () => {
  const input = tone(60);
  const result = run(input, {
    bassComp: true,
    deEss: true,
    punch: true,
    limit: true,
    rackBypass: true,
  });
  assert.deepEqual(result.l, input);
  assert.deepEqual(result.meters, [0, 0, 0, 0]);
});
test("low compressor targets bass and preserves upper spectrum", () => {
  const low = tone(50),
    hi = tone(5000);
  const result = run(low, { bassComp: true });
  assert.ok(result.meters[0] > 6);
  assert.ok(rms(result.l) < rms(low) * 0.65);
  assert.deepEqual(run(hi, { bassComp: true }).l, hi);
});
test("de-esser reacts to treble and respects depth", () => {
  const high = tone(10000),
    low = tone(100);
  const result = run(high, { deEss: true, essDepth: 4 });
  assert.ok(result.meters[1] > 3.9 && result.meters[1] < 4.01);
  assert.ok(rms(result.l) < rms(high) * 0.85);
  assert.deepEqual(run(low, { deEss: true }).l, low);
});
test("transient controls change onset independently from sustain", () => {
  const input = new Float32Array(48000).fill(0.25);
  const { l } = run(input, { punch: true, attackDb: 6, tailDb: -3 });
  assert.ok(l[0] > 0.47);
  assert.ok(l.at(-1) < 0.18);
});
test("final linked limiter bounds both channels and preserves stereo ratio", () => {
  const { l, r, meters } = run(tone(750, 1.4), {
    limit: true,
    driveDb: 6,
    limitDb: -6,
  });
  assert.ok(meters[3] > 14);
  assert.ok(
    l.every((x, i) => Math.abs(x) <= 0.50119 && Math.abs(x + 2 * r[i]) < 1e-6),
  );
});
test("worklet-sized blocks equal full-buffer renders", () => {
  const settings = {
    ...rackDefaults(),
    bassComp: true,
    deEss: true,
    punch: true,
    limit: true,
  };
  const input = tone(250),
    { l } = run(input, settings);
  const dsp = createProcessor(48000);
  dsp.configure(settings);
  const a = input.slice(),
    b = Float32Array.from(a, (x) => x * -0.5);
  for (let i = 0; i < a.length; i += 128) {
    const left = a.subarray(i, i + 128),
      right = b.subarray(i, i + 128);
    dsp.process(left, right, left, right);
  }
  assert.deepEqual(a, l);
});
import { plugins } from "./src/plugins.js";
import {
  banks,
  chains,
  chainPatch,
  identifyRack,
  pluginPatch,
} from "./src/rack-presets.js";
test("all factory settings respect control ranges, steps and processor boundaries", () => {
  for (const p of plugins) {
    for (const name of Object.keys(banks[p.key])) {
      const patch = pluginPatch(p, name);
      assert.equal(Object.keys(patch).length, 4);
      assert.equal(patch[p.key], true);
      for (const [key, , min, max, step] of p.controls) {
        assert.ok(patch[key] >= min && patch[key] <= max, name + " " + key);
        const ticks = (patch[key] - min) / step;
        assert.ok(Math.abs(Math.round(ticks) - ticks) < 1e-7);
      }
    }
  }
});
test("full rack presets produce distinct stereo renders within their sample ceilings", () => {
  const results = new Set();
  for (const preset of chains) {
    const params = chainPatch(preset);
    assert.equal(identifyRack(params).chain.name, preset.name);
    const signal = Float32Array.from(
      { length: 48000 },
      (_, i) =>
        0.64 * Math.sin(i * 0.011) +
        0.2 * Math.sin(i * 1.12) +
        0.55 * Math.exp(-(i % 4800) / 200),
    );
    const { l, r } = run(signal, params);
    assert.ok(
      l.every(
        (x, i) =>
          Math.abs(x) <= 10 ** (params.limitDb / 20) + 1e-6 &&
          Math.abs(r[i]) < 1,
      ),
      preset.name,
    );
    results.add(rms(l).toFixed(6));
  }
  assert.equal(results.size, chains.length);
});
