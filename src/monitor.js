// A streaming lookahead delay with a sliding maximum over interpolated peaks.
export function liveLimit(rate, s, kernel) {
  const phases = kernel(s.tpFactor),
    taps = phases[0].length,
    look = Math.round((rate * s.tpLook) / 1000),
    delay = look + taps / 2,
    size = delay + taps + 2;
  const a = new Float32Array(size * 2),
    b = new Float32Array(size * 2),
    q = new Float64Array(size),
    time = new Float64Array(size);
  const ceiling =
      10 **
      ((s.finalGain > 0 ? Math.min(-1.2, s.tpCeiling) : s.tpCeiling) / 20),
    release = Math.exp(-1000 / (rate * s.tpRelease));
  let head = 0,
    tail = 0,
    n = 0,
    reduction = 0;
  return (l, r) => {
    for (let i = 0; i < l.length; i++, n++) {
      const pos = n % size;
      a[pos] = a[pos + size] = l[i];
      b[pos] = b[pos + size] = r[i];
      const first = pos + size - taps + 1,
        mid = pos + size - taps / 2;
      let peak = Math.max(Math.abs(a[mid]), Math.abs(b[mid]));
      for (let p = 0; p < phases.length; p++) {
        const h = phases[p];
        let x = 0,
          y = 0;
        for (let j = 0; j < taps; j++) {
          x += h[j] * a[first + j];
          y += h[j] * b[first + j];
        }
        peak = Math.max(peak, Math.abs(x), Math.abs(y));
      }
      while (head < tail && time[head % size] < n - look - 1) head++;
      while (head < tail && q[(tail - 1) % size] <= peak) tail--;
      q[tail % size] = peak;
      time[tail % size] = n;
      tail++;
      reduction = Math.max(
        reduction * release,
        1 - ceiling / Math.max(ceiling, q[head % size]),
      );
      l[i] = a[mid - look] * (1 - reduction);
      r[i] = b[mid - look] * (1 - reduction);
    }
  };
}
export function monitorChain(
  rate,
  makeRack,
  makeBands,
  tones,
  limit,
  kernel,
  transform,
  findPeaks,
  meter,
  makeCharacter,
) {
  let gain = 1,
    targetGain = 1;
  const smoothing = 1 - Math.exp(-1 / (rate * 0.01));
  let tone = makeCharacter?.(rate);
  let qc = meter(rate);
  let rack = makeRack(rate),
    bank = makeBands(rate);
  const { reduceBand, midSide } = tones(rate);
  let ms,
    dyn,
    tp,
    signature,
    settings,
    cuts = [],
    cursor = 0,
    elapsed = 0;
  const n = 4096,
    fft = transform(n),
    a = new Float32Array(n),
    b = new Float32Array(n),
    re = new Float64Array(n),
    im = new Float64Array(n),
    bins = new Float64Array(n / 2),
    window = re.map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
  function scan(l, r) {
    for (let i = 0; i < l.length; i++) {
      a[cursor] = l[i];
      b[cursor] = r[i];
      cursor = (cursor + 1) % n;
    }
    elapsed += l.length;
    if (elapsed < rate / 4) return;
    elapsed = 0;
    bins.fill(0);
    for (const channel of [a, b]) {
      for (let i = 0; i < n; i++) re[i] = channel[(i + cursor) % n] * window[i];
      im.fill(0);
      fft(re, im);
      for (let i = 1; i < n / 2; i++) bins[i] += re[i] ** 2 + im[i] ** 2;
    }
    const peaks = findPeaks(bins, rate, settings.prominence);
    cuts = peaks.map(
      (hz) =>
        cuts.find((c) => c.hz === hz) ?? {
          hz,
          process: reduceBand(hz, 9, -38, settings.resMax),
        },
    );
  }
  return {
    configure(s) {
      targetGain = 10 ** (Math.min(12, Math.max(0, s.finalGain || 0)) / 20);
      if (!settings || s.playId !== settings.playId) gain = targetGain;
      if (s.playId !== settings?.playId) {
        qc = meter(rate);
        tone = makeCharacter?.(rate);
        rack = makeRack(rate);
        bank = makeBands(rate);
        signature = null;
        cuts = [];
        elapsed = cursor = 0;
        a.fill(0);
        b.fill(0);
      }
      tone?.configure(s);
      bank.configure(s);
      rack.configure(s);
      ms = s.msEq && midSide(s);
      dyn = s.dynamic && reduceBand(s.dynHz, s.dynQ, s.dynThreshold, s.dynMax);
      if (!s.resonance || s.resMax !== settings?.resMax) {
        cuts = [];
        elapsed = 0;
      }
      const key = [
        s.tpEnabled,
        s.finalGain > 0,
        s.tpFactor,
        s.tpLook,
        s.tpCeiling,
        s.tpRelease,
      ].join();
      if (key !== signature) {
        tp = (s.tpEnabled || s.finalGain > 0) && limit(rate, s, kernel);
        signature = key;
      }
      settings = s;
    },
    process(l, r, L, R) {
      L.set(l);
      R.set(r);
      if (ms) ms(L, R);
      bank.process(L, R, L, R);
      if (dyn) dyn(L, R);
      if (settings.resonance) {
        scan(L, R);
        for (const cut of cuts) cut.process(L, R);
      }
      tone?.process(L, R);
      rack.process(L, R, L, R);
      if (targetGain === 1) gain = 1;
      else
        for (let i = 0; i < L.length; i++) {
          gain += (targetGain - gain) * smoothing;
          L[i] *= gain;
          R[i] *= gain;
        }
      if (tp) tp(L, R);
      qc.add(L, R);
    },
    read() {
      return rack.read().concat(bank.read(), qc.read());
    },
  };
}
// Accumulate stereo windows, including across worklet block boundaries.
export function qualityMeter(rate) {
  const length = Math.round(rate * 0.4);
  let n = 0,
    ll = 0,
    rr = 0,
    lr = 0,
    total = 0,
    over = 0,
    flat = 0,
    monoDrop = 0,
    monoTime = -1,
    monoSeconds = 0,
    lossSeconds = 0,
    lossTime = -1,
    worst = 1,
    phase = -1,
    first = -1,
    valid = false;
  const prior = [0, 0],
    runs = [0, 0];
  function flush() {
    if (ll + rr > n * 1e-7 && ll * rr > 0) {
      valid = true;
      const corr = Math.max(-1, Math.min(1, lr / Math.sqrt(ll * rr)));
      // Compare (L+R)/2 with the average power of the two channels.
      const drop =
        -10 * Math.log10(Math.max(0, (ll + rr + 2 * lr) / (2 * (ll + rr))));
      if (drop >= 5) monoSeconds += n / rate;
      if (drop > monoDrop) {
        monoDrop = drop;
        monoTime = (total - n) / rate;
      }
      // Energy loss beyond 6 dB compared with uncorrelated stereo.
      if (ll + rr + 2 * lr < 0.25 * (ll + rr)) {
        if (lossTime < 0) lossTime = (total - n) / rate;
        lossSeconds += n / rate;
      }
      worst = Math.min(worst, corr);
      if (corr < -0.2 && phase < 0) phase = (total - n) / rate;
    }
    n = ll = rr = lr = 0;
  }
  function add(l, r) {
    for (let i = 0; i < l.length; i++) {
      const x = l[i],
        y = r[i];
      for (let ch = 0; ch < 2; ch++) {
        const v = ch ? y : x;
        if (Math.abs(v) >= 1) {
          over++;
          if (first < 0) first = total / rate;
        }
        runs[ch] =
          Math.abs(v) > 0.75 && Math.abs(v - prior[ch]) < 1e-7
            ? runs[ch] + 1
            : 1;
        if (runs[ch] === 4) {
          flat++;
          if (first < 0) first = total / rate;
        }
        prior[ch] = v;
      }
      ll += x * x;
      rr += y * y;
      lr += x * y;
      total++;
      if (++n >= length) flush();
    }
  }
  function read(final = false) {
    if (final && n > rate * 0.02) flush();
    return {
      monoDrop,
      monoTime,
      monoSeconds,
      lossSeconds,
      lossTime,
      over,
      flat,
      worst: valid ? worst : null,
      phase,
      first,
    };
  }
  return { add, read };
}
export function qualityText(q) {
  const parts = [];
  if (q.over || q.flat)
    parts.push(
      "Distortion risk at " +
        q.first.toFixed(2) +
        " s · " +
        q.over +
        " full-scale samples · " +
        q.flat +
        " flat tops",
    );
  if (q.phase >= 0)
    parts.push("Mono cancellation risk at " + q.phase.toFixed(2) + " s");
  if (!parts.length) parts.push("No clipping or phase flags");
  parts.push(
    "Lowest 400 ms correlation " + (q.worst == null ? "—" : q.worst.toFixed(2)),
  );
  return parts.join(" · ");
}
export function scanQuality(buffer) {
  const meter = qualityMeter(buffer.sampleRate);
  meter.add(
    buffer.getChannelData(0),
    buffer.getChannelData(buffer.numberOfChannels - 1),
  );
  return qualityText(meter.read(true));
}
