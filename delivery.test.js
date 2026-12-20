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
import { finish, finishingDefaults, suggest } from "./src/finishing.js";
import { fingerprint } from "./src/reference.js";
const power = (b) =>
  Math.sqrt(b.getChannelData(0).reduce((sum, x) => sum + x * x, 0) / b.length);
const sine = (hz, v = 0.5, side = false) =>
  signal(
    (i, c) =>
      v * Math.sin((2 * Math.PI * i * hz) / 48000) * (side && c ? -1 : 1),
  );
test("dynamic EQ only cuts a loud in-band signal", () => {
  const s = {
    ...finishingDefaults(),
    dynamic: true,
    dynHz: 3000,
    dynThreshold: -20,
    dynMax: 6,
  };
  for (const [hz, v, limit] of [
    [3000, 0.5, 0.55],
    [3000, 0.01, 1.001],
    [200, 0.5, 1.001],
  ]) {
    const b = sine(hz, v),
      before = power(b);
    finish(b, s);
    const ratio = power(b) / before;
    assert.ok(ratio < limit && ratio > limit - 0.08);
  }
});
test("M/S EQ changes the center while preserving side", () => {
  for (const side of [true, false]) {
    const b = sine(2500, 0.3, side),
      before = power(b);
    finish(b, { ...finishingDefaults(), msEq: true, ms01: -6 });
    assert.ok(Math.abs(power(b) / before - (side ? 1 : 0.501)) < 0.002);
  }
});
test("multiband gain and resonance detection are frequency selective", () => {
  const s = {
    ...finishingDefaults(),
    multi: true,
    ratio0: 1,
    ratio1: 1,
    ratio2: 1,
    ratio3: 1,
    ratio4: 1,
    ratio5: 1,
    trim0: -6,
  };
  for (const hz of [30, 8000]) {
    const b = sine(hz),
      before = power(b);
    finish(b, s);
    assert.ok(Math.abs(power(b) / before - (hz === 30 ? 0.632 : 1)) < 0.02);
  }
  const b = sine(2500),
    before = power(b);
  finish(b, { ...finishingDefaults(), resonance: true, resMax: 5 });
  assert.ok(Math.abs(b.resonances[0] - 2500) < 10 && power(b) < before * 0.65);
  assert.notDeepEqual(
    suggest(fingerprint(sine(40))),
    suggest(fingerprint(sine(7700))),
  );
});
import { monitoringGains } from "./src/audition.js";
import { measure } from "./src/mastering.js";
test("comparison attenuates the louder source and keeps headroom", () => {
  const gains = monitoringGains([
    { lufs: -10, tp: 1 },
    { lufs: -16, tp: -2 },
  ]);
  assert.equal(gains[1], 1);
  assert.ok(Math.abs(20 * Math.log10(gains[0]) + 6) < 1e-6);
});
test("rolling loudness and gated range follow a 10 dB level change", () => {
  const audio = signal(
    (i) =>
      Math.sin((2 * Math.PI * i) / 48) * (i < 48000 * 6 ? 0.1 : 0.31622777),
    48000,
    12,
  );
  const history = {};
  measure(audio, history);
  assert.equal(history.shortTerm[28], null);
  assert.ok(Math.abs(history.range - 10) < 0.2);
  assert.ok(Math.abs(history.momentary[40] + 20) < 0.1);
  assert.ok(Math.abs(history.shortTerm[110] + 10) < 0.1);
});
test("hardware meters measure peak reduction before output trim", () => {
  const settings = {
    ...finishingDefaults(),
    multi: true,
    ratio0: 4,
    threshold0: -36,
    ratio1: 1,
    ratio2: 1,
    ratio3: 1,
    ratio4: 1,
    ratio5: 1,
  };
  const readings = [-6, 6].map((trim0) => {
    const b = sine(50);
    finish(b, { ...settings, trim0 });
    return b.bandReduction;
  });
  assert.ok(readings[0][0] > 10);
  assert.ok(Math.abs(readings[0][0] - readings[1][0]) < 1e-6);
  assert.deepEqual(readings[0].slice(1), [0, 0, 0, 0, 0]);
});
import { six, edges, splits } from "./src/six.js";
test("six isolated outputs sum to dry, crossovers move and monitoring stays out of renders", () => {
  const s = { ...finishingDefaults(), multi: true };
  for (let i = 0; i < 6; i++) s["ratio" + i] = 1;
  function process(settings, hz) {
    const dsp = six(48000),
      b = sine(hz),
      a = b.getChannelData(0),
      r = b.getChannelData(1);
    dsp.configure({ ...s, ...settings });
    dsp.process(a, r, a, r);
    return b;
  }
  const dry = sine(800).getChannelData(0),
    sum = new Float64Array(dry.length);
  for (let i = 0; i < 6; i++) {
    const part = process({ ["soloBand" + i]: true }, 800).getChannelData(0);
    part.forEach((v, k) => (sum[k] += v));
  }
  assert.ok(sum.every((v, k) => Math.abs(v - dry[k]) < 1e-6));
  assert.ok(
    power(process({ soloBand0: true, split0: 200 }, 100)) >
      1.6 * power(process({ soloBand0: true }, 100)),
  );
  assert.equal(power(process({ soloBand1: true, muteBand1: true }, 100)), 0);
  assert.deepEqual(edges({ split1: 20 }), splits);
  const b = sine(800);
  finish(b, {
    ...s,
    soloBand0: true,
    muteBand2: true,
    trim2: -6,
    bypassBand2: true,
  });
  assert.ok(b.getChannelData(0).every((x, k) => Math.abs(x - dry[k]) < 1e-6));
});
test("live blocks and rendered dynamics agree, with timestamped gain reduction", () => {
  const settings = {
    ...finishingDefaults(),
    multi: true,
    threshold1: -36,
    ratio1: 4,
  };
  const live = sine(100),
    offline = sine(100),
    dsp = six(48000);
  dsp.configure(settings);
  const a = live.getChannelData(0),
    r = live.getChannelData(1);
  for (let k = 0; k < a.length; k += 128)
    dsp.process(a, r, a, r, k, Math.min(a.length, k + 128));
  finish(offline, settings);
  assert.deepEqual(a, offline.getChannelData(0));
  assert.equal(offline.bandHistory.length, 24);
  assert.ok(offline.bandHistory[0][1] < offline.bandReduction[1]);
});
import { impulse, latency } from "./src/reference.js";
test("linear phase FIR is symmetric, flat at unity and reaches the 1 kHz target", () => {
  for (const rate of [44100, 96000]) {
    const zero = Array(10).fill(0),
      center = latency(rate);
    assert.equal(impulse(rate, zero)[center], 1);
    zero[5] = 6;
    const h = impulse(rate, zero);
    assert.deepEqual(h, h.slice().reverse());
    const gain = h.reduce(
      (v, x, i) => v + x * Math.cos((2 * Math.PI * 1000 * (i - center)) / rate),
      0,
    );
    assert.ok(Math.abs(20 * Math.log10(gain) - 6) < 0.02);
  }
});
test("selectable true peak interpolation bounds high frequency stereo", () => {
  for (const factor of [4, 8, 16]) {
    const b = signal((i) => 1.15 * Math.sin(i * 1.32 + 0.21), 48000, 0.1);
    limitPeaks(b, -1, 5, 100, factor);
    assert.ok(truePeak(b, null, factor) <= 10 ** (-1 / 20) + 1e-6);
  }
});
test("width collapses only selected side bands and preserves mono", () => {
  const s = { ...finishingDefaults(), multi: true, image0: 0 };
  for (let i = 0; i < 6; i++) s["ratio" + i] = 1;
  for (const [hz, side] of [
    [10, true],
    [9000, true],
    [10, false],
  ]) {
    const b = sine(hz, 0.4, side),
      before = power(b);
    finish(b, s);
    assert.ok(
      Math.abs(power(b) / before - (side && hz === 10 ? 0.165 : 1)) < 0.02,
    );
  }
});
import {
  monitorChain,
  liveLimit,
  qualityMeter,
  scanQuality,
} from "./src/monitor.js";
import { createProcessor, processMaster, rackDefaults } from "./src/plugins.js";
import { kernel } from "./src/delivery.js";
import { toneFactory, findPeaks } from "./src/finishing.js";
import { transform } from "./src/reference.js";
test("live stereo, dynamic EQ and rack maintain offline response across blocks", () => {
  const s = {
    ...finishingDefaults(),
    ...rackDefaults(),
    multi: true,
    image1: 130,
    dynamic: true,
    dynHz: 500,
    dynThreshold: -28,
    msEq: true,
    ms01: -4,
    ms10: 2,
    ess: true,
    bassComp: true,
  };
  const chain = monitorChain(
    48000,
    createProcessor,
    six,
    toneFactory,
    liveLimit,
    kernel,
    transform,
    findPeaks,
    qualityMeter,
  );
  chain.configure(s);
  const make = () =>
    signal(
      (i, c) => 0.4 * Math.sin(i * 0.065 + c) + 0.35 * Math.sin(i * 0.015),
      48000,
      0.4,
    );
  const a = make(),
    b = make();
  finish(a, s);
  processMaster(a, s);
  for (let j = 0; j < b.length; j += 128) {
    const x = b.getChannelData(0).subarray(j, j + 128),
      y = b.getChannelData(1).subarray(j, j + 128);
    chain.process(x, y, x, y);
  }
  for (const c of [0, 1])
    assert.deepEqual(b.getChannelData(c), a.getChannelData(c));
});
test("live limiter catches intersample overs at all detector rates", () => {
  for (const tpFactor of [4, 8, 16]) {
    const b = signal(
      (i) => 1.15 * Math.sin(Math.PI * (0.25 + 0.5 * i)),
      48000,
      0.1,
    );
    const limit = liveLimit(
      48000,
      { tpFactor, tpLook: 3, tpRelease: 80, tpCeiling: -2 },
      kernel,
    );
    limit(b.getChannelData(0), b.getChannelData(1));
    assert.ok(Math.max(...b.getChannelData(0)) < 0.59);
  }
});
test("quality checks identify clipped peaks and short phase cancellation", () => {
  const b = signal(
    (i, c) =>
      Math.min(0.9, 1.4 * Math.sin(i * 0.1)) * (c && i > 19200 ? -1 : 1),
  );
  assert.match(
    scanQuality(b),
    /Distortion risk.*Mono cancellation risk at 0.40/,
  );
  assert.match(scanQuality(sine(440)), /No clipping or phase flags/);
});

const bandCut = {
  enabled: true,
  mode: "notch",
  hz: 500,
  width: 80,
  depth: 18,
  keyed: false,
  threshold: -24,
};
function bandTest(buffer, config, frames = 128) {
  const dsp = six(buffer.sampleRate);
  const settings = { ...finishingDefaults(), multi: true, ...config };
  for (let i = 0; i < 6; i++) settings["ratio" + i] = 1;
  dsp.configure(settings);
  const l = buffer.getChannelData(0),
    r = buffer.getChannelData(1);
  for (let n = 0; n < l.length; n += frames)
    dsp.process(l, r, l, r, n, Math.min(l.length, n + frames));
  return buffer;
}
function amplitudeAt(b, hz) {
  const x = b.getChannelData(0);
  let real = 0,
    imag = 0;
  for (let i = 24000; i < 48000; i++) {
    const phase = (2 * Math.PI * i * hz) / 48000;
    real += x[i] * Math.cos(phase);
    imag += x[i] * Math.sin(phase);
  }
  return Math.hypot(real, imag) / 12000;
}
test("Band cleanup targets only the chosen band and bypass restores the input", () => {
  const gain = (hz, mode, opts = {}) => {
    const base = { soloBand2: true, ...opts };
    const dry = bandTest(sine(hz), base);
    const wet = bandTest(sine(hz), {
      ...base,
      cleanBand2: { ...bandCut, mode },
    });
    return 20 * Math.log10(amplitudeAt(wet, hz) / amplitudeAt(dry, hz));
  };
  assert.ok(Math.abs(gain(500, "notch") + 18) < 0.01);
  assert.ok(Math.abs(gain(500, "notch", { bypassBand2: true })) < 0.001);
  assert.ok(
    Math.abs(gain(500, "notch", { soloBand2: false, soloBand1: true })) < 0.001,
  );
  assert.ok(gain(50, "lowCut") < -16);
  assert.ok(gain(5000, "highCut") < -16);
  assert.ok(Math.abs(gain(800, "notch")) < 0.2);
});
test("Bass trigger attenuates a mid harmonic during strong bass and preserves quiet passages", () => {
  const cfg = { soloBand2: true, cleanBand2: { ...bandCut, keyed: true } };
  for (const bass of [0.01, 0.6]) {
    const song = () =>
      signal(
        (i) =>
          bass * Math.sin((i * 2 * Math.PI * 75) / 48000) +
          0.06 * Math.sin((i * 2 * Math.PI * 500) / 48000),
      );
    const wet = bandTest(song(), cfg),
      dry = bandTest(song(), { soloBand2: true });
    const db = 20 * Math.log10(amplitudeAt(wet, 500) / amplitudeAt(dry, 500));
    assert.ok(bass < 0.1 ? Math.abs(db) < 0.01 : db < -17, String(db));
  }
});
test("All six cleanup filters agree in streamed blocks and offline renders", () => {
  const cfg = { ...finishingDefaults(), multi: true };
  for (let i = 0; i < 6; i++) {
    cfg["ratio" + i] = 1;
    cfg["cleanBand" + i] = {
      ...bandCut,
      mode: ["notch", "lowCut", "highCut"][i % 3],
      hz: [40, 70, 600, 1900, 4600, 15000][i],
      keyed: i % 2 === 1,
    };
  }
  const song = () =>
    signal(
      (i, c) =>
        0.4 * Math.sin(i * 0.012) + 0.15 * Math.cos(i * (c ? 0.5 : 0.27)),
    );
  const live = bandTest(song(), cfg),
    file = song();
  finish(file, cfg);
  for (let i = 0; i < 2; i++)
    assert.deepEqual(file.getChannelData(i), live.getChannelData(i));
});

import { finishOutput } from "./src/delivery.js";
test("Final boost adds clean gain below the ceiling and protects peaks above it", () => {
  const settings = {
    finalGain: 6,
    tpEnabled: false,
    tpCeiling: 0,
    tpFactor: 4,
    tpLook: 5,
    tpRelease: 100,
  };
  const quiet = sine(500, 0.05),
    before = power(quiet);
  finishOutput(quiet, settings);
  assert.ok(Math.abs(20 * Math.log10(power(quiet) / before) - 6) < 0.001);
  assert.equal(quiet.tpReduction, 0);
  for (const ceiling of [0, -3]) {
    const loud = sine(500, 0.9);
    finishOutput(loud, { ...settings, tpCeiling: ceiling });
    assert.ok(loud.tpReduction > 5);
    assert.ok(truePeak(loud) <= 10 ** (Math.min(-1.2, ceiling) / 20) + 1e-6);
  }
});
test("Live final boost follows the rack even without the manual limiter", () => {
  const chain = monitorChain(
    48000,
    createProcessor,
    six,
    toneFactory,
    liveLimit,
    kernel,
    transform,
    findPeaks,
    qualityMeter,
  );
  chain.configure({
    ...finishingDefaults(),
    ...rackDefaults(),
    finalGain: 9,
    tpCeiling: 0,
    tpFactor: 4,
    tpLook: 5,
    tpRelease: 100,
  });
  const b = sine(500, 0.6);
  const l = b.getChannelData(0),
    r = b.getChannelData(1);
  chain.process(l, r, l, r);
  assert.ok(power(b) > 0.55 && truePeak(b) < 0.873);
});
