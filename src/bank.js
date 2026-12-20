import { names, edges, paint } from "./six.js";
import { bandPanel, showReduction } from "./hardware.js";
import { transform } from "./reference.js";
export const monitor = {};
let last = 0,
  render,
  wasPlaying = false;
export function setBankRender(b) {
  render = b;
  showReduction(b?.bandReduction);
}
export function bankUI(bank, s, apply, sync, play) {
  const header = document.createElement("div");
  header.className = "sixHead";
  header.innerHTML =
    '<canvas aria-label="Six-band output spectrum"></canvas><div class="cuts"><button id="listenBank">Live playback</button><button id="clearBand">Clear solo / mute</button></div>';
  bank.before(header);
  const cuts = header.lastChild;
  cuts.firstChild.onclick = play;
  const f = edges(s);
  f.forEach((v, i) => {
    const label = document.createElement("label");
    label.textContent = "X" + (i + 1) + " · Hz ";
    const input = document.createElement("input");
    Object.assign(input, {
      type: "number",
      min: i ? f[i - 1] + 1 : 30,
      max: i === 4 ? 16000 : f[i + 1] - 1,
      value: v,
    });
    input.onchange = () => {
      if (!input.value || !input.reportValidity()) {
        input.value = v;
        return;
      }
      apply({ ["split" + i]: +input.value, multi: true }, "Crossover updated");
    };
    label.append(input);
    cuts.append(label);
  });
  const flags = [];
  function update() {
    for (const [key, b] of flags)
      b.setAttribute("aria-pressed", !!monitor[key]);
    sync();
  }
  cuts.children[1].onclick = () => {
    for (const [key] of flags) monitor[key] = false;
    update();
  };
  names.forEach((name, i) => {
    const panel = bandPanel(i);
    panel.style.setProperty("--ink", paint[i]);
    panel.firstChild.textContent = name;
    const sub = document.createElement("small");
    sub.textContent = (f[i - 1] ?? 0) + " – " + (f[i] ?? "∞") + " Hz";
    panel.firstChild.append(sub);
    const row = document.createElement("div");
    row.className = "switches";
    for (const action of ["Solo", "Mute", "Bypass"]) {
      const key = action.toLowerCase() + "Band" + i,
        b = document.createElement("button");
      b.textContent = action;
      b.setAttribute("aria-label", name + " " + action);
      if (action === "Bypass") {
        b.setAttribute("aria-pressed", !!s[key]);
        b.onclick = () =>
          apply({ [key]: !s[key], multi: true }, name + " bypass updated");
      } else {
        flags.push([key, b]);
        b.setAttribute("aria-pressed", !!monitor[key]);
        b.onclick = () => {
          monitor[key] = !monitor[key];
          if (!s.multi) apply({ multi: true }, "Multiband enabled");
          else update();
        };
      }
      row.append(b);
    }
    panel.lastChild.before(row);
    bandCleanup(panel, i, f, s, apply);
    bank.append(panel);
  });
}
// The editor lives beside each band's controls. Settings are replaced as a
// unit so undo and saved projects never share mutable filter parameters.
function bandCleanup(panel, i, f, s, apply) {
  const key = "cleanBand" + i,
    name = names[i],
    bypass = "bypassBand" + i;
  const defaults = {
    enabled: false,
    mode: i ? "lowCut" : "highCut",
    hz: f[i - 1] ?? f[0],
    width: 60,
    depth: 12,
    keyed: false,
    threshold: -24,
  };
  const cfg = s[key] ?? defaults;
  const box = document.createElement("div");
  box.className = "bandClean";
  box.id = key;
  box.innerHTML = `<button class="openClean"></button>
    <div hidden>
      <div class="switches"><button class="enableCut"></button><button class="resetCut">Reset</button></div>
      <label>Filter<select data-param="mode"><option value="lowCut">Cut below</option><option value="highCut">Cut above</option><option value="notch">Notch</option></select></label>
      <label>Frequency Hz<input data-param="hz" type="number" min="20" max="20000" required></label>
      <label>Width Hz<input data-param="width" type="number" min="1" max="10000" required></label>
      <label>Depth dB<input data-param="depth" type="number" min="0" max="60" step=".5" required></label>
      <label>Bass trigger<input data-param="keyed" type="checkbox"></label>
      <label>Trigger dBFS<input data-param="threshold" type="number" min="-60" max="0" required></label>
      <small></small>
    </div>`;
  const open = box.firstChild,
    controls = box.lastElementChild;
  const enabled = cfg.enabled && !s[bypass] && s.multi;
  open.textContent = enabled
    ? "Clean · " + cfg.hz + " Hz"
    : cfg.enabled
      ? "Clean · Bypassed"
      : "Clean";
  open.setAttribute("aria-label", name + " Clean");
  function expand(value) {
    open.setAttribute("aria-expanded", value);
    controls.hidden = !value;
  }
  expand(
    document.getElementById(key)?.firstChild.getAttribute("aria-expanded") ===
      "true",
  );
  open.onclick = () => expand(controls.hidden);
  const toggle = box.querySelector(".enableCut");
  toggle.textContent = enabled ? "On" : "Enable";
  toggle.setAttribute("aria-pressed", enabled);
  function commit(next) {
    const patch = { [key]: next };
    if (next?.enabled) Object.assign(patch, { multi: true, [bypass]: false });
    apply(patch, name + " cleanup updated");
  }
  toggle.onclick = () => commit({ ...cfg, enabled: !enabled });
  box.querySelector(".resetCut").onclick = () => commit(null);
  for (const input of box.querySelectorAll("[data-param]")) {
    const id = input.dataset.param;
    const check = input.type === "checkbox";
    input.setAttribute(
      "aria-label",
      name + " " + input.parentNode.firstChild.textContent,
    );
    if (check) input.checked = cfg[id];
    else input.value = cfg[id];
    input.parentNode.hidden =
      (id === "width" && cfg.mode !== "notch") ||
      (id === "threshold" && !cfg.keyed);
    input.onchange = () => {
      if (!input.reportValidity()) {
        input.value = cfg[id];
        return;
      }
      const value = check
        ? input.checked
        : id === "mode"
          ? input.value
          : +input.value;
      commit({ ...cfg, [id]: value, enabled: true });
    };
  }
  box.querySelector("small").textContent = cfg.keyed
    ? "Follows bass below " + f[1] + " Hz. Full cut 6 dB above trigger."
    : "Edits enable cleanup. Bass trigger limits the cut to strong low end.";
  panel.append(box);
}

const n = 4096,
  fft = transform(n),
  re = new Float64Array(n),
  im = new Float64Array(n),
  levels = new Float32Array(n / 2);
const win = re.map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
function renderedBins(t) {
  const start = Math.floor(t * render.sampleRate) - n / 2;
  levels.fill(0);
  for (let ch = 0; ch < render.numberOfChannels; ch++) {
    const data = render.getChannelData(ch);
    im.fill(0);
    for (let i = 0; i < n; i++) re[i] = (data[start + i] || 0) * win[i];
    fft(re, im);
    for (let i = 0; i < levels.length; i++)
      levels[i] = Math.max(levels[i], re[i] ** 2 + im[i] ** 2);
  }
  for (let i = 0; i < levels.length; i++)
    levels[i] = Math.max(
      0,
      (255 * (90 + 10 * Math.log10(levels[i] / (n / 4) ** 2))) / 90,
    );
  return levels;
}
export function drawBank(s, playing, player, bins, rate) {
  const canvas = document.querySelector(".sixHead canvas");
  if (!canvas?.clientWidth || performance.now() - last < 40) return;
  last = performance.now();
  const result = render && !player.paused;
  if (result) {
    showReduction(
      render.bandHistory?.[Math.floor(player.currentTime * render.bandRate)],
      true,
    );
    rate = render.sampleRate;
    bins = renderedBins(player.currentTime);
  } else if (!playing && wasPlaying) showReduction(render?.bandReduction);
  wasPlaying = playing || result;
  document.getElementById("listenBank").textContent = playing
    ? "Pause live"
    : "Play live";
  const w = canvas.clientWidth,
    h = canvas.clientHeight,
    d = devicePixelRatio;
  if (
    canvas.width !== Math.round(w * d) ||
    canvas.height !== Math.round(h * d)
  ) {
    canvas.width = w * d;
    canvas.height = h * d;
  }
  const g = canvas.getContext("2d");
  g.setTransform(d, 0, 0, d, 0, 0);
  g.clearRect(0, 0, w, h);
  const f = edges(s),
    x = (v) => (Math.log(v / 20) / Math.log(1000)) * w;
  g.font = "11px monospace";
  f.concat(20000).forEach((hz, i) => {
    const a = x(f[i - 1] ?? 20),
      b = x(hz);
    g.fillStyle = paint[i] + "16";
    g.fillRect(a, 0, b - a, h);
    g.fillStyle = paint[i];
    g.fillRect(a, 0, 1, h);
    if (b - a > 32)
      g.fillText(b - a > 72 ? names[i] : "B" + (i + 1), a + 5, 16);
    if (i < 5 && b - a > 38)
      g.fillText(hz < 1000 ? hz : hz / 1000 + "k", b - 31, h - 5);
  });
  for (let j = 1; j < 4; j++) {
    g.fillStyle = "#ffffff18";
    g.fillRect(0, (j * h) / 4, w, 1);
  }
  if (!result && !playing) return;
  for (let i = 0; i < w; i += 3) {
    const hz = 20 * 1000 ** (i / w),
      k = Math.round((hz * 2 * bins.length) / rate);
    let amp = bins[k] || 0;
    for (let j = k + 1; j < k * 1000 ** (3 / w); j++)
      amp = Math.max(amp, bins[j] || 0);
    g.fillStyle = paint[f.filter((v) => v < hz).length];
    g.fillRect(i, h - 20, 2, -Math.min(1, amp / 255) * (h - 44));
  }
}
