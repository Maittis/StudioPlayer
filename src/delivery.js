// DC-normalized Blackman windowed sinc interpolation for peak detection.
export function kernel(factor = 4) {
  const count = [4, 8, 16].includes(factor) ? factor : 4,
    taps = count === 4 ? 24 : 48;
  return Array.from({ length: count - 1 }, (_, index) => {
    const phase = (index + 1) / count;
    const coefficients = Float64Array.from({ length: taps }, (_, i) => {
      const d = i - (taps / 2 - 1) - phase,
        x = (Math.PI * d) / (taps / 2);
      return (
        (Math.sin(Math.PI * d) / (Math.PI * d)) *
        (0.42 + 0.5 * Math.cos(x) + 0.08 * Math.cos(2 * x))
      );
    });
    const sum = coefficients.reduce((a, b) => a + b);
    return coefficients.map((v) => v / sum);
  });
}
const cache = new Map();
export function truePeak(buffer, envelope, factor = 4, floor = 0) {
  if (!cache.has(factor)) cache.set(factor, kernel(factor));
  const phases = cache.get(factor),
    taps = phases[0].length;
  let maximum = 0;
  // For a normalized FIR, summation by parts bounds the interpolated
  // value by the center sample plus max adjacent change times this norm.
  // Only limiter scans may ignore blocks provably below their ceiling.
  const norm =
    floor &&
    Math.max(
      ...phases.map((h) => {
        let sum = 0,
          total = 0;
        for (let k = 0; k < taps - 1; k++) {
          sum += h[k] - (k === taps / 2 - 1 ? 1 : 0);
          total += Math.abs(sum);
        }
        return total;
      }),
    );
  const [a, b, c] = phases;
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const x = buffer.getChannelData(ch);
    for (let i = 0; i < x.length; i++) {
      if (floor && i % 32 === 0 && i >= taps && i + 32 + taps <= x.length) {
        let change = 0,
          amplitude = 0;
        for (let j = i - taps / 2; j < i + 32 + taps / 2; j++) {
          change = Math.max(change, Math.abs(x[j] - x[j - 1]));
          amplitude = Math.max(amplitude, Math.abs(x[j]));
        }
        if (amplitude + change * norm < floor - 1e-7) {
          i += 31;
          continue;
        }
      }
      let p = 0,
        q = 0,
        r = 0;
      const start = i - (taps / 2 - 1);
      for (
        let k = Math.max(0, -start), end = Math.min(taps, x.length - start);
        k < end;
        k++
      ) {
        const s = x[start + k];
        p += a[k] * s;
        q += b[k] * s;
        r += c[k] * s;
      }
      let peak = Math.max(
        Math.abs(x[i]),
        Math.abs(p),
        Math.abs(q),
        Math.abs(r),
      );
      for (let j = 3; j < phases.length; j++) {
        let v = 0;
        const h = phases[j];
        for (
          let k = Math.max(0, -start), end = Math.min(taps, x.length - start);
          k < end;
          k++
        )
          v += x[start + k] * h[k];
        peak = Math.max(peak, Math.abs(v));
      }
      if (envelope) envelope[i] = Math.max(envelope[i], peak);
      maximum = Math.max(maximum, peak);
    }
  }
  return maximum;
}
export function limitPeaks(
  buffer,
  db,
  lookahead = 5,
  release = 100,
  factor = 4,
) {
  const limit = 10 ** (db / 20),
    rate = buffer.sampleRate;
  const future = Math.max(1, Math.round((lookahead * rate) / 1000));
  const peaks = new Float32Array(buffer.length);
  const before = truePeak(buffer, peaks, factor, limit);
  if (before <= limit) return 0;
  // Scan backwards to build a linear attack reaching each peak in time.
  let reduction = 0,
    step = 0;
  for (let i = buffer.length - 1; i >= 0; i--) {
    const need = 1 - limit / Math.max(limit, peaks[i]);
    reduction = Math.max(0, reduction - step);
    if (need > reduction) {
      reduction = need;
      step = need / future;
    }
    peaks[i] = reduction;
  }
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) =>
    buffer.getChannelData(i),
  );
  const decay = Math.exp(-1000 / (release * rate));
  reduction = 0;
  for (let i = 0; i < peaks.length; i++) {
    reduction = Math.max(peaks[i], reduction * decay);
    for (const data of channels) data[i] *= 1 - reduction;
  }
  // Gain modulation can create new intersample peaks. Verify the output.
  const trim = Math.min(1, limit / truePeak(buffer, null, factor, limit));
  if (trim < 1)
    for (const data of channels)
      for (let i = 0; i < data.length; i++) data[i] *= trim;
  return 20 * Math.log10(before / limit / trim);
}

// Raise level only after all tone and dynamics processing. The final
// limiter remains mandatory while boosting, even if its manual switch is off.
export function finishOutput(buffer, s) {
  const boost = Math.min(12, Math.max(0, s.finalGain || 0));
  if (boost) {
    const gain = 10 ** (boost / 20);
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      const samples = buffer.getChannelData(ch);
      for (let i = 0; i < samples.length; i++) samples[i] *= gain;
    }
  }
  if (boost || s.tpEnabled)
    buffer.tpReduction = limitPeaks(
      buffer,
      boost ? Math.min(-1.2, s.tpCeiling) : s.tpCeiling,
      s.tpLook,
      s.tpRelease,
      s.tpFactor,
    );
}

export function wav(buffer, bits = 16, dither = false, random = Math.random) {
  if (![16, 24, 32].includes(bits)) throw Error("Unsupported WAV depth");
  const bytes = bits / 8,
    float = bits === 32,
    header = float ? 56 : 44;
  const size = buffer.length * bytes * 2;
  if (size + header >= 2 ** 32) throw Error("WAV exceeds the RIFF size limit");
  const view = new DataView(new ArrayBuffer(header + size));
  const str = (i, s) => {
    for (const ch of s) view.setUint8(i++, ch.charCodeAt(0));
  };
  const u16 = (i, v) => view.setUint16(i, v, true),
    u32 = (i, v) => view.setUint32(i, v, true);
  str(0, "RIFF");
  u32(4, header + size - 8);
  str(8, "WAVEfmt ");
  u32(16, 16);
  u16(20, float ? 3 : 1);
  u16(22, 2);
  u32(24, buffer.sampleRate);
  u32(28, buffer.sampleRate * bytes * 2);
  u16(32, bytes * 2);
  u16(34, bits);
  if (float) {
    str(36, "fact");
    u32(40, 4);
    u32(44, buffer.length);
  }
  str(header - 8, "data");
  u32(header - 4, size);
  const scale = 2 ** (bits - 1);
  for (let ch = 0; ch < 2; ch++) {
    const samples = buffer.getChannelData(ch);
    for (
      let i = 0, offset = header + ch * bytes;
      i < samples.length;
      i++, offset += 2 * bytes
    ) {
      if (float) {
        view.setFloat32(offset, samples[i], true);
        continue;
      }
      const noise = dither ? random() - random() : 0;
      const v = Math.min(
        scale - 1,
        Math.max(-scale, Math.round(samples[i] * (scale - 1) + noise)),
      );
      view.setUint16(offset, v, true);
      if (bytes === 3) view.setUint8(offset + 2, v >> 16);
    }
  }
  return new Blob([view], { type: "audio/wav" });
}
