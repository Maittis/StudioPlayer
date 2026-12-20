import { profiles, adapt } from "./profiles.js";
import { transform, frequencies } from "./reference.js";
const zones = [
  ["Rumble", 10, 32, 0.1],
  ["Low-mid buildup", 180, 380, 0.38],
  ["Harshness", 2500, 5000, 0.18],
  ["Sibilance", 5500, 10000, 0.12],
];
export function diagnose(buffer, source) {
  const n = 4096,
    fft = transform(n),
    r = new Float64Array(n),
    im = new Float64Array(n),
    power = new Float64Array(n / 2),
    rate = buffer.sampleRate;
  const win = r.map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
  const hits = zones.map(() => ({ count: 0, score: 0 }));
  let frames = 0;
  for (let start = 0; start < buffer.length; start += n / 2) {
    power.fill(0);
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      const x = buffer.getChannelData(ch);
      im.fill(0);
      for (let j = 0; j < n; j++) r[j] = (x[start + j] || 0) * win[j];
      fft(r, im);
      for (let j = 1; j < n / 2; j++) power[j] += r[j] * r[j] + im[j] * im[j];
    }
    let total = 0;
    for (let j = 1; j < n / 2; j++) total += power[j];
    if (
      total <
      n *
        n *
        0.15 *
        buffer.numberOfChannels *
        10 ** (Math.max(-75, source.rms - 25) / 10)
    )
      continue;
    frames++;
    zones.forEach(([label, lo, hi, limit], i) => {
      let energy = 0,
        peak = 0;
      for (
        let j = Math.ceil((lo * n) / rate);
        j < Math.min(n / 2, (hi * n) / rate);
        j++
      ) {
        energy += power[j];
        if (power[j] > power[peak]) peak = j;
      }
      if (energy / total < limit) return;
      const hit = hits[i];
      hit.count++;
      if (energy > hit.score)
        Object.assign(hit, {
          score: energy,
          label,
          hz: Math.round((peak * rate) / n),
          time: start / rate,
        });
    });
  }
  const distance = (p) =>
    source.bands.reduce(
      (d, v, i) => d + (v < -55 ? 0 : Math.min(100, (p.bands[i] - v) ** 2)),
      0,
    ) +
    40 * Math.abs(source.sideRatio - p.sideRatio) +
    2 * Math.abs(source.peak - source.lufs - p.peak + p.lufs);
  const profile = [...profiles].sort((a, b) => distance(a) - distance(b))[0];
  const plan = adapt(source, profile);
  const notes = [
    "Nearest profile by octave balance, stereo width and peak-to-loudness difference. Set width to " +
      plan.width +
      "% and target " +
      plan.target +
      " LUFS. The 8× limiter caps peaks at −1.2 dBTP. Soft clipping starts near the −1 dBFS ceiling.",
    plan.ratio > 1
      ? "Reduce excess peak contrast with " +
        plan.ratio +
        ":1 compression above " +
        plan.threshold +
        " dB."
      : "Keep compression neutral to preserve transients.",
    "EQ toward the profile (Hz and dB) · " +
      plan.eq
        .map((v, i) => frequencies[i] + " Hz " + (v > 0 ? "+" : "") + v)
        .join(" · "),
  ];
  const [sub, mud, edge, ess] = hits.map(
    (x) => x.count >= Math.max(2, frames * 0.03),
  );
  if (sub) {
    plan.rumble = 25;
    notes.push("High-pass at 25 Hz for repeated subsonic energy.");
  }
  if (mud) {
    plan.mudCut = 1.5;
    plan.mudHz = hits[1].hz;
    notes.push(
      "Reduce sustained low-mid buildup by 1.5 dB at " + plan.mudHz + " Hz.",
    );
  }
  if (edge) {
    Object.assign(plan, {
      dynamic: true,
      dynHz: 10 * Math.round(hits[2].hz / 10),
      dynThreshold: -28,
      dynMax: 2,
      dynQ: 3,
    });
    notes.push(
      "Dynamic EQ at " +
        plan.dynHz +
        " Hz cuts up to 2 dB above −28 dB to soften sharp peaks (Q 3).",
    );
  }
  if (ess) {
    Object.assign(plan, {
      deEss: true,
      essHz: 100 * Math.round(hits[3].hz / 100),
      essThreshold: -30,
      essDepth: 3,
    });
    notes.push(
      "De-ess above " +
        plan.essHz +
        " Hz with a −30 dB threshold and up to 3 dB reduction. Cymbals can also trigger it.",
    );
  }
  return { frames, profile, plan, notes, hits: hits.filter((h) => h.count) };
}
export function coachUI(result, apply) {
  const $ = (id) => document.getElementById(id);
  $("coachName").textContent = result
    ? "Recommended · " + result.profile.name
    : "Analyze a mix to get a recommendation";
  $("fixMix").disabled = !result;
  $("review").replaceChildren();
  $("reason").textContent = result?.notes.join(" ") ?? "";
  if (!result) return;
  for (const hit of result.hits) {
    const b = document.createElement("button");
    b.textContent =
      "▶ " +
      Math.floor(hit.time / 60) +
      ":" +
      String(Math.floor(hit.time % 60)).padStart(2, "0") +
      " · " +
      hit.label +
      " · " +
      hit.hz +
      " Hz";
    b.onclick = () => {
      const a = $("original");
      a.currentTime = Math.max(0, hit.time - 1);
      a.play();
    };
    $("review").append(b);
  }
  $("fixMix").onclick = async () => {
    $("fixMix").disabled = true;
    try {
      await apply(result.plan);
    } finally {
      if ($("reason").textContent) $("fixMix").disabled = false;
    }
  };
}
