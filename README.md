# Studio Player Pro

Run with Node 24 using `npm ci`, then `npm run dev`. Microphone and Web MIDI require localhost or HTTPS. Use a current Chromium browser. The first session is a synthesized four-part beat. Choose New to start empty.

- Select an arrangement row to edit it. Click a waveform to seek. M and S mute and solo. Change Start sec to move audio. Import multiple stems at the playhead.
- Choose the requested input count before recording. Each exposed channel becomes a mono PCM track when you finish. Browser and driver constraints can reduce the count. Use headphones. Measure and adjust overdub alignment manually for device latency.
- Set BPM before adding a pattern. Add 4 bars prints the grid at that tempo. Existing clips retain their timing. Capture notes prints the triangle instrument from MIDI or the screen keyboard to audio.
- Tune mono uses the first channel, autocorrelation and overlap-add correction to the nearest equal-tempered semitone. Use isolated vocals, not full mixes. Save a copy before processing.
- Mix bus prompts use the listed local keywords. Match reference replaces bus settings using three relative energy bands and RMS gain. Adjust Match % and click Apply blend to recompute from the unmastered mix. The reference profile lasts until the project closes. Check headroom before export. Analysis displays the downmixed signal, not true peak or integrated LUFS.
- Save downloads a .studio project with PCM audio and mixer settings. Work is held in memory until saved. Large projects and MP3 encoding can exhaust mobile memory. Open trusted project files only.

## Tests and packaging

Run `npm test`, then `npm run build` and `npm run smoke` (set CHROME to a Chromium executable). Browser automation uses Chromium's test microphone. The web build alone does not package native downloads.

For a complete site, use Linux with Go 1.24.4+, JDK 17, zip, Android SDK platform 35 and build tools 35.0.0. Set ANDROID_HOME and run `bash package-site.sh`. Alternatively set BUILD_TOOLS, ANDROID_JAR and ECJ to the build tools directory, android.jar and Eclipse compiler JAR. Serve dist over HTTPS. The Windows x64 portable executable needs WebView2. The Android 10+ APK uses a local development key. Fresh CI runners generate new keys, so save projects before uninstalling older builds. Use stable private signing keys for production.

GitHub Actions tests and packages the site on pushes and PRs. For deployment to an existing Vercel project configure repository variables VERCEL_ORG_ID and VERCEL_PROJECT_ID and secret VERCEL_TOKEN. Main branch runs then deploy the prebuilt output. The prebuilt site includes both installers under /downloads/ and SHA256SUMS. The CLI alternative after linking the project is `vercel deploy --prebuilt --prod`.

MP3 encoding uses @breezystack/lamejs under LGPL. See public/NOTICE.txt. To replace it, install a compatible version and rebuild the site and wrappers.

## Mastering

Use Mastering in the header to jump to the stereo bus. Choose a preset or combine local prompt keywords. Bypass compares the original mix during playback and always leaves export processing enabled. Width scales the stereo side signal. A mono source stays mono. Soft clip applies a nonlinear knee before the selected sample ceiling. It cannot guarantee intersample or post-MP3 true peaks.

Analyze mix renders the full master, measuring gated K-weighted integrated loudness, sample peak, RMS and stereo correlation. Master to target enables soft clipping and iterates gain up to four renders. Check the actual result. Extreme targets can exceed available gain or cause distortion. The target labels are starting points. Undo master restores one previous adjustment. Save the project to retain processing settings.
