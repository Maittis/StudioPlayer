// These are listening suggestions, not a score for artistic choices.
export function mixCheck(stats, quality, analysis, duration) {
  const findings = [];
  let revisit = false;
  function add(text, time, severe = false) {
    findings.push({ text, time });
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
  if (quality.lossSeconds >= 0.8 || stats.correlation < -0.45) {
    add(
      "Some sounds may disappear on a single speaker. Listen in mono and check wide effects or doubled tracks before mastering.",
      quality.lossTime >= 0 ? quality.lossTime : quality.phase,
      true,
    );
  } else if (quality.phase >= 0) {
    add(
      "Check this part on one speaker. If an instrument becomes much quieter, reduce its stereo widening.",
      quality.phase,
    );
  }
  const advice = {
    Rumble:
      "There may be a low rumble under the music. Check the kick and bass for unwanted noise.",
    "Low-mid buildup":
      "The mix may sound muddy. Check whether the bass, keys or guitars cover the words.",
    Harshness:
      "Some notes may sound sharp. Listen for a voice or instrument that hurts your ears.",
    Sibilance:
      "Listen for sharp S sounds or splashy cymbals. Soften them if they stand out.",
  };
  for (const hit of analysis.hits) {
    if (hit.count >= Math.max(3, analysis.frames * 0.12))
      add(advice[hit.label], hit.time);
  }
  if (duration < 3)
    add("This clip is very short. Check the full song before deciding.", null);
  return {
    title: revisit
      ? "Revisit the mix first"
      : findings.length
        ? "Listen to a few things first"
        : "Ready to try mastering",
    summary: revisit
      ? "These problems are usually easier to fix in the original tracks."
      : findings.length
        ? "If these parts sound right to you, go ahead and master."
        : "No major warning signs found. Listen once more for clear words, steady bass and a kick you can hear.",
    findings,
  };
}
