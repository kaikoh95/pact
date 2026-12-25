#!/bin/bash
# mac/install.sh [app]: moves a finished build to /Applications/Pact.app. The build is mac/dist/Pact.app when left
# out, so run mac/build.sh first.
# Nothing is changed before the build, the folder and what is already there have been looked at, and there is a whole
# Pact.app at every moment if there was one before. What a cut-short run leaves behind, the next one puts right.
#
# With Pact open it is one command for the whole update, with nobody at the Mac: it waits for Pact to close by itself,
# puts the new one in, opens it again and looks whether it is well. Pact closes at once when no job runs. With a job
# running its person is asked, at the Mac and in their own paired browser: "Stop and update" stops the job and closes
# Pact, "Later" leaves everything as it was. Nothing is ever made to quit. Should the new Pact not start well, the one
# from before is put back and opened again. Nothing in Pact's own folder is touched but the notes named below.
#
# It ends with: 0 Pact is in, and open and well if it was open before. 1 nothing was changed, and why is said.
# 3 they answered "Later": nothing was changed. 4 the new Pact didn't start well: the one from before is back and open.
# 5 somebody has to look: the last line says what to do.
#
# For tests only: PACT_APPS names another folder to install into, PACT_HOME another folder for the notes (without it
# a test leaves none), and PACT_OPEN a program that opens the app in place of macOS.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd -P)"
given="${1:-$here/dist/Pact.app}"
apps="${PACT_APPS:-/Applications}"

stop() { echo "$1" >&2; exit "${2:-1}"; }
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

# Pact's own folder, for three notes. update-waiting: left here with this run's number among the Mac's programs. Pact
# closes for it by itself, and only for as long as this run lasts. update-later: Pact leaves it when its person says
# "Later". running: Pact's service writes it once it is up, with its own number and where it listens.
home="${PACT_HOME:-$HOME/Library/Application Support/Pact}"
notes=""
if [[ -d "$home" && ( -z "${PACT_APPS:-}" || -n "${PACT_HOME:-}" ) ]]; then notes=yes; fi
waiting=""
wait_for() { /bin/echo "$$" > "$home/update-waiting" 2>/dev/null && waiting=yes; }
no_wait() { if [[ -n "$waiting" ]]; then /bin/rm -f "$home/update-waiting" "$home/update-later" 2>/dev/null || true; waiting=""; fi; }
# Until `$2` holds, for `$1` seconds at most.
within() { local left="$1"; shift; until "$@"; do (( left-- > 0 )) || return 1; /bin/sleep 1; done; }
closed() { [[ -z "$(open_in "$installed")" ]]; }
is_open() { [[ -n "$(open_in "$installed")" ]]; }
start() {
  if [[ -n "${PACT_APPS:-}" && -n "${PACT_OPEN:-}" ]]; then "$PACT_OPEN" "$installed" >/dev/null 2>&1
  else /usr/bin/open -g "$installed" 2>/dev/null; fi # behind whatever is in front, and without asking macOS for anything
}
# The service that is up says so in a note. It has to be a program of this app, and to answer.
well() {
  local pid="" address=""
  read -r pid address < "$home/running" 2>/dev/null || return 1
  [[ "$pid" =~ ^[0-9]+$ && "$address" =~ ^http://127\.0\.0\.1:[0-9]+$ ]] || return 1
  { /usr/sbin/lsof -w -a -p "$pid" -d txt -Fn 2>/dev/null || true; } | /usr/bin/grep -F "n$installed/" >/dev/null || return 1
  /usr/bin/curl -fsS -o /dev/null --max-time 5 "$address/" 2>/dev/null
}

replaces=""
was_open=""
closed_it="" # Pact closed for this run, so whatever ends the run opens it again
if there "$installed"; then
  replaces=yes
  [[ ! -L "$installed" && -d "$installed" && "$(identifier "$installed")" == io.kaikoh.pact ]] ||
    stop "Something else called Pact.app is in $apps. Move it away first."
  "$here/meets.sh" "$installed" "$app" 2>/dev/null ||
    stop "This build is signed differently from the Pact in $apps, so macOS would ask for its two switches again. If you want it all the same, move $apps/Pact.app to the Trash first."
  if is_open; then
    was_open=yes
    [[ -n "$notes" ]] || stop "Pact is open. Quit it, then run this again."
  fi
fi

# Whatever ends the run from here on, the app that was there is back under its name, no copy is left, and Pact is
# no longer waited for. If it closed for this run and nothing has opened it since, it is opened again.
tidy() {
  no_wait
  if there "$old" && ! there "$installed"; then /bin/mv "$old" "$installed"; fi
  /bin/rm -rf "$folder/.Pact-new.app"
  if [[ -n "$closed_it" ]] && there "$installed" && closed; then start || true; fi
}
trap tidy EXIT
trap 'exit 1' HUP INT TERM

# Copied and looked at while Pact is still open, so that it is closed for a moment only.
/usr/bin/ditto "$app" "$new" 2>/dev/null || stop "Pact couldn't be copied to $apps, so nothing was changed."
sound "$new" && /usr/bin/diff -rq "$app" "$new" >/dev/null 2>&1 ||
  stop "The copy in $apps isn't the same as the build, so nothing was changed."

if [[ -n "$was_open" ]]; then
  /bin/rm -f "$home/update-later" 2>/dev/null || true
  wait_for || stop "Pact is open. Quit it, then run this again."
  echo "Waiting for Pact to close by itself. If a job is running, its person is asked first, at the Mac and in their own paired browser."
  echo "Should it stay open, quit Pact at the Mac: this goes on by itself."
  # For as long as it takes them to answer. A Pact from before it could close by itself closes when someone quits it.
  until closed; do
    if there "$home/update-later"; then stop "They answered Later, so nothing was changed. Pact is open as it was." 3; fi
    there "$home/update-waiting" || wait_for || true
    /bin/sleep 1
  done
  no_wait
  closed_it=yes
fi

cant="Pact couldn't be put into $apps, so nothing was changed."
# Put back and opened again, when the new one didn't make it. `$1`: what went wrong.
back() {
  /bin/mv "$installed" "$new" 2>/dev/null || true
  if [[ -n "$was_open" ]]; then /bin/rm -f "$home/running" 2>/dev/null || true; fi
  /bin/mv "$old" "$installed" 2>/dev/null || stop "$1 The Pact from before is at $old: rename it to Pact.app and open it." 5
  [[ -n "$was_open" ]] || stop "$1 The one that was there is back."
  start && within 30 is_open || stop "$1 The Pact from before is back in $apps, but it didn't open: open it." 5
  stop "$1 The Pact from before is back and open." 4
}
if [[ -n "$replaces" ]]; then
  /bin/mv "$installed" "$old" 2>/dev/null || stop "$cant"
fi
if ! /bin/mv "$new" "$installed" 2>/dev/null; then
  [[ -n "$replaces" ]] || stop "$cant"
  back "Pact couldn't be put into $apps."
fi

if ! sound "$installed"; then
  [[ -n "$replaces" ]] || { /bin/mv "$installed" "$new"; stop "The new Pact was damaged once it was in $apps, so it was taken away again."; }
  back "The new Pact was damaged once it was in $apps."
fi

if [[ -n "$was_open" ]]; then
  /bin/rm -f "$home/running" 2>/dev/null || true
  if ! { start && within 120 well; }; then
    # The new one is asked to close as the old one was. It runs no job yet, so it closes by itself, if it can.
    if is_open; then
      wait_for || true
      within 60 closed || stop "The new Pact didn't start well and didn't close. Quit it. The Pact from before is at $old: to go back to it, move Pact.app to the Trash and rename that one to Pact.app." 5
      no_wait
    fi
    back "The new Pact didn't start well."
  fi
fi

# Should the old one not go, the next run says so.
/bin/rm -rf "$folder/.Pact-old.app" 2>/dev/null || true
# Two apps with one name and one identifier, and macOS opens either.
/bin/rm -rf "$app" 2>/dev/null || stop "Pact is in $apps, but the build is still at $app: move it to the Trash." 5

echo "Pact is in $apps."
if [[ -n "$was_open" ]]; then echo "It is open again and well."
elif [[ -z "$replaces" ]]; then echo "Open it from there. It asks for two switches in System Settings: to see the screen, and to click and type."; fi
