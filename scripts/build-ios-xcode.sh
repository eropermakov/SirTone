#!/usr/bin/env bash
# Archive the iPhone app with Xcode. Run after generating the core and mobile visualizer.
set -euo pipefail
trap 'echo "iOS archive failed at line $LINENO: $BASH_COMMAND" >&2' ERR
repo="$(cd "$(dirname "$0")/.." && pwd)"
archive="${1:?pass an absolute .xcarchive output path}"
build_number="${2:?pass a numeric Xcode build number}"
cd "$repo/apps/mobile-ios"

project_dir=.build/testflight
icons="$project_dir/Assets.xcassets/AppIcon.appiconset"
mkdir -p "$icons"
cp Resources/AppIcon.png "$icons/AppIcon.png"
cat > "$icons/Contents.json" <<'JSON'
{
  "images": [{ "filename": "AppIcon.png", "idiom": "universal", "platform": "ios", "size": "1024x1024" }],
  "info": { "author": "xcode", "version": 1 }
}
JSON
cat > "$project_dir/Assets.xcassets/Contents.json" <<'JSON'
{ "info": { "author": "xcode", "version": 1 } }
JSON

version="$(jq -er .version "$repo/apps/desktop/src-tauri/tauri.conf.json")"
revision="$(git -C "$repo" rev-parse --short=12 HEAD)"
plist="$project_dir/Info.plist"
cp Support/SirTone-Info.plist "$plist"
cp Support/PrivacyInfo.xcprivacy "$project_dir/PrivacyInfo.xcprivacy"
plutil -lint "$project_dir/PrivacyInfo.xcprivacy"
/usr/libexec/PlistBuddy -c 'Add :CFBundleShortVersionString string $(MARKETING_VERSION)' "$plist"
/usr/libexec/PlistBuddy -c 'Add :CFBundleVersion string $(CURRENT_PROJECT_VERSION)' "$plist"
/usr/libexec/PlistBuddy -c "Set :SirToneReleaseChannel beta" "$plist"
/usr/libexec/PlistBuddy -c "Set :SirToneBuildID $version-beta-$revision" "$plist"

# SwiftPM provides the SwiftUI entry point. The Xcode target links that product and packages it.
printf '/* Application entry point is supplied by the SirTone Swift package. */\n' > "$project_dir/Link.c"
cat > "$project_dir/project.yml" <<'YAML'
name: SirTone
options:
  deploymentTarget:
    iOS: "17.0"
packages:
  SirTone:
    path: ../..
targets:
  SirToneDistribution:
    type: application
    platform: iOS
    sources:
      - Link.c
      - Assets.xcassets
      - path: PrivacyInfo.xcprivacy
        buildPhase: resources
    dependencies:
      - package: SirTone
        product: SirTone
    settings:
      base:
        PRODUCT_NAME: SirTone
        PRODUCT_BUNDLE_IDENTIFIER: studio.serkov.sirtone.mobile
        TARGETED_DEVICE_FAMILY: "1"
        INFOPLIST_FILE: Info.plist
        GENERATE_INFOPLIST_FILE: YES
        ASSETCATALOG_COMPILER_APPICON_NAME: AppIcon
schemes:
  SirToneDistribution:
    build:
      targets:
        SirToneDistribution: all
    archive:
      config: Release
YAML

xcodegen generate --spec "$project_dir/project.yml" --project "$project_dir"
xcodebuild -project "$project_dir/SirTone.xcodeproj" -scheme SirToneDistribution -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$archive" CODE_SIGNING_ALLOWED=NO \
  "MARKETING_VERSION=$version" "CURRENT_PROJECT_VERSION=$build_number" archive

app="$archive/Products/Applications/SirTone.app"
test -x "$app/SirTone"
test -f "$app/Assets.car"
plutil -lint "$app/PrivacyInfo.xcprivacy"
test -n "$(find "$app" -type f -name mobile-viz.js -print -quit)"
test -n "$(find "$app" -type f -name Geologica.ttf -print -quit)"
test "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Info.plist")" = studio.serkov.sirtone.mobile
test "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$app/Info.plist")" = "$version"
test "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' "$app/Info.plist")" = "$build_number"
test "$(/usr/libexec/PlistBuddy -c 'Print :ApplicationProperties:ApplicationPath' "$archive/Info.plist")" = Applications/SirTone.app
echo "Verified Xcode archive: studio.serkov.sirtone.mobile $version ($build_number)"
