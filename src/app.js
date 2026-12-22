import { fullnessPlan, pushPlan } from "./fullness.js";
import { finishOutput } from "./delivery.js";
import { fadeOutput } from "./fades.js";
import {
  connectClip,
  scheduleFade,
  drawFades,
  waveform,
  fades,
} from "./fades.js";
import { mixCheck } from "./readiness.js";
import { limitPeaks, truePeak } from "./delivery.js";
import {
  units,
  balanceFields,
  balancePresets,
  balanceDefaults,
} from "./signature.js";
import { parametricDefaults } from "./reference.js";
import { studioView } from "./visual.js";
import { diagnose, coachUI } from "./coach.js";
import { profiles, adapt } from "./profiles.js";
import { blindTest } from "./blind.js";
import { qualityMeter, qualityText, scanQuality } from "./monitor.js";
import { bankUI, monitor, drawBank, setBankRender } from "./bank.js";
import { names as bandNames, edges } from "./six.js";
import { dial, showReduction } from "./hardware.js";
import { monitoringGains, createAudition } from "./audition.js";
import { stages, suggest } from "./finishing.js";
import {
  banks,
  chains,
  chainPatch,
  pluginPatch,
  identifyRack,
} from "./rack-presets.js";
import {
  plugins,
  rackSettings,
  rackDefaults,
  liveRack,
  legacyRack,
} from "./plugins.js";
import { parsePrompt, presets } from "./assistant.js";
import { eraseBand } from "./reference.js";
const prior = new WeakMap();
import { cleanDefaults, frequencies, fingerprint, fit } from "./reference.js";
import { adaptiveGain, styles, measure } from "./mastering.js";
import { masterBus, masterDefaults } from "./audio.js";
let livePreset = null,
  renderCache = null;
let playId = 0,
  bypass = false,
  revision = 0;
if (window.StudioAndroid) document.querySelector("nav a")?.remove();
import { defaults, strip, render, encode, tune } from "./audio.js";
import { names, synth, instrument } from "./synth.js";
const $ = (id) => document.getElementById(id),
  msg = (s) => ($("status").textContent = s);
window.onunhandledrejection = (e) => msg(e.reason.message || String(e.reason));
window.onerror = (s) => msg(s);
const c = new AudioContext(),
  master = { ...masterDefaults(), fadeIn: 0, fadeOut: 0 },
  analyser = c.createAnalyser(),
  postBus = c.createGain(),
  bus = masterBus(c, master, postBus);
analyser.fftSize = 4096;
analyser.maxDecibels = 0;
analyser.minDecibels = -90;
postBus.connect(analyser);
const songGain = c.createGain();
analyser.connect(songGain).connect(c.destination);
const visual = studioView(
  c,
  analyser,
  master,
  () => {
    invalidate();
    update();
  },
  () => {
    undo = { ...master };
    $("undoMaster").disabled = false;
  },
);
const colors = ["#62ebbd", "#bb9cff", "#f9ba72", "#75baff", "#ef8fab"];
let tracks = [],
  selected,
  offset = 0,
  origin = 0,
  playing = false,
  sources = [],
  recorder,
  capture;
let rows = [
  "1000001010000000",
  "0000100000001000",
  "1010101010101010",
  "1001000010100010",
].map((s) => Array.from(s, Number));
const bpm = () => Math.max(50, Math.min(220, +$("tempo").value || 112));
function add(name, buffer, params = {}) {
  const t = { ...defaults(), ...params, name, buffer };
  tracks.push(t);
  selected = t;
  return t;
}
function length() {
  return Math.max(
    1,
    ...tracks.map((t) => t.start + t.buffer.duration + (t.echo ? 0.25 : 0)),
  );
}
function position() {
  return playing ? Math.max(0, c.currentTime - origin) : offset;
}
let checkClip,
  fullPair,
  comparisonId = 0;
function stop() {
  comparisonId++;
  checkClip?.stop();
  if (livePreset) {
    livePreset = null;
    $("hearPreset").textContent = "▶ Hear preset";
    $("hearDry").textContent = "Original";
    $("livePreset").textContent = "";
  }
  offset = position();
  playing = false;
  meterRack(renderMeters);
  for (const s of sources) {
    s.stop();
    s.route.disconnect();
  }
  sources = [];
  $("fullListen").textContent = $("gainListen").textContent = "Play live";
  $("play").textContent = "▶ Play";
}
function seek(pos) {
  const resume = playing;
  stop();
  offset = pos;
  if (resume) play();
}
function update() {
  for (const s of sources)
    s.channel.update(s.track.solo || !tracks.some((t) => t.solo));
  bus.update(!livePreset && bypass, livePreset ?? master);
  syncPlayback();
}
function play() {
  listenOff();
  c.resume();
  if (playing) stop();
  if (offset >= length()) offset = 0;
  origin = c.currentTime - offset;
  scheduleFade(songGain.gain, master, length(), c.currentTime, offset);
  playId++;
  $("liveCheck").textContent = "";
  playing = true;
  $("fullListen").textContent = $("gainListen").textContent = "Pause";
  $("play").textContent = "Ⅱ Pause";
  for (const t of tracks) {
    if (t.start + t.buffer.duration <= offset) continue;
    const s = c.createBufferSource();
    s.buffer = t.buffer;
    s.track = t;
    s.route = c.createGain();
    s.route.connect(bus.input);
    s.channel = strip(c, t, s.route);
    connectClip(
      c,
      s,
      t,
      s.channel.input,
      Math.max(c.currentTime, origin + t.start),
      Math.max(0, offset - t.start),
    );
    sources.push(s);
  }
  update();
}
$("play").onclick = () => (playing ? stop() : play());
$("home").onclick = () => seek(0);
$("loop").onclick = () => $("loop").classList.toggle("active");
function slider(parent, t, key, title, min, max, step = 0.5) {
  const el = document.createElement("div");
  el.className = "control";
  el.textContent = title;
  const input = document.createElement("input"),
    v = document.createElement("span");
  Object.assign(input, { type: "range", min, max, step, value: t[key] });
  input.setAttribute("aria-label", title);
  v.textContent = +t[key].toFixed(2);
  if (t === master || t === master.eq || t === master.regionGains)
    input.onpointerdown = () => {
      undo = {
        ...master,
        eq: [...master.eq],
        regionGains: [...master.regionGains],
      };
      $("undoMaster").disabled = false;
    };
  input.oninput = () => {
    invalidate();
    t[key] = +input.value;
    v.textContent = input.value;
    if (t === master) {
      if (key === "ceiling") {
        master.protect = true;
        $("protect").classList.add("active");
      }
      if (key === "ratio" && master.threshold === 0 && master.ratio > 1) {
        master.threshold = -16;
        const thresh = $("master").querySelector('[aria-label="Threshold dB"]');
        if (thresh) {
          thresh.value = -16;
          thresh.closest(".dial").querySelector("span").textContent = "-16 dB";
          thresh.refreshDial();
        }
      }
      if (key === "target") $("target").value = master.target;
      summarize();
    }
    update();
  };
  if (key === "start" || key === "echo")
    input.onchange = () => {
      seek(position());
      draw();
    };
  el.append(input, v);
  parent.append(el);
  if (parent.classList.contains("dialRow")) {
    const ratio = title.toLowerCase().includes("ratio") || key === "ratio";
    const unit = title.endsWith(" %")
      ? "%"
      : title.endsWith(" ms")
        ? " ms"
        : ratio
          ? " : 1"
          : title.includes("dB") || String(key).startsWith("ms")
            ? " dB"
            : title.endsWith("Hz")
              ? " Hz"
              : "";
    const knob = dial(
      input,
      String(key).startsWith("ms")
        ? title
        : title
            .replace(/^(Sub-bass|Bass|Low-mid|High-mid|Presence|Air) /, "")
            .replace(/ (dB|Hz|ms|%)$/, "")
            .replace(/^Comp$|^threshold$/, "Threshold")
            .replace(/Ratio : 1|Compression/, "Ratio"),
      unit,
    );
    knob.append(v);
    el.replaceWith(knob);
    const display = () => (v.textContent = input.value + unit);
    input.addEventListener("input", display);
    display();
  }
}
function controls(id, t) {
  const el = $(id);
  el.replaceChildren();
  if (!t) return;
  function compressorPanel() {
    const box = document.createElement("div");
    box.className = "steel compBox";
    box.innerHTML =
      "<h4>" +
      (t === master ? "Bus" : "Channel") +
      ' compressor</h4><div class="dialRow"></div>';
    el.append(box);
    slider(
      box.lastChild,
      t,
      "threshold",
      t === master ? "Threshold dB" : "Comp dB",
      -60,
      0,
      t === master ? 0.1 : 0.5,
    );
    slider(
      box.lastChild,
      t,
      "ratio",
      t === master ? "Compression" : "Ratio : 1",
      1,
      20,
      t === master ? 0.1 : 0.5,
    );
  }
  const control = (...args) => slider(el, t, ...args);
  if (t === master) {
    control("low", "Bass · 100 Hz", -12, 12, 0.1);
    control("body", "Body · 440 Hz", -12, 12, 0.1);
    control("mid", "Presence · 2.5 kHz", -12, 12, 0.1);
    control("high", "Air · 8.5 kHz", -12, 12, 0.1);
    for (const [i, name] of ["Sub · 26 Hz", "Low mids · 270 Hz"].entries())
      slider(el, master.regionGains, i, name, -12, 12, 0.1);

    control("target", "Target LUFS", -36, -5, 0.1);
    control("width", "Stereo width %", 0, 200, 1);
    control("saturation", "Saturation %", 0, 100, 1);
    control("ceiling", "Peak ceiling dBFS", -60, 0, 0.1);
    control("volume", "Output dB", -60, 12, 0.1);
    compressorPanel();
    return;
  }
  control("volume", "Gain dB", -60, 12);
  if (t !== master) {
    control("pan", "Pan", -1, 1, 0.01);
    control("start", "Start sec", 0, Math.max(30, length() + 5), 0.01);
  }
  control("low", "Low dB", -12, 12);
  control("mid", "Mid dB", -12, 12);
  control("high", "High dB", -12, 12);
  compressorPanel();
  if (t === master) {
    control("width", "Width %", 0, 200, 1);
    control("ceiling", "Ceiling dB", -60, 0, 0.1);
  } else control("echo", "Echo", 0, 1, 0.01);
}
function at(e) {
  return (
    ((e.clientX - e.currentTarget.getBoundingClientRect().left) /
      e.currentTarget.clientWidth) *
    length()
  );
}
$("ruler").onclick = (e) => seek(at(e));
let songPeaks = null;
function showFades() {
  for (const [prefix, item, duration] of [
    ["clip", selected, selected?.buffer.duration],
    ["song", master, length()],
  ]) {
    $(prefix + "Fades").hidden = !item || (prefix === "song" && !songPeaks);
    if (!item) continue;
    const [a, b] = fades(item, duration);
    $(prefix + "In").value = +a.toFixed(3);
    $(prefix + "Out").value = +b.toFixed(3);
    $(prefix + "In").max = $(prefix + "Out").max = duration;
  }
  if (!songPeaks) return;
  const cv = $("songWave"),
    ctx = cv.getContext("2d");
  ctx.clearRect(0, 0, cv.width, cv.height);
  ctx.fillStyle = "#75e9c6";
  const scale = 55 / Math.max(0.01, ...songPeaks);
  songPeaks.forEach((v, i) =>
    ctx.fillRect(i, 60 - v * scale, 1, 1 + 2 * v * scale),
  );
  drawFades(ctx, 0, cv.width, master, length());
}
for (const prefix of ["clip", "song"]) {
  const song = prefix === "song";
  const item = () => (song ? master : selected);
  const duration = () => (song ? length() : selected.buffer.duration);
  function setTimes(a, b) {
    const t = item();
    if (!t) return;
    const resume = playing,
      at = position();
    listenOff();
    stop();
    if (song) undo = { ...master };
    Object.assign(t, { fadeIn: a, fadeOut: b });
    if (song) {
      invalidate();
      $("undoMaster").disabled = false;
    } else draw();
    showFades();
    if (resume) {
      offset = at;
      play();
    }
  }
  for (const side of ["In", "Out"]) {
    const field = $(prefix + side);
    field.onchange = () => {
      if (!item()) return;
      const d = duration(),
        n = Math.min(d, Math.max(0, +field.value || 0));
      const [a, b] = fades(item(), d);
      if (side === "In") setTimes(n, Math.min(b, d - n));
      else setTimes(Math.min(a, d - n), n);
    };
    $(prefix + "Hear" + side).onclick = () => {
      if (!item()) return;
      const start = song ? 0 : item().start;
      const [a, b] = fades(item(), duration());
      stop();
      offset =
        start +
        (side === "In" ? 0 : Math.max(0, duration() - Math.max(3, b + 1)));
      play();
    };
  }
  $(prefix + "Clear").onclick = () => setTimes(0, 0);
}
$("songWave").onclick = (e) => {
  stop();
  offset = at(e);
  play();
};
// Replay exactly the same passage through a temporary path outside the master.
function playCheck(audio, time, mode, button, trim = 1) {
  const wasPlaying = checkClip?.button === button;
  stop();
  listenOff();
  if (wasPlaying) return;
  c.resume();
  const source = c.createBufferSource();
  source.buffer = audio;
  const gain = c.createGain();
  if (mode === "mono") {
    gain.channelCount = 1;
    gain.channelCountMode = "explicit";
    source.connect(gain);
  } else if (mode) {
    const filter = c.createBiquadFilter();
    filter.type = mode === "rumble" ? "highpass" : "peaking";
    filter.frequency.value = mode === "rumble" ? 25 : mode;
    filter.Q.value = mode === "rumble" ? -3 : 1;
    filter.gain.value = -1.5;
    source.connect(filter).connect(gain);
  } else source.connect(gain);
  gain.connect(c.destination);
  const start = Math.max(0, Math.min(time - 2, audio.duration - 6));
  const duration = Math.min(6, audio.duration);
  const now = c.currentTime,
    edge = Math.min(0.01, duration / 3);
  gain.gain
    .setValueAtTime(0, now)
    .linearRampToValueAtTime(0.8 * trim, now + edge)
    .setValueAtTime(0.8 * trim, now + duration - edge)
    .linearRampToValueAtTime(0, now + duration);
  const label = button.textContent;
  button.textContent = label.replace("▶", "■ Stop");
  function finish() {
    source.onended = null;
    gain.disconnect();
    button.textContent = label;
    checkClip = null;
  }
  checkClip = {
    button,
    stop() {
      source.stop();
      finish();
    },
  };
  source.onended = finish;
  source.start(now, start, duration);
}

function reportMix(title, summary = "", findings = [], audio) {
  checkClip?.stop();
  $("mixVerdict").textContent = title;
  $("mixSummary").textContent = summary;
  $("mixVerdict").dataset.state = title.startsWith("Revisit")
    ? "warn"
    : findings.length
      ? "listen"
      : "";
  $("mixFindings").replaceChildren();
  for (const { text, time, heading, action, preview, severe } of findings) {
    const row = document.createElement("li");
    const label = document.createElement("strong");
    label.textContent = (severe ? "Fix first · " : "") + heading;
    const detail = document.createElement("p");
    detail.textContent = text;
    row.append(label, detail);
    if (action) {
      const tip = document.createElement("p");
      tip.textContent = action;
      row.append(tip);
    }
    if (Number.isFinite(time) && time >= 0) {
      const hear = document.createElement("button");
      hear.textContent =
        "▶ " +
        Math.floor(time / 60) +
        ":" +
        String(Math.floor(time % 60)).padStart(2, "0");
      const controls = document.createElement("div");
      controls.append(hear);
      hear.textContent += " · Original";
      hear.onclick = () => playCheck(audio, time, null, hear);
      if (preview) {
        const compare = document.createElement("button");
        compare.textContent =
          preview === "mono"
            ? "▶ Mono"
            : preview === "rumble"
              ? "▶ Low cut · 25 Hz"
              : `▶ Try −1.5 dB at ${preview} Hz`;
        compare.onclick = () => playCheck(audio, time, preview, compare);
        controls.append(compare);
      }
      row.append(controls);
    }
    $("mixFindings").append(row);
  }
}

function draw() {
  showFades();
  invalidate();
  $("count").textContent = tracks.length + " TRACKS";
  $("lanes").replaceChildren();
  $("ruler").replaceChildren();
  for (let i = 0; i <= 5; i++) {
    const tick = document.createElement("span");
    tick.textContent = ((i * length()) / 5).toFixed(1);
    $("ruler").append(tick);
  }
  tracks.forEach((t, i) => {
    const row = document.createElement("div"),
      color = colors[i % colors.length];
    row.className = "lane" + (t === selected ? " chosen" : "");
    row.style.setProperty("--accent", color);
    row.innerHTML =
      '<div class="track"><b></b><button title="Mute">M</button><button title="Solo">S</button></div><canvas class="wave" width="1200" height="100"></canvas>';
    row.querySelector("b").textContent = t.name;
    row.querySelector("b").style.color = color;
    row.onclick = () => {
      selected = t;
      draw();
    };
    row.querySelectorAll("button").forEach((btn, j) => {
      const k = j ? "solo" : "mute";
      btn.classList.toggle("active", !!t[k]);
      btn.onclick = (e) => {
        e.stopPropagation();
        t[k] = !t[k];
        update();
        draw();
      };
    });
    const cv = row.lastChild;
    cv.onclick = (e) => seek(at(e));
    const image = document.createElement("canvas");
    image.width = cv.width;
    image.height = cv.height;
    const ctx = image.getContext("2d"),
      a = t.buffer.getChannelData(0),
      w = (1200 * t.buffer.duration) / length(),
      x0 = (t.start * 1200) / length();
    ctx.fillStyle = color + "20";
    ctx.fillRect(x0, 0, w, 100);
    ctx.fillStyle = color;
    for (let x = 0; x < w; x++) {
      let peak = 0;
      for (
        let j = Math.floor((x * a.length) / w);
        j < Math.min(a.length, ((x + 1) * a.length) / w);
        j += Math.max(1, Math.floor(a.length / w / 100))
      )
        peak = Math.max(peak, Math.abs(a[j]));
      ctx.fillRect(x0 + x, 49 - peak * 48, 1, 2 + peak * 96);
    }
    drawFades(ctx, x0, w, t, t.buffer.duration);
    cv.image = image;
    $("lanes").append(row);
  });
  $("selected").textContent = selected?.name || "Select a track";
  for (const id of ["tuneBtn", "remove", "erase"]) $(id).disabled = !selected;
  $("restore").disabled = !prior.has(selected);
  controls("controls", selected);
  controls("master", master);
}
const scope = $("scope").getContext("2d"),
  samples = new Float32Array(analyser.fftSize),
  bins = new Uint8Array(analyser.frequencyBinCount);
function frame() {
  requestAnimationFrame(frame);
  if (playing && position() >= length() && !recorder) {
    stop();
    offset = 0;
    if ($("loop").classList.contains("active") && tracks.length) play();
  }
  const pos = position();
  $("time").textContent =
    String(Math.floor(pos / 60)).padStart(2, "0") +
    ":" +
    (pos % 60).toFixed(2).padStart(5, "0");
  document.querySelectorAll(".wave").forEach((cv) => {
    const ctx = cv.getContext("2d");
    ctx.clearRect(0, 0, 1200, 100);
    ctx.drawImage(cv.image, 0, 0);
    ctx.fillStyle = "white";
    ctx.fillRect((pos * 1200) / length(), 0, 3, 100);
  });
  analyser.getFloatTimeDomainData(samples);
  analyser.getByteFrequencyData(bins);
  visual.draw(playing ? bins : null, c.sampleRate);
  drawBank(master, playing, $("result"), bins, c.sampleRate);
  let peak = 0;
  for (const s of samples) peak = Math.max(peak, Math.abs(s));
  const db = 20 * Math.log10(peak);
  $("peak").textContent = (peak ? db.toFixed(1) : "−∞") + " dBFS";
  $("level").value = peak ? db : -60;
  scope.clearRect(0, 0, 480, 130);
  scope.fillStyle = peak >= 1 ? "#ff8798" : colors[0];
  for (let i = 0; i < 60; i++) {
    const bin = Math.round(
      (40 * 400 ** (i / 59) * analyser.fftSize) / c.sampleRate,
    );
    scope.fillRect(8 * i, 130, 6, -(bins[bin] || 0) / 2);
  }
}
$("remove").onclick = () => {
  stop();
  tracks = tracks.filter((t) => t !== selected);
  selected = tracks[0];
  draw();
};
$("erase").onclick = () => {
  if (!$("lower").reportValidity() || !$("upper").reportValidity()) return;
  const low = +$("lower").value,
    high = +$("upper").value;
  if (low >= high)
    return msg("Choose an upper frequency above the lower frequency");
  stop();
  const result = eraseBand(c, selected.buffer, low, high);
  prior.set(selected, { buffer: selected.buffer, original: selected.original });
  selected.buffer = result;
  delete selected.original;
  draw();
  msg("Erased " + low + "–" + high + " Hz from " + selected.name);
};
$("restore").onclick = () => {
  stop();
  Object.assign(selected, prior.get(selected));
  prior.delete(selected);
  draw();
  msg("Restored previous track audio");
};
$("tuneBtn").onclick = () => {
  stop();
  selected.original ??= selected.buffer;
  selected.buffer = tune(c, selected.original);
  draw();
  msg("Corrected to nearest semitone · first channel");
};
function grid() {
  $("grid").replaceChildren();
  rows.forEach((r, k) => {
    $("grid").append(document.createTextNode(names[k]));
    r.forEach((v, i) => {
      const b = document.createElement("button");
      b.style.setProperty("--accent", colors[k]);
      b.classList.toggle("on", !!v);
      b.setAttribute("aria-label", names[k] + " " + (i + 1));
      b.setAttribute("aria-pressed", !!v);
      b.onclick = () => {
        r[i] = 1 - v;
        grid();
      };
      $("grid").append(b);
    });
  });
}
$("clear").onclick = () => {
  rows.forEach((r) => r.fill(0));
  grid();
};
$("addBeat").onclick = () => {
  if (!rows.some((r) => r.some(Boolean))) return msg("Select some steps first");
  stop();
  add("Beat " + bpm(), synth(c, rows, bpm()), { start: offset });
  draw();
};
function files(id, fn) {
  $(id).onchange = async (e) => {
    const list = [...e.target.files];
    e.target.value = "";
    for (const f of list) await fn(f);
  };
}
async function decode(f) {
  const bytes = await f.arrayBuffer(),
    header = new DataView(bytes);
  // Preserve high-rate PCM WAV inputs instead of decoding via the monitor rate.
  if (bytes.byteLength >= 28 && header.getUint32(8) === 0x57415645) {
    const rate = header.getUint32(24, true);
    if ([44100, 48000, 88200, 96000].includes(rate))
      return new OfflineAudioContext(2, 1, rate).decodeAudioData(bytes);
  }
  return c.decodeAudioData(bytes);
}
files("importAudio", async (f) => {
  stop();
  add(f.name, await decode(f), { start: offset });
  draw();
});
import processor from "./recorder.js?raw";
let loaded = false;
$("record").onclick = async () => {
  if (recorder) {
    $("record").disabled = true;
    recorder.port.postMessage("finish");
    stop();
    return;
  }
  $("record").disabled = true;
  let stream;
  try {
    await c.resume();
    if (!loaded) {
      const url = URL.createObjectURL(
        new Blob([processor], { type: "text/javascript" }),
      );
      try {
        await c.audioWorklet.addModule(url);
        loaded = true;
      } finally {
        URL.revokeObjectURL(url);
      }
    }
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: { ideal: +$("inputs").value },
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });
    stop();
    if (offset >= length()) offset = 0;
    const start = offset,
      chunks = [],
      input = c.createMediaStreamSource(stream);
    recorder = new AudioWorkletNode(c, "capture", {
      channelCount: Math.min(
        +$("inputs").value,
        stream.getAudioTracks()[0].getSettings().channelCount || 1,
      ),
      channelCountMode: "explicit",
      channelInterpretation: +$("inputs").value === 1 ? "speakers" : "discrete",
    });
    recorder.port.onmessage = ({ data }) => {
      if (data) {
        if (!chunks.length)
          msg(
            "Recording " +
              data.length +
              " input channel(s) · " +
              c.sampleRate +
              " Hz",
          );
        chunks.push(data);
        return;
      }
      stream.getTracks().forEach((t) => t.stop());
      input.disconnect();
      recorder.disconnect();
      recorder = null;
      $("record").classList.remove("active");
      $("record").textContent = "● Record";
      $("record").disabled = false;
      $("play").disabled = $("home").disabled = false;
      if (!chunks.length) return msg("No input frames captured");
      const size = chunks.reduce((sum, block) => sum + block[0].length, 0);
      for (let i = 0; i < chunks[0].length; i++) {
        const buffer = c.createBuffer(1, size, c.sampleRate);
        let pos = 0;
        for (const block of chunks) {
          buffer.copyToChannel(block[i], 0, pos);
          pos += block[i].length;
        }
        add("Take " + (tracks.length + 1) + " · In " + (i + 1), buffer, {
          start,
        });
      }
      seek(start);
      draw();
      msg("Captured " + chunks[0].length + " PCM track(s)");
    };
    input.connect(recorder).connect(c.destination);
    play();
    $("record").classList.add("active");
    $("record").textContent = "■ Finish";
    $("play").disabled = $("home").disabled = true;
  } catch (e) {
    stream?.getTracks().forEach((t) => t.stop());
    recorder = null;
    throw e;
  } finally {
    $("record").disabled = false;
  }
};
const voices = new Map();
function note(n, v) {
  c.resume();
  const now = c.currentTime;
  if (voices.has(n)) {
    const { release, event } = voices.get(n);
    release(now);
    if (event) event.end = now - capture.start;
    voices.delete(n);
  }
  if (!v) return;
  const event = capture && { n, v, start: now - capture.start };
  if (event) capture.events.push(event);
  voices.set(n, { release: instrument(c, bus.input, n, v, now), event });
}
for (let i = 0; i < 13; i++) {
  const b = document.createElement("button");
  b.setAttribute("aria-label", "MIDI " + (60 + i));
  if ([1, 3, 6, 8, 10].includes(i)) b.className = "black";
  b.onpointerdown = (e) => {
    b.setPointerCapture(e.pointerId);
    note(60 + i, 0.8);
  };
  b.onlostpointercapture = () => note(60 + i, 0);
  $("piano").append(b);
}
window.receiveMidi = note;
$("midi").onclick = async () => {
  await c.resume();
  if (window.StudioAndroid) {
    StudioAndroid.connectMidi();
    return;
  }
  if (!navigator.requestMIDIAccess)
    return msg("Web MIDI unavailable here · use the on-screen keys");
  const access = await navigator.requestMIDIAccess();
  function connect() {
    for (const input of access.inputs.values())
      input.onmidimessage = ({ data: [s, n, v] }) => {
        if ((s & 240) === 144) note(n, v / 127);
        if ((s & 240) === 128) note(n, 0);
      };
    msg(access.inputs.size + " MIDI inputs connected");
  }
  access.onstatechange = connect;
  connect();
};
$("take").onclick = async () => {
  await c.resume();
  $("take").classList.toggle("active");
  if (!capture) {
    capture = { start: c.currentTime, events: [], offset: position() };
    $("take").textContent = "Finish notes";
    return;
  }
  for (const n of voices.keys()) note(n, 0);
  const { start, events, offset: at } = capture;
  capture = null;
  $("take").textContent = "Capture notes";
  if (!events.length) return msg("No notes captured");
  const ctx = new OfflineAudioContext(
    1,
    Math.ceil((c.currentTime - start + 0.2) * 44100),
    44100,
  );
  for (const e of events)
    instrument(ctx, ctx.destination, e.n, e.v, e.start, e.end);
  stop();
  add("Keys", await ctx.startRendering(), { start: at });
  draw();
};
let undo = null;
let sendRack,
  renderMeters = null;
const rackCards = [];
function meterRack(values) {
  rackCards.forEach(({ meter, value }, i) => {
    const db = values?.[i] ?? 0;
    meter.value = db;
    value.textContent = db.toFixed(1) + " dB";
  });
}
let alternateRack = null;
function initPresets() {
  for (const preset of chains) {
    $("rackPreset").add(new Option(preset.name, preset.name));
    const button = document.createElement("button");
    button.textContent = preset.name;
    button.title = preset.description;
    button.onclick = () => {
      $("rackPreset").value = preset.name;
      $("rackPreset").dispatchEvent(new Event("change"));
    };
    $("presetButtons").append(button);
  }
  $("rackPreset").onchange = (e) => {
    const preset = chains.find((p) => p.name === e.target.value);
    if (!preset) return;
    if (!alternateRack) alternateRack = rackSettings(master);
    applyMaster(chainPatch(preset), preset.name + " rack loaded");
  };
  $("rackStore").onclick = () => {
    alternateRack = rackSettings(master);
    syncRack();
    msg("Rack captured · select another preset, then swap to compare");
  };
  $("rackSwap").onclick = () => {
    if (!alternateRack) return;
    const next = alternateRack;
    alternateRack = rackSettings(master);
    applyMaster(next, "Swapped rack settings");
  };
}
function presetSelector(plugin) {
  const select = document.createElement("select");
  select.setAttribute("aria-label", plugin.name + " preset");
  select.add(new Option("Choose plug-in preset", ""));
  select.options[0].disabled = true;
  for (const name of Object.keys(banks[plugin.key]))
    select.add(new Option(name, name));
  select.onchange = () => {
    if (!alternateRack) alternateRack = rackSettings(master);
    applyMaster(
      { ...pluginPatch(plugin, select.value), rackBypass: false },
      plugin.name + " · " + select.value,
    );
  };
  return select;
}
function syncPresets() {
  const { chain, choices } = identifyRack(master);
  const active = choices.some(Boolean);
  const select = $("rackPreset");
  select.options[0].textContent = active
    ? "Custom rack"
    : "Choose a rack preset";
  select.value = chain?.name ?? "";
  for (const button of $("presetButtons").children)
    button.setAttribute("aria-pressed", button.textContent === select.value);
  $("rackNote").textContent =
    chain?.description ??
    (active
      ? "Adjust individual plug-ins below or choose a complete rack."
      : "Try Transparent first for light processing, or pick a style for your mix.");
  $("rackSwap").disabled = !alternateRack;
  if (alternateRack) {
    const other = identifyRack(alternateRack);
    $("rackSwap").textContent =
      "Swap with " +
      (other.chain?.name ??
        (other.choices.some(Boolean) ? "custom rack" : "dry rack"));
  } else $("rackSwap").textContent = "Swap racks";
  rackCards.forEach(({ selector }, i) => {
    const name = choices[i];
    selector.options[0].textContent =
      name === "Custom" ? "Custom settings" : "Choose plug-in preset";
    selector.value = name && name !== "Custom" ? name : "";
  });
}

function syncRack() {
  syncPresets();
  const count = plugins.filter((p) => master[p.key]).length;
  $("rackCount").textContent = master.rackBypass
    ? "Bypassed"
    : count + " / 4 active";
  $("rackBypass").setAttribute("aria-pressed", master.rackBypass);
  $("rackBypass").classList.toggle("active", master.rackBypass);
  $("rackGrid").classList.toggle("muted", master.rackBypass);
  rackCards.forEach(({ card, toggle, sliders }, i) => {
    const p = plugins[i],
      on = master[p.key];
    card.classList.toggle("enabled", on);
    toggle.setAttribute("aria-pressed", on);
    toggle.textContent = on ? "On" : "Off";
    for (const [key, input, output, unit] of sliders) {
      input.value = master[key];
      input.refreshDial();
      output.textContent = master[key] + unit;
    }
  });
}
function syncPlayback() {
  sendRack?.(
    livePreset
      ? { ...livePreset, playId }
      : bypass
        ? { ...masterDefaults(), rackBypass: true, playId }
        : { ...master, ...monitor, playId },
  );
}
function initRack() {
  initPresets();
  for (const [i, p] of plugins.entries()) {
    const card = document.createElement("article");
    card.innerHTML =
      '<div class="plugTitle"><small></small><b></b><button></button></div><p></p><div class="plugMeter"><meter min="0" max="15"></meter><span></span></div>';
    const toggle = card.querySelector("button"),
      sliders = [];
    const selector = presetSelector(p);
    card.querySelector(".plugTitle").after(selector);
    card.querySelector("b").textContent = p.name;
    card.querySelector("small").textContent = "0" + (i + 1);
    card.querySelector("p").textContent = p.description;
    toggle.id = "enable-" + p.key;
    toggle.setAttribute("aria-label", p.name);
    toggle.onclick = () =>
      applyMaster(
        { [p.key]: !master[p.key] },
        p.name + (master[p.key] ? " off" : " on"),
      );
    const meter = card.querySelector("meter"),
      value = card.querySelector("span");
    meter.setAttribute(
      "aria-label",
      p.name +
        (p.key === "punch" ? " absolute gain change" : " gain reduction"),
    );
    const row = document.createElement("div");
    row.className = "dialRow";
    card.append(row);
    card.classList.add("steel");
    for (const [key, name, min, max, step, , unit] of p.controls) {
      const label = document.createElement("label");
      label.innerHTML = '<span></span><output></output><input type="range">';
      const input = label.querySelector("input"),
        output = label.querySelector("output");
      label.querySelector("span").textContent = name;
      Object.assign(input, { id: "plug-" + key, min, max, step });
      input.setAttribute("aria-label", p.name + " " + name);
      input.onfocus = () => {
        undo = { ...master };
        $("undoMaster").disabled = false;
      };
      input.oninput = () => {
        master[key] = +input.value;
        master[p.key] = true;
        invalidate();
        syncRack();
        syncPlayback();
      };
      sliders.push([key, input, output, unit]);
      const knob = dial(input, name, unit);
      knob.append(output);
      row.append(knob);
    }
    rackCards.push({ card, selector, toggle, sliders, meter, value });
    $("rackGrid").append(card);
  }
  $("rackBypass").onclick = () =>
    applyMaster(
      { rackBypass: !master.rackBypass },
      master.rackBypass ? "Rack restored" : "Rack bypassed",
    );
  $("rackReset").onclick = () => applyMaster(rackDefaults(), "Rack reset");
  meterRack(null);
  const meter = (values) => {
    if (playing) {
      meterRack(values);
      if (values[10])
        $("liveCheck").textContent = "Live · " + qualityText(values[10]);
      if (master.multi && !bypass) showReduction(values.slice(4), true);
    }
  };
  liveRack(c, postBus, analyser, master, meter)
    .catch(() => legacyRack(c, postBus, analyser, master, meter))
    .then((send) => {
      sendRack = send;
      syncPlayback();
    });
}
initRack();

$("openEQ").onclick = () => {
  $("matchEq").open = true;
  $("matchEq").scrollIntoView({ block: "center" });
};
const finalKeys = [
  "linearEQ",
  "tpFactor",
  "shapeFactor",
  "tpEnabled",
  "tpCeiling",
  "tpLook",
  "tpRelease",
];
for (const key of finalKeys)
  $(key).onchange = () => {
    const input = $(key);
    if (!input.checkValidity() || input.value === "") {
      refreshMaster();
      return;
    }
    applyMaster(
      { [key]: input.type === "checkbox" ? input.checked : +input.value },
      "Master settings updated",
    );
  };
$("bits").onchange = () => {
  $("dither").disabled = $("bits").value === "32";
};
function finishingUI() {
  for (const [key, name, description, fields] of stages) {
    const panel = document.createElement("details"),
      summary = document.createElement("summary");
    panel.open =
      document.getElementById("stage-" + key)?.open ??
      (key === "multi" || master[key]);
    panel.id = "stage-" + key;
    summary.textContent = name + (master[key] ? " · On" : " · Off");
    const note = document.createElement("p"),
      enable = document.createElement("button");
    note.textContent = description;
    enable.textContent = master[key] ? "Disable" : "Enable";
    enable.id = "toggle-" + key;
    enable.onclick = () =>
      applyMaster({ [key]: !master[key] }, name + " updated");
    panel.className = "steel";
    panel.classList.toggle("powered", !!master[key]);
    const bank = document.createElement("div");
    bank.className = key === "multi" ? "bandBank" : "dialRow";

    panel.append(summary, note, enable, bank);
    if (key === "multi")
      bankUI(bank, master, applyMaster, syncPlayback, () =>
        playing ? stop() : play(),
      );
    for (const [id, title, min, max, step] of fields) {
      slider(
        key === "multi"
          ? bank.children[+id.at(-1)].querySelector(".dialRow")
          : bank,
        master,
        id,
        title,
        min,
        max,
        step,
      );
    }
    const old = $(panel.id);
    if (old) old.replaceWith(panel);
    else $("proTools").append(panel);
    if (key === "multi") showReduction(null);
  }
}
$("adaptive").onclick = () => {
  if (!sourceProfile) return;
  applyMaster(suggest(sourceProfile), "Source suggestions applied");
  analyze(true);
};
$("renderPro").onclick = () => analyze(true);
let picked = profiles[0],
  runningProfile = false;
function profileSettings() {
  return adapt(
    sourceProfile,
    picked,
    $("recordedLevel").checked,
    +$("profileStrength").value / 100,
  );
}
function hearProfile(dry = false) {
  if (!sourceProfile || runningProfile || recorder) return;
  livePreset = dry
    ? masterDefaults()
    : { ...masterDefaults(), ...currentCuts(), ...profileSettings() };
  if (!playing) play();
  else update();
  $("hearPreset").textContent = "Ⅱ Pause";
  $("hearDry").textContent = dry ? "Back to preset" : "Original";
  $("livePreset").textContent = dry
    ? "Listening to original"
    : "Live preview · " + picked.name + " · Render to finalize loudness";
}
$("hearPreset").onclick = () => (livePreset ? stop() : hearProfile());
$("hearDry").onclick = () => hearProfile(!livePreset || livePreset.tpEnabled);
$("profileStrength").oninput = () => {
  $("strengthValue").textContent = $("profileStrength").value + "%";
  previewProfile();
  if (livePreset) hearProfile();
};
function previewProfile() {
  for (const id of ["hearDry", "hearPreset", "profileStrength"])
    $(id).disabled = !sourceProfile || runningProfile;
  if (picked.lockLevel) $("recordedLevel").checked = false;
  $("recordedLevel").disabled = runningProfile || !!picked.lockLevel;
  $("runProfile").disabled = !sourceProfile || runningProfile;
  if (!sourceProfile) {
    $("profilePlan").textContent = "Waiting for source analysis.";
    return;
  }
  const plan = profileSettings();
  $("profilePlan").textContent =
    picked.name +
    " · " +
    plan.target +
    " LUFS target · " +
    plan.width +
    "% width · " +
    plan.ratio +
    ":1 compression · −1.2 dBTP ceiling · 8× detection" +
    (picked.lockLevel
      ? " · Measured level unavailable for matching because the reference peaks exceed full scale by 5.4 dB."
      : "");
}
profiles.forEach((profile) => {
  const b = document.createElement("button");
  b.innerHTML = "<strong></strong><span></span><small></small>";
  b.firstChild.textContent = profile.name;
  b.children[1].textContent = profile.description;
  b.lastChild.textContent =
    profile.lufs +
    " LUFS measured" +
    (profile.target != null ? " · " + profile.target + " target" : "");
  b.setAttribute("aria-pressed", profile === picked);
  b.onclick = () => {
    picked = profile;
    for (const el of $("profiles").children)
      el.setAttribute("aria-pressed", el === b);
    previewProfile();
    hearProfile();
  };
  $("profiles").append(b);
});
$("recordedLevel").onchange = () => {
  previewProfile();
  if (livePreset) hearProfile();
};
$("runProfile").onclick = async () => {
  if (!sourceProfile || runningProfile) return;
  const name = picked.name;
  const settings = profileSettings();
  applyMaster({ ...masterDefaults(), ...currentCuts(), ...settings }, name);
  const before = undo;
  const id = sourceId;
  runningProfile = true;
  previewProfile();
  for (const b of $("profiles").children) b.disabled = true;
  $("recordedLevel").disabled = true;
  $("runProfile").disabled = true;
  $("runProfile").textContent = "Rendering…";
  try {
    await analyze(true, true);
    if (id === sourceId && masterProfile && master.target === settings.target) {
      undo = before;
      $("profilePlan").textContent =
        name +
        " rendered · " +
        masterProfile.lufs.toFixed(1) +
        " LUFS · " +
        $("report").textContent +
        " · Listen under Source analysis.";
    } else if (id === sourceId)
      $("profilePlan").textContent = $("report").textContent;
  } finally {
    runningProfile = false;
    for (const id of ["hearDry", "hearPreset", "profileStrength"])
      $(id).disabled = !sourceProfile;
    for (const b of $("profiles").children) b.disabled = false;
    $("recordedLevel").disabled = !!picked.lockLevel;
    $("runProfile").disabled = !sourceProfile;
    $("runProfile").textContent = "Apply & render";
  }
};
function recommend() {
  previewProfile();

  $("adaptive").disabled = !sourceProfile;
  if (!sourceProfile) {
    $("recommendation").textContent =
      "Load a source for processing suggestions.";
    return;
  }
  const s = suggest(sourceProfile);
  $("recommendation").textContent = [
    "Suggested from the source",
    "High-pass " + s.rumble + " Hz",
    s.mudCut ? "Mud cut " + s.mudCut + " dB" : "",
    s.multi
      ? "Multiband ratios " +
        bandNames.map((_, i) => s["ratio" + i] + ":1").join(" / ")
      : "Multiband off",
    s.dynamic ? "Dynamic EQ at " + s.dynHz + " Hz" : "Dynamic EQ off",
    s.centerBass ? "Center bass " + s.centerBass + "%" : "",
    "−1.2 dBTP ceiling",
  ]
    .filter(Boolean)
    .join(" · ");
}

for (const [name, patch] of Object.entries(balancePresets)) {
  const button = document.createElement("button");
  button.textContent = name;
  button.onclick = () =>
    applyMaster(
      { ...balanceDefaults(), ...patch, balance: true },
      name + " balance enabled",
    );
  $("balancePresets").append(button);
}
$("balanceToggle").onclick = () =>
  applyMaster({ balance: !master.balance }, "Low-end balance updated");
$("balanceReset").onclick = () =>
  applyMaster(
    { ...balanceDefaults(), balance: false },
    "Low-end balance reset",
  );
$("balanceGuard").onclick = () =>
  applyMaster(
    { tpEnabled: true, tpCeiling: Math.min(-1, master.tpCeiling) },
    "True peak limiter enabled",
  );
function showBalance() {
  const on = master.balance;
  $("balanceToggle").textContent = on ? "Bypass balance" : "Enable balance";
  $("balanceToggle").classList.toggle("active", on);
  $("balanceToggle").setAttribute("aria-pressed", on);
  for (const b of $("balancePresets").children) {
    const values = { ...balanceDefaults(), ...balancePresets[b.textContent] };
    const chosen =
      on && Object.entries(values).every(([k, v]) => master[k] === v);
    b.classList.toggle("active", chosen);
    b.setAttribute("aria-pressed", chosen);
  }
  const hp = Math.max(master.balanceHP, master.bypassCuts ? 0 : master.rumble);
  $("balanceGuard").hidden = !on || master.tpEnabled;
  $("balanceInfo").textContent = on
    ? [
        hp ? "Low cut " + hp + " Hz" : "Low cut off",
        "Lighter mud reduction in the center",
        !master.bypassCuts && master.mudCut ? "Manual mud cut also active" : "",
        master.tpEnabled
          ? "True peak ceiling " + master.tpCeiling + " dBTP"
          : "Check peaks after boosting",
      ]
        .filter(Boolean)
        .join(" · ")
    : "Off · Choose a preset or enable balance to hear these settings.";
}
$("balanceControls").oninput = showBalance;
$("fullListen").onclick = () => (playing ? stop() : play());
$("toPush").onclick = () => $("loudPanel").scrollIntoView({ block: "center" });
const fullGuard = () => ({
  tpEnabled: true,
  tpCeiling: Math.min(-1.2, master.tpCeiling),
});
$("fullToggle").onclick = () =>
  applyMaster(
    { fullness: !master.fullness, ...(!master.fullness ? fullGuard() : {}) },
    "Speaker fullness updated",
  );
$("fullRoundPreset").onclick = () =>
  applyMaster(
    {
      ...fullGuard(),
      fullness: true,
      fullBass: 3.2,
      fullBody: 4,
      fullRound: 90,
      fullSpace: 12,
    },
    "Full & round enabled",
  );
for (const [index, id] of ["fullBefore", "fullAfter"].entries()) {
  $(id).onclick = async () => {
    const active = checkClip?.button === $(id);
    stop();
    listenOff();
    if (active) return;
    c.resume();
    const token = comparisonId,
      version = revision;
    const start = Math.max(0, Math.min(position(), length() - 6));
    const status = $("fullCompare");
    try {
      if (
        !fullPair ||
        fullPair.start !== start ||
        fullPair.version !== version
      ) {
        status.textContent = "Matching playback levels…";
        const settings = { ...master, fadeIn: 0, fadeOut: 0 };
        const clips = await Promise.all(
          [false, true].map((fullness) =>
            render(
              tracks,
              { ...settings, fullness },
              Math.min(6, length()),
              44100,
              start,
            ),
          ),
        );
        if (token !== comparisonId || version !== revision) return;
        const stats = clips.map((clip) => ({
          ...measure(clip),
          tp: 20 * Math.log10(truePeak(clip)),
        }));
        if (stats.some((x) => !Number.isFinite(x.lufs)))
          throw Error(
            "Choose a passage with music using Play live, then pause.",
          );
        fullPair = { start, version, clips, gains: monitoringGains(stats) };
      }
      const { clips, gains } = fullPair;
      playCheck(clips[index], 0, null, $(id), gains[index]);
      status.textContent =
        "Matched loudness · " +
        start.toFixed(1) +
        " s · " +
        (master.fullness
          ? "Fullness is on for export."
          : "Preview only. Enable fullness to include it in the master.");
    } catch (e) {
      if (token === comparisonId) status.textContent = e.message;
    }
  };
}
for (const [id, roots] of [
  ["fullAfro", false],
  ["fullRoots", true],
]) {
  $(id).onclick = () => {
    if (!sourceProfile) {
      $("fullHint").textContent =
        "Load a song and wait for the mix check first.";
      return;
    }
    const patch = fullnessPlan(sourceProfile, roots);
    applyMaster(
      {
        ...patch,
        tpEnabled: true,
        tpCeiling: Math.min(-1.2, master.tpCeiling),
      },
      "Speaker fullness enabled",
    );
    $("fullHint").textContent =
      $(id).textContent +
      " · Tailored to your original mix. " +
      (patch.fullSpace
        ? "Compare with Bypass fullness at the same volume."
        : "No extra width added. Your mix is already wide, has little stereo detail or may lose sound in mono.");
  };
}
function signatureUI() {
  $("fullToggle").textContent = master.fullness
    ? "Bypass fullness"
    : "Enable fullness";
  $("fullToggle").setAttribute("aria-pressed", master.fullness);
  $("fullToggle").classList.toggle("active", master.fullness);
  $("fullHint").textContent = master.fullness
    ? "Use Play live to hear changes. Original stays untouched. Lower Roundness if the kick loses definition."
    : "Choose a sound or enable fullness to use the controls.";
  $("fullControls").replaceChildren();
  for (const args of [
    ["fullRound", "Roundness · bass sustain & harmonics (%)", 0, 100, 1],
    ["fullBass", "Deep bass · 65 Hz (dB)", 0, 6, 0.1],
    ["fullBody", "Body · 133 Hz (dB)", 0, 6, 0.1],
    ["fullSpace", "Extra width above 500 Hz (%)", 0, 35, 1],
  ]) {
    slider($("fullControls"), master, ...args);
    $("fullControls").lastElementChild.querySelector("input").disabled =
      !master.fullness;
  }
  $("balanceControls").replaceChildren();
  for (const [key, title, min, max, step] of balanceFields)
    slider($("balanceControls"), master, key, title, min, max, step);
  showBalance();
  const rack = $("colors");
  rack.replaceChildren();
  for (const [key, name, note, controls] of units) {
    const card = document.createElement("article");
    card.className = "steel";
    card.innerHTML =
      '<div class="plugTitle"><b></b><button></button></div><p></p><div class="dialRow"></div>';
    card.querySelector("b").textContent = name;
    card.querySelector("p").textContent = note;
    const b = card.querySelector("button");
    b.textContent = master[key] ? "On" : "Off";
    b.id = "color-" + key;
    b.setAttribute("aria-label", name);
    b.setAttribute("aria-pressed", master[key]);
    card.classList.toggle("enabled", !!master[key]);
    b.onclick = () =>
      applyMaster(
        {
          [key]: !master[key],
          ...(key === "tpEnabled" && !master[key]
            ? { protect: false, limit: false }
            : {}),
        },
        name + " updated",
      );
    for (const [id, title, min, max, step] of controls) {
      slider(card.lastChild, master, id, title, min, max, step);
      const input = card.lastChild.lastChild.querySelector("input");
      input.setAttribute("aria-label", name + " " + title);
      if (key === "tpEnabled")
        input.addEventListener("input", () => {
          $(id).value = input.value;
          showBalance();
          syncGain();
        });
    }
    rack.append(card);
  }
}
function refreshMaster() {
  showFades();
  syncGain();
  signatureUI();
  visual.sync();
  finishingUI();
  for (const key of finalKeys) {
    const input = $(key);
    if (input.type === "checkbox") input.checked = master[key];
    else input.value = master[key];
  }
  syncRack();
  summarize();
  $("focusMode").value = master.focusMode;
  $("notchHz").value = master.notchHz;
  $("focusControls").replaceChildren();
  for (const args of [
    ["focus", "Vocal focus dB", -12, 12, 0.1],
    ["centerBass", "Center bass %", 0, 100, 1],
  ])
    slider($("focusControls"), master, ...args);

  renderCuts();
  const target = $("target");
  target.querySelector("[data-custom]")?.remove();
  if (![...target.options].some((o) => +o.value === master.target)) {
    const option = new Option(
      master.target.toFixed(2) + " LUFS · Custom",
      master.target,
    );
    option.dataset.custom = "true";
    target.add(option);
  }

  $("target").value = master.target;
  $("protect").classList.toggle("active", master.protect);
  $("protect").setAttribute("aria-pressed", master.protect);
  $("compare").classList.toggle("active", bypass);
  $("compare").setAttribute("aria-pressed", bypass);
  $("compare").textContent = bypass
    ? "Listening to original · Restore"
    : "Bypass";
  $("undoMaster").disabled = !undo;
  controls("master", master);
  update();
}
function invalidate() {
  if (
    fullPair &&
    (checkClip?.button === $("fullBefore") ||
      checkClip?.button === $("fullAfter"))
  )
    checkClip.stop();
  fullPair = null;
  $("fullCompare").textContent = "";
  $("pushStatus").textContent = "";
  $("gainReport").textContent = "";
  renderCache = null;
  if (livePreset) stop();
  $("fixStatus").textContent = "";
  if (masterProfile && !runningProfile) previewProfile();
  $("masterCheck").textContent = "";
  $("processReport").textContent = "";
  renderMeters = null;
  meterRack(null);
  revision++;
  masterProfile = null;
  previewAudio("result", null);
  $("renderInfo").textContent = "Render a master to compare and download.";
  table();
  $("comparison").textContent = "";
  for (const id of ["lufs", "maxPeak", "rms", "correlation"])
    $(id).textContent = "—";
  $("report").textContent = "Analyze the full mix to refresh measurements.";
}
function applyMaster(params, description) {
  undo = {
    ...master,
    eq: [...master.eq],
    regionGains: [...master.regionGains],
  };
  bypass = false;
  if (params.multi === false) for (const key in monitor) delete monitor[key];
  Object.assign(master, params);
  if (playing)
    scheduleFade(songGain.gain, master, length(), c.currentTime, position());
  invalidate();
  refreshMaster();
  msg(description);
}
function displayStats(stats, description) {
  compareReference(stats, "Master");
  const fmt = (x) => (Number.isFinite(x) ? x.toFixed(1) : "—");
  $("lufs").textContent = fmt(stats.lufs);
  $("maxPeak").textContent = fmt(stats.peak);
  $("rms").textContent = fmt(stats.rms);
  $("correlation").textContent = stats.correlation?.toFixed(2) ?? "—";
  $("report").textContent =
    description +
    (stats.peak > 0
      ? " · Clipping risk. Lower gain or enable soft clip."
      : "") +
    (stats.correlation < 0 ? " · Check phase cancellation in mono." : "");
}

$("finishMaster").onclick = () => $("exportBtn").click();
$("target").onchange = () => {
  master.target = +$("target").value;
  refreshMaster();
  invalidate();
};
$("protect").onclick = () =>
  applyMaster({ protect: !master.protect }, "Soft clip updated");
$("resetMaster").onclick = () => applyMaster(masterDefaults(), "Master reset");
$("undoMaster").onclick = () => {
  const saved = undo;
  applyMaster(saved, "Previous master restored");
  undo = null;
  refreshMaster();
};
$("compare").onclick = () => {
  bypass = !bypass;
  refreshMaster();
  msg(
    bypass
      ? "Monitoring original · export still uses the master"
      : "Monitoring master",
  );
};
for (const [style, params] of Object.entries(styles)) {
  const button = document.createElement("button");
  button.textContent = style;
  button.onclick = () =>
    applyMaster(
      {
        ...masterDefaults(),
        ...currentCuts(),
        ...rackSettings(master),
        target: master.target,
        ...params,
        protect: true,
      },
      style + " applied",
    );
  $("styles").append(button);
}
let sourceProfile,
  masterProfile,
  projectBackup,
  sourceId = 0,
  promptBase = null;
const metrics = [
  "Bass · <150 Hz",
  "Body · 150–1k",
  "Presence · 1–6k",
  "Air · >6 kHz",
  "Sub · <32 Hz",
  "Low mids · 180–380 Hz",
  "Side / center · dB",
  "Peak / loudness · dB",
  "Loudness · LUFS",
  "Peak · dBFS",
];
const selectedRows = new Set(metrics.map((_, i) => i));
function measures(p) {
  if (!p) return [];
  return [
    ...(p.regions ?? Array(6).fill(null)),
    20 * Math.log10(Math.max(0.0001, p.sideRatio)),
    p.peak - p.lufs,
    p.lufs,
    p.peak,
  ];
}
function proposal() {
  if (!reference?.regions || !sourceProfile) return [];
  const amount = +$("blend").value / 100;
  const plan = fit(sourceProfile, reference, amount);
  const gains = sourceProfile.regions.map((v, i) =>
    v < -65
      ? 0
      : Math.max(-12, Math.min(9, (reference.regions[i] - v) * 0.82)) * amount,
  );
  return [...gains, plan.width, plan.ratio, plan.target, plan.ceiling];
}
function table() {
  const a = measures(sourceProfile),
    b = measures(reference),
    d = measures(masterProfile),
    suggest = proposal();
  const enabled = !!suggest.length;
  $("metrics").replaceChildren();
  metrics.forEach((name, i) => {
    const row = $("metrics").insertRow(),
      box = document.createElement("input");
    box.type = "checkbox";
    box.setAttribute("aria-label", "Copy " + name);
    box.checked = selectedRows.has(i);
    box.disabled = !enabled;
    box.onchange = () => {
      if (box.checked) selectedRows.add(i);
      else selectedRows.delete(i);
      $("rematch").disabled = !selectedRows.size;
    };
    row.insertCell().append(box);
    row.insertCell().textContent = name;
    for (const v of [a[i], b[i]])
      row.insertCell().textContent = Number.isFinite(v) ? v.toFixed(1) : "—";
    row.insertCell().textContent = enabled
      ? (i < 6 && suggest[i] > 0 ? "+" : "") +
        suggest[i].toFixed(1) +
        [" dB", " dB", " dB", " dB", " dB", " dB", "%", ":1", " LU", " dB"][i]
      : "—";
    row.insertCell().textContent = Number.isFinite(d[i])
      ? d[i].toFixed(1)
      : "—";
  });
  $("allMeasures").disabled = $("noMeasures").disabled = !enabled;
  $("rematch").disabled = !enabled || !selectedRows.size;
}
$("allMeasures").onclick = () => {
  metrics.forEach((_, i) => selectedRows.add(i));
  table();
};
$("noMeasures").onclick = () => {
  selectedRows.clear();
  table();
};
const audition = createAudition(() => {
  blind.pause();
  stop();
});
const blind = blindTest(c, decode, () => {
  audition.stop();
  stop();
});
const previewAudio = (id, buffer) => {
    if (id === "result") {
      blind.set(buffer);
      if (!buffer) setBankRender(null);
    }
    if (id === "original" || id === "result") visual.set(id, buffer);
    audition.set(id, buffer);
  },
  listenOff = () => {
    blind.pause();
    audition.stop();
  };
$("halt").onclick = () => {
  listenOff();
  stop();
  offset = 0;
};
function rendered(buffer, stats) {
  $("masterCheck").textContent = "Master · " + scanQuality(buffer);
  setBankRender(buffer);
  $("processReport").textContent = [
    buffer.tpReduction != null
      ? "True peak reduction " + buffer.tpReduction.toFixed(2) + " dB"
      : "",
    buffer.resonances
      ? "Resonances " +
        (buffer.resonances.length
          ? buffer.resonances.join(", ") + " Hz"
          : "none detected")
      : "",
  ]
    .filter(Boolean)
    .join(" · ");
  renderMeters = buffer.rackMeters;
  meterRack(renderMeters);
  masterProfile = fingerprint(buffer, stats);
  renderCache = { mix: buffer, key: exportKey() };
  $("gainReport").textContent =
    masterProfile.lufs.toFixed(1) +
    " LUFS · " +
    masterProfile.peak.toFixed(1) +
    " dBFS sample peak" +
    (buffer.tpReduction != null
      ? " · " + buffer.tpReduction.toFixed(1) + " dB peak reduction"
      : "") +
    (buffer.tpReduction > 3 ? " · Try less boost to preserve punch." : "");
  previewAudio("result", buffer);
  $("renderInfo").textContent =
    masterProfile.lufs.toFixed(1) +
    " LUFS · " +
    masterProfile.peak.toFixed(1) +
    " dBFS peak";
  table();
}
async function inspectSource() {
  reportMix("Checking your song…");
  songPeaks = null;
  showFades();
  coachUI(null);
  const id = ++sourceId;
  sourceProfile = null;
  recommend();
  masterProfile = null;
  invalidate();
  table();
  $("drop").querySelector("span").textContent = projectBackup
    ? "Save or export before returning to the project."
    : "Drop a song here or choose Upload track. Audio stays on this device.";
  $("sourceName").textContent = projectBackup
    ? tracks[0].name
    : "Project mix · " + $("project").textContent;
  $("useProject").classList.toggle("active", !projectBackup);
  $("sourceCheck").textContent = "";
  $("sourceStats").textContent = "";
  $("advice").textContent = "Measuring source…";
  previewAudio("original", null);
  try {
    if (!tracks.length)
      throw Error("Upload a track or add audio to your arrangement.");
    const audio = await render(tracks, masterDefaults(), length());
    if (id !== sourceId) return;
    const meter = qualityMeter(audio.sampleRate);
    meter.add(audio.getChannelData(0), audio.getChannelData(1));
    const quality = meter.read(true);
    $("sourceCheck").textContent = "Source · " + qualityText(quality);
    songPeaks = waveform(audio);
    showFades();
    sourceProfile = fingerprint(audio);
    const diagnosis = diagnose(audio, sourceProfile);
    const result = mixCheck(sourceProfile, quality, diagnosis, audio.duration);
    reportMix(result.title, result.summary, result.findings, audio);
    coachUI(diagnosis, async (plan) => {
      if (id !== sourceId) return;
      applyMaster(
        { ...masterDefaults(), ...plan },
        "Assistant settings applied",
      );
      const prior = undo;
      $("fixStatus").textContent = "Rendering…";
      await analyze(true);
      if (id !== sourceId) return;
      if (masterProfile) undo = prior;
      $("fixStatus").textContent =
        $("report").textContent + " · " + $("lufs").textContent;
    });
    recommend();
    previewAudio("original", audio);
    const { lufs, peak, regions, correlation } = sourceProfile;
    $("sourceStats").textContent =
      lufs.toFixed(1) + " LUFS　" + peak.toFixed(1) + " dBFS";
    const notes = [];
    if (peak >= 0) notes.push("Peaks reach full scale. Reduce input gain.");
    if (regions[4] > -12)
      notes.push("Strong energy below 32 Hz. Check the rumble cut.");
    if (regions[5] > -5) notes.push("Low mids dominate. Try a gentle mud cut.");
    if (correlation < 0)
      notes.push("Negative correlation. Check mono playback.");
    $("advice").textContent =
      notes.join(" ") ||
      "No strong imbalance detected. Listen to the quietest and loudest sections before exporting.";
    table();
  } catch (e) {
    if (id === sourceId) {
      $("advice").textContent = e.message;
      reportMix(
        "I couldn’t check this mix",
        tracks.length
          ? "Check that the song plays and the tracks aren’t muted."
          : "Upload a song or add a track first.",
      );
    }
  }
}
function restoreProject() {
  if (!projectBackup) return;
  tracks = projectBackup.tracks;
  selected = projectBackup.selected;
  Object.assign(master, projectBackup.master);
  $("prompt").value = projectBackup.prompt;
  reference = projectBackup.reference;
  previewAudio("refAudio", null);
  alternateRack = projectBackup.alternateRack;
  projectBackup = null;
  undo = null;
  promptBase = null;
  bypass = false;
  describeReference();
  refreshMaster();
  draw();
}
async function uploadSong(file) {
  const token = ++sourceId;
  reportMix("Opening your song…");
  let audio;
  try {
    audio = await decode(file);
  } catch {
    if (token === sourceId)
      reportMix(
        "I couldn’t open that song",
        "Try a WAV or MP3 file. Your previous mix is unchanged.",
      );
    return;
  }
  if (token !== sourceId || $("lab").hidden) return;
  $("halt").click();
  projectBackup ??= {
    tracks,
    selected,
    master: { ...master },
    prompt: $("prompt").value,
    alternateRack,
    reference,
  };
  tracks = [];
  add(file.name, audio);
  undo = null;
  resetSessionMaster();
  draw();
  await inspectSource();
}
files("upload", uploadSong);
$("drop").ondragover = (e) => e.preventDefault();
$("drop").ondrop = (e) => {
  e.preventDefault();
  if (e.dataTransfer.files[0]) uploadSong(e.dataTransfer.files[0]);
};
$("useProject").onclick = () => {
  $("halt").click();
  restoreProject();
  inspectSource();
};
function switchView(view) {
  if (recorder || capture)
    return msg("Finish recording before switching workspace");
  listenOff();
  if (view !== "jump") {
    sourceId++;
    requestId++;
    sourceProfile = null;
    recommend();
    previewAudio("original", null);
    previewAudio("result", null);
  }
  if (view !== "jump" && projectBackup) {
    stop();
    offset = 0;
    restoreProject();
  }
  document.querySelector(".layout").hidden = view !== "arrange";
  $("mixView").hidden = view !== "mixer";
  $("lab").hidden = view !== "jump";
  for (const name of ["arrange", "mixer", "jump"])
    $(name).classList.toggle("active", view === name);
  $("record").disabled = view !== "arrange";
  if (view === "jump") inspectSource();
  if (view === "arrange") draw();
  if (view === "mixer") {
    $("strips").replaceChildren();
    tracks.forEach((track, i) => {
      const panel = document.createElement("section"),
        heading = document.createElement("h2"),
        fields = document.createElement("div");
      heading.textContent = track.name;
      heading.style.color = colors[i % colors.length];
      fields.id = "strip" + i;
      panel.append(heading, fields);
      $("strips").append(panel);
      controls(fields.id, track);
      for (const key of ["mute", "solo"]) {
        const btn = document.createElement("button");
        btn.textContent = key;
        btn.classList.toggle("active", track[key]);
        btn.onclick = () => {
          track[key] = !track[key];
          btn.classList.toggle("active", track[key]);
          update();
          invalidate();
        };
        panel.append(btn);
      }
    });
    if (!tracks.length)
      $("strips").textContent = "Add tracks in Arrange to start mixing.";
  }
  window.scrollTo(0, 0);
}
for (const name of ["arrange", "mixer", "jump"])
  $(name).onclick = () => switchView(name);
function summarize() {
  const m = master;
  const db = (n) => (n > 0 ? "+" : "") + Number(n.toFixed(1)) + " dB";
  $("summary").textContent = [
    "Bass " + db(m.low),
    "Body " + db(m.body),
    "Presence " + db(m.mid),
    "Air " + db(m.high),
    m.threshold === 0
      ? "Compression off"
      : m.ratio.toFixed(1) + ":1 compression",
    m.rumble + " Hz low cut",
    m.saturation + "% saturation",
    Math.round(m.width) + "% width",
    m.target.toFixed(1) + " LUFS",
    m.protect ? m.ceiling.toFixed(1) + " dBFS ceiling" : "Soft clip off",
    m.customGain ? m.customHz + " Hz " + m.customGain + " dB" : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
function fromPrompt() {
  for (const button of $("recipes").children)
    button.classList.toggle(
      "active",
      presets[button.textContent] === $("prompt").value,
    );
  const changes = parsePrompt($("prompt").value);
  if (!Object.keys(changes).length) {
    $("summary").textContent =
      "Try a preset or a command such as “boost bass 3 dB”.";
    return false;
  }
  promptBase ??= { ...master };
  applyMaster(
    { ...promptBase, ...changes, ...rackSettings(master), protect: true },
    "Prompt settings applied",
  );
  return true;
}
$("prompt").oninput = fromPrompt;
$("restorePrompt").onclick = fromPrompt;
for (const [name, text] of Object.entries(presets)) {
  const button = document.createElement("button");
  button.textContent = name;
  button.onclick = () => {
    $("prompt").value = text;
    fromPrompt();
  };
  $("recipes").append(button);
}
document.querySelector("form").onsubmit = (e) => {
  e.preventDefault();
  if (fromPrompt()) analyze(true);
};
$("full").onclick = () => analyze(true);
$("focusMode").onchange = () =>
  applyMaster({ focusMode: $("focusMode").value }, "Focus mode updated");
$("notchHz").onchange = () => {
  if ($("notchHz").reportValidity())
    applyMaster({ notchHz: +$("notchHz").value }, "Notch frequency updated");
};
async function analyze(normalize, adaptivePass = false) {
  const version = revision,
    settings = { ...master };
  $("normalize").disabled = $("analyze").disabled = true;
  try {
    if (!tracks.length) throw Error("Add audio before analyzing");
    $("report").textContent = "Measuring full mix…";
    if (normalize && !settings.tpEnabled) settings.protect = true;
    let stats, mix, base;
    for (let pass = 0; pass < 4; pass++) {
      if (adaptivePass) {
        $("profilePlan").textContent =
          picked.name + " · Adjusting loudness · pass " + (pass + 1);
        if (!base) {
          base = await render(
            tracks,
            { ...settings, volume: 0, protect: false, tpEnabled: false },
            length(),
          );
          mix = c.createBuffer(2, base.length, base.sampleRate);
          mix.rackMeters = base.rackMeters;
        }
        adaptiveGain(base, mix, settings);
      } else mix = await render(tracks, settings, length());
      if (version !== revision) return;
      stats = measure(mix);
      if (!Number.isFinite(stats.lufs))
        throw Error("No measurable signal · check mute and solo");
      const delta = settings.target - stats.lufs;
      if (
        adaptivePass &&
        (pass >= 2 ||
          Math.abs(delta) < 0.15 ||
          settings.volume ===
            Math.max(-60, Math.min(12, settings.volume + delta)))
      ) {
        $("profilePlan").textContent =
          picked.name + " · Checking true peaks at 8×";
        await new Promise((resolve) => setTimeout(resolve, 20));
        if (version !== revision) return;
        mix.tpReduction = limitPeaks(
          mix,
          settings.tpCeiling,
          settings.tpLook,
          settings.tpRelease,
          settings.tpFactor,
        );
        if (mix.tpReduction) stats = measure(mix);
      }
      if (
        !normalize ||
        pass === 3 ||
        Math.abs(settings.target - stats.lufs) < 0.15
      )
        break;
      const gain = Math.max(
        -60,
        Math.min(12, settings.volume + settings.target - stats.lufs),
      );
      if (gain === settings.volume) break;
      settings.volume = gain;
    }
    if (normalize) applyMaster(settings, "Target processing complete");
    rendered(mix, stats);

    const error = Math.abs(settings.target - stats.lufs);
    displayStats(
      stats,
      normalize
        ? error < 0.3
          ? "Target reached"
          : "Target missed by " +
            error.toFixed(1) +
            " LU · adjust dynamics or choose a quieter target"
        : "Measured master · full arrangement",
    );
  } catch (e) {
    $("report").textContent = e.message;
  } finally {
    $("analyze").disabled = $("normalize").disabled = false;
  }
}
$("analyze").onclick = () => analyze(false);
$("normalize").onclick = () => analyze(true);
let reference,
  requestId = 0;
function currentCuts() {
  const { rumble, mudHz, mudCut, reject, notchHz, depth } = master;
  return {
    rumble,
    mudHz,
    mudCut,
    reject,
    notchHz,
    depth,
    bypassCuts: master.bypassCuts,
  };
}
function syncCuts() {
  showBalance();
  const { rumble, mudHz, mudCut, depth, reject, bypassCuts } = master;
  const count =
    Number(!!rumble) + Number(!!mudCut) + Number(!!depth) + reject.length;
  $("cutControls").disabled = bypassCuts;
  $("bypassCuts").disabled = !count && !bypassCuts;
  $("bypassCuts").textContent = bypassCuts ? "Restore cuts" : "Bypass cuts";
  $("bypassCuts").setAttribute("aria-pressed", bypassCuts);
  $("cutStatus").textContent = bypassCuts
    ? "Cleanup bypassed for playback and export"
    : (count
        ? count + (count === 1 ? " active cut" : " active cuts")
        : "No active cuts") +
      " · " +
      reject.length +
      " of 6 deep notches";
  for (const [id, on] of [
    ["sub", rumble === 30],
    ["box", mudHz === 300 && mudCut === 6],
    ["hum50", reject.some((b) => b.hz === 50)],
    ["hum60", reject.some((b) => b.hz === 60)],
  ]) {
    $(id).setAttribute("aria-pressed", on);
    $(id).classList.toggle("active", on);
  }
}
$("bypassCuts").onclick = () =>
  applyMaster({ bypassCuts: !master.bypassCuts }, "Cleanup bypass updated");
$("clean").oninput = syncCuts;
function renderCuts() {
  syncCuts();
  $("clean").replaceChildren();

  slider($("clean"), master, "rumble", "Rumble cut Hz", 0, 150, 1);
  slider($("clean"), master, "mudHz", "Mud Hz", 120, 650, 1);
  slider($("clean"), master, "mudCut", "Mud cut dB", 0, 36, 0.1);
  slider($("clean"), master, "depth", "Notch depth dB", 0, 60, 0.5);

  $("cuts").replaceChildren();
  master.reject.forEach(({ hz, span }, i) => {
    const button = document.createElement("button");
    button.textContent = hz + " Hz · " + span + " Hz wide ×";
    button.title = "Remove notch";
    button.onclick = () =>
      applyMaster(
        { reject: master.reject.filter((_, j) => i !== j) },
        "Notch removed",
      );
    $("cuts").append(button);
  });
  $("bands").replaceChildren();
  frequencies.forEach((f, i) =>
    slider($("bands"), master.eq, i, f + " Hz", -12, 12, 0.1),
  );
}
function addNotch(hz, span) {
  if (master.reject.length >= 6)
    return ($("cutStatus").textContent =
      "Six notches in use. Remove one to add another.");
  if (master.reject.some((b) => b.hz === hz))
    return ($("cutStatus").textContent =
      hz + " Hz is already cut. Remove it to change the width.");
  applyMaster(
    { reject: [...master.reject, { hz, span }] },
    "Rejecting " + hz + " Hz",
  );
}
$("reject").onclick = () => {
  for (const id of ["hz", "span"])
    if (!$(id).reportValidity())
      return msg("Enter a valid frequency and width");
  addNotch(+$("hz").value, +$("span").value);
};
$("flat").onclick = () =>
  applyMaster(
    { ...cleanDefaults(), depth: 0, notchHz: 60 },
    "Frequency cuts cleared",
  );
$("sub").onclick = () =>
  applyMaster({ rumble: master.rumble === 30 ? 0 : 30 }, "High-pass updated");
$("box").onclick = () =>
  applyMaster(
    { mudHz: 300, mudCut: master.mudHz === 300 && master.mudCut === 6 ? 0 : 6 },
    "Mud cut updated",
  );
for (const hz of [50, 60])
  $("hum" + hz).onclick = () => {
    const reject = master.reject.filter((b) => b.hz !== hz);
    if (reject.length === master.reject.length) addNotch(hz, 3);
    else applyMaster({ reject }, "Hum notch removed");
  };
$("blend").oninput = () => {
  table();
  $("strength").textContent = $("blend").value + "%";
};
$("rematch").onclick = () => matchReference(reference);
function describeReference() {
  $("referenceTools").hidden = !reference;
  if (reference && !reference.regions) {
    $("referenceInfo").textContent =
      "Reload your reference to measure the six bands.";
    return;
  }
  if (!reference) {
    $("referenceInfo").textContent =
      "Choose a finished song to guide the master.";
    return;
  }
  const { name, lufs, peak, rms, correlation } = reference;
  $("referenceInfo").textContent =
    name +
    " · " +
    lufs.toFixed(2) +
    " LUFS · " +
    peak.toFixed(2) +
    " dBFS peak · " +
    (peak - rms).toFixed(1) +
    " dB crest · correlation " +
    (correlation?.toFixed(2) ?? "—");
}
function compareReference(info, label) {
  if (!reference) return;
  const delta = (a, b) => (a > b ? "+" : "") + (a - b).toFixed(2);
  $("comparison").textContent =
    label +
    " vs reference · " +
    delta(info.lufs, reference.lufs) +
    " LU · " +
    delta(info.peak, reference.peak) +
    " dB peak · " +
    delta(info.peak - info.rms, reference.peak - reference.rms) +
    " dB crest";
}
files("ref", async (f) => {
  const id = ++requestId;
  const buffer = await decode(f);
  if (id !== requestId) return;
  reference = { name: f.name, ...fingerprint(buffer) };
  previewAudio("refAudio", buffer);
  describeReference();
  table();
  msg("Reference analyzed · choose measurements and apply selected");
});
async function matchReference(candidate) {
  if (!candidate || !sourceProfile || !selectedRows.size) return;
  const version = revision,
    id = ++requestId;
  const amount = +$("blend").value / 100;
  const values = proposal(),
    plan = fit(sourceProfile, candidate, amount);
  const settings = { ...master, regionGains: [...master.regionGains] };
  for (const i of selectedRows) {
    if (i < 4) settings[["low", "body", "mid", "high"][i]] = values[i];
    else if (i < 6) settings.regionGains[i - 4] = values[i];
    if (i === 6) settings.width = plan.width;
    if (i === 7)
      Object.assign(settings, { ratio: plan.ratio, threshold: plan.threshold });
    if (i === 8)
      Object.assign(settings, { target: plan.target, volume: plan.volume });
    if (i === 9)
      Object.assign(settings, { ceiling: plan.ceiling, protect: amount > 0 });
  }
  $("rematch").disabled = true;
  try {
    let audio, stats;
    for (let pass = 0; pass < 4; pass++) {
      $("comparison").textContent = "Matching selected settings…";
      audio = await render(tracks, settings, length());
      if (version !== revision || id !== requestId) return;
      stats = measure(audio);
      const error = settings.target - stats.lufs;
      if (!Number.isFinite(error)) throw Error("No measurable output");
      if (!selectedRows.has(8) || pass === 3 || Math.abs(error) < 0.1) break;
      settings.volume = Math.max(-60, Math.min(12, settings.volume + error));
    }
    applyMaster(settings, "Matched reference · " + candidate.name);
    rendered(audio);
    displayStats(
      stats,
      "Measured master · " + selectedRows.size + " reference settings applied",
    );
  } catch (e) {
    $("comparison").textContent = e.message;
  } finally {
    table();
  }
}
function resetSessionMaster(settings = {}) {
  alternateRack = null;
  sourceId++;
  sourceProfile = null;
  recommend();
  masterProfile = null;
  promptBase = null;
  $("prompt").value = "";
  for (const button of $("recipes").children) button.classList.remove("active");
  $("referenceInfo").textContent =
    "Choose a finished song to guide the master.";
  $("ref").value = "";

  undo = null;
  bypass = false;
  for (const key in monitor) delete monitor[key];
  Object.assign(master, masterDefaults(), { fadeIn: 0, fadeOut: 0 }, settings);
  if (settings.fullness && settings.fullRound == null) master.fullRound = 0;
  if (settings?.threshold0 != null && settings.threshold5 == null) {
    for (const k of ["threshold", "ratio", "trim"])
      [0, 0, 1, 1, 2, 2].forEach(
        (old, i) => (master[k + i] = settings[k + old] ?? master[k + i]),
      );
  }
  edges(master).forEach((v, i) => (master["split" + i] = v));
  requestId++;
  $("rematch").disabled = false;
  reference = null;
  previewAudio("refAudio", null);
  $("referenceTools").hidden = true;
  $("blend").value = 100;
  $("blend").oninput();
  refreshMaster();
}
refreshMaster();
async function download(blob, name) {
  if (window.StudioAndroid) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    StudioAndroid.begin(name, blob.type);
    for (let i = 0; i < bytes.length; i += 24576)
      StudioAndroid.write(
        btoa(String.fromCharCode(...bytes.subarray(i, i + 24576))),
      );
    if (!StudioAndroid.finish()) throw Error("Download failed");
    msg("Saved to Downloads");
    return;
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
$("fresh").onclick = () => {
  if (!confirm("Clear this session? Save first to keep your audio.")) return;
  stop();
  offset = 0;
  projectBackup = null;
  tracks = [];
  selected = null;
  resetSessionMaster();
  update();
  $("project").textContent = "Untitled";
  switchView("arrange");
  draw();
};
$("save").onclick = () => {
  const buffers = [],
    items = tracks.map(({ buffer, original, ...params }) => {
      for (let i = 0; i < buffer.numberOfChannels; i++)
        buffers.push(buffer.getChannelData(i));
      return {
        params,
        rate: buffer.sampleRate,
        size: buffer.length,
        channels: buffer.numberOfChannels,
      };
    });
  const header = new TextEncoder().encode(
    JSON.stringify({
      items,
      master,
      alternateRack,
      reference,
      blend: $("blend").value,
      rows,
      bpm: bpm(),
    }),
  );
  download(
    new Blob([new Uint32Array([header.length]), header, ...buffers], {
      type: "application/octet-stream",
    }),
    "session.studio",
  );
};
files("open", async (f) => {
  const data = await f.arrayBuffer(),
    size = new DataView(data).getUint32(0, true);
  const session = JSON.parse(
    new TextDecoder().decode(new Uint8Array(data, 4, size)),
  );
  let pos = 4 + size;
  const loaded = session.items.map(({ params, rate, size, channels }) => {
    const buffer = c.createBuffer(channels, size, rate);
    for (let i = 0; i < channels; i++) {
      buffer.copyToChannel(
        new Float32Array(data.slice(pos, pos + 4 * size)),
        i,
      );
      pos += 4 * size;
    }
    return { ...params, buffer };
  });
  if (pos !== data.byteLength) throw Error("Invalid session");
  stop();
  offset = 0;
  projectBackup = null;
  tracks = loaded;
  selected = tracks[0];
  rows = session.rows;
  $("tempo").value = session.bpm;
  resetSessionMaster(session.master);
  alternateRack = session.alternateRack
    ? rackSettings(session.alternateRack)
    : null;
  syncRack();
  reference = session.reference;
  previewAudio("refAudio", null);
  $("blend").value = session.blend ?? 100;
  $("blend").oninput();
  describeReference();
  update();
  $("project").textContent = f.name;
  if (!$("mixView").hidden) switchView("mixer");
  if (!$("lab").hidden) inspectSource();
  grid();
  draw();
});
function exportKey() {
  return JSON.stringify([
    master,
    tracks.map(({ buffer, original, ...params }) => params),
  ]);
}
const modal = document.querySelector("dialog");
let exporting = false,
  readyFile;
function releaseFile() {
  if (readyFile) URL.revokeObjectURL($("downloadReady").href);
  readyFile = null;
  $("downloadReady").removeAttribute("href");
  $("exportReady").hidden = true;
}
$("dismissFile").onclick = releaseFile;
$("saveAs").onclick = async () => {
  const file = readyFile;
  if (!file) return;
  try {
    const handle = await window.showSaveFilePicker({
      suggestedName: file.name,
    });
    const stream = await handle.createWritable();
    await stream.write(file.blob);
    await stream.close();
    msg("Saved " + handle.name);
  } catch (e) {
    msg(
      e.name === "AbortError"
        ? "Save canceled. Your file is still ready."
        : "Save failed. Use Download instead. " + e.message,
    );
  }
};
function syncGain() {
  const value = master.finalGain || 0;
  const hint =
    value > 0
      ? "Final limiter active · " +
        Math.min(-1.2, master.tpCeiling) +
        " dBTP ceiling. Reduce boost if the sound pumps or loses punch."
      : "Start with +1 or +2 dB. Boost adds true peak protection after all processors.";
  for (const id of ["finalGain", "exportGain"]) $(id).value = value;
  for (const id of ["gainRead", "exportGainRead"])
    $(id).textContent = (value ? "+" : "") + value.toFixed(1) + " dB";
  $("gainHint").textContent = $("exportHint").textContent = hint;
}
function changeGain(value) {
  master.finalGain = value;
  bypass = false;
  invalidate();
  syncGain();
  update();
}
for (const id of ["finalGain", "exportGain"]) {
  $(id).onpointerdown = () => {
    undo = { ...master };
    $("undoMaster").disabled = false;
  };
  $(id).oninput = () => changeGain(+$(id).value);
}
for (const id of ["gentlePush", "firmPush"]) {
  $(id).onclick = async () => {
    const version = revision;
    const status = $("pushStatus");
    $("gentlePush").disabled = $("firmPush").disabled = true;
    try {
      status.textContent =
        "Checking your processed song before the final boost…";
      const settings = {
        ...master,
        finalGain: 0,
        tpEnabled: false,
        fadeIn: 0,
        fadeOut: 0,
      };
      const mix = await render(tracks, settings, length());
      if (version !== revision) return;
      const before = measure(mix);
      const peak = 20 * Math.log10(truePeak(mix, null, settings.tpFactor));
      const plan = pushPlan(
        before.lufs,
        peak,
        settings.tpCeiling,
        id === "firmPush",
      );
      status.textContent = "Protecting peaks and checking the result…";
      await new Promise((resolve) => setTimeout(resolve, 20));
      if (version !== revision) return;
      finishOutput(mix, { ...settings, ...plan });
      fadeOutput(mix, master);
      const stats = measure(mix);
      if (!Number.isFinite(stats.lufs))
        throw Error("No music detected after fades.");
      applyMaster(plan, "Final loudness checked");
      rendered(mix, stats);
      displayStats(stats, "Measured after boost");
      status.textContent =
        (plan.finalGain
          ? "Added " + plan.finalGain + " dB."
          : "No extra boost recommended. The song is already loud or peaks need room.") +
        " Peak ceiling " +
        plan.tpCeiling +
        " dBTP. " +
        (mix.tpReduction > 3
          ? "Peaks are being squeezed hard. Lower the level going into the limiter."
          : "Play the mastered track to check the kick and vocal.");
    } catch (e) {
      if (version === revision) status.textContent = e.message;
    } finally {
      $("gentlePush").disabled = $("firmPush").disabled = false;
    }
  };
}
$("gainReset").onclick = () =>
  applyMaster({ finalGain: 0 }, "Final boost reset");
$("gainListen").onclick = () => (playing ? stop() : play());
$("gainCheck").onclick = async () => {
  const version = revision;
  $("gainCheck").disabled = true;
  $("gainReport").textContent = "Checking full mix…";
  try {
    await analyze(false);
    if (version === revision && !masterProfile)
      $("gainReport").textContent = $("report").textContent;
  } finally {
    $("gainCheck").disabled = false;
  }
};
$("gainExport").onclick = () => $("exportBtn").click();
$("exportBtn").onclick = () => {
  syncGain();
  $("exportStatus").textContent = livePreset
    ? "Live preset preview only. Apply & render the preset first to include it."
    : "";
  modal.showModal();
};
$("cancel").onclick = () => modal.close();
modal.oncancel = (e) => {
  if (exporting) e.preventDefault();
};
const stageMessage = async (text) => {
  $("exportStatus").textContent = text;
  await new Promise((resolve) => setTimeout(resolve, 30));
};
for (const format of ["wav", "mp3"])
  $(format).onclick = async () => {
    if (exporting) return;
    if (!tracks.length) {
      $("exportStatus").textContent = "Add audio before exporting.";
      return;
    }
    exporting = true;
    const controls = Array.from(
      modal.querySelectorAll("button,input,select"),
    ).filter((el) => !el.disabled);
    controls.forEach((el) => (el.disabled = true));
    const name = "studio-mix." + format;
    try {
      listenOff();
      stop();
      const bits = format === "wav" ? +$("bits").value : 16;
      const rate = format === "wav" ? +$("rate").value : 44100;
      const settings = { ...master };
      await stageMessage(
        "Rendering " +
          format.toUpperCase() +
          " · " +
          rate / 1000 +
          " kHz. Keep this tab open.",
      );
      const mix =
        renderCache?.mix.sampleRate === rate && renderCache.key === exportKey()
          ? renderCache.mix
          : await render(tracks, settings, length(), rate);
      let note = "";
      if (
        bits !== 32 &&
        [0, 1].some((ch) => mix.getChannelData(ch).some((v) => Math.abs(v) > 1))
      ) {
        await stageMessage("Protecting peaks before encoding…");
        // Keep cached master PCM intact for future float exports and comparisons.
        const safe = c.createBuffer(2, mix.length, rate);
        for (let ch = 0; ch < 2; ch++)
          safe.copyToChannel(mix.getChannelData(ch), ch);
        safe.tpReduction = limitPeaks(safe, -1.2);
        note = "Peak protection applied. ";
        await deliver(safe);
      } else await deliver(mix);
      async function deliver(audio) {
        await stageMessage("Encoding " + format.toUpperCase() + "…");
        let file = encode(audio, format, bits, $("dither").checked);
        let mp3Stats;
        if (
          format === "mp3" &&
          (settings.finalGain > 0 ||
            settings.tpEnabled ||
            audio.tpReduction > 0)
        ) {
          const ceiling = Math.min(-1.2, settings.tpCeiling);
          let trim = 0;
          for (let pass = 0; pass < 4; pass++) {
            await stageMessage("Checking decoded MP3 peaks…");
            let decoded;
            try {
              decoded = await new OfflineAudioContext(
                2,
                1,
                44100,
              ).decodeAudioData(await file.arrayBuffer());
            } catch {
              note +=
                "Could not check MP3 peaks. Use WAV for verified peak protection. ";
              break;
            }
            const peak = 20 * Math.log10(truePeak(decoded));
            if (peak <= ceiling || pass === 3) {
              if (reference) mp3Stats = measure(decoded);
              note += "MP3 " + peak.toFixed(1) + " dBTP. ";
              if (peak > ceiling)
                note += "Above ceiling. Use WAV for exact protection. ";
              break;
            }
            // Some decoders saturate at full scale, hiding the true overshoot.
            trim += Math.max(peak >= -0.01 ? 2 : 0.5, peak - ceiling + 0.5);
            decoded = null;
            await stageMessage(
              "Allowing " + trim.toFixed(1) + " dB of MP3 headroom…",
            );
            file = encode(audio, format, bits, false, 10 ** (-trim / 20));
          }
        }
        if (!file.size) throw Error("The encoder returned an empty file.");
        if (audio.tpReduction > 3)
          note +=
            "High limiting (" +
            audio.tpReduction.toFixed(1) +
            " dB). Try less boost. ";
        if (reference) {
          // A codec or memory error during optional analysis must never prevent saving.
          try {
            const stats =
              format === "wav"
                ? measure(audio)
                : (mp3Stats ?? measure(await decode(file)));
            compareReference(stats, format.toUpperCase() + " export");
          } catch {
            note += "Reference analysis unavailable. ";
          }
        }
        if (window.StudioAndroid) {
          await stageMessage("Saving to Downloads…");
          await download(file, name);
          msg(note + "Saved " + name + " to Downloads");
          modal.close();
          return;
        }
        releaseFile();
        const link = $("downloadReady");
        link.href = URL.createObjectURL(file);
        link.download = name;
        link.textContent =
          "Download " +
          format.toUpperCase() +
          " · " +
          (file.size / 1048576).toFixed(1) +
          " MB";
        readyFile = { name, blob: file };
        $("saveAs").hidden = typeof window.showSaveFilePicker !== "function";
        $("exportReady").hidden = false;
        modal.close();
        msg(note + "File ready. Use Download if it didn’t start.");
        link.click();
      }
    } catch (e) {
      $("exportStatus").textContent =
        "Export failed. " +
        e.message +
        " Try 44.1 kHz WAV or close other tabs to free memory.";
    } finally {
      exporting = false;
      controls.forEach((el) => (el.disabled = false));
    }
  };
rows.forEach((r, k) =>
  add(
    names[k],
    synth(
      c,
      rows.map((v, i) => (i === k ? v : [])),
      bpm(),
    ),
    { volume: -4 },
  ),
);
selected = tracks[0];
draw();
grid();
frame();

function openRack() {
  if ($("lab").hidden) switchView("jump");
  if ($("lab").hidden) return;
  const rack = $("rackPanel");
  rack.focus({ preventScroll: true });
  rack.scrollIntoView({ block: "start" });
}
$("openRack").onclick = openRack;
if (
  location.hash === "#plugins" ||
  document.body.hasAttribute("data-open-rack")
)
  requestAnimationFrame(openRack);
if (
  location.hash === "#finishing" ||
  document.body.hasAttribute("data-open-finishing")
)
  requestAnimationFrame(() => {
    if ($("lab").hidden) switchView("jump");
    $("finishPanel").scrollIntoView({ block: "start" });
  });

if (
  document.body.hasAttribute("data-open-profiles") ||
  location.hash === "#profiles"
)
  requestAnimationFrame(() => {
    if ($("lab").hidden) switchView("jump");
    $("drop").scrollIntoView({ block: "start" });
  });
$("flatBells").onclick = () =>
  applyMaster(parametricDefaults(), "Parametric EQ reset");
if (
  document.body.hasAttribute("data-professional") ||
  location.hash === "#professional"
)
  requestAnimationFrame(() => {
    if ($("lab").hidden) switchView("jump");
    $("drop").scrollIntoView({ block: "start" });
  });
