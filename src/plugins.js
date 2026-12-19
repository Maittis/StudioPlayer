import { character } from "./signature.js";
import { monitorChain, liveLimit, qualityMeter } from "./monitor.js";
import { kernel } from "./delivery.js";
import { toneFactory, findPeaks } from "./finishing.js";
import { transform } from "./reference.js";
import { six } from "./six.js";
// The same stereo DSP runs in the playback worklet and on offline PCM.
export const plugins = [
  {
    key: "bassComp",
    name: "Low-end compressor",
    description: "Tighten bass peaks without ducking the entire mix.",
    controls: [
      ["bassHz", "Crossover", 60, 240, 5, 130, "Hz"],
      ["bassThreshold", "Threshold", -48, -6, 1, -20, "dB"],
      ["bassRatio", "Ratio", 1, 8, 0.5, 3, ":1"],
    ],
  },
  {
    key: "deEss",
    name: "De-esser",
    description: "Tame sharp S sounds and bright cymbal hits.",
    controls: [
      ["essHz", "Frequency", 3500, 10500, 100, 6500, "Hz"],
      ["essThreshold", "Threshold", -60, -10, 1, -30, "dB"],
      ["essDepth", "Max cut", 1, 15, 0.5, 6, "dB"],
    ],
  },
  {
    key: "punch",
    name: "Transient shaper",
    description: "Add attack to drums or soften hard edges.",
    controls: [
      ["attackDb", "Attack", -9, 9, 0.5, 3, "dB"],
      ["tailDb", "Sustain", -6, 6, 0.5, 0, "dB"],
      ["shapeMs", "Response", 15, 180, 5, 65, "ms"],
    ],
  },
  {
    key: "limit",
    name: "Peak limiter",
    description: "Catch stereo sample peaks at the final output.",
    controls: [
      ["driveDb", "Input gain", -6, 12, 0.5, 0, "dB"],
      ["limitDb", "Ceiling", -12, 0, 0.1, -1, "dBFS"],
      ["releaseMs", "Release", 15, 400, 5, 100, "ms"],
    ],
  },
];
export function rackDefaults() {
  const settings = { rackBypass: false };
  for (const p of plugins) {
    settings[p.key] = false;
    for (const [key, , , , , value] of p.controls) settings[key] = value;
  }
  return settings;
}
export function rackSettings(master) {
  const settings = rackDefaults();
  for (const key in settings) settings[key] = master[key] ?? settings[key];
  return settings;
}
// Keep dependencies local so this function can also run in AudioWorkletGlobalScope.
export function createProcessor(rate) {
  const db = (x) => 10 ** (x / 20),
    smooth = (ms) => 1 - Math.exp(-1000 / (rate * ms));
  let lowL = 0,
    lowR = 0,
    highL = 0,
    highR = 0,
    lowEnv = 0,
    highEnv = 0,
    quick = 0,
    slow = 0,
    gain = 1;
  const meters = [0, 0, 0, 0];
  let s,
    low,
    high,
    threshold,
    ess,
    minimum,
    drive,
    ceiling,
    release,
    response,
    compression;
  const attack = smooth(3),
    recover = smooth(120),
    fast = smooth(0.5),
    decay = smooth(45);
  function configure(next) {
    s = next;
    low = 1 - Math.exp((-2 * Math.PI * s.bassHz) / rate);
    // Bilinear high-pass using a trapezoidal integrator.
    const g = Math.tan((Math.PI * Math.min(s.essHz, rate * 0.45)) / rate);
    high = g / (1 + g);
    threshold = db(s.bassThreshold);
    compression = 1 / s.bassRatio - 1;
    ess = db(s.essThreshold);
    minimum = db(-s.essDepth);
    drive = db(s.driveDb);
    ceiling = db(s.limitDb);
    release = smooth(s.releaseMs);
    response = smooth(s.shapeMs);
    if (!s.limit || s.rackBypass) gain = 1;
    meters.fill(0);
  }
  function process(a, b, left, right) {
    for (let i = 0; i < a.length; i++) {
      let l = a[i],
        r = b[i];
      if (!s.rackBypass) {
        if (s.bassComp) {
          lowL += low * (l - lowL);
          lowR += low * (r - lowR);
          const level = Math.max(Math.abs(lowL), Math.abs(lowR));
          lowEnv += (level - lowEnv) * (level > lowEnv ? attack : recover);
          if (lowEnv > threshold) {
            const reduction = (lowEnv / threshold) ** compression;
            l += (reduction - 1) * lowL;
            r += (reduction - 1) * lowR;
            meters[0] = Math.max(meters[0], 1 - reduction);
          }
        }
        if (s.deEss) {
          const dl = high * (l - highL),
            dr = high * (r - highR);
          const hl = l - highL - dl,
            hr = r - highR - dr;
          highL += 2 * dl;
          highR += 2 * dr;
          const level = Math.max(Math.abs(hl), Math.abs(hr));
          highEnv += (level - highEnv) * (level > highEnv ? fast : decay);
          if (highEnv > ess) {
            const reduction = Math.max(minimum, ess / highEnv);
            l += (reduction - 1) * hl;
            r += (reduction - 1) * hr;
            meters[1] = Math.max(meters[1], 1 - reduction);
          }
        }
        if (s.punch) {
          const level = Math.max(Math.abs(l), Math.abs(r));
          quick += (level - quick) * (level > quick ? fast : attack);
          slow += (level - slow) * response;
          const transient = Math.max(0, (quick - slow) / (quick + 1e-6));
          const amount = s.tailDb + (s.attackDb - s.tailDb) * transient;
          const factor = db(amount);
          l *= factor;
          r *= factor;
          if (level > 1e-5) meters[2] = Math.max(meters[2], Math.abs(amount));
        }
        if (s.limit) {
          l *= drive;
          r *= drive;
          const required =
            ceiling / Math.max(ceiling, Math.abs(l), Math.abs(r));
          gain = Math.min(required, gain + release * (1 - gain));
          l *= gain;
          r *= gain;
          meters[3] = Math.max(meters[3], 1 - gain);
        }
      }
      left[i] = l;
      right[i] = r;
    }
  }
  function read() {
    const result = meters.map((value, i) =>
      i === 2 ? value : -20 * Math.log10(Math.max(1e-9, 1 - value)),
    );
    meters.fill(0);
    return result;
  }
  return { configure, process, read };
}
export function processMaster(buffer, master) {
  const stage = character(buffer.sampleRate);
  stage.configure(master);
  stage.process(buffer.getChannelData(0), buffer.getChannelData(1));
  const settings = rackSettings(master);
  if (settings.rackBypass || !plugins.some((p) => settings[p.key]))
    return [0, 0, 0, 0];
  const dsp = createProcessor(buffer.sampleRate);
  dsp.configure(settings);
  const l = buffer.getChannelData(0),
    r = buffer.getChannelData(1);
  dsp.process(l, r, l, r);
  return dsp.read();
}
export async function liveRack(context, input, output, master, onMeter) {
  const code = `const createDSP=rate=>(${monitorChain.toString()})(rate,${[createProcessor, six, toneFactory, liveLimit, kernel, transform, findPeaks, qualityMeter, character].map((fn) => fn.toString()).join(",")});
 class StudioRack extends AudioWorkletProcessor{
 constructor(options){
 super();this.dsp=createDSP(sampleRate);this.dsp.configure(options.processorOptions);this.frames=0
 this.port.onmessage=e=>this.dsp.configure(e.data)
 }
 process([input], [output]){
 if(input.length)this.dsp.process(input[0],input[1]||input[0],output[0],output[1])
 this.frames+=output[0].length
 if(this.frames>=sampleRate/12){this.port.postMessage(this.dsp.read());this.frames=0}
 return true
 }}
 registerProcessor('studio-master-rack',StudioRack)`;
  const url = URL.createObjectURL(
    new Blob([code], { type: "text/javascript" }),
  );
  try {
    await context.audioWorklet.addModule(url);
  } finally {
    URL.revokeObjectURL(url);
  }
  const node = new AudioWorkletNode(context, "studio-master-rack", {
    channelCount: 2,
    channelCountMode: "explicit",
    outputChannelCount: [2],
    processorOptions: master,
  });
  node.port.onmessage = (e) => onMeter(e.data);
  input.disconnect(output);
  input.connect(node).connect(output);
  return (settings) => node.port.postMessage(settings);
}

// Legacy WebViews may only expose ScriptProcessorNode.
export function legacyRack(context, input, output, master, onMeter) {
  const node = context.createScriptProcessor(1024, 2, 2),
    dsp = monitorChain(
      context.sampleRate,
      createProcessor,
      six,
      toneFactory,
      liveLimit,
      kernel,
      transform,
      findPeaks,
      qualityMeter,
      character,
    );
  dsp.configure(master);
  let ticks = 0;
  node.onaudioprocess = ({ inputBuffer: a, outputBuffer: b }) => {
    dsp.process(
      a.getChannelData(0),
      a.getChannelData(1),
      b.getChannelData(0),
      b.getChannelData(1),
    );
    if (++ticks === 4) {
      ticks = 0;
      onMeter(dsp.read());
    }
  };
  input.disconnect(output);
  input.connect(node).connect(output);
  return (settings) => dsp.configure(settings);
}
