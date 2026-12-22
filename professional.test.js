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
  for (const [key] of [...units.slice(0, 5), ["balance"]]) {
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

function toneGain(hz, level, side, patch, from = 44100, to = 88200) {
  const b = audio(
    (t, ch) => Math.sin(2 * Math.PI * hz * t) * level * (ch && side ? -1 : 1),
  );
  const energy = () =>
    b
      .getChannelData(0)
      .subarray(from, to)
      .reduce((sum, x) => sum + x * x, 0);
  const dry = energy();
  processMaster(b, { ...characterDefaults(), balance: true, ...patch });
  return 10 * Math.log10(energy() / dry);
}
test("Balance ducks strong mud while retaining more of the center and leaving quiet warmth alone", () => {
  const mudOnly = { balanceBass: 0, balanceVoice: 0, balanceKick: 0 };
  const center = toneGain(300, 0.25, false, mudOnly);
  const side = toneGain(300, 0.25, true, mudOnly);
  assert.ok(side < -2.4 && center > side && center < -1);
  assert.ok(Math.abs(toneGain(300, 0.01, false, mudOnly)) < 0.001);
});
test("Balance enhances centered bass and presence without raising side vocals", () => {
  assert.ok(toneGain(80, 0.2, false, {}) > 1);
  assert.ok(toneGain(2550, 0.2, false, {}) > 0.7);
  assert.ok(Math.abs(toneGain(2550, 0.2, true, {})) < 0.01);
});
test("Kick control emphasizes the onset rather than raising the sustained bass", () => {
  const kickOnly = {
    balanceBass: 0,
    balanceVoice: 0,
    balanceMud: 0,
    balanceKick: 3,
  };
  assert.ok(toneGain(78, 0.25, false, kickOnly, 0, 882) > 1.5);
  assert.ok(Math.abs(toneGain(78, 0.25, false, kickOnly)) < 0.01);
});
import { fullnessPlan, pushPlan } from "./src/fullness.js";
import { finishOutput, truePeak } from "./src/delivery.js";
test("Speaker fullness lifts body and upper sides while protecting sub bass and mono", () => {
  function change(hz, side) {
    const a = audio(
      (t, ch) => 0.15 * Math.sin(2 * Math.PI * hz * t) * (side && ch ? -1 : 1),
    );
    const level = () =>
      Math.sqrt(
        a
          .getChannelData(0)
          .slice(44100)
          .reduce((sum, x) => sum + x * x, 0),
      );
    const before = level();
    processMaster(a, {
      ...characterDefaults(),
      fullness: true,
      fullBass: 2,
      fullBody: 2,
      fullSpace: 25,
    });
    if (side)
      assert.ok(
        a
          .getChannelData(0)
          .every((x, i) => Math.abs(x + a.getChannelData(1)[i]) < 1e-6),
      );
    return 20 * Math.log10(level() / before);
  }
  assert.ok(change(65, false) > 1.9 && change(133, false) > 1.9);
  assert.ok(change(15, false) < 0.2);
  assert.ok(change(65, true) < 0.1 && change(3000, true) > 1.5);
});
test("Reference voicings differ and avoid widening mono sources", () => {
  const source = { bands: [-20, -6, -8], sideRatio: 0, correlation: 1 };
  const roots = fullnessPlan(source, true),
    afro = fullnessPlan(source, false);
  assert.equal(roots.fullSpace, 0);
  assert.ok(roots.fullBass > afro.fullBass && roots.fullBody < afro.fullBody);
});
test("Auto boost respects peak budget and limits the rendered signal", () => {
  const a = audio((t) => 0.5 * Math.sin(2 * Math.PI * 1000 * t));
  const plan = pushPlan(-22, -6, -1, true);
  assert.equal(plan.finalGain, 7.5);
  assert.equal(pushPlan(-22, -6, -1, false).finalGain, 6);
  assert.equal(pushPlan(-9, -5, -1, true).finalGain, 0);
  finishOutput(a, { ...plan, tpLook: 5, tpRelease: 100, tpFactor: 4 });
  assert.ok(20 * Math.log10(truePeak(a)) <= -1.19);
  assert.ok(a.tpReduction < 3);
});
test("Roundness produces an audible upper bass octave and survives live block boundaries", () => {
  const input = () => audio((t) => 0.15 * Math.sin(2 * Math.PI * 70 * t));
  const a = input(),
    b = input();
  const settings = {
    ...characterDefaults(),
    fullness: true,
    fullRound: 90,
    fullBody: 4,
    fullBass: 3.2,
  };
  processMaster(a, settings);
  const stage = character(44100);
  stage.configure(settings);
  for (let i = 0; i < b.length; i += 128)
    stage.process(
      ...[0, 1].map((ch) => b.getChannelData(ch).subarray(i, i + 128)),
    );
  assert.deepEqual(a.getChannelData(0), b.getChannelData(0));
  const x = a.getChannelData(0).subarray(44100);
  const amplitude = (hz) =>
    (2 *
      Math.hypot(
        ...[Math.cos, Math.sin].map((fn) =>
          x.reduce(
            (sum, v, i) => sum + v * fn((2 * Math.PI * hz * i) / 44100),
            0,
          ),
        ),
      )) /
    44100;
  assert.ok(amplitude(140) > 0.015);
  assert.ok(amplitude(0) < 0.0001);
});
