#!/bin/bash
# update.sh <folder> <home> <app>: what Pact starts, apart from itself, once its person said yes to a newer Pact and
# the download was looked at (service/src/update.ts).
# mac/pack.mjs puts this, install.sh and meets.sh into the app, under Resources/update.
set -u
folder="${1:-}" home="${2:-}" app="${3:-}"
[[ -n "$folder" && -n "$home" && -n "$app" && -d "$folder" && -d "$home" ]] || exit 1
# Only a folder of one try, under Pact's own, is ever taken away.
case "$folder" in "$home"/update/?*) ;; *) exit 1 ;; esac
case "$folder" in *..*) exit 1 ;; esac
case "$app" in "$folder"/new/Pact.app) ;; *) exit 1 ;; esac

code=0
"$folder/install.sh" "$app" > "$folder/said" 2>&1 || code=$?
/bin/echo "$code" > "$home/update-result" 2>/dev/null || true
cd / && /bin/rm -rf "$folder"
exit "$code"
