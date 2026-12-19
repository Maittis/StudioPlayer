#!/bin/bash
set -eu
npm run build
bash windows/build.sh
bash android/build.sh
if [ -n "${SIGNING_DIR:-}" ]; then
  sed -i 's/Development APK/Release-signed APK/' dist/downloads/index.html
fi
cp build/StudioPlayerSetup.exe build/StudioPlayer.{apk,exe} dist/downloads/
(cd dist/downloads && sha256sum StudioPlayerSetup.exe StudioPlayer.apk StudioPlayer.exe > SHA256SUMS)
mkdir -p .vercel/output
printf '%s\n' '{"version":3,"routes":[{"src":"/downloads/?","dest":"/downloads/index.html"},{"handle":"filesystem"}]}' > .vercel/output/config.json
# Replace previous staged output so obsolete application bundles are never published.
if [ -d .vercel/output/static ]; then mv .vercel/output/static "$(mktemp -d build/oldsite.XXXXXX)/static"; fi
cp -R dist/. .vercel/output/static/
node standalone.mjs
python3 release-site.py
