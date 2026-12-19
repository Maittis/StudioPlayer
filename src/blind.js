import { measure } from "./mastering.js";
import { truePeak } from "./delivery.js";
import { monitoringGains } from "./audition.js";

export function blindTest(c, decode, quiet) {
  const $ = (id) => document.getElementById(id),
    input = $("challenger"),
    range = $("blindSeek"),
    report = $("blindReport");
  let master,
    other,
    filename,
    version = 0,
    clips = [],
    nodes = [],
    offset = 0,
    start = 0,
    active = 0,
    timer;
  const buttons = [$("hearA"), $("hearB")];
  const clock = () =>
    nodes.length ? Math.max(0, c.currentTime - start) : offset;
  function display() {
    range.value = clock();
    $("blindTime").textContent = Number(range.value).toFixed(1) + " s";
  }
  function pause() {
    offset = clock();
    clearInterval(timer);
    for (const node of nodes) {
      node.source.onended = null;
      node.source.stop();
      node.gain.disconnect();
    }
    nodes = [];
    $("stopBlind").disabled = true;
    display();
  }
  function reset() {
    pause();
    offset = 0;
    clips = [];
    display();
    $("blindControls").hidden = true;
    report.textContent = master
      ? "Choose a time-aligned master of this same mix."
      : "Render your Studio Player master first.";
  }
  function trial() {
    reset();
    if (!other || !master) return;
    if (Math.abs(master.duration - other.duration) > 0.1) {
      report.textContent =
        "Durations differ by more than 100 ms. Trim both files to the same start and end.";
      return;
    }
    clips = [master, other].map((buffer, i) => ({
      buffer,
      name: i ? filename : "Studio Player",
      lufs: measure(buffer).lufs,
      tp: 20 * Math.log10(truePeak(buffer)),
    }));
    if (clips.some((x) => !Number.isFinite(x.lufs))) {
      report.textContent = "Both files need measurable audio.";
      clips = [];
      return;
    }
    const gains = monitoringGains(clips);
    clips.forEach((x, i) => (x.level = gains[i]));
    if (crypto.getRandomValues(new Uint8Array(1))[0] & 1) clips.reverse();
    range.max = Math.min(master.duration, other.duration);
    $("blindControls").hidden = false;
    $("revealBlind").disabled = true;
    buttons.forEach((b) => b.setAttribute("aria-pressed", "false"));
    report.textContent =
      "Randomized · equal playback loudness · listen to both before revealing.";
  }
  function choose(i) {
    quiet();
    c.resume();
    active = i;
    clips[i].heard = true;
    if (!nodes.length) {
      if (offset >= +range.max - 0.01) offset = 0;
      const when = c.currentTime + 0.025;
      start = when - offset;
      nodes = clips.map((clip, j) => {
        const source = c.createBufferSource(),
          gain = c.createGain();
        source.buffer = clip.buffer;
        gain.gain.value = i === j ? clip.level : 0;
        source.connect(gain).connect(c.destination);
        source.start(when, offset, +range.max - offset);
        return { source, gain };
      });
      nodes[0].source.onended = () => {
        pause();
        offset = 0;
        display();
      };
      timer = setInterval(display, 100);
    } else
      nodes.forEach(({ gain }, j) =>
        gain.gain.setTargetAtTime(
          j === i ? clips[j].level : 0,
          c.currentTime,
          0.004,
        ),
      );
    buttons.forEach((b, j) => b.setAttribute("aria-pressed", i === j));
    $("stopBlind").disabled = false;
    $("revealBlind").disabled = !clips.every((x) => x.heard);
  }
  buttons.forEach((b, i) => (b.onclick = () => choose(i)));
  $("stopBlind").onclick = pause;
  range.oninput = () => {
    const point = +range.value,
      playing = nodes.length;
    pause();
    offset = point;
    display();
    if (playing) choose(active);
  };
  $("revealBlind").onclick = () => {
    report.textContent = clips
      .map(
        (x, i) =>
          (i ? "B" : "A") +
          " — " +
          x.name +
          " · " +
          x.lufs.toFixed(1) +
          " LUFS · " +
          x.tp.toFixed(1) +
          " dBTP",
      )
      .join("  /  ");
  };
  $("shuffleBlind").onclick = trial;
  input.onchange = async () => {
    const id = ++version,
      file = input.files[0];
    other = null;
    reset();
    if (!file) return;
    report.textContent = "Measuring audio…";
    try {
      const buffer = await decode(file);
      if (id !== version) return;
      other = buffer;
      filename = file.name;
      trial();
    } catch (e) {
      if (id === version) report.textContent = e.message;
    }
  };
  return {
    pause,
    set(buffer) {
      if (!master && !buffer) return;
      master = buffer;
      input.disabled = !buffer;
      version++;
      other = null;
      input.value = "";
      reset();
    },
  };
}
