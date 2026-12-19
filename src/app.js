import { styles, measure } from "./mastering.js";
import { masterBus, masterDefaults } from "./audio.js";
let bypass = false,
  revision = 0;
if (window.StudioAndroid) document.querySelector("nav a")?.remove();
import {
  defaults,
  strip,
  render,
  encode,
  tune,
  profile,
  match,
  promptSettings,
} from "./audio.js";
import { names, synth, instrument } from "./synth.js";
const $ = (id) => document.getElementById(id),
  msg = (s) => ($("status").textContent = s);
window.onunhandledrejection = (e) => msg(e.reason.message || String(e.reason));
window.onerror = (s) => msg(s);
const c = new AudioContext(),
  master = masterDefaults(),
  analyser = c.createAnalyser(),
  bus = masterBus(c, master, analyser);
analyser.connect(c.destination);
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
function stop() {
  offset = position();
  playing = false;
  for (const s of sources) {
    s.stop();
    s.route.disconnect();
  }
  sources = [];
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
  bus.update(bypass);
}
function play() {
  c.resume();
  if (playing) stop();
  if (offset >= length()) offset = 0;
  origin = c.currentTime - offset;
  playing = true;
  $("play").textContent = "Ⅱ Pause";
  for (const t of tracks) {
    if (t.start + t.buffer.duration <= offset) continue;
    const s = c.createBufferSource();
    s.buffer = t.buffer;
    s.track = t;
    s.route = c.createGain();
    s.route.connect(bus.input);
    s.channel = strip(c, t, s.route);
    s.connect(s.channel.input);
    s.start(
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
  if (t === master)
    input.onpointerdown = () => {
      undo = { ...master };
      $("undoMaster").disabled = false;
    };
  input.oninput = () => {
    invalidate();
    t[key] = +input.value;
    v.textContent = input.value;
    update();
  };
  if (key === "start" || key === "echo")
    input.onchange = () => {
      seek(position());
      draw();
    };
  el.append(input, v);
  parent.append(el);
}
function controls(id, t) {
  const el = $(id);
  el.replaceChildren();
  if (!t) return;
  const control = (...args) => slider(el, t, ...args);
  control("volume", "Gain dB", -60, 12);
  if (t !== master) {
    control("pan", "Pan", -1, 1, 0.01);
    control("start", "Start sec", 0, Math.max(30, length() + 5), 0.01);
  }
  control("low", "Low dB", -12, 12);
  control("mid", "Mid dB", -12, 12);
  control("high", "High dB", -12, 12);
  control("threshold", "Comp dB", -60, 0);
  control("ratio", "Ratio : 1", 1, 20);
  if (t === master) {
    control("width", "Width %", 0, 200, 1);
    control("ceiling", "Ceiling dB", -6, 0, 0.1);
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
function draw() {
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
    cv.image = image;
    $("lanes").append(row);
  });
  $("selected").textContent = selected?.name || "Select a track";
  for (const id of ["tuneBtn", "remove"]) $(id).disabled = !selected;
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
const decode = async (f) => c.decodeAudioData(await f.arrayBuffer());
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
function refreshMaster() {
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
  revision++;
  for (const id of ["lufs", "maxPeak", "rms", "correlation"])
    $(id).textContent = "—";
  $("report").textContent = "Analyze the full mix to refresh measurements.";
}
function applyMaster(params, description) {
  undo = { ...master };
  bypass = false;
  Object.assign(master, params);
  invalidate();
  refreshMaster();
  msg(description);
}
function displayStats(stats, description) {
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
$("jump").onclick = () => $("lab").scrollIntoView({ behavior: "smooth" });
$("finishMaster").onclick = () => $("exportBtn").click();
$("target").onchange = () => {
  master.target = +$("target").value;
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
      { ...masterDefaults(), target: master.target, ...params, protect: true },
      style + " applied",
    );
  $("styles").append(button);
}
document.querySelector("form").onsubmit = (e) => {
  e.preventDefault();
  applyMaster(promptSettings($("prompt").value), "Master settings applied");
};
async function analyze(normalize) {
  const version = revision,
    settings = { ...master };
  $("normalize").disabled = $("analyze").disabled = true;
  try {
    if (!tracks.length) throw Error("Add audio before analyzing");
    $("report").textContent = "Measuring full mix…";
    if (normalize) settings.protect = true;
    let stats;
    for (let pass = 0; pass < 4; pass++) {
      const mix = await render(tracks, settings, length());
      if (version !== revision) return;
      stats = measure(mix);
      if (!Number.isFinite(stats.lufs))
        throw Error("No measurable signal · check mute and solo");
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
let reference;
$("blend").oninput = () => {
  $("strength").textContent = $("blend").value + "%";
};
$("rematch").onclick = async () => matchReference(reference);
files("ref", async (f) => {
  const buffer = await decode(f);
  const candidate = {
    name: f.name,
    bands: profile(buffer),
    info: measure(buffer),
  };
  await matchReference(candidate);
});
async function matchReference(candidate) {
  const version = revision;
  const mix = await render(tracks, defaults(), length());
  if (version !== revision) return;
  const settings = match(profile(mix), candidate.bands);
  reference = candidate;
  $("referenceTools").hidden = false;
  const info = candidate.info;
  const amount = +$("blend").value / 100;
  for (const key in settings) settings[key] *= amount;
  applyMaster(
    {
      ...masterDefaults(),
      target: master.target,
      ...settings,
      protect: amount > 0,
    },
    "Matched average level and three frequency bands to " + candidate.name,
  );
  $("referenceInfo").textContent =
    "Last match · " +
    $("blend").value +
    "% · " +
    candidate.name +
    " · " +
    info.lufs.toFixed(1) +
    " LUFS · " +
    info.peak.toFixed(1) +
    " dBFS · EQ changes " +
    [settings.low, settings.mid, settings.high]
      .map((v) => v.toFixed(1))
      .join(" / ") +
    " dB";
}
function resetSessionMaster(settings = {}) {
  undo = null;
  bypass = false;
  Object.assign(master, masterDefaults(), settings);
  reference = null;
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
  tracks = [];
  selected = null;
  resetSessionMaster();
  update();
  $("project").textContent = "Untitled";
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
    JSON.stringify({ items, master, rows, bpm: bpm() }),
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
  tracks = loaded;
  selected = tracks[0];
  rows = session.rows;
  $("tempo").value = session.bpm;
  resetSessionMaster(session.master);
  update();
  $("project").textContent = f.name;
  grid();
  draw();
});
const modal = document.querySelector("dialog");
$("exportBtn").onclick = () => modal.showModal();
$("cancel").onclick = () => modal.close();
for (const format of ["wav", "mp3"])
  $(format).onclick = async () => {
    modal.close();
    if (!tracks.length) return msg("Add audio first");
    msg("Rendering " + format + "…");
    const mix = await render(tracks, master, length());
    const clipped = [0, 1].some((i) =>
      mix.getChannelData(i).some((v) => Math.abs(v) > 1),
    );
    if (clipped && !confirm("Mix exceeds 0 dBFS. Export with clipping?"))
      return msg("Lower master gain and export again");
    msg("Rendered " + format);
    await download(encode(mix, format), "studio-mix." + format);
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
