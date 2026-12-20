import test from "node:test";
import assert from "node:assert/strict";
import { fades, fadeOutput, scheduleFade } from "./src/fades.js";
import { mixCheck } from "./src/readiness.js";
import { qualityMeter } from "./src/monitor.js";
test("Fade-in and fade-out reach silence and preserve the middle on both channels", () => {
  const data = [new Float32Array(301).fill(1), new Float32Array(301).fill(-1)];
  const buffer = {
    length: 301,
    sampleRate: 100,
    numberOfChannels: 2,
    getChannelData: (i) => data[i],
  };
  fadeOutput(buffer, { fadeIn: 1, fadeOut: 1 });
  assert.deepEqual(
    [0, 50, 100, 200, 250, 300].map((i) => data[0][i]),
    [0, 0.5, 1, 1, 0.5, 0],
  );
  assert.ok(data[1].every((v, i) => v === -data[0][i]));
  assert.deepEqual(fades({ fadeIn: 2, fadeOut: 4 }, 3), [2, 1]);
});
test("Seeking into a fade starts at its current level", () => {
  const events = [];
  scheduleFade(
    {
      cancelScheduledValues() {},
      setValueAtTime: (...v) => events.push(v),
      linearRampToValueAtTime: (...v) => events.push(v),
    },
    { fadeOut: 4 },
    10,
    12,
    9,
  );
  assert.deepEqual(events, [
    [0.25, 12],
    [0, 13],
  ]);
});
function check(l, r = l, hits = []) {
  const meter = qualityMeter(48000);
  meter.add(l, r);
  return mixCheck(
    { peak: -6, correlation: 0 },
    meter.read(true),
    { frames: 100, hits },
    10,
  );
}
const tone = Float32Array.from(
  { length: 48000 },
  (_, i) => 0.5 * Math.sin(i * 0.07),
);
test("Clean stereo gets a cautious go-ahead and a brief tone does not trigger a warning", () => {
  assert.equal(
    check(tone, tone, [{ label: "Rumble", count: 1, time: 0.2 }]).title,
    "Ready to try mastering",
  );
  const result = check(tone, tone, [
    { label: "Low-mid buildup", hz: 275, count: 30, time: 4 },
  ]);
  assert.match(result.title, /Listen/);
  assert.match(result.findings[0].heading, /muddy/);
  assert.match(result.findings[0].text, /30%.*275 Hz/);
  assert.equal(result.findings[0].preview, 275);
  assert.equal(result.findings[0].time, 4);
});
test("Repeated clipping and severe loss on a single speaker trigger a mix review", () => {
  const clipped = tone.map((v) => Math.max(-1, Math.min(1, v * 4)));
  assert.match(check(clipped).title, /Revisit/);
  const phase = check(
    tone,
    tone.map((x) => -x),
  );
  assert.match(phase.title, /Revisit/);
  assert.equal(phase.findings[0].time, 0);
  assert.match(phase.findings[0].text, /single speaker/);
});
test("Reports measured mono loss and ignores weak opposite channel", () => {
  const weak = check(
    tone,
    tone.map((x) => -0.01 * x),
  );
  assert.equal(weak.findings.length, 0);
  const strong = check(
    tone,
    tone.map((x) => -0.5 * x),
  );
  assert.match(strong.findings[0].text, /10.0 dB.*1.0 seconds/);
  assert.equal(strong.findings[0].preview, "mono");
});
