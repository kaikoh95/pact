#!/bin/bash
# mac/install.sh [app]: moves a finished build to /Applications/Pact.app. The build is mac/dist/Pact.app when left
# out, so run mac/build.sh first. For tests only, PACT_APPS names another folder to install into.
# Nothing is changed before the build, the folder and what is already there have been looked at, and there is a whole
# Pact.app at every moment if there was one before. What a cut-short run leaves behind, the next one puts right.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd -P)"
given="${1:-$here/dist/Pact.app}"
apps="${PACT_APPS:-/Applications}"

stop() { echo "$1" >&2; exit 1; }
sound() { /usr/bin/codesign --verify --strict --deep "$1" 2>/dev/null; }
identifier() { /usr/bin/plutil -extract CFBundleIdentifier raw -o - "$1/Contents/Info.plist" 2>/dev/null; }
there() { [[ -e "$1" || -L "$1" ]]; }

# The build. It is removed at the end, so it has to be Pact and nothing else.
build_first="Build it first: pnpm build && mac/build.sh"
[[ -d "$given" ]] || stop "$build_first"
app="$(cd "$given" && pwd -P)"
sound "$app" && [[ "$(identifier "$app")" == io.kaikoh.pact ]] || stop "$build_first"
[[ "$app" != */dist/trial/Pact.app ]] || stop "The trial build is never installed."

[[ -d "$apps" && -w "$apps" ]] || stop "You need to be an administrator of this Mac to put an app into $apps."
folder="$(cd "$apps" && pwd -P)"
installed="$folder/Pact.app"
new="$folder/.Pact-new.app"
old="$folder/.Pact-old.app"
for one in "$installed" "$new" "$old"; do
  [[ ! "$app" -ef "$one" ]] || stop "That is the Pact already in $apps, not a new build."
done

# What a cut-short run left.
remove() { /bin/rm -rf "$1" 2>/dev/null || stop "$1 couldn't be removed. Move it to the Trash, then run this again."; }
remove "$new"
if there "$old"; then
  if there "$installed"; then remove "$old"; else /bin/mv "$old" "$installed"; fi
fi

# Whether a program inside this app is running. Which program each process runs: lsof knows it for this person's own,
# whatever the process calls itself, and ps names the others'. Nothing is asked to quit: that would make macOS ask
# for a permission.
open_in() {
  { /usr/sbin/lsof -w -d txt -Fn 2>/dev/null || true; /bin/ps -axww -o comm= || true; } |
    PACT_INSIDE="$1/" /usr/bin/awk '
      BEGIN { inside = ENVIRON["PACT_INSIDE"] }
      /^p[0-9]+$/ { program = 1; next }
      index($0, inside) == 1 { found = 1 }
      /^n/ { if (program && index($0, "n" inside) == 1) found = 1; program = 0 }
      END { if (found) print "yes" }'
}
# The build is taken away at the end, which it mustn't be under a Pact that runs from it.
[[ -z "$(open_in "$app")" ]] || stop "Pact is open from this build. Quit it, then run this again."

replaces=""
if there "$installed"; then
  replaces=yes
  [[ ! -L "$installed" && -d "$installed" && "$(identifier "$installed")" == io.kaikoh.pact ]] ||
    stop "Something else called Pact.app is in $apps. Move it away first."
  if [[ -n "$(open_in "$installed")" ]]; then
    # A note in Pact's own folder that an update waits. While a job runs, Pact then asks its person, at the Mac and in
    # their own paired browsers, whether to stop it and update. A yes stops the job and closes Pact. Not when tried.
    home="$HOME/Library/Application Support/Pact"
    if [[ -z "${PACT_APPS:-}" && -d "$home" ]]; then /usr/bin/touch "$home/update-waiting" 2>/dev/null || true; fi
    stop "Pact is open. Quit it, then run this again. If a job is running, Pact asks you first, also in your own paired browser."
  fi
  "$here/meets.sh" "$installed" "$app" 2>/dev/null ||
    stop "This build is signed differently from the Pact in $apps, so macOS would ask for its two switches again. If you want it all the same, move $apps/Pact.app to the Trash first."
fi

# Whatever ends the run from here on, the app that was there is back under its name and no copy is left.
tidy() {
  if there "$old" && ! there "$installed"; then /bin/mv "$old" "$installed"; fi
  /bin/rm -rf "$folder/.Pact-new.app"
}
trap tidy EXIT
trap 'exit 1' HUP INT TERM

/usr/bin/ditto "$app" "$new" 2>/dev/null || stop "Pact couldn't be copied to $apps, so nothing was changed."
sound "$new" && /usr/bin/diff -rq "$app" "$new" >/dev/null 2>&1 ||
  stop "The copy in $apps isn't the same as the build, so nothing was changed."

cant="Pact couldn't be put into $apps, so nothing was changed."
if [[ -n "$replaces" ]]; then /bin/mv "$installed" "$old" 2>/dev/null || stop "$cant"; fi
/bin/mv "$new" "$installed" 2>/dev/null || stop "$cant"

if ! sound "$installed"; then
  /bin/mv "$installed" "$new"
  [[ -z "$replaces" ]] && stop "The new Pact was damaged once it was in $apps, so it was taken away again."
  stop "The new Pact was damaged once it was in $apps, so the one that was there is back."
fi
# Should the old one not go, the next run says so.
/bin/rm -rf "$folder/.Pact-old.app" 2>/dev/null || true
# Two apps with one name and one identifier, and macOS opens either.
/bin/rm -rf "$app" 2>/dev/null || stop "Pact is in $apps, but the build is still at $app: move it to the Trash."

[[ -n "${PACT_APPS:-}" ]] || /bin/rm -f "$HOME/Library/Application Support/Pact/update-waiting" 2>/dev/null || true
echo "Pact is in $apps."
[[ -n "$replaces" ]] || echo "Open it from there. It asks for two switches in System Settings: to see the screen, and to click and type."
