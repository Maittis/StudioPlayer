export const presets = {
  "Clean low end + vocal":
    "Cut rumble 35 Hz, center bass 85%, vocal focus +3 dB, cut 270 Hz by 3 dB, target -14 LUFS",
  "Rich Bass":
    "Boost bass 4 dB, cut 440 Hz by 2 dB, center bass 70%, saturation 12%, target -12 LUFS",
  Clean: "Natural, low cut 25 Hz, boost air 1 dB, target -14 LUFS",
  "Loud & punchy":
    "Punchy, boost bass 2 dB, presence +2 dB, widen stereo, saturation 15%, target -10 LUFS",
};
const limit = (n, min, max) => Math.min(max, Math.max(min, n));
export function parsePrompt(text) {
  const s = text.toLowerCase().replaceAll("−", "-");
  const updates = {};
  const set = (key, value) => (updates[key] = value);
  if (/warm/.test(s)) updates.low = 3;
  if (/clear/.test(s)) updates.mid = 3;
  if (/bright/.test(s)) updates.high = 3;
  if (/natural|smooth|clean/.test(s))
    Object.assign(updates, {
      ratio: 1.4,
      threshold: -14,
      rumble: 25,
      ceiling: -1.2,
    });
  if (/wide/.test(s)) updates.width = 130;
  if (/mono/.test(s)) updates.width = 0;
  if (/punch|loud/.test(s))
    Object.assign(updates, { threshold: -18, ratio: 3 });
  if (/soft/.test(s)) updates.high = -3;
  if (/vocal/.test(s)) updates.focus = 2;
  if (/rich bass|^bass$/.test(s)) updates.low = 4;
  const names = {
    bass: "low",
    body: "body",
    presence: "mid",
    air: "high",
    "vocal focus": "focus",
    mud: "mudCut",
    "100 hz": "low",
    "440 hz": "body",
    "2.5 khz": "mid",
    "2500 hz": "mid",
    "8.5 khz": "high",
    "8500 hz": "high",
    "270 hz": "mudCut",
  };
  for (const m of s.matchAll(
    /(boost |cut |reduce )?(vocal focus|bass|body|presence|air|mud|[0-9.]+\s*k?hz)\s*(?:by\s*)?([+-]?\d+(?:\.\d+)?)\s*db/g,
  )) {
    if (m.index >= 7 && s.slice(m.index - 7, m.index) === "center ") continue;
    const label = m[2].replace(/\s*(k?hz)$/, " $1");
    const value = limit(
      (/cut|reduce/.test(m[1]) ? -1 : 1) * Number(m[3]),
      -12,
      12,
    );
    if (label === "270 hz") updates.mudHz = 270;
    if (names[label])
      set(names[label], names[label] === "mudCut" ? Math.abs(value) : value);
    else if (label.endsWith("hz")) {
      const freq = parseFloat(label) * (label.includes("khz") ? 1000 : 1);
      if (freq >= 20 && freq <= 20000)
        Object.assign(updates, { customHz: freq, customGain: value });
    }
  }
  for (const [key, re, min, max] of [
    ["target", /(-\d+(?:\.\d+)?)\s*lufs/, -36, -5],
    [
      "rumble",
      /(?:rumble(?: cut)?|low cut|high.pass)\s*(?:at )?(\d+)\s*hz/,
      0,
      150,
    ],
    ["width", /(?:width|stereo)\s*(\d+)\s*%/, 0, 200],
    ["centerBass", /center bass\s*(\d+)\s*%/, 0, 100],
    ["saturation", /saturation\s*(\d+)\s*%/, 0, 100],
    ["ceiling", /(?:ceiling\s*)?(-\d+(?:\.\d+)?)\s*dbfs/, -60, 0],
    ["ratio", /(\d+(?:\.\d+)?)\s*:\s*1/, 1, 20],
  ]) {
    const match = s.match(re);
    if (match) set(key, limit(+match[1], min, max));
  }
  if (updates.ratio) updates.threshold ??= -16;
  return updates;
}
