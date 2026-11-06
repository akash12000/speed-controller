#!/bin/bash
# Builds the signed Tempo app with Xcode and installs it in /Applications.
# Usage: scripts/install-safari-app.sh            (signs with the team saved in the project)
#        TEAM_ID=ABCDE12345 scripts/install-safari-app.sh   (signs with another Apple team)
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
project="$root/safari-project/Tempo/Tempo.xcodeproj"
build_dir="$root/build"
destination="/Applications/Tempo.app"

if [ -z "${DEVELOPER_DIR:-}" ] && [ -d /Applications/Xcode.app/Contents/Developer ]; then
  export DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer
fi
if ! xcodebuild -version >/dev/null 2>&1; then
  echo 'Xcode is required. Install it from the App Store, open it once to finish setup, then run this again.' >&2
  exit 1
fi

settings=()
if [ -n "${TEAM_ID:-}" ]; then settings+=("DEVELOPMENT_TEAM=$TEAM_ID"); fi

echo 'Building Tempo with Xcode…'
if ! xcodebuild -quiet -project "$project" -scheme Tempo -configuration Release \
  -destination 'generic/platform=macOS' -derivedDataPath "$build_dir" \
  -allowProvisioningUpdates ${settings[@]+"${settings[@]}"} build; then
  cat >&2 <<'EOF'

Build failed. For a signing error:
  1. Open Xcode > Settings > Accounts and sign in with your Apple ID (a free account works).
  2. Run this again. To sign with a different team than the one saved in the project, pass
     its 10-character ID: TEAM_ID=ABCDE12345 scripts/install-safari-app.sh
EOF
  exit 1
fi

pkill -x Tempo 2>/dev/null || true
rm -rf "$destination"
ditto "$build_dir/Build/Products/Release/Tempo.app" "$destination"
echo "Installed $destination"

# Opening the app once registers the extension with Safari and shows its status.
if [ -z "${NO_OPEN:-}" ]; then open "$destination"; fi
echo 'Next: Safari > Settings > Extensions > turn on Tempo, then allow it on the websites you want.'
