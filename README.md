# Studio Player Pro

Run with Node 24 using `npm ci`, then `npm run dev`. Microphone and Web MIDI require localhost or HTTPS. Use a current Chromium browser. The first session is a synthesized four-part beat. Choose New to start empty.

- Select an arrangement row to edit it. Click a waveform to seek. M and S mute and solo. Change Start sec to move audio. Import multiple stems at the playhead.
- Choose the requested input count before recording. Each exposed channel becomes a mono PCM track when you finish. Browser and driver constraints can reduce the count. Use headphones. Measure and adjust overdub alignment manually for device latency.
- Set BPM before adding a pattern. Add 4 bars prints the grid at that tempo. Existing clips retain their timing. Capture notes prints the triangle instrument from MIDI or the screen keyboard to audio.
- Tune mono uses the first channel, autocorrelation and overlap-add correction to the nearest equal-tempered semitone. Use isolated vocals, not full mixes. Save a copy before processing.
- Mix bus prompts use the listed local keywords. Load a reference, select individual measurements and use Apply selected. Match % scales the correction. The project saves the measured profile and corrections without embedding the reference audio. Check headroom before export. Analysis displays the downmixed signal, not true peak or integrated LUFS.
- Save downloads a .studio project with PCM audio and mixer settings. Work is held in memory until saved. Large projects and MP3 encoding can exhaust mobile memory. Open trusted project files only.

## Tests and packaging

Run `npm test`, then `npm run build` and `npm run smoke` (set CHROME to a Chromium executable). Browser automation uses Chromium's test microphone. The web build alone does not package native downloads.

For a complete site, use Linux with Go 1.24.4+, JDK 17, NSIS, Python 3, zip, Android SDK platform 35 and build tools 35.0.0. Set ANDROID_HOME and run `bash package-site.sh`. Alternatively set BUILD_TOOLS, ANDROID_JAR and ECJ to the build tools directory, android.jar and Eclipse compiler JAR. Serve dist over HTTPS. The Windows x64 portable executable needs WebView2. The Windows installer is unsigned and also requires WebView2. For Android 10+ release builds set SIGNING_DIR to a private directory containing studio-release.p12 and store-password.txt. Keep separate secure backups. Without it Android builds use a development key. Fresh CI runners generate new keys, so save projects before uninstalling older builds. Use stable private signing keys for production.

GitHub Actions tests and packages the site on pushes and PRs. For deployment to an existing Vercel project configure repository variables VERCEL_ORG_ID and VERCEL_PROJECT_ID and secret VERCEL_TOKEN. Manually dispatch Studio Player Pro on main to deploy the StudioPlayer-Vercel.zip published under downloads on gh-pages. Pages deploys automatically from the root of gh-pages. The optional Publish signed site from a release workflow requires switching Pages to Actions and attaching StudioPlayer-Site.zip directly to the chosen release. The prebuilt site includes both installers under /downloads/ and SHA256SUMS. The CLI alternative after linking the project is `vercel deploy --prebuilt --prod`.

MP3 encoding uses @breezystack/lamejs under LGPL. See public/NOTICE.txt. To replace it, install a compatible version and rebuild the site and wrappers.

## Mastering

Choose Master for the stereo bus. Upload track temporarily replaces the monitoring source. Save or export that track before switching to Project mix, Arrange or Mixer, which restore your arrangement. Original audio and Mastered track are separately playable WAV previews. The original preview is a 16-bit render, so overloaded signals can clip. Analysis uses floating-point audio.

The local assistant accepts commands such as “Boost bass 4 dB, cut 440 Hz by 2 dB, widen stereo, target -12 LUFS”. Settings update during typing. Apply and master reapplies the prompt. Master full song renders from the current controls. Vocal focus adjusts presence at 2.35 kHz in the mid channel or full stereo signal. Center bass attenuates side information at low frequencies. Saturation uses a nonlinear waveshaper. Bypass compares the original mix during playback and always leaves export processing enabled. Width scales the stereo side signal. A mono source stays mono. Soft clip applies a nonlinear knee before the selected sample ceiling. It cannot guarantee intersample or post-MP3 true peaks.

Analyze mix renders the full master, measuring gated K-weighted integrated loudness, sample peak, RMS and stereo correlation. Master to target enables soft clipping and iterates gain up to four renders. Check the actual result. Extreme targets can exceed available gain or cause distortion. The target labels are starting points. Undo master restores one previous adjustment. Save the project to retain processing settings.

### Matching and cleanup

Start a new session and import your mix, or use the current arrangement. Load reference measures integrated loudness, peak, crest factor, stereo side-to-mid ratio and ten relative octave-band energies. The six displayed spectral ranges use power accumulated directly from FFT bins. Apply selected sets the chosen controls only. Compression estimates excess peak-to-loudness ratio. Other controls can still affect the measured result. Gain iterates up to four times. Comparison shows measured differences after matching, analysis and decoding exports. A stereo file cannot reveal the source plug-ins or make a mono mix stereo. EQ, width and gain have limits. Matching cannot make different arrangements identical.

Use Frequency cleanup for non-destructive rumble filtering, mud attenuation and up to six notches. Width is nominal for a single stage. Each notch cascades four stages for stronger rejection. Clear cuts resets these filters. The master bypass does not undo edits printed into individual tracks.

For stronger removal select a track and use Erase frequency range. It zeroes selected bins in overlapping 16384-sample Hann windows (about 2.7 Hz spacing at 44.1 kHz). Transitions, transients and later processing can leave residual energy. It affects every sound in the selected range. Save a copy before editing. Undo erase restores one previous state per track in memory. Processing long tracks requires additional memory and may pause the interface.

### Mastering plug-ins

Open **Master → Mastering plug-ins**. These are built-in stereo processors on the final master bus. They run in this order after EQ, imaging, saturation and any enabled soft clipper.

1. **Low-end compressor** measures the low band and reduces its gain above the threshold. Raise the crossover to include more upper bass.
2. **De-esser** reduces the high band when bright transients exceed the threshold. Set Max cut to limit the reduction.
3. **Transient shaper** compares fast and slow envelopes to adjust attack and sustain separately. Positive attack can raise peak level.
4. **Peak limiter** links both channels with immediate sample-peak gain reduction followed by adjustable release. Input gain drives the limiter. It does not measure intersample peaks or guarantee a decoded MP3 ceiling. Leave headroom for encoding.

The rack starts off. Adjusting a slider activates that processor. Use Bypass rack for comparison, then turn bypass off before exporting if you want the processing included. Save retains settings and bypass state in the project. Master full song remeasures the processed signal against the loudness target. Check the meters for excessive reduction. Playback uses an AudioWorklet with a legacy Web Audio fallback. Offline renders apply the same algorithm to PCM. External VST/AU plug-in loading is not supported.

### Choosing a mastering preset

Open **Mastering plug-ins** and choose a **Rack preset** above the four cards. Transparent is a gentle starting point. Try Pop vocals, Smooth R&B or Gospel & choir for vocals, Afrobeats or House & EDM for percussion, Hip-hop & 808 for bass, Rock & live for drums, Acoustic for sparse arrangements, and Spoken word for speech. Each card also has six independent presets. Loading one changes that card only and enables processing. Presets leave your reference EQ, manual cleanup and loudness target in place.

Use **Capture rack** to remember the current settings, choose another preset, and press **Swap** to alternate between them. The first preset choice automatically captures the previous rack if there is no comparison yet. Both settings are saved in .studio projects. Playback comparisons are not loudness matched. Listen at a consistent perceived level and check the loudest section before exporting. If the rack sounds too compressed, raise the compressor threshold or lower limiter input gain. Use **Master full song** to remeasure the mix after changing presets.

### Final processing and delivery

Open **Master → Final processing** below the plug-in rack or visit `/#finishing`. Apply source suggestions uses measured audio to choose starting settings. Expand each processor to enable or refine multiband compression, dynamic EQ, resonance suppression and mid/side EQ. Play live monitors the enabled chain. Live resonance detection searches a rolling 4096-sample window every 250 ms. Exports use a whole-song spectrum and a final true-peak correction pass. The streaming limiter uses a sliding maximum and the offline limiter can plan gain changes backwards. Always audition the final render.

Compare the original, reference, master and decoded MP3 at matched levels. Matching attenuates playback to the quietest integrated level and leaves exports unchanged. Switching keeps elapsed time where possible. Different arrangements and codec delays can affect alignment. Check momentary (400 ms), short-term (3 s), integrated loudness and loudness range. True peak and loudness are estimates. Verify the delivered file independently for specification-critical releases.

Choose 16-bit or 24-bit PCM with optional TPDF dither, or 32-bit float WAV, up to 96 kHz. Increasing the rate cannot restore missing source detail. Check the MP3 preview for new peaks after encoding before distributing a lossy version.

### Six-band compressor

Open **Master → Final processing → Multiband compression** and choose **Enable**, then **Play live**. X1–X5 set the five ordered crossover frequencies in Hz. Defaults are 60, 250, 1000, 4000 and 9000. Adjacent bands overlap through gentle complementary filters. Drag threshold, ratio, attack, release and trim independently. Solo multiple bands to hear them together. Mute takes precedence over solo. Clear solo / mute restores full monitoring. These two switches are temporary and excluded from export. Bypass removes compression and trim for that band in playback and export.

The spectrum follows live output and rendered master playback. Needles show gain reduction before trim, with numeric readouts beyond the 20 dB dial. Render master to include all finishing stages. The rendered preview follows the stored gain history when seeking. Stopped meters show the last render's peak reduction. Older three-band project settings map each band to a pair of new bands, so check your sound before exporting.

### Precision controls and comparison

**Adjust 10-band EQ** opens the reference EQ. Linear-phase mode replaces just those ten filters with a symmetric FIR. It adds approximately 85–93 ms of monitoring latency at standard rates and may produce pre-ringing. Export compensates the FIR delay. Saturation and soft clipping support 1×, 2× and 4× processing. True-peak detection separately offers 4×, 8× and 16× sinc interpolation. Higher settings cost CPU. Lower them if playback breaks up. The audition meters use a fixed 4× estimate.

Enable the multiband processor and adjust Width on each band. Zero sums the band to mono, 100% preserves its image and 200% doubles the side signal. Check mono compatibility after widening. Source, live and master diagnostics count samples reaching full scale and runs of four or more nearly identical high-level samples. They flag correlation below −0.2 in active 400 ms windows. Times are relative to the analyzed audio or the start of live monitoring. These checks can miss audible distortion or flag intentional effects.

For an independent comparison, export the same mix through the other processor with matching start, duration and sample rate. Render in Studio Player, then open **Blind A/B** under Source analysis. Select one external master at a time. The player rejects duration differences over 100 ms but cannot verify alignment. The two synchronized streams use fixed, loudness-matched gain. Listen to A and B at the same passages, record your preference or a tie, then reveal the identities. Repeat with randomized assignment. Use separate trials for Ozone and FabFilter and document versions, presets, targets and listening conditions. No commercial plug-ins or example commercial masters are bundled.

### Adaptive mastering presets

Open **Master → Adaptive mastering presets** below the upload controls. Select Wide Dynamics, Bass Focus, Gospel Power, Warm Body, Afro Presence or Roots Bass to preview a plan based on your source. Apply & render replaces the processing chain, retains the frequency cleanup controls and measures the result. Undo master restores the previous chain.

The profiles use rounded spectral energy, stereo side-to-mid ratio and peak-to-loudness measurements. No reference audio is included. The engine limits EQ boosts to 3 dB (1 dB in the lowest band), uses a −1.2 dBTP ceiling with 8× detection and leaves mono sources mono. Roots Bass emphasizes the low end and targets −12.9 LUFS by default to allow for the reference’s +1.5 dBTP peak. Its measured −10.2 LUFS option may require more limiting. Gospel Power defaults to −10 LUFS and Warm Body to −14 LUFS. Use measured reference loudness restores the original level targets except for Afro Presence. Its reference exceeded full scale by 5.4 dB. The preset targets −11.2 LUFS to retain approximately 10 dB of peak-to-loudness difference at the −1.2 dBTP ceiling. Results depend on the source.

## Mastering workbench

In Master, scan the full mix and audition the flagged passages. The assistant uses spectral heuristics and measured reference profiles. Check the recommendations by ear before applying them. Drag EQ points to adjust frequency and gain. Compare the normalized spectrum with the rendered master and use the vectorscope during playback. Signature processors include digital valve and tape models. Center clarity affects instruments as well as voices.

Run `node bench.mjs` for the stereo monitoring DSP stress test at 48 kHz with 128-frame blocks. This measures throughput in Node, excluding browser scheduling and device latency.
