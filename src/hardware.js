// Keep native range semantics and keyboard controls beneath the rotary face.
export function dial(input, caption, unit = "") {
  const shell = document.createElement("div");
  shell.className = "dial";
  shell.innerHTML = '<b></b><div class="bezel"><i></i></div>';
  shell.firstChild.textContent = caption;
  const bezel = shell.lastChild;
  input.before(shell);
  bezel.append(input);
  const paint = () => {
    const fraction = (input.value - input.min) / (input.max - input.min);
    shell.style.setProperty("--angle", 270 * fraction - 135 + "deg");
    input.setAttribute("aria-valuetext", input.value + unit);
  };
  let start;
  input.title =
    "Drag up or right to increase · Shift for fine adjustment · Arrow keys for steps";
  input.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || start) return;
    e.preventDefault();
    input.focus({ preventScroll: true });
    input.setPointerCapture(e.pointerId);
    start = {
      x: e.clientX,
      y: e.clientY,
      value: +input.value,
      id: e.pointerId,
    };
  });
  input.addEventListener("pointermove", (e) => {
    if (start?.id !== e.pointerId) return;
    const delta = e.clientX - start.x + start.y - e.clientY;
    const old = input.value;
    input.value =
      start.value +
      (delta * (input.max - input.min)) / (e.shiftKey ? 1600 : 160);
    if (old !== input.value)
      input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  input.addEventListener("lostpointercapture", () => {
    start = null;
  });
  input.addEventListener("input", paint);
  input.refreshDial = paint;
  paint();
  return shell;
}

export function bandPanel(index) {
  const panel = document.createElement("div");
  panel.className = "bandUnit";
  const labels = [
    "Low • below 140 Hz",
    "Mid • 140 Hz – 3 kHz",
    "High • above 3 kHz",
  ];
  const ticks = Array.from({ length: 41 }, (_, n) => {
    const a = 36 - n * 1.8;
    return `<g transform="rotate(${a} 110 145)" fill="${n > 30 ? "#b3361e" : "#322819"}"><path stroke="currentColor" d="M110 24v${n % 5 ? 4 : 9}"/>${n % 10 ? "" : `<text x="110" y="20">${n / 2}</text>`}</g>`;
  }).join("");
  panel.innerHTML = `<h4>${labels[index]}</h4>
  <svg aria-hidden="true" viewBox="0 0 220 95" text-anchor="middle" font-family="monospace" font-size="10" font-weight="bold">
  ${ticks}<path d="M39 47 Q110 0 181 47" fill="none" stroke="#483522"/>
  <text x="110" y="56" fill="#452d18" font-size="12">GR • dB</text>
  <path class="needle" d="M108 145L110 25L112 145Z" fill="#ad2917"/>
  <circle cx="110" cy="109" r="24" fill="#211e19"/></svg>
  <output></output><div class="dialRow"></div>`;
  return panel;
}
export function showReduction(values) {
  document.querySelectorAll(".bandUnit").forEach((panel, i) => {
    const val = values?.[i];
    panel
      .querySelector(".needle")
      .setAttribute(
        "transform",
        "rotate(" + (36 - 3.6 * Math.min(20, val ?? 0)) + " 110 145)",
      );
    panel.querySelector("output").textContent =
      val == null ? "Peak GR · —" : "Peak GR · " + val.toFixed(2) + " dB";
  });
}
