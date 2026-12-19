// K-weighting filters derived from the BS.1770 48 kHz response.
function weighting(rate) {
  function stage(freq, q, b0, b1, b2) {
    const k = Math.tan((Math.PI * freq) / rate),
      d = 1 + k / q + k * k;
    const a1 = (2 * (k * k - 1)) / d,
      a2 = (1 - k / q + k * k) / d;
    const b = b0
      ? [
          (b0 + (b1 * k) / q + b2 * k * k) / d,
          (2 * (b2 * k * k - b0)) / d,
          (b0 - (b1 * k) / q + b2 * k * k) / d,
        ]
      : [1, -2, 1];
    let s1 = 0,
      s2 = 0;
    return (x) => {
      const y = b[0] * x + s1;
      s1 = b[1] * x - a1 * y + s2;
      s2 = b[2] * x - a2 * y;
      return y;
    };
  }
  const gain = 10 ** (3.999843853973347 / 20);
  const shelf = stage(
    1681.974450955533,
    0.7071752369554196,
    gain,
    gain ** 0.4996667741545416,
    1,
  );
  const cut = stage(38.13547087602444, 0.5003270373238773);
  return (x) => cut(shelf(x));
}

export function measure(buffer) {
  const hop = Math.round(buffer.sampleRate * 0.1);
  const energy = new Float64Array(Math.max(4, Math.ceil(buffer.length / hop)));
  let peak = 0,
    sum = 0,
    cross = 0,
    left = 0,
    right = 0;
  const a = buffer.getChannelData(0),
    b = buffer.getChannelData(Math.min(1, buffer.numberOfChannels - 1));
  const l = weighting(buffer.sampleRate),
    r = weighting(buffer.sampleRate);
  for (let i = 0; i < a.length; i++) {
    const x = a[i],
      y = b[i];
    peak = Math.max(peak, Math.abs(x), Math.abs(y));
    left += x * x;
    right += y * y;
    cross += x * y;
    sum += l(x) ** 2 + (buffer.numberOfChannels === 1 ? 0 : r(y) ** 2);
    if ((i + 1) % hop === 0 || i === a.length - 1) {
      energy[Math.floor(i / hop)] = sum;
      sum = 0;
    }
  }
  const blocks = [];
  for (let i = 3; i < Math.max(4, Math.floor(buffer.length / hop)); i++)
    blocks.push(
      (energy[i] + energy[i - 1] + energy[i - 2] + energy[i - 3]) / (4 * hop),
    );
  const loud = (e) => -0.691 + 10 * Math.log10(e);
  function gated(threshold) {
    let total = 0,
      count = 0;
    for (const e of blocks)
      if (loud(e) > threshold) {
        total += e;
        count++;
      }
    return loud(count ? total / count : 0);
  }
  return {
    lufs: gated(Math.max(-70, gated(-70) - 10)),
    peak: 20 * Math.log10(peak),
    rms: 10 * Math.log10((left + right) / (2 * a.length)),
    sideRatio: Math.sqrt(
      Math.max(0, left + right - 2 * cross) /
        Math.max(1e-15, left + right + 2 * cross),
    ),
    correlation: left * right ? cross / Math.sqrt(left * right) : null,
  };
}

export const styles = {
  Transparent: { threshold: -10, ratio: 1.5 },
  "Vocal focus": { low: -1, mid: 2, high: 1.5, threshold: -18, ratio: 2 },
  "Warm tone": { low: 2, high: -1.5, threshold: -16, ratio: 2, width: 95 },
  "Club punch": {
    low: 2.5,
    mid: -1,
    high: 1,
    threshold: -20,
    ratio: 4,
    width: 115,
  },
  "Wide air": { high: 2, threshold: -12, ratio: 2, width: 135 },
};
export const masteringDefaults = () => ({
  width: 100,
  ceiling: -1,
  protect: false,
  target: -14,
});

// A mid/side matrix followed by an optional soft clipper. Both stereo
// channels share the same curve and ceiling. No intersample peak guarantee.
export function outputStage(c, output) {
  const input = c.createGain(),
    split = c.createChannelSplitter(2),
    join = c.createChannelMerger(2);
  input.channelCount = 2;
  input.channelCountMode = "explicit";
  input.connect(split);
  const direct = [],
    cross = [];
  for (let i = 0; i < 2; i++) {
    const same = c.createGain(),
      other = c.createGain();
    split.connect(same, i);
    split.connect(other, i);
    same.connect(join, 0, i);
    other.connect(join, 0, 1 - i);
    direct.push(same);
    cross.push(other);
  }
  const clip = c.createWaveShaper();
  join.connect(clip).connect(output);
  let previous;
  function update(settings) {
    const width = (settings.width ?? 100) / 100;
    for (const node of direct) node.gain.value = (1 + width) / 2;
    for (const node of cross) node.gain.value = (1 - width) / 2;
    const ceiling = settings.protect ? settings.ceiling : null;
    if (previous === ceiling) return;
    previous = ceiling;
    if (ceiling === null) {
      clip.curve = null;
      return;
    }
    const limit = 10 ** (ceiling / 20),
      knee = 0.85 * limit;
    clip.curve = Float32Array.from({ length: 8193 }, (_, i) => {
      const x = i / 4096 - 1;
      return Math.abs(x) <= knee
        ? x
        : Math.sign(x) *
            (knee +
              (limit - knee) *
                Math.tanh((Math.abs(x) - knee) / (limit - knee)));
    });
  }
  return { input, update };
}
