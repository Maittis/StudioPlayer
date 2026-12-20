#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
tools=${BUILD_TOOLS:-${ANDROID_HOME:-}/build-tools/35.0.0}
jar=${ANDROID_JAR:-${ANDROID_HOME:-}/platforms/android-35/android.jar}
mkdir -p build
work=$(mktemp -d "$PWD/build/android.XXXXXX")
mkdir -p "$work/classes" "$work/assets"
cp -R dist/NOTICE.txt dist/index.html dist/assets "$work/assets/"
"$tools/aapt" package -f -M android/AndroidManifest.xml -S android/res -I "$jar" -A "$work/assets" -F "$work/app.apk"
if [ -n "${ECJ:-}" ]; then
 java -jar "$ECJ" -8 -proc:none -classpath "$jar" -d "$work/classes" android/Studio.java
else
 javac --release 8 -classpath "$jar" -d "$work/classes" android/Studio.java
fi
"$tools/d8" --lib "$jar" --min-api 29 --output "$work" "$work"/classes/pro/studioplayer/app/*.class
(cd "$work" && zip -q app.apk classes.dex)
"$tools/zipalign" -f 4 "$work/app.apk" "$work/aligned.apk"
if [ -n "${SIGNING_DIR:-}" ]; then
  "$tools/apksigner" sign --ks "$SIGNING_DIR/studio-release.p12" --ks-key-alias studio --ks-pass "file:$SIGNING_DIR/store-password.txt" --out build/StudioPlayer.apk "$work/aligned.apk"
  "$tools/apksigner" verify --print-certs build/StudioPlayer.apk | grep -F "certificate SHA-256 digest: 2ebeb3837cf105decf7d9ec90d87d34b83dbe618f1080fc2d67709cd397a43e5"
else
if [ ! -e build/debug.jks ]; then
 keytool -genkeypair -keystore build/debug.jks -storepass android -alias debug -keypass android -keyalg RSA -keysize 2048 -validity 3650 -dname "CN=Studio Player Development"
fi
"$tools/apksigner" sign --ks build/debug.jks --ks-pass pass:android --out build/StudioPlayer.apk "$work/aligned.apk"
fi
"$tools/apksigner" verify --verbose build/StudioPlayer.apk
"$tools/aapt" dump badging build/StudioPlayer.apk | grep -F "icon='res/mipmap-anydpi-v26/studio.xml'"
