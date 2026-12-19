#!/bin/bash
set -eu
cd "$(dirname "$0")"
mkdir -p ../build dist
cp ../dist/NOTICE.txt ../dist/index.html dist/
if [ -d dist/assets ]; then mv dist/assets "$(mktemp -d ../build/oldwin.XXXXXX)/assets"; fi
cp -R ../dist/assets dist/
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags="-H windowsgui -s -w" -o ../build/StudioPlayer.exe .
makensis -V2 setup.nsi
