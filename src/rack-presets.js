import { plugins, rackDefaults } from "./plugins.js";

// Each tuple follows the three labeled controls on that processor's card.
export const banks = {
  bassComp: {
    "Gentle glue": [115, -13, 1.5],
    "Deep sub control": [80, -17, 2.5],
    "Kick & bass": [125, -15, 2],
    "Warm low end": [155, -14, 1.5],
    "Tight club lows": [105, -18, 3],
    "Plosive control": [175, -20, 2],
  },
  deEss: {
    "Soft air": [8200, -24, 1.5],
    "Vocal polish": [6600, -28, 3],
    "Smooth cymbals": [7800, -26, 2.5],
    "Bright vocal rescue": [5700, -32, 4.5],
    "Hi-hat control": [9100, -29, 3],
    "Spoken clarity": [6000, -31, 4],
  },
  punch: {
    "Natural detail": [0.5, 0, 55],
    "Percussion lift": [2, -0.5, 40],
    "Kick definition": [1.5, -0.5, 85],
    "Silk edges": [-1.5, 0, 50],
    "Live drums": [1, -0.5, 100],
    "Even dialogue": [-2, 0.5, 70],
  },
  limit: {
    "Peak safety": [0, -1.5, 140],
    "Streaming headroom": [1, -1.5, 110],
    "Vocal level": [1.5, -1.5, 145],
    "Bass release": [2, -1.2, 180],
    "Club density": [3, -1, 85],
    "Fast percussion": [1.5, -1.2, 70],
  },
};

export const chains = [
  [
    "Transparent",
    "Gentle control for a balanced mix. Keeps transients intact.",
    "Gentle glue",
    "Soft air",
    null,
    "Peak safety",
  ],
  [
    "Pop vocals",
    "Smooth vocal consonants and bring out the beat.",
    "Gentle glue",
    "Vocal polish",
    "Natural detail",
    "Streaming headroom",
  ],
  [
    "Afrobeats",
    "Keep kick and bass separate while bringing out percussion.",
    "Kick & bass",
    "Hi-hat control",
    "Percussion lift",
    "Fast percussion",
  ],
  [
    "Hip-hop & 808",
    "Control deep subs and let the limiter recover slowly between bass hits.",
    "Deep sub control",
    "Vocal polish",
    "Kick definition",
    "Bass release",
  ],
  [
    "Smooth R&B",
    "Round sharp attacks and soften bright vocals over a warm low end.",
    "Warm low end",
    "Bright vocal rescue",
    "Silk edges",
    "Vocal level",
  ],
  [
    "House & EDM",
    "Rein in steady bass and emphasize the kick. Check for pumping on loud drops.",
    "Tight club lows",
    "Hi-hat control",
    "Kick definition",
    "Club density",
  ],
  [
    "Rock & live",
    "Give the drums more attack and ease cymbal harshness.",
    "Kick & bass",
    "Smooth cymbals",
    "Live drums",
    "Streaming headroom",
  ],
  [
    "Acoustic",
    "Keep the low end untouched and preserve the dynamics of a sparse arrangement.",
    null,
    "Soft air",
    "Natural detail",
    "Peak safety",
  ],
  [
    "Gospel & choir",
    "Smooth stacked voices and keep the rhythm section clear.",
    "Warm low end",
    "Vocal polish",
    "Live drums",
    "Vocal level",
  ],
  [
    "Spoken word",
    "Reduce plosives, sibilance and sharp syllables in a voice-led mix.",
    "Plosive control",
    "Spoken clarity",
    "Even dialogue",
    "Vocal level",
  ],
].map(([name, description, ...choices]) => ({ name, description, choices }));

export function pluginPatch(plugin, name) {
  if (!name) return { [plugin.key]: false };
  const values = banks[plugin.key][name];
  return {
    [plugin.key]: true,
    ...Object.fromEntries(plugin.controls.map(([key], i) => [key, values[i]])),
  };
}
export function chainPatch(chain) {
  return Object.assign(
    rackDefaults(),
    ...plugins.map((plugin, i) => pluginPatch(plugin, chain.choices[i])),
  );
}
export function identifyRack(master) {
  const choices = plugins.map((plugin) => {
    if (!master[plugin.key]) return null;
    return (
      Object.keys(banks[plugin.key]).find((name) =>
        plugin.controls.every(
          ([key], i) => master[key] === banks[plugin.key][name][i],
        ),
      ) ?? "Custom"
    );
  });
  return {
    choices,
    chain: chains.find((c) =>
      c.choices.every((name, i) => name === choices[i]),
    ),
  };
}
