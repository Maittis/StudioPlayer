import { fit } from "./reference.js";
// Rounded octave energies relative to total energy. No recordings are bundled.
export const profiles = [
  {
    name: "Wide Dynamics",
    description: "Wider stereo · gentle control",
    lufs: -13.7,
    peak: 2.09,
    sideRatio: 0.542,
    bands: [
      -28.9, -6.86, -8.93, -8.02, -5.12, -9.25, -14.58, -15.04, -18.84, -27.83,
    ],
  },
  {
    name: "Bass Focus",
    description: "Strong lows · centered image",
    lufs: -11.7,
    peak: -1.43,
    sideRatio: 0.32,
    bands: [
      -10.32, -4.91, -12.21, -9.65, -6.88, -8.81, -13.1, -18.31, -18.59, -27.52,
    ],
  },
  {
    name: "Gospel Power",
    description: "Deep bass · dense dynamics",
    lufs: -9.8,
    peak: 0.44,
    sideRatio: 0.315,
    bands: [
      -12.97, -3.36, -9.61, -10.58, -8.13, -10.37, -16.74, -18.44, -21.46,
      -24.92,
    ],
    target: -10,
  },
  {
    name: "Warm Body",
    description: "Full low mids · softer highs",
    lufs: -24.8,
    peak: -10.83,
    sideRatio: 0.369,
    bands: [
      -9.9, -6.54, -11.23, -5.39, -7.28, -11.81, -15.24, -16.23, -23.89, -30.67,
    ],
    target: -14,
  },
  {
    name: "Afro Presence",
    description: "Forward mids · tight stereo",
    lufs: -4.6,
    peak: 5.41,
    sideRatio: 0.19,
    bands: [
      -15.87, -7.97, -7.0, -8.45, -7.67, -7.51, -11.78, -14.25, -18.06, -24.01,
    ],
    target: -11.2,
    lockLevel: true,
  },
  {
    name: "Roots Bass",
    description: "Deep lows · centered stereo",
    lufs: -10.2,
    peak: 1.21,
    sideRatio: 0.277,
    bands: [
      -11.16, -3.25, -8.49, -11.07, -10.96, -11.2, -14.07, -17.1, -20.87,
      -20.98,
    ],
    target: -12.9,
  },
];
export function adapt(source, profile, originalLevel = false, strength = 1) {
  const target =
    originalLevel && !profile.lockLevel
      ? profile.lufs
      : (profile.target ?? profile.lufs);
  const plan = fit(source, profile, 0.65 * strength);
  const bound = (v, min, max) => Math.max(min, Math.min(max, v));
  const round = (x) => Math.round(10 * x) / 10;
  const eq = plan.eq.map((v, i) =>
    round(bound(v, -4 * strength, (i === 0 ? 1 : 3) * strength)),
  );
  const ratio = round(Math.min(2.5, plan.ratio));
  return {
    eq,
    target,
    volume: round(bound(target - source.lufs, -60, 12)),
    width:
      source.correlation < 0
        ? Math.min(100, Math.round(plan.width))
        : bound(Math.round(plan.width), 70, 135),
    threshold: round(plan.threshold),
    ratio: plan.threshold === 0 ? 1 : ratio,
    tpEnabled: true,
    tpFactor: 8,
    tpCeiling: -1.2,
    protect: true,
    ceiling: -1,
  };
}
