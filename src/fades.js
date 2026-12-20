// Fade times are edits, in seconds. Leave the underlying PCM intact.
export function fades(s, duration) {
  const start = Math.max(0, Math.min(duration, +s.fadeIn || 0));
  const end = Math.max(0, Math.min(duration - start, +s.fadeOut || 0));
  return [start, end];
}
export function levelAt(t, duration, start, end) {
  if (start && t < start) return Math.max(0, t / start);
  if (end && t > duration - end) return Math.max(0, (duration - t) / end);
  return 1;
}
export function scheduleFade(param, s, duration, when, offset = 0) {
  const [start, end] = fades(s, duration);
  param.cancelScheduledValues(when);
  param.setValueAtTime(levelAt(offset, duration, start, end), when);
  if (start > offset) param.linearRampToValueAtTime(1, when + start - offset);
  if (end && duration > offset) {
    if (duration - end > offset)
      param.setValueAtTime(1, when + duration - end - offset);
    param.linearRampToValueAtTime(0, when + duration - offset);
  }
}
export function connectClip(
  context,
  source,
  track,
  destination,
  when,
  offset = 0,
) {
  if (!track.fadeIn && !track.fadeOut) source.connect(destination);
  else {
    const gain = context.createGain();
    scheduleFade(gain.gain, track, track.buffer.duration, when, offset);
    source.connect(gain).connect(destination);
  }
  source.start(when, offset);
}
export function fadeOutput(buffer, settings) {
  const duration = (buffer.length - 1) / buffer.sampleRate;
  const [start, end] = fades(settings, duration);
  if (!start && !end) return;
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const x = buffer.getChannelData(ch);
    for (let i = 0; i < x.length; i++)
      x[i] *= levelAt(i / buffer.sampleRate, duration, start, end);
  }
}
export function drawFades(ctx, x, width, s, duration) {
  const [a, b] = fades(s, duration);
  const h = ctx.canvas.height;
  ctx.save();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#fcfcff";
  ctx.fillStyle = "#080b13b0";
  for (const [edge, amount, sign] of [
    [x, a, 1],
    [x + width, b, -1],
  ]) {
    if (!amount) continue;
    const end = edge + (sign * width * amount) / duration;
    ctx.beginPath();
    ctx.moveTo(edge, h);
    ctx.lineTo(end, 1);
    ctx.stroke();
    ctx.lineTo(edge, 0);
    ctx.fill();
  }
  ctx.restore();
}
export function waveform(buffer) {
  const data = Array.from({ length: buffer.numberOfChannels }, (_, i) =>
    buffer.getChannelData(i),
  );
  const peaks = new Float32Array(1200);
  for (let i = 0; i < peaks.length; i++) {
    const first = Math.floor((i * buffer.length) / peaks.length),
      end = Math.ceil(((i + 1) * buffer.length) / peaks.length);
    for (
      let n = first;
      n < end;
      n += Math.max(1, Math.floor((end - first) / 160))
    )
      for (const channel of data)
        peaks[i] = Math.max(peaks[i], Math.abs(channel[n]));
  }
  return peaks;
}
