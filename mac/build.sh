#!/bin/bash
# mac/build.sh [--trial]: builds and signs mac/dist/Pact.app. Run pnpm build first, then mac/install.sh, which puts
# the app in /Applications.
# --trial builds mac/dist/trial/Pact.app, which can be tried without ever coming to the front (see Sources/Pact/Trial.swift).
# The new app is made beside the old one and swapped in at the very end.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd -P)"
repository="$(dirname "$here")"

out="$here/dist"
swift_flags=(--package-path "$here" -c release)
case "${1:-}" in
  "") ;;
  --trial) out="$here/dist/trial"; swift_flags+=(--scratch-path "$here/.build/trial" -Xswiftc -DPACT_TRIAL) ;;
  *) echo "Usage: mac/build.sh [--trial]" >&2; exit 2 ;;
esac

# Node comes along as it is, so it must not lean on libraries that stay behind.
node=""
while IFS= read -r candidate; do
  [[ -x "$candidate" ]] || continue
  [[ "$("$candidate" -p 'process.versions.node.split(".")[0]')" == 25 ]] || continue
  real="$("$candidate" -p 'process.execPath')"
  if otool -L "$real" | tail -n +2 | grep -Eqv '^[[:space:]]+/(usr/lib|System)/'; then continue; fi
  [[ -s "$(dirname "$real")/../LICENSE" ]] || continue
  node="$real"
  break
done < <(if [[ -n "${PACT_NODE:-}" ]]; then echo "$PACT_NODE"; else type -ap node; fi)
[[ -n "$node" ]] || { echo "No Node 25 that uses only the Mac's own libraries and has its LICENSE. Set PACT_NODE to one from nodejs.org." >&2; exit 1; }

stage="$out/.build"
rm -rf "$stage"
app="$stage/Pact.app"
contents="$app/Contents"
resources="$contents/Resources"
mkdir -p "$contents/MacOS" "$resources/licences" "$stage/Pact.iconset" "$stage/home"

# PactVoice is the Mac's ears and mouth, which the service starts. PactClean is the clean window, which the hands start.
for product in Pact PactVoice PactClean; do
  swift build "${swift_flags[@]}" --product "$product"
  cp "$(swift build "${swift_flags[@]}" --show-bin-path)/$product" "$contents/MacOS/$product"
done
cp -X "$node" "$contents/MacOS/node"

for points in 16 32 128 256 512; do
  sips -z $points $points "$here/icon.png" --out "$stage/Pact.iconset/icon_${points}x$points.png" >/dev/null
  sips -z $((points * 2)) $((points * 2)) "$here/icon.png" --out "$stage/Pact.iconset/icon_${points}x$points@2x.png" >/dev/null
done
iconutil -c icns "$stage/Pact.iconset" -o "$resources/Pact.icns"

# pack.mjs also writes Contents/Info.plist, with package.json's version: the only one a release changes.
"$node" "$here/pack.mjs" "$repository" "$resources"
# codesign takes anything beside a binary for code, so the licences live here.
cp "$(dirname "$node")/../LICENSE" "$resources/licences/Node-LICENSE.txt"
cp "$here/THIRD-PARTY.md" "$resources/licences/THIRD-PARTY.md"
cp "$repository/NOTICE.md" "$resources/licences/NOTICE.md"
cp "$repository/site/public/assets/figtree-OFL.txt" "$resources/licences/figtree-OFL.txt"

"$here/sign.sh" "$app"

# What macOS reads as the app's version is what the packed service says, or the build stops.
plist_version="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$contents/Info.plist")"
pack_version="$("$contents/MacOS/node" -p 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).version' "$resources/package.json")"
[[ -n "$plist_version" && "$plist_version" == "$pack_version" ]] || { echo "The app says two versions: Info.plist $plist_version, package.json $pack_version." >&2; exit 1; }

# The service starts from what was packed, with Node as it is now signed, or the build stops: a package or a
# right left behind would only show later.
said="$(printf '{"secret":"only-to-see-that-it-starts"}\n' | PACT_HOME="$stage/home" "$contents/MacOS/node" --disable-sigusr1 --no-global-search-paths "$resources/service/src/main.ts" --app)" || true
[[ "$said" == *'"ready"'* ]] || { echo "The packed service doesn't start." >&2; exit 1; }

"$contents/MacOS/node" --disable-sigusr1 --no-global-search-paths --experimental-import-meta-resolve "$here/check-native.mjs" "$resources"

# macOS goes by the app's requirement: a new app has to meet the old one's, or the permissions are lost.
if [[ -d "$out/Pact.app" ]]; then
  if ! "$here/meets.sh" "$out/Pact.app" "$app"; then
    echo "The new app doesn't meet the old one's requirement, so macOS would ask for its permissions again. The old app stays; the new one is at $app." >&2
    exit 1
  fi
  mv "$out/Pact.app" "$stage/old.app"
fi
mv "$app" "$out/Pact.app"
rm -rf "$stage"
echo "$out/Pact.app"
