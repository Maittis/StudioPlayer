#!/bin/bash
set -eu
npm run build
bash windows/build.sh
bash android/build.sh
cp build/StudioPlayer.{apk,exe} dist/downloads/
(cd dist/downloads && sha256sum StudioPlayer.apk StudioPlayer.exe > SHA256SUMS)
mkdir -p .vercel/output
printf '%s\n' '{"version":3,"routes":[{"src":"/downloads/?","dest":"/downloads/index.html"},{"handle":"filesystem"}]}' > .vercel/output/config.json
cp -R dist/. .vercel/output/static/
node standalone.mjs
