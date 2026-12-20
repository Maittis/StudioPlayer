#!/bin/bash
set -eu
cd "$(dirname "$0")"
mkdir -p ../build dist
cp ../dist/NOTICE.txt ../dist/index.html dist/
if [ -d dist/assets ]; then mv dist/assets "$(mktemp -d ../build/oldwin.XXXXXX)/assets"; fi
cp -R ../dist/assets dist/
go run github.com/akavel/rsrc@v0.10.2 -arch amd64 -ico studio.ico -o studio_windows_amd64.syso
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags="-H windowsgui -s -w" -o ../build/StudioPlayer.exe .
makensis -V2 setup.nsi
# Verify that both packaged executables contain every size of the app icon.
python3 - <<'PY'
from pathlib import Path
from struct import unpack_from

ico = Path("studio.ico").read_bytes()
for name in ("StudioPlayer.exe", "StudioPlayerSetup.exe"):
    binary = Path("../build", name).read_bytes()
    for i in range(unpack_from("<H", ico, 4)[0]):
        size, offset = unpack_from("<II", ico, 14 + i * 16)
        if ico[offset:offset + size] not in binary:
            raise SystemExit(f"{name} is missing icon image {i}")
PY
