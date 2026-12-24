#!/usr/bin/env bash
# Builds orbyn-events.apk (package co.orbyn.events: it sits beside the restaurant's Orbyn app, it does not replace it).
# Needs JAVA_HOME (JDK 17), ANDROID_SDK (platforms;android-34, build-tools;34.0.0), KEYSTORE and KEYSTORE_PASS_FILE.
# SITE = the address the sales are sent to; the pages themselves are inside the app. ROLLDOWN: see pages.mjs. The same keystore must sign every later version, with a higher versionCode.
set -euo pipefail
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL="*"
cd "$(dirname "$0")"
BT="$ANDROID_SDK/build-tools/34.0.0"; JAR="$ANDROID_SDK/platforms/android-34/android.jar"; J="$JAVA_HOME/bin"
[[ "${SITE:-}" == https://* ]] || { echo "SITE must be an https address"; exit 1; }
[[ -f "${ROLLDOWN:-}" ]] || { echo "ROLLDOWN must be the path of rolldown's index.mjs"; exit 1; }
rm -rf out && mkdir -p out/gen/co/orbyn/events out/classes out/dex
node pages.mjs out/assets
printf 'package co.orbyn.events;\nfinal class Defaults { static final String SITE = "%s"; }\n' "$SITE" > out/gen/co/orbyn/events/Defaults.java
"$BT/aapt2" compile --dir res -o out/res.zip
"$BT/aapt2" link -o out/base.apk -I "$JAR" --manifest AndroidManifest.xml --java out/gen out/res.zip
"$J/javac" -encoding UTF-8 -nowarn -source 8 -target 8 -cp "$JAR" -d out/classes out/gen/co/orbyn/events/*.java src/co/orbyn/events/*.java
"$J/java" -cp "$BT/lib/d8.jar" com.android.tools.r8.D8 --min-api 22 --lib "$JAR" --output out/dex $(find out/classes -name '*.class')
(cd out/dex && "$J/jar" uf ../base.apk classes.dex)
(cd out && "$J/jar" uf base.apk assets) # not aapt2 -A: on Windows it writes fonts\x.ttf, which Android does not find
"$BT/zipalign" -f 4 out/base.apk out/aligned.apk
"$J/java" -jar "$BT/lib/apksigner.jar" sign --ks "$KEYSTORE" --ks-pass "file:$KEYSTORE_PASS_FILE" --out out/orbyn-events.apk out/aligned.apk
"$J/java" -jar "$BT/lib/apksigner.jar" verify --print-certs out/orbyn-events.apk | head -2
"$BT/aapt2" dump badging out/orbyn-events.apk | grep -E "^package|application-label:"
ls -l out/orbyn-events.apk
