#!/bin/bash
set -euo pipefail
project_root="$(cd "$(dirname "$0")/.." && pwd)"
if [ -z "${DEVELOPER_DIR:-}" ] && [ -d /Applications/Xcode.app/Contents/Developer ]; then
  export DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer
fi
if xcrun --find safari-web-extension-packager >/dev/null 2>&1; then
  packager=safari-web-extension-packager
elif xcrun --find safari-web-extension-converter >/dev/null 2>&1; then
  packager=safari-web-extension-converter
else
  echo 'Full Xcode is needed to create a signed Safari app project.' >&2
  echo 'Safari 27 can load extension/ directly: Settings > Developer > Add Temporary Extension.' >&2
  echo 'To package an app, install Xcode, select it with xcode-select, and run this command again.' >&2
  exit 1
fi
xcrun "$packager" "$project_root/extension" \
  --project-location "$project_root/safari-project" \
  --app-name Tempo --bundle-identifier com.akash.tempo \
  --swift --macos-only --no-open --no-prompt
