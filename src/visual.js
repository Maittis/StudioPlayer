import {
  spectrum,
  points,
  filterNames,
  eqBand,
  bandType,
  isCut,
  usesGain,
  usesQ,
} from "./reference.js";
const $ = (id) => document.getElementById(id);
const fraction = (f) => Math.log(f / 20) / Math.log(1000);
function plot(canvas) {
  const w = canvas.clientWidth,
    h = canvas.clientHeight,
    d = devicePixelRatio;
  if (
    canvas.width !== Math.round(w * d) ||
    canvas.height !== Math.round(h * d)
  ) {
    canvas.width = Math.round(w * d);
    canvas.height = Math.round(h * d);
  }
  const g = canvas.getContext("2d");
  g.setTransform(d, 0, 0, d, 0, 0);
  g.clearRect(0, 0, w, h);
  return { w, h, g };
}
export function studioView(c, bus, s, edit, save) {
  const split = c.createChannelSplitter(2);
  bus.connect(split);
  const channels = [0, 1].map((i) => {
    const a = c.createAnalyser();
    a.fftSize = 1024;
    split.connect(a, i);
    return a;
  });
  const data = channels.map(() => new Float32Array(1024));
  const eq = $("curve"),
    scope = $("phasePlot"),
    chooser = $("bandChoice");
  const filters = points.map((hz, i) => {
    chooser.add(new Option("Band " + (i + 1), i));
    return eqBand(c);
  });
  for (const [id, title] of Object.entries(filterNames))
    $("shape").add(new Option(title, id));
  const keys = ["freq", "gain", "quality", "shape", "slope"];
  const handleGain = (i) => (usesGain(bandType(s, i)) ? s["gain" + i] : 0);
  const hints = {
    highpass:
      "Low cut removes lows below the cutoff. A steeper slope reduces more bass.",
    lowpass: "High cut rolls off highs above the cutoff.",
    lowshelf:
      "Low shelf boosts or reduces frequencies below the selected point.",
    highshelf:
      "High shelf boosts or reduces frequencies above the selected point.",
    peaking:
      "Bell boosts or reduces a frequency range. Higher Q narrows the range.",
    notch: "Notch rejects the center frequency. Higher Q narrows the cut.",
    bandpass:
      "Band pass keeps a range around the selected frequency. Higher Q narrows it.",
    off: "This point is bypassed. Choose a filter to use it again.",
  };
  let active = 0,
    drag,
    dirty = true,
    last = 0,
    streams = {},
    curves = {};
  function sync() {
    chooser.value = active;
    filters.forEach((band, i) => {
      band.update(s, i);
      chooser.options[i].textContent =
        "Band " + (i + 1) + " · " + filterNames[bandType(s, i)];
    });
    const type = bandType(s, active);
    $("filterHelp").textContent = hints[type];
    $("gain").parentElement.hidden = !usesGain(type);
    $("quality").parentElement.hidden = !usesQ(type);
    $("slope").parentElement.hidden = !isCut(type);
    for (const key of keys) $(key).value = s[key + active];
    dirty = true;
  }
  chooser.onchange = () => {
    active = +chooser.value;
    sync();
  };
  for (const key of keys)
    $(key).onchange = () => {
      const field = $(key);
      if (field.value && field.checkValidity()) {
        save();
        s[key + active] = key === "shape" ? field.value : +field.value;
        edit();
      }
      sync();
    };
  function set(id, b) {
    streams[id] = b;
    if (!b) delete curves[id];
    else {
      const bins = new Float64Array(2048);
      spectrum(b, [], bins);
      const values = Array.from({ length: 120 }, (_, i) => {
        const lo = (20 * 1000 ** (i / 120) * 4096) / b.sampleRate,
          hi = lo * 1000 ** (1 / 120);
        let energy = 0;
        for (let j = Math.round(lo); j <= Math.round(hi); j++)
          energy = Math.max(energy, bins[j] || 0);
        return 10 * Math.log10(energy + 1e-15);
      });
      const peak = Math.max(...values);
      curves[id] = values.map((x) => x - peak);
    }
    dirty = true;
  }
  const x = (hz, w) => 24 + fraction(hz) * (w - 48),
    y = (db, h) => h / 2 - (db * (h - 48)) / 24;
  function move(e) {
    if (drag !== e.pointerId) return;
    const r = eq.getBoundingClientRect();
    const unit = Math.max(
      0,
      Math.min(1, (e.clientX - r.left - 24) / (r.width - 48)),
    );
    s["freq" + active] = Math.round(20 * 1000 ** unit);
    if (usesGain(bandType(s, active)))
      s["gain" + active] = Math.max(
        -12,
        Math.min(
          12,
          Math.round(
            ((r.height / 2 - e.clientY + r.top) * 240) / (r.height - 48),
          ) / 10,
        ),
      );
    sync();
    edit();
  }
  eq.onpointerdown = (e) => {
    const distances = points.map((_, i) =>
      Math.hypot(
        e.offsetX - x(s["freq" + i], eq.clientWidth),
        e.offsetY - y(handleGain(i), eq.clientHeight),
      ),
    );
    const d = Math.min(...distances);
    if (d > 24) return;
    active = distances.indexOf(d);
    save();
    drag = e.pointerId;
    eq.setPointerCapture(drag);
    sync();
  };
  eq.onpointermove = move;
  eq.onlostpointercapture = () => (drag = null);
  new ResizeObserver(() => (dirty = true)).observe(eq);
  function chart(live, rate) {
    const { w, h, g } = plot(eq);
    g.lineWidth = 1;
    g.font = "11px monospace";
    g.textAlign = "center";
    function line(x1, y1, x2, y2, color) {
      g.strokeStyle = color;
      g.beginPath();
      g.moveTo(x1, y1);
      g.lineTo(x2, y2);
      g.stroke();
    }
    for (const hz of [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000]) {
      const px = x(hz, w);
      line(px, 15, px, h - 20, "#24313d");
      g.fillStyle = "#a6b5c9";
      if (w > 510 || [20, 100, 500, 2000, 10000].includes(hz))
        g.fillText(hz >= 1000 ? hz / 1000 + "k" : hz, px, h - 5);
    }
    for (let v = -12; v <= 12; v += 6) {
      line(24, y(v, h), w - 24, y(v, h), v ? "#26323e" : "#536170");
      g.fillText(v, 12, y(v, h) + 4);
    }
    function trace(values, color, map) {
      g.strokeStyle = color;
      g.beginPath();
      values.forEach((v, i) =>
        g.lineTo(24 + ((w - 48) * i) / (values.length - 1), map(v)),
      );
      g.stroke();
    }
    for (const [id, color] of [
      ["original", "#91acdb"],
      ["result", "#ffb86c"],
    ])
      if (curves[id])
        trace(curves[id], color, (v) => 24 + (h - 48) * Math.min(1, -v / 60));
    if (live) {
      g.fillStyle = "#64dcba42";
      for (let i = 0; i < w - 48; i += 3) {
        const bin = Math.round(
          (20 * 1000 ** (i / (w - 48)) * live.length * 2) / rate,
        );
        g.fillRect(24 + i, h - 24, 2, (-(live[bin] || 0) * (h - 48)) / 255);
      }
    }
    const hz = Float32Array.from(
        { length: 256 },
        (_, i) => 20 * 1000 ** (i / 255),
      ),
      mag = new Float32Array(256),
      phase = mag.slice(),
      sum = mag.slice();
    for (const band of filters)
      for (const node of band.nodes) {
        node.getFrequencyResponse(hz, mag, phase);
        mag.forEach((m, k) => (sum[k] += 20 * Math.log10(Math.max(1e-9, m))));
      }
    g.lineWidth = 2;
    trace(sum, "#75e9c6", (v) => y(Math.min(12, Math.max(-12, v)), h));
    filters.forEach((f, i) => {
      const px = x(f.nodes[0].frequency.value, w),
        py = y(handleGain(i), h);
      g.fillStyle =
        i === active
          ? "#fff"
          : bandType(s, i) === "off"
            ? "#858896"
            : "#75e9c6";
      g.beginPath();
      g.arc(px, py, 11, 0, 7);
      g.fill();
      g.fillStyle = "#0a1521";
      g.fillText(i + 1, px, py + 4);
    });
  }
  function draw(live, rate) {
    if (!eq.clientWidth || performance.now() - last < 50) return;
    last = performance.now();
    const id = Object.keys(streams).find((k) => streams[k] && !$(k).paused);
    if (dirty || live) chart(live, rate);
    dirty = !!live;
    if (live) channels.forEach((a, i) => a.getFloatTimeDomainData(data[i]));
    else if (id) {
      const b = streams[id],
        pos = Math.floor($(id).currentTime * b.sampleRate);
      data.forEach((a, i) => {
        a.fill(0);
        a.set(
          b
            .getChannelData(Math.min(i, b.numberOfChannels - 1))
            .subarray(pos, pos + a.length),
        );
      });
    } else data.forEach((a) => a.fill(0));
    const { w, h, g } = plot(scope),
      radius = Math.min(w, h) / 2 - 22;
    g.translate(w / 2, h / 2);
    g.strokeStyle = "#3e5166";
    g.beginPath();
    g.arc(0, 0, radius, 0, 7);
    g.stroke();
    for (const angle of [0, Math.PI / 4, Math.PI / 2, (3 * Math.PI) / 4]) {
      g.save();
      g.rotate(angle);
      g.beginPath();
      g.moveTo(-radius, 0);
      g.lineTo(radius, 0);
      g.stroke();
      g.restore();
    }
    g.fillStyle = "#aec0d4";
    g.font = "12px monospace";
    g.textAlign = "center";
    g.fillText("M", 0, -radius - 5);
    g.fillText("S", radius + 10, 4);
    let ll = 0,
      rr = 0,
      lr = 0;
    g.fillStyle = "#7dffcf99";
    for (let i = 0; i < data[0].length; i++) {
      const l = data[0][i],
        r = data[1][i];
      ll += l * l;
      rr += r * r;
      lr += l * r;
      g.fillRect(((l - r) * radius) / 2, (-(l + r) * radius) / 2, 1.7, 1.7);
    }
    $("stereoRead").textContent =
      (live ? "Live" : id === "result" ? "Master" : id ? "Original" : "Idle") +
      " · Correlation " +
      (ll * rr ? (lr / Math.sqrt(ll * rr)).toFixed(2) : "—");
  }
  sync();
  return { sync, set, draw };
}
