import { encode } from "./src/audio.js";
import { measure } from "./src/mastering.js";
import { chromium } from "playwright-core";
import { preview } from "vite";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
const server = await preview({ preview: { host: "127.0.0.1" } });
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: [
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
  ],
});
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e);
  });
  page.on("dialog", (d) => d.accept());
  async function verifyIcons() {
    const sizes = await page.evaluate(async () =>
      Promise.all(
        Array.from(
          document.querySelectorAll(
            'link[rel="icon"],link[rel="apple-touch-icon"]',
          ),
          async (link) => {
            const icon = new Image();
            icon.src = link.href;
            await icon.decode();
            return icon.naturalWidth;
          },
        ),
      ),
    );
    assert.deepEqual(sizes, [180, 64, 180]);
  }
  await page.goto(server.resolvedUrls.local[0]);
  await verifyIcons();
  await page.click("#openRack");
  assert.equal(await page.locator("#rackGrid article:visible").count(), 4);
  assert.equal(await page.locator("#presetButtons button:visible").count(), 10);
  await page.getByRole("button", { name: "Afrobeats", exact: true }).click();
  assert.equal(await page.inputValue("#rackPreset"), "Afrobeats");
  assert.equal(await page.inputValue("#plug-attackDb"), "2");
  await page.click("#rackStore");
  await page.selectOption("#rackPreset", "Acoustic");
  assert.equal(
    await page.getAttribute("#enable-bassComp", "aria-pressed"),
    "false",
  );
  await page.click("#rackSwap");
  assert.equal(await page.inputValue("#rackPreset"), "Afrobeats");
  await page.getByLabel("De-esser preset").selectOption("Soft air");
  assert.equal(await page.inputValue("#plug-essHz"), "8200");
  assert.equal(await page.inputValue("#plug-attackDb"), "2");
  assert.equal(await page.inputValue("#rackPreset"), "");
  await page.selectOption("#rackPreset", "Pop vocals");
  const presetProject = await file("save");
  await page.click("#rackReset");
  await page.setInputFiles("#open", presetProject);
  await page.waitForFunction(
    () => document.querySelector("#rackPreset").value === "Pop vocals",
  );
  await page.click("#rackSwap");
  assert.equal(await page.inputValue("#rackPreset"), "Acoustic");
  await page.click("#rackReset");
  for (const key of ["bassComp", "deEss", "punch", "limit"])
    await page.click("#enable-" + key);
  await page.locator("#plug-driveDb").fill("9");
  await page.locator("#plug-limitDb").fill("-6");
  await page.click("#play");
  await page.waitForFunction(() =>
    Array.from(document.querySelectorAll("#rackGrid meter")).every(
      (m) => m.value > 0,
    ),
  );
  await page.click("#halt");
  await page.click("#rackBypass");
  assert.equal(await page.getAttribute("#rackBypass", "aria-pressed"), "true");
  await page.click("#rackBypass");
  const withPlugins = await file("save");
  await page.click("#rackReset");
  await page.setInputFiles("#open", withPlugins);
  await page.waitForFunction(
    () => document.getElementById("rackCount").textContent === "4 / 4 active",
  );
  assert.equal(await page.inputValue("#plug-limitDb"), "-6");
  await page.click("#finishMaster");
  const limited = await fs.readFile(await file("wav"));
  assert.ok(await page.isVisible("#downloadReady"));
  const second = await fs.readFile(await file("downloadReady"));
  assert.deepEqual(second, limited);
  await page.click("#dismissFile");
  let rackPeak = 0;
  for (let i = 44; i < limited.length; i += 2)
    rackPeak = Math.max(rackPeak, Math.abs(limited.readInt16LE(i)) / 32767);
  console.log("Plug-in master peak", 20 * Math.log10(rackPeak));
  assert.ok(rackPeak <= 0.50121 && rackPeak > 0.5);
  await page.click("#rackReset");
  await page.getByRole("button", { name: "Vocal focus", exact: true }).click();
  await page.click("#normalize");
  await page.waitForFunction(
    () => document.querySelector("#lufs").textContent !== "—",
  );
  console.log(
    await page.textContent("#report"),
    await page.textContent("#lufs"),
  );
  await page.locator("#result").evaluate((a) => a.play());
  await page.waitForFunction(
    () => document.getElementById("result").currentTime > 0,
  );
  await page.locator("#result").evaluate((a) => a.pause());
  await page.click("#compare");
  assert.equal(await page.getAttribute("#compare", "aria-pressed"), "true");
  await page.click("#compare");
  await page.click("#finishMaster");
  const wave = await fs.readFile(await file("wav"));
  const frames = (wave.length - 44) / 4;
  const stats = measure({
    length: frames,
    numberOfChannels: 2,
    sampleRate: 44100,
    getChannelData: (ch) =>
      Float32Array.from(
        { length: frames },
        (_, i) => wave.readInt16LE(44 + 4 * i + ch * 2) / 32767,
      ),
  });
  console.log("Master WAV", stats);
  assert.ok(Math.abs(stats.lufs + 14) < 0.3);
  assert.ok(stats.peak <= -0.99);
  const low = Float32Array.from(
    { length: 44100 * 4 },
    (_, i) => 0.3 * Math.sin((2 * Math.PI * 265 * i) / 44100),
  );
  const opposite = low.map((v) => -v);
  await page.setInputFiles("#upload", {
    name: "Compare.wav",
    mimeType: "audio/wav",
    buffer: Buffer.from(
      await encode(
        {
          sampleRate: 44100,
          length: low.length,
          getChannelData: (ch) => (ch ? opposite : low),
        },
        "wav",
      ).arrayBuffer(),
    ),
  });
  await page.waitForSelector("#mixFindings button:has-text('Mono')");
  for (const choice of ["Original", "Mono", "Try −1.5"]) {
    const button = page
      .locator("#mixFindings button")
      .filter({ hasText: choice })
      .first();
    await button.click();
    assert.match(await button.textContent(), /Stop/);
    assert.equal(
      await page.locator("#mixFindings button:has-text('Stop')").count(),
      1,
    );
  }
  await page.click("#halt");
  assert.equal(
    await page.locator("#mixFindings button:has-text('Stop')").count(),
    0,
  );
  await page.setInputFiles("#upload", {
    name: "Mix.wav",
    mimeType: "audio/wav",
    buffer: wave,
  });
  await page.waitForFunction(
    () =>
      document.getElementById("sourceName").textContent === "Mix.wav" &&
      document.querySelector("#original").duration > 8,
  );
  await page.waitForFunction(
    () =>
      document.querySelector("#mixVerdict").textContent !==
      "Checking your song…",
  );
  assert.match(
    await page.textContent("#mixVerdict"),
    /Ready to try|Listen to|Revisit/,
  );
  await page.click("#fullRoundPreset");
  assert.equal(
    await page.inputValue('#fullControls [aria-label^="Roundness"]'),
    "90",
  );
  for (const id of ["fullBefore", "fullAfter"]) {
    await page.click("#" + id);
    await page.waitForFunction(
      (id) => document.getElementById(id).textContent.includes("Stop"),
      id,
    );
    assert.match(await page.textContent("#fullCompare"), /Matched loudness/);
  }
  await page.click("#fullToggle");
  assert.equal(await page.getAttribute("#fullToggle", "aria-pressed"), "false");
  assert.doesNotMatch(await page.textContent("#fullAfter"), /Stop/);
  await page.click("#fullAfro");
  assert.equal(await page.getAttribute("#fullToggle", "aria-pressed"), "true");
  await page.click("#fullRoots");
  assert.match(await page.textContent("#fullHint"), /Sleeping Dogs/);
  await page.click("#fullListen");
  await page.waitForFunction(
    () => document.querySelector("#fullListen").textContent === "Pause",
  );
  await page.click("#halt");
  await page.click("#firmPush");
  await page.waitForFunction(
    () => !document.querySelector("#firmPush").disabled,
  );
  assert.match(await page.textContent("#pushStatus"), /Peak ceiling/);
  assert.match(await page.textContent("#gainReport"), /LUFS/);
  await page.click("#resetMaster");
  await page.click("#useProject");
  await page.waitForFunction(() =>
    document.getElementById("sourceName").textContent.includes("Project mix"),
  );
  assert.equal(await page.locator("#profiles button").count(), 6);
  await page.waitForSelector("#runProfile:enabled");
  await page.waitForSelector("#fixMix:enabled");
  assert.match(await page.textContent("#coachName"), /Recommended/);
  const graph = page.locator("#curve");
  await graph.scrollIntoViewIfNeeded();
  const rect = await graph.boundingBox();
  const x0 = rect.x + 24 + (Math.log(4) / Math.log(1000)) * (rect.width - 48);
  await page.mouse.move(x0, rect.y + rect.height / 2);
  await page.mouse.down();
  await page.mouse.move(x0 + 22, rect.y + rect.height / 2 - 22);
  await page.mouse.up();
  assert.ok(+(await page.inputValue("#gain")) > 1);
  assert.ok(+(await page.inputValue("#freq")) > 80);
  await page.click("#flatBells");
  assert.equal(+(await page.inputValue("#gain")), 0);
  await page
    .locator("#profiles button")
    .filter({ hasText: "Roots Bass" })
    .click();
  assert.match(await page.textContent("#profilePlan"), /-12\.9 LUFS/);
  assert.match(
    await page.textContent("#livePreset"),
    /Live preview · Roots Bass/,
  );
  await page.click("#hearDry");
  assert.match(await page.textContent("#livePreset"), /original/);
  await page.click("#hearDry");
  assert.match(await page.textContent("#livePreset"), /Roots Bass/);
  await page.focus("#profileStrength");
  await page.keyboard.press("ArrowRight");
  assert.equal(await page.textContent("#strengthValue"), "105%");
  await page.keyboard.press("ArrowLeft");
  await page.check("#recordedLevel");
  assert.match(await page.textContent("#profilePlan"), /-10\.2 LUFS/);
  await page
    .locator("#profiles button")
    .filter({ hasText: "Afro Presence" })
    .click();
  assert.ok(await page.isDisabled("#recordedLevel"));
  assert.match(await page.textContent("#profilePlan"), /-11\.2 LUFS/);
  await page
    .locator("#profiles button")
    .filter({ hasText: "Warm Body" })
    .click();
  await page.check("#recordedLevel");
  assert.match(await page.textContent("#profilePlan"), /-24.8 LUFS/);
  await page.uncheck("#recordedLevel");
  await page.click("#runProfile");
  await page.waitForFunction(() =>
    document
      .querySelector("#profilePlan")
      .textContent.includes("Warm Body rendered"),
  );
  assert.equal(await page.inputValue("#tpFactor"), "8");
  assert.equal(+(await page.inputValue("#target")), -14);
  await page.click("#undoMaster");
  await page.click("#adaptive");
  await page.waitForSelector("#result[src]");
  await page.waitForFunction(() =>
    document
      .querySelector("#processReport")
      .textContent.includes("True peak reduction"),
  );
  assert.ok(await page.isChecked("#tpEnabled"));
  const meters = page.locator(".bandUnit output");
  assert.equal(await meters.count(), 6);
  for (const value of await meters.allTextContents())
    assert.match(value, /\d+\.\d+ dB/);
  await page.click("#hear-result");
  await page.locator("#result").evaluate((a) => (a.currentTime = 3));
  await page.waitForFunction(
    () =>
      document.querySelector("#result").currentTime > 3 &&
      document.querySelector(".bandUnit output").textContent.startsWith("GR ·"),
  );
  await page.locator("#result").evaluate((a) => a.pause());
  await page.waitForFunction(() =>
    document
      .querySelector(".bandUnit output")
      .textContent.startsWith("Peak GR"),
  );
  const knob = page.getByLabel("Bass trim dB", { exact: true });
  await knob.scrollIntoViewIfNeeded();
  const box = await knob.boundingBox();
  const prior = Number(await knob.inputValue());
  await page.mouse.move(box.x + 32, box.y + 32);
  await page.mouse.down();
  await page.mouse.move(box.x + 32, box.y + 12);
  await page.mouse.up();
  assert.equal(Number(await knob.inputValue()), prior + 1.5);
  await knob.press("ArrowDown");
  assert.equal(Number(await knob.inputValue()), prior + 1);
  assert.match(await meters.first().textContent(), /—/);
  await knob.fill(String(prior));
  await page.click("#listenBank");
  await page.waitForFunction(() =>
    Array.from(document.querySelectorAll(".bandUnit output")).some((e) =>
      /^GR · [1-9]/.test(e.textContent),
    ),
  );
  await page.getByRole("button", { name: "Bass Solo", exact: true }).click();
  await page.click("#clearBand");
  assert.equal(await page.locator(".openClean").count(), 6);
  await page.click("#cleanBand2 .openClean");
  await page.selectOption("#cleanBand2 select", "notch");
  await page.fill("#cleanBand2 [data-param=hz]", "420");
  await page.press("#cleanBand2 [data-param=hz]", "Tab");
  await page.check("#cleanBand2 [data-param=keyed]");
  assert.equal(
    await page.inputValue("#cleanBand2 [data-param=threshold]"),
    "-24",
  );
  assert.match(await page.textContent("#cleanBand2 .openClean"), /420 Hz/);
  await page.click("#cleanBand2 .enableCut");
  assert.equal(
    await page.getAttribute("#cleanBand2 .enableCut", "aria-pressed"),
    "false",
  );
  await page.click("#cleanBand2 .resetCut");
  await page.click("#cleanBand2 .openClean");
  await page.click("#listenBank");
  await page.click("#home");
  await page.click("#stage-resonance summary");
  await page.click("#toggle-resonance");
  await page.click("#stage-msEq summary");
  await page.click("#toggle-msEq");
  for (const key of ["tube", "tape", "enhance", "clarity", "exciter"])
    await page.click("#color-" + key);
  assert.equal(await page.locator("#colors .enabled").count(), 6);
  await page.check("#linearEQ");
  await page.selectOption("#tpFactor", "8");
  await page.selectOption("#shapeFactor", "2");
  await page.click("#openEQ");
  await page.locator("#bands input").nth(5).fill("2");
  await page.getByLabel("Bass width %", { exact: true }).fill("65");
  await page.click("#listenBank");
  await page.waitForFunction(
    () =>
      document
        .querySelector("#liveCheck")
        .textContent.includes("correlation") &&
      document.querySelector("#time").textContent > "00:00.50",
  );
  await page.click("#listenBank");
  await page.click("#home");
  await page.click("#renderPro");
  await page.waitForFunction(() =>
    document.querySelector("#processReport").textContent.includes("Resonances"),
  );
  assert.match(await page.textContent("#masterCheck"), /correlation/);
  await page.click("#blindBox summary");
  await page.setInputFiles("#challenger", {
    name: "Test alternate.wav",
    mimeType: "audio/wav",
    buffer: wave,
  });
  await page.click("#hearA");
  await page.waitForFunction(
    () => +document.querySelector("#blindSeek").value > 0.25,
  );
  assert.ok(await page.isDisabled("#revealBlind"));
  await page.click("#hearB");
  await page.click("#stopBlind");
  await page.click("#revealBlind");
  assert.match(await page.textContent("#blindReport"), /Test alternate.wav/);
  assert.match(await page.textContent("#blindReport"), /Studio Player/);
  await page.click("#shuffleBlind");
  assert.ok(await page.isDisabled("#revealBlind"));
  await page.click("#encodePreview");
  await page.waitForSelector("#codec[src]");
  await page.click("#hear-codec");
  await page.waitForFunction(
    () => document.querySelector("#codec").currentTime > 0.5,
  );
  await page.click("#hear-result");
  await page.waitForFunction(() => {
    const master = document.querySelector("#result");
    return (
      !master.paused &&
      master.currentTime > 0.5 &&
      document.querySelector("#hear-result").classList.contains("active")
    );
  });
  assert.ok(await page.locator("#codec").evaluate((a) => a.paused));
  assert.match(await page.textContent("#codecReport"), /dBTP/);
  await page.click("#halt");
  for (const bits of [24, 32]) {
    await page.click("#finishMaster");
    await page.selectOption("#rate", "96000");
    await page.selectOption("#bits", String(bits));
    if (bits === 24) await page.check("#dither");
    else assert.ok(await page.isDisabled("#dither"));
    const data = await fs.readFile(await file("wav"));
    assert.equal(data.readUInt32LE(24), 96000);
    assert.equal(data.readUInt16LE(34), bits);
    assert.equal(data.readUInt16LE(20), bits === 32 ? 3 : 1);
  }
  await page.click("#finishMaster");
  await page.selectOption("#rate", "44100");
  await page.selectOption("#bits", "16");
  await page.uncheck("#dither");
  await page.click("#cancel");
  await page.click("#resetMaster");
  await page.click("#mixer");
  assert.equal(await page.locator("#strips section").count(), 4);
  await page.click("#arrange");
  await page.click("#play");
  await page.waitForFunction(() => document.querySelector("meter").value > -60);
  await page.click("#play");
  await page.click("#home");
  await page.click("#record");
  await page.waitForSelector("#record.active");
  await page.waitForTimeout(750);
  await page.click("#record");
  await page.waitForTimeout(300);
  console.log(
    await page.textContent("#status"),
    await page.locator(".wave").count(),
  );
  await page.waitForSelector(".wave:nth-child(2)");
  await page.waitForFunction(
    () => document.querySelectorAll(".wave").length === 5,
  );
  await page.click("#take");
  await page.click("#piano button");
  await page.click("#take");
  await page.waitForFunction(
    () => document.querySelectorAll(".wave").length === 6,
  );
  await page.click("#addBeat");
  await page.click("#jump");
  await page.fill("#prompt", "soft and warm");
  await page.click("form button[type=button]");
  await page.fill(
    "#prompt",
    "Boost bass 4 dB, cut 440 Hz by 2 dB, widen stereo, target -12 LUFS",
  );
  assert.equal(await page.getByLabel("Body · 440 Hz").inputValue(), "-2");
  await page.click("form .green");
  await page.waitForFunction(
    () => document.querySelector("#result").duration > 8,
  );
  async function file(id) {
    const got = page.waitForEvent("download");
    await page.click("#" + id);
    return (await got).path();
  }
  const saved = await file("save");
  await page.click("#fresh");
  await page.setInputFiles("#open", saved);
  await page.waitForFunction(
    () => document.querySelectorAll(".wave").length === 7,
  );
  for (const format of ["wav", "mp3"]) {
    await page.click("#exportBtn");
    const path = await file(format);
    const data = await fs.readFile(path);
    const result = await page.evaluate(async (base64) => {
      const c = new AudioContext(),
        b = await c.decodeAudioData(
          Uint8Array.from(atob(base64), (s) => s.charCodeAt(0)).buffer,
        );
      return [
        b.duration,
        b.numberOfChannels,
        b.getChannelData(0).some((x) => Math.abs(x) > 0.02),
      ];
    }, data.toString("base64"));
    console.log(format, result);
    assert.ok(result[0] > 8 && result[1] === 2 && result[2]);
    if (format === "wav") {
      await page.click("#jump");
      await page.setInputFiles("#ref", path);
      await page.waitForSelector("#noMeasures:enabled");
      await page.click("#hear-refAudio");
      await page.waitForFunction(
        () => document.getElementById("refAudio").currentTime > 0,
      );
      await page.click("#halt");
      await page.click("#noMeasures");
      await page.getByLabel("Copy Loudness · LUFS").check();
      await page.click("#rematch");
      await page.waitForFunction(() =>
        document
          .getElementById("status")
          .textContent.includes("Matched reference"),
      );
    }
  }
  assert.equal(await page.getByLabel("Body · 440 Hz").inputValue(), "-2");
  assert.match(
    await page.textContent("#comparison"),
    /MP3 export vs reference/,
  );
  await page.click("#fresh");
  const tones = [10, 50, 300, 1500, 3000, 60];
  const samples = Float32Array.from({ length: 44100 * 4 }, (_, i) =>
    tones.reduce(
      (s, f) => s + 0.1 * Math.sin((2 * Math.PI * f * i) / 44100),
      0,
    ),
  );
  const buffer = Buffer.from(
    await encode(
      {
        sampleRate: 44100,
        length: samples.length,
        getChannelData: () => samples,
      },
      "wav",
    ).arrayBuffer(),
  );
  await page.setInputFiles("#importAudio", {
    name: "tones.wav",
    mimeType: "audio/wav",
    buffer,
  });
  await page.waitForSelector(".wave");
  await page.fill("#clipIn", "1");
  await page.press("#clipIn", "Tab");
  await page.click("#jump");
  await page.fill("#songOut", "1");
  await page.press("#songOut", "Tab");
  await page.click("#songHearOut");
  await page.waitForFunction(() =>
    document.querySelector("#play").textContent.includes("Pause"),
  );
  await page.click("#halt");
  await page.click("#finishMaster");
  const faded = await fs.readFile(await file("wav"));
  const rmsAt = (start) => {
    let power = 0;
    for (let i = start; i < start + 4410; i++)
      power += faded.readInt16LE(44 + i * 4) ** 2;
    return Math.sqrt(power / 4410);
  };
  assert.ok(
    rmsAt(88200) > 1000 &&
      rmsAt(0) < rmsAt(88200) * 0.12 &&
      rmsAt(171990) < rmsAt(88200) * 0.12,
  );
  await page.click("#songClear");
  await page.click("#arrange");
  assert.equal(await page.inputValue("#clipIn"), "1");
  await page.click("#clipClear");
  await page.click("#jump");
  assert.equal(
    await page.locator("#signature #cleanup #clean input").count(),
    4,
  );
  const toggles = page.locator("#colors .plugTitle button");
  assert.equal(await toggles.count(), 6);
  for (const button of await toggles.all()) {
    await button.click();
    assert.equal(await button.getAttribute("aria-pressed"), "true");
    await button.click();
    assert.equal(await button.getAttribute("aria-pressed"), "false");
  }
  await page.click("#hum60");
  await page.click("#hum60");
  assert.equal(await page.locator("#cuts button").count(), 0);
  for (let hz = 100; hz <= 106; hz++) {
    await page.fill("#hz", String(hz));
    await page.click("#reject");
  }
  assert.equal(await page.locator("#cuts button").count(), 6);
  assert.match(await page.textContent("#cutStatus"), /Six notches/);
  await page.click("#cuts button:first-child");
  await page.click("#reject");
  await page.click("#flat");
  assert.equal(await page.locator("#cuts button").count(), 0);
  await page.click("#sub");
  await page.click("#box");
  await page.click("#hum50");
  await page.click("#hum60");
  assert.equal(
    await page.inputValue('#clean [aria-label="Rumble cut Hz"]'),
    "30",
  );
  assert.equal(await page.inputValue('#clean [aria-label="Mud cut dB"]'), "6");
  await page.fill("#hz", "1500");
  await page.fill("#span", "40");
  await page.click("#reject");
  await page.selectOption("#bandChoice", "0");
  await page.selectOption("#shape", "highpass");
  assert.ok(await page.isHidden("#gain"));
  await page.selectOption("#slope", "48");
  await page.getByRole("button", { name: "Punchy kick", exact: true }).click();
  assert.match(await page.textContent("#balanceInfo"), /30 Hz/);
  const project = await file("save");
  await page.click("#fresh");
  await page.setInputFiles("#open", project);
  await page.waitForFunction(
    () => document.querySelectorAll("#cuts button").length === 3,
  );
  await page.click("#jump");
  assert.equal(
    await page.getAttribute("#balanceToggle", "aria-pressed"),
    "true",
  );
  assert.equal(
    await page.inputValue('#balancePanel [aria-label="Kick punch dB"]'),
    "3",
  );
  await page.click("#balanceToggle");
  assert.equal(await page.inputValue("#shape"), "highpass");
  assert.equal(await page.inputValue("#slope"), "48");
  await page.click("#flatBells");
  assert.equal(await page.inputValue("#shape"), "peaking");
  await page.click("#finishMaster");
  const filtered = await fs.readFile(await file("wav"));
  const response = (filtered) =>
    tones.map((f) => {
      let x = 0,
        y = 0;
      for (let i = 2 * 44100; i < 3 * 44100; i++) {
        const a = filtered.readInt16LE(44 + 4 * i) / 32767;
        x += a * Math.cos((2 * Math.PI * f * i) / 44100);
        y += a * Math.sin((2 * Math.PI * f * i) / 44100);
      }
      return 20 * Math.log10((2 * Math.hypot(x, y)) / 4410);
    });
  const gains = response(filtered);
  assert.ok(gains[5] < -50);
  await page.click("#bypassCuts");
  assert.ok(await page.isDisabled("#reject"));
  await page.click("#finishMaster");
  const dry = response(await fs.readFile(await file("wav")));
  assert.ok(
    dry.every((db) => Math.abs(db) < 0.1),
    JSON.stringify(dry),
  );
  for (const [i, shape, freq, value] of [
    [0, "highpass", 100, 24],
    [1, "lowshelf", 150, 4],
    [2, "notch", 1500, 10],
    [3, "highshelf", 1800, -6],
    [4, "lowpass", 1500, 36],
  ]) {
    await page.selectOption("#bandChoice", String(i));
    await page.selectOption("#shape", shape);
    await page.fill("#freq", String(freq));
    await page.press("#freq", "Tab");
    if (shape.endsWith("pass"))
      await page.selectOption("#slope", String(value));
    else {
      const field = shape === "notch" ? "#quality" : "#gain";
      await page.fill(field, String(value));
      await page.press(field, "Tab");
    }
  }
  await page.click("#finishMaster");
  const eqGains = response(await fs.readFile(await file("wav")));
  console.log("Parametric response", eqGains);
  assert.ok(eqGains[1] < -19 && eqGains[1] > -22);
  assert.ok(eqGains[3] < -65 && eqGains[4] < -38);
  assert.ok(Math.abs(eqGains[2]) < 0.5);
  await page.selectOption("#shape", "bandpass");
  assert.ok(await page.isVisible("#quality"));
  await page.selectOption("#shape", "off");
  assert.ok(await page.isHidden("#quality"));
  await page.click("#flatBells");
  await page.getByRole("button", { name: "Deep bass", exact: true }).click();
  await page.click("#finishMaster");
  const balance = response(await fs.readFile(await file("wav")));
  console.log("Balance response", balance);
  assert.ok(
    balance[0] < -40 &&
      balance[5] > 1.5 &&
      balance[2] < -0.8 &&
      balance[4] > 0.3,
  );
  await page.click("#balanceGuard");
  assert.ok(await page.isChecked("#tpEnabled"));
  await page.click("#balanceReset");
  assert.equal(
    await page.getAttribute("#balanceToggle", "aria-pressed"),
    "false",
  );
  await page.click("#bypassCuts");
  assert.equal(await page.locator("#cuts button").count(), 3);
  console.log(
    "Cut test (dB)",
    Object.fromEntries(tones.map((f, i) => [f, gains[i]])),
  );
  assert.ok(gains[0] < -60 && gains[1] < -50 && gains[3] < -65);
  assert.ok(Math.abs(gains[2] + 6) < 0.2 && Math.abs(gains[4]) < 0.2);
  await page.click("#resetMaster");
  await page.fill("#finalGain", "9");
  await page.click("#gainCheck");
  await page.waitForFunction(() =>
    document
      .querySelector("#gainReport")
      .textContent.includes("peak reduction"),
  );
  await page.click("#gainExport");
  assert.equal(await page.inputValue("#exportGain"), "9");
  const loud = await fs.readFile(await file("wav"));
  let loudPeak = 0;
  for (let i = 44; i < loud.length; i += 2)
    loudPeak = Math.max(loudPeak, Math.abs(loud.readInt16LE(i)) / 32767);
  assert.ok(loudPeak > 0.7 && loudPeak < 0.872);
  // A blocked automatic save must still leave a user-clickable file.
  await page.evaluate(() => {
    document.addEventListener(
      "click",
      function block(e) {
        if (!e.isTrusted && e.target.id === "downloadReady") {
          e.preventDefault();
          document.removeEventListener("click", block, true);
        }
      },
      true,
    );
  });
  await page.click("#gainExport");
  await page.click("#mp3");
  await page.waitForSelector(
    '#downloadReady[download="studio-mix.mp3"]:visible',
  );
  const protectedMp3 = await fs.readFile(await file("downloadReady"));
  const decodedPeak = await page.evaluate(async (encoded) => {
    const pcm = await new OfflineAudioContext(2, 1, 44100).decodeAudioData(
      Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0)).buffer,
    );
    return Math.max(
      ...[0, 1].map((ch) =>
        pcm
          .getChannelData(ch)
          .reduce((peak, v) => Math.max(peak, Math.abs(v)), 0),
      ),
    );
  }, protectedMp3.toString("base64"));
  assert.ok(decodedPeak > 0.1 && decodedPeak < 0.873, String(decodedPeak));
  await page.click("#gainReset");
  await page.setViewportSize({ width: 375, height: 812 });
  assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  if (process.env.CHECK_DOWNLOADS) {
    await page.click("nav a");
    await page.waitForSelector("a[download]");
    await verifyIcons();
    const links = await page
      .locator("a[download]")
      .evaluateAll((items) => items.map((item) => item.href));
    assert.equal(links.length, 3);
    for (const link of links) {
      const response = await page.request.get(link);
      assert.equal(response.status(), 200);
      const filename = new URL(link).pathname.split("/").pop();
      assert.ok(
        (await response.body()).equals(await fs.readFile("build/" + filename)),
      );
      console.log("Verified", filename);
    }
  }
  assert.deepEqual(errors, []);
} catch (error) {
  if (process.env.GITHUB_ACTIONS) {
    const message = String(error.stack || error)
      .slice(0, 1200)
      .replaceAll("%", "%25")
      .replaceAll("\r", "%0D")
      .replaceAll("\n", "%0A");
    console.error("::error file=smoke.mjs::" + message);
  }
  throw error;
} finally {
  await browser.close();
  server.httpServer.close();
}
