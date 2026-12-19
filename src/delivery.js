// Three fractional phases plus the original samples form a 4x peak detector.
// Windowed sinc, 24 taps per phase. Normalize each phase for unity DC.
const taps = 24;
const phases = [0.25, 0.5, 0.75].map((phase) => {
  const coefficients = Float64Array.from({ length: taps }, (_, i) => {
    const d = i - 11 - phase,
      x = (Math.PI * d) / 12;
    return (
      (Math.sin(Math.PI * d) / (Math.PI * d)) *
      (0.42 + 0.5 * Math.cos(x) + 0.08 * Math.cos(2 * x))
    );
  });
  const sum = coefficients.reduce((a, b) => a + b);
  return coefficients.map((v) => v / sum);
});
export function truePeak(buffer, envelope) {
  let maximum = 0;
  const [a, b, c] = phases;
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const x = buffer.getChannelData(ch);
    for (let i = 0; i < x.length; i++) {
      let p = 0,
        q = 0,
        r = 0;
      const start = i - 11;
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
      const peak = Math.max(
        Math.abs(x[i]),
        Math.abs(p),
        Math.abs(q),
        Math.abs(r),
      );
      if (envelope) envelope[i] = Math.max(envelope[i], peak);
      maximum = Math.max(maximum, peak);
    }
  }
  return maximum;
}
export function limitPeaks(buffer, db, lookahead = 5, release = 100) {
  const limit = 10 ** (db / 20),
    rate = buffer.sampleRate;
  const future = Math.max(1, Math.round((lookahead * rate) / 1000));
  const peaks = new Float32Array(buffer.length);
  const before = truePeak(buffer, peaks);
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
  const trim = Math.min(1, limit / truePeak(buffer));
  if (trim < 1)
    for (const data of channels)
      for (let i = 0; i < data.length; i++) data[i] *= trim;
  return 20 * Math.log10(before / limit / trim);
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
