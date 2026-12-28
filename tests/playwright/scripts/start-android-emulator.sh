#!/usr/bin/env bash
# Starts an Android emulator on a Linux runner with KVM, for the Android tests (*.android.spec.ts).
#
#   newest    The newest Android with the Chromium that was built last, months before that version of Chrome comes out.
#   older     An older Android with the Chrome it came with. Every week another one of the list below.
#   <number>  This Android with the Chrome it came with, such as 35 or 38.0-beta2.
set -euo pipefail

# 34 has Chrome 113 and 35 has Chrome 124. Android 33 has Chrome 101, which does not know interactive-widget yet.
older_versions=(34 35)
browser=com.android.chrome

sdkmanager=$(find "$ANDROID_HOME/cmdline-tools" -name sdkmanager -path '*/bin/*' | sort -V | tail -n1)
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$(dirname "$sdkmanager"):$PATH"

# The servers of Google sometimes do not answer
retry() {
    "$@" || { sleep 20; "$@"; } || { sleep 60; "$@"; }
}

images=$(retry sdkmanager --list)

case "$1" in
    newest)
        # Skips the previews, such as android-38.0-beta1
        version=$(grep -oE 'system-images;android-[0-9.]+;google_apis(_ps16k)?;x86_64' <<<"$images" | cut -d';' -f2 | sort -uV | tail -n1)
        version=${version#android-}
        ;;
    older)
        week=$(date +%V)
        version=${older_versions[$((10#$week % ${#older_versions[@]}))]}
        ;;
    *)
        version=$1
        ;;
esac

image="system-images;android-$version;google_apis;x86_64"
if ! grep -qF "$image" <<<"$images"; then
    # The only one for some versions
    image="system-images;android-$version;google_apis_ps16k;x86_64"
fi
echo "Installing $image"
# The licenses are already accepted on the runners of GitHub
retry sdkmanager --install "$image" emulator platform-tools </dev/null

# The emulator and avdmanager do not agree about the default folder on every runner
export ANDROID_AVD_HOME="${RUNNER_TEMP:-/tmp}/avd"
mkdir -p "$ANDROID_AVD_HOME"
echo no | avdmanager create avd --force --name playwright --package "$image" --device pixel_7

sudo chmod 666 /dev/kvm
log="${RUNNER_TEMP:-/tmp}/android-emulator.log"
nohup emulator -avd playwright -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -memory 4096 >"$log" 2>&1 &

echo 'Waiting for Android'
if ! timeout 300 bash -c 'adb wait-for-device; until [ "$(adb shell getprop sys.boot_completed | tr -d "\r")" = 1 ]; do sleep 2; done'; then
    cat "$log"
    exit 1
fi

if [ "$1" = newest ]; then
    # Made for large screens, but it works the same on a phone. The builds for phones are ARM only, and crash in an emulator
    # that has to translate them.
    snapshots=https://commondatastorage.googleapis.com/chromium-browser-snapshots/AndroidDesktop_x64
    revision=$(curl -fsS --retry 3 "$snapshots/LAST_CHANGE")
    folder=$(mktemp -d)
    curl -fsSL --retry 3 -o "$folder/chromium.zip" "$snapshots/$revision/chrome-android-desktop.zip"
    unzip -q -j "$folder/chromium.zip" '*/ChromePublic.apk' -d "$folder"
    adb install -r --no-incremental "$folder/ChromePublic.apk"
    browser=org.chromium.chrome
fi

package=$(adb shell dumpsys package "$browser")
description="Android $version with $browser $(grep -m1 -oE 'versionName=[0-9.]+' <<<"$package" | cut -d= -f2)"
echo "$description"
echo "$description" >>"${GITHUB_STEP_SUMMARY:-/dev/null}"
echo "PLAYWRIGHT_PHONE_NAME=$description" >>"${GITHUB_ENV:-/dev/null}"
echo "PLAYWRIGHT_ANDROID_BROWSER=$browser" >>"${GITHUB_ENV:-/dev/null}"
