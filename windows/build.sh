#!/bin/bash
set -eu
cd "$(dirname "$0")"
mkdir -p ../build dist
cp ../dist/NOTICE.txt ../dist/index.html dist/
cp -R ../dist/assets dist/
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags="-H windowsgui -s -w" -o ../build/StudioPlayer.exe .
