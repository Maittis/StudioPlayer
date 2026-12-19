import { encode } from "./audio.js";
import { measure } from "./mastering.js";
import { truePeak } from "./delivery.js";
const $ = (id) => document.getElementById(id);
const fmt = (x) => (Number.isFinite(x) ? x.toFixed(1) : "—");
export function monitoringGains(profiles) {
  const audible = profiles.filter((p) => Number.isFinite(p.lufs));
  const floor = Math.min(...audible.map((p) => p.lufs - Math.max(0, p.tp)));
  return profiles.map((p) =>
    Number.isFinite(p.lufs) ? 10 ** ((floor - p.lufs) / 20) : 1,
  );
}
export function createAudition(stopTransport) {
  const ids = ["original", "result", "refAudio", "codec"];
  const labels = ["Original", "Master", "Reference", "MP3"];
  const profiles = new Map();
  let current,
    render,
    serial = 0;
  const tabs = ids.map((id, i) => {
    const button = document.createElement("button");
    button.textContent = labels[i];
    button.disabled = true;
    button.id = "hear-" + id;
    button.onclick = async () => {
      const position = current ? $(current).currentTime : 0;
      const player = $(id);
      if (current !== id) {
        if (current) $(current).pause();
        player.currentTime = position < player.duration ? position : 0;
      }
      await player.play();
    };
    $("auditionTabs").append(button);
    $(id).onplay = () => {
      if ($(id).paused) return;
      stopTransport();
      for (const other of ids) if (other !== id) $(other).pause();
      select(id);
    };
    $(id).ontimeupdate = () => {
      if (id === current) readout();
    };
    return button;
  });
  function select(id) {
    current = id;
    tabs.forEach((tab, i) => tab.classList.toggle("active", ids[i] === id));
    readout();
  }
  function readout() {
    const p = profiles.get(current);
    const frame = p
      ? Math.min(
          p.momentary.length - 1,
          Math.floor($(current).currentTime * 10),
        )
      : 0;
    for (const [id, v] of Object.entries({
      intMeter: p?.lufs,
      momMeter: p?.momentary[frame],
      shortMeter: p?.shortTerm[frame],
      rangeMeter: p?.range,
      tpMeter: p?.tp,
    }))
      $(id).textContent = fmt(v);
    $("meterTitle").textContent = p
      ? labels[ids.indexOf(current)] +
        " · " +
        fmt(20 * Math.log10($(current).volume)) +
        " dB monitor gain"
      : "Play a source to view measurements";
  }
  function level() {
    const available = [...profiles.keys()];
    const gains = monitoringGains([...profiles.values()]);
    available.forEach(
      (id, i) =>
        ($(id).volume = $("matchLevel").checked ? Math.min(1, gains[i]) : 1),
    );
    readout();
  }
  $("matchLevel").onchange = level;
  function set(id, buffer, blob) {
    if (id === "result") {
      serial++;
      render = buffer;
      $("encodePreview").disabled = !render;
      $("codecReport").textContent = "";
      set("codec", null);
    }
    const player = $(id);
    player.pause();
    if (player.src) URL.revokeObjectURL(player.src);
    player.removeAttribute("src");
    profiles.delete(id);
    player.hidden = !buffer;
    tabs[ids.indexOf(id)].disabled = !buffer;
    if (buffer) {
      const history = {};
      const stats = measure(buffer, history);
      profiles.set(id, {
        ...history,
        lufs: stats.lufs,
        tp: 20 * Math.log10(truePeak(buffer)),
      });
      player.src = URL.createObjectURL(blob ?? encode(buffer, "wav", 32));
    }
    if (
      !current ||
      current === id ||
      !profiles.has(current) ||
      (id === "result" && buffer)
    )
      select(buffer ? id : profiles.keys().next().value);
    level();
  }
  $("encodePreview").onclick = async () => {
    if (!render) return;
    const version = serial;
    $("encodePreview").disabled = true;
    $("codecReport").textContent = "Encoding and decoding MP3…";
    try {
      const encoded = encode(render, "mp3");
      const decoded = await new OfflineAudioContext(
        2,
        1,
        44100,
      ).decodeAudioData(await encoded.arrayBuffer());
      if (version !== serial) return;
      set("codec", decoded, encoded);
      const p = profiles.get("codec");
      $("codecReport").textContent =
        "Decoded MP3 · " +
        fmt(p.lufs) +
        " LUFS · " +
        fmt(p.tp) +
        " dBTP" +
        (p.tp > 0 ? " · Overload risk. Lower the ceiling." : "");
    } catch (e) {
      if (version === serial) $("codecReport").textContent = e.message;
    } finally {
      if (version === serial) $("encodePreview").disabled = false;
    }
  };
  return { set, stop: () => ids.forEach((id) => $(id).pause()) };
}
