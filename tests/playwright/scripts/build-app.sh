#!/usr/bin/env bash
# Builds our own app for an emulator or simulator, for the tests of the app (*.android-app.spec.ts and *.ios-app.spec.ts).
# The shared packages have to be built already. The app only works in these tests: they tell it where the backend is.
#
#   build-app.sh android|ios
set -euo pipefail

platform=${1:-}
case "$platform" in
    android)
        # Capacitor needs this version, and the runners of GitHub use an older one
        export JAVA_HOME="${JAVA_HOME_21_X64:-${JAVA_HOME:?Set JAVA_HOME to Java 21, such as the one of Android Studio}}"
        ;;
    ios) ;;
    *)
        echo "Usage: $0 android|ios" >&2
        exit 1
        ;;
esac

cd "$(dirname "$0")/../../../frontend/app/mobile"
pnpm run build:playwright

if [ "$platform" = android ]; then
    pnpm exec cap sync android
    (cd android && ./gradlew --quiet assembleDebug)
    echo "PLAYWRIGHT_ANDROID_APP=$PWD/android/app/build/outputs/apk/debug/app-debug.apk"
else
    pnpm exec cap copy ios
    # Ends with an error when the build fails, and is otherwise silent
    xcodebuild build -quiet -project ios/App/App.xcodeproj -scheme App -configuration Debug -sdk iphonesimulator \
        -destination 'generic/platform=iOS Simulator' -derivedDataPath ios/App/build CODE_SIGNING_ALLOWED=NO
    echo "PLAYWRIGHT_IOS_APP=$PWD/ios/App/build/Build/Products/Debug-iphonesimulator/App.app"
fi
