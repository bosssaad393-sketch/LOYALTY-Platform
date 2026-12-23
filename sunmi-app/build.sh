#!/usr/bin/env bash
# Builds orbyn-device.apk with the Android command-line tools only (no Gradle, no Android Studio).
# Needs: a JDK 17 in $JAVA_HOME, the Android SDK in $ANDROID_SDK (platforms;android-34, build-tools;34.0.0),
# a signing keystore in $KEYSTORE with its password in the file $KEYSTORE_PASS_FILE, and $JSON_JAR (org.json, tests only).
# The SAME keystore must sign every later version, or the device refuses the update.
set -euo pipefail
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL="*" # Git Bash on Windows must not rewrite the ; in a classpath
cd "$(dirname "$0")"
BT="$ANDROID_SDK/build-tools/34.0.0"; JAR="$ANDROID_SDK/platforms/android-34/android.jar"; J="$JAVA_HOME/bin"
rm -rf out && mkdir -p out/gen/co/orbyn/device out/classes out/test out/dex
# What the setup screen starts with for this venue (addresses only, never a key).
printf 'package co.orbyn.device;\nfinal class Defaults { static final String SITE = "%s", FOOD = "%s", BAR = "%s"; }\n' "${DEFAULT_SITE:-}" "${DEFAULT_FOOD:-}" "${DEFAULT_BAR:-}" > out/gen/co/orbyn/device/Defaults.java
"$J/javac" -encoding UTF-8 -nowarn -d out/test -cp "$JSON_JAR" src/co/orbyn/device/Tickets.java src/co/orbyn/device/Jobs.java src/co/orbyn/device/Lan.java test/TicketsTest.java test/JobsTest.java
"$J/java" -cp "out/test;$JSON_JAR" co.orbyn.device.TicketsTest
"$J/java" -cp "out/test;$JSON_JAR" co.orbyn.device.JobsTest
"$BT/aapt2" compile --dir res -o out/res.zip
"$BT/aapt2" link -o out/base.apk -I "$JAR" --manifest AndroidManifest.xml --java out/gen out/res.zip
"$J/javac" -encoding UTF-8 -nowarn -source 8 -target 8 -cp "$JAR" -d out/classes out/gen/co/orbyn/device/*.java src/co/orbyn/device/*.java
"$J/java" -cp "$BT/lib/d8.jar" com.android.tools.r8.D8 --min-api 22 --lib "$JAR" --output out/dex $(find out/classes -name '*.class')
(cd out/dex && "$J/jar" uf ../base.apk classes.dex)
"$BT/zipalign" -f 4 out/base.apk out/aligned.apk
"$J/java" -jar "$BT/lib/apksigner.jar" sign --ks "$KEYSTORE" --ks-pass "file:$KEYSTORE_PASS_FILE" --out out/orbyn-device.apk out/aligned.apk
"$J/java" -jar "$BT/lib/apksigner.jar" verify --print-certs out/orbyn-device.apk | head -2
ls -l out/orbyn-device.apk
