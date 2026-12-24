#!/bin/bash
# mac/meets.sh <old app> <new app>: does the new one meet the old one's designated requirement? macOS gives its
# permissions to whoever meets it, so an app that takes another's place has to. mac/build.sh and mac/install.sh ask.
set -euo pipefail
requirement="$(/usr/bin/codesign -d -r- "$1" 2>/dev/null | /usr/bin/sed -n 's/^designated => //p')"
[[ -n "$requirement" ]] && /usr/bin/codesign --verify -R="$requirement" "$2"
