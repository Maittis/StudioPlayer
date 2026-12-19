import { test } from "node:test";
import assert from "node:assert/strict";
import { profiles, adapt } from "./src/profiles.js";
test("four adaptive profiles respond to the source and avoid copying clipped peaks", () => {
  const input = { ...profiles[0], correlation: 0.55 };
  for (const p of profiles) {
    const plan = adapt(input, p);
    assert.equal(adapt(input, p, true).target, p.lufs);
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
    4,
  );
});
