import { profiles } from "./profiles.js";
const clamp = (x, limit) => Math.max(0, Math.min(limit, x));
// Match broad tendencies, leaving cleanup, bus EQ and user dynamics intact.
export function fullnessPlan(source, roots) {
  const ref = profiles.find(
    (p) => p.name === (roots ? "Roots Bass" : "Afro Presence"),
  );
  const lift = (i, base) =>
    Math.round(
      10 *
        Math.max(0.8, clamp(base + 0.35 * (ref.bands[i] - source.bands[i]), 5)),
    ) / 10;
  const spread = source.sideRatio;
  return {
    fullness: true,
    fullBass: lift(1, roots ? 3.8 : 1.9),
    fullBody: lift(2, roots ? 2.1 : 4),
    fullRound: roots ? 58 : 78,
    fullSpace:
      spread > 0.001 && source.correlation >= 0.25
        ? Math.round(clamp(12 + 60 * (ref.sideRatio - spread), 25))
        : 0,
  };
}
// Cap both the expected peak reduction and the loudness increase.
export function pushPlan(lufs, peak, ceiling, firm) {
  if (!Number.isFinite(lufs) || !Number.isFinite(peak))
    throw Error("No music detected. Check mute and solo.");
  const tpCeiling = Math.min(-1.2, ceiling);
  const room = tpCeiling - peak + (firm ? 3 : 1.5);
  const finalGain =
    Math.floor(2 * clamp(Math.min((firm ? -10 : -12) - lufs, room), 12)) / 2;
  return { finalGain, tpCeiling, tpEnabled: true };
}
