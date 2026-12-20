// These are listening suggestions, not a score for artistic choices.
export function mixCheck(stats, quality, analysis, duration) {
  const findings = [];
  let revisit = false;
  function add(
    text,
    time,
    severe = false,
    heading = "Loud peaks",
    action = "",
    preview = null,
  ) {
    findings.push({ text, time, heading, action, preview, severe });
    if (severe) revisit = true;
  }
  if (quality.flat >= 4 || quality.over > Math.max(100, duration * 20)) {
    add(
      "Loud parts may already sound rough or crackly. Check the loudest tracks and export a cleaner mix. Turning this file down cannot repair damage already recorded.",
      quality.first,
      true,
    );
  } else if (quality.over || quality.flat || stats.peak >= -0.1) {
    add(
      "There’s very little room to turn this up. Listen for crackling and lower the mix level if needed.",
      quality.first,
    );
  }
  const severe =
    quality.lossSeconds >= 0.8 ||
    (stats.correlation < -0.45 && quality.monoDrop >= 5);
  if (severe || quality.monoDrop >= 5) {
    const drop = quality.monoDrop;
    const detail =
      drop >= 60
        ? "The sound almost vanished"
        : drop >= 5
          ? `The level fell by ${drop.toFixed(1)} dB at its worst`
          : "The left and right sides partially cancelled";
    const seconds = quality.monoSeconds;
    add(
      detail +
        " when both sides were combined for a single speaker." +
        (seconds > 0
          ? ` This drop reached 5 dB or more for ${seconds < 0.1 ? "less than 0.1" : seconds.toFixed(1)} seconds in total.`
          : ""),
      quality.monoTime >= 0 ? quality.monoTime : quality.phase,
      severe,
      "Will the song hold up on a phone?",
      "Compare Original and Mono. If the lead or kick fades away, turn off stereo widening on that track and compare again. If only the room sound gets softer and the main parts stay clear, leave it alone.",
      "mono",
    );
  }
  const advice = {
    Rumble: [
      "Deep bass or rumble?",
      "If you hear a low vibration between kick hits, try a low cut at 25 Hz on the noisy track. Back off if the bass loses weight.",
    ],
    "Low-mid buildup": [
      "Warm or muddy?",
      "Compare the two clips. If the words or melody become clearer without thinning the bass, try the same 1.5 dB cut on the backing part that gets in the way. If the original sounds fuller and just as clear, keep it.",
    ],
    Harshness: [
      "Do loud notes hurt?",
      "If the softer version takes the sting out, reduce this frequency on the part that sounds sharp. Keep the original if the lead loses its bite.",
    ],
    Sibilance: [
      "Do S sounds jump out?",
      "If the softer version helps only on S sounds, use a de-esser on the vocal. If cymbals are the problem, adjust the drum track instead.",
    ],
  };
  for (const hit of analysis.hits) {
    if (hit.count < Math.max(3, analysis.frames * 0.12)) continue;
    const [heading, action] = advice[hit.label];
    const percent = Math.round((100 * hit.count) / analysis.frames);
    const hz = hit.hz;
    const area = {
      Rumble: "Very deep bass",
      "Low-mid buildup": "The lower middle notes",
      Harshness: "Bright upper notes",
      Sibilance: "High, hissing sounds",
    }[hit.label];
    add(
      `${area} stood out in about ${percent}% of the music I checked. The strongest example was around ${hz} Hz.`,
      hit.time,
      false,
      heading,
      action,
      hit.label === "Rumble" ? "rumble" : hz,
    );
  }
  findings.sort((a, b) => Number(b.severe) - Number(a.severe));
  if (duration < 3)
    add(
      "This clip is very short. Check the full song before deciding.",
      null,
      false,
      "Short clip",
    );
  return {
    title: revisit
      ? "Revisit the mix first"
      : findings.length
        ? "Listen to a few things first"
        : "Ready to try mastering",
    summary: revisit
      ? "Start with the first warning. Check it in the original tracks before making the whole song louder."
      : findings.length
        ? "You can try mastering. Listen to the flagged parts first and only change what sounds worse."
        : "No major warning signs found. Listen once more for clear words, steady bass and a kick you can hear.",
    findings,
  };
}
