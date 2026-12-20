import { test } from "node:test";
import assert from "node:assert/strict";
import { profiles, adapt } from "./src/profiles.js";
test("All adaptive profiles respond to the source and avoid copying clipped peaks", () => {
  const input = { ...profiles[0], correlation: 0.55 };
  for (const p of profiles) {
    const plan = adapt(input, p);
    assert.equal(adapt(input, p, true).target, p.lockLevel ? p.target : p.lufs);
    assert.equal(plan.tpCeiling, -1.2);
    assert.equal(plan.tpEnabled, true);
    assert.deepEqual(adapt(p, p).eq.map(Math.abs), Array(10).fill(0));
    assert.ok(plan.eq.every((v) => v >= -4 && v <= 3));
    assert.equal(adapt({ ...input, sideRatio: 0 }, p).width, 100);
    assert.notDeepEqual(
      plan.eq,
      adapt({ ...input, bands: input.bands.map((v) => v + 3) }, p).eq,
    );
  }
  assert.equal(adapt(input, profiles[3]).target, -14);
  assert.equal(
    new Set(profiles.map((p) => JSON.stringify(adapt(input, p).eq))).size,
    profiles.length,
  );
});
test("Afro Presence keeps reference peak headroom with either level preference", () => {
  const p = profiles.find((x) => x.name === "Afro Presence");
  for (const measured of [true, false]) {
    const result = adapt(profiles[0], p, measured);
    assert.equal(result.target, -11.2);
    assert.equal(result.tpCeiling, -1.2);
    assert.ok(result.width < 100);
  }
});
test("Roots Bass adapts low-end gain without copying the reference overshoot", () => {
  const ref = profiles.find((p) => p.name === "Roots Bass");
  const thin = {
    ...ref,
    bands: ref.bands.map((v, i) => (i === 1 ? v - 5 : v)),
  };
  const normal = adapt(thin, ref),
    loud = adapt(thin, ref, true);
  assert.equal(normal.target, -12.9);
  assert.equal(loud.target, -10.2);
  assert.ok(normal.eq[1] > 0 && normal.eq[1] <= 3);
  assert.equal(loud.tpCeiling, -1.2);
  assert.equal(normal.tpCeiling, loud.tpCeiling);
  assert.deepEqual(normal.eq, loud.eq);
});

import { truePeak } from "./src/delivery.js";
test("Limiter skips only intervals below the ceiling", () => {
  const data = Float32Array.from(
    { length: 48000 },
    (_, i) => 0.52 * Math.sin(i * 0.01) + 0.08 * Math.sin(i * 0.28),
  );
  for (let i = 0; i < data.length; i += 301) data[i] = i % 2 ? -0.92 : 0.98;
  const buffer = { numberOfChannels: 1, getChannelData: () => data };
  for (const factor of [4, 8, 16]) {
    const full = new Float32Array(data.length),
      fast = full.slice();
    assert.equal(
      truePeak(buffer, fast, factor, 0.8),
      truePeak(buffer, full, factor),
    );
    assert.ok(fast.some((v, i) => v === 0 && full[i] > 0));
    assert.ok(full.every((v, i) => v <= 0.8 || fast[i] === v));
  }
});
test("Strength increases EQ contrast without changing the loudness target", () => {
  const soft = adapt(profiles[0], profiles[3], false, 0.25),
    bold = adapt(profiles[0], profiles[3], false, 1.5);
  assert.equal(soft.target, bold.target);
  assert.ok(bold.eq.some((v, i) => Math.abs(v - soft.eq[i]) > 2));
});
