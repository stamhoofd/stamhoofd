#!/usr/bin/env bash
# Creates and starts a new iPhone in the iOS simulator, for the iOS tests (*.ios.spec.ts).
#
#   newest     The newest iOS that is installed.
#   <version>  This iOS, such as 18.5.
set -euo pipefail

simulator=$(xcrun simctl list runtimes --json | python3 -c '
import json, sys
wanted = sys.argv[1]
number = lambda version: [int(part) for part in version.split(".")]
runtimes = [runtime for runtime in json.load(sys.stdin)["runtimes"] if runtime["platform"] == "iOS" and runtime["isAvailable"]]
found = [runtime for runtime in runtimes if wanted == "newest" or runtime["version"] == wanted or runtime["version"].startswith(wanted + ".")]
for runtime in sorted(found, key=lambda runtime: number(runtime["version"]), reverse=True):
    # The normal model, such as iPhone 17: not a Pro, Plus or Duo. Some versions only support the Duo.
    phones = [phone for phone in runtime["supportedDeviceTypes"] if phone["name"].replace("iPhone ", "").isdigit()]
    if phones:
        phone = max(phones, key=lambda phone: int(phone["name"].replace("iPhone ", "")))
        print(runtime["identifier"], phone["identifier"], runtime["version"], phone["name"], sep="\t")
        break
else:
    names = ", ".join(runtime["version"] for runtime in runtimes)
    sys.exit(f"iOS {wanted} is not installed, only {names}")
' "$1")
IFS=$'\t' read -r runtime type version name <<<"$simulator"

if [ -n "${CI:-}" ]; then
    # Spotlight would index all files of the new iPhone
    sudo mdutil -a -i off >/dev/null
fi

# A new one, so nothing of an earlier run can be different
device=$(xcrun simctl create 'Stamhoofd Playwright' "$type" "$runtime")
echo "Starting $name with iOS $version ($device)"
xcrun simctl boot "$device"
xcrun simctl bootstatus "$device" >/dev/null
# Safari has no flag to ignore certificate errors
xcrun simctl keychain "$device" add-root-cert "$HOME/Library/Application Support/Caddy/pki/authorities/local/root.crt"

# Explains how to swipe over the keyboard, in the place of the keyboard
xcrun simctl spawn "$device" defaults write com.apple.keyboard.preferences DidShowContinuousPathIntroduction -bool true
# The keyboard of the Mac would hide the one on the screen
xcrun simctl spawn "$device" defaults write com.apple.keyboard.preferences AutomaticMinimizationEnabled -bool false
# These change what the test typed
for setting in KeyboardAutocorrection KeyboardAutocapitalization KeyboardPrediction KeyboardPeriodShortcut SmartPunctuationEnabled; do
    xcrun simctl spawn "$device" defaults write com.apple.Preferences "$setting" -bool false
    xcrun simctl spawn "$device" defaults write com.apple.keyboard.preferences "$setting" -bool false
done

if [ -n "${CI:-}" ]; then
    # Push notifications, photos and widgets keep the runner busy for more than 15 minutes, and do nothing for the tests
    for service in apsd mediaanalysisd photoanalysisd chronod; do
        for action in disable bootout; do
            xcrun simctl spawn "$device" launchctl "$action" "user/foreground/com.apple.$service" || echo "Could not $action $service"
        done
    done

    # Safari is too slow to test until the new iPhone is ready. The load average of macOS stays high for a lot longer.
    echo 'Waiting until the simulator is ready'
    calm=0
    end=$((SECONDS + 15 * 60))
    while [ "$calm" -lt 2 ] && [ "$SECONDS" -lt "$end" ]; do
        idle=$(top -l 2 -s 10 -n 0 | awk '/^CPU usage/ { idle = int($7) } END { print idle }')
        [ "$idle" -ge 30 ] && calm=$((calm + 1)) || calm=0
        echo "$(date +%T) ${idle}% idle"
    done
fi

echo "$name with iOS $version" >>"${GITHUB_STEP_SUMMARY:-/dev/null}"
echo "PLAYWRIGHT_PHONE_NAME=$name with iOS $version" >>"${GITHUB_ENV:-/dev/null}"
echo "PLAYWRIGHT_IOS_DEVICE=$device" | tee -a "${GITHUB_ENV:-/dev/null}"
