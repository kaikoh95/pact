#!/bin/bash
# mac/sign.sh <app>: signs with the same self-made certificate every time, so that macOS keeps the permissions it gave.
# Its files are in mac/dist/signing/, made on the first run. Deleting them loses those permissions.
# The certificate is in a keychain file of its own: the login keychain and the search list stay as they are.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd -P)"
app="$(cd "$1" && pwd -P)"
signing="$here/dist/signing"
keychain="$signing/pact.keychain-db"
umask 077

# codesign only finds a certificate through the keychain search list, and that list belongs to a home folder.
# So everything here runs with a home folder of its own.
mkdir -p "$signing/home/Library/Preferences"
export HOME="$signing/home" CFFIXED_USER_HOME="$signing/home"

if [[ ! -f "$signing/made" ]]; then
  /usr/bin/openssl rand -hex 24 > "$signing/password"
  password="$(cat "$signing/password")"
  printf '[req]\ndistinguished_name=d\nx509_extensions=e\nprompt=no\n[d]\nCN=Pact Local Signing\n[e]\nbasicConstraints=critical,CA:false\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=critical,codeSigning\n' > "$signing/cert.cnf"
  /usr/bin/openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -config "$signing/cert.cnf" -keyout "$signing/key.pem" -out "$signing/cert.pem" 2>/dev/null
  /usr/bin/openssl pkcs12 -export -inkey "$signing/key.pem" -in "$signing/cert.pem" -out "$signing/id.p12" -passout "pass:$password" -name "Pact Local Signing"
  security create-keychain -p "$password" "$keychain"
  security set-keychain-settings "$keychain"
  security unlock-keychain -p "$password" "$keychain"
  security import "$signing/id.p12" -k "$keychain" -P "$password" -T /usr/bin/codesign >/dev/null
  security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$password" "$keychain" >/dev/null
  rm "$signing/key.pem" "$signing/id.p12"
  touch "$signing/made"
fi

security unlock-keychain -p "$(cat "$signing/password")" "$keychain"
security list-keychains -d user -s "$keychain"
certificate="$(/usr/bin/openssl x509 -in "$signing/cert.pem" -noout -fingerprint -sha1 | sed 's/.*=//; s/://g')"
sign() { codesign --force --sign "$certificate" --keychain "$keychain" --timestamp=none --options runtime "$@"; }
# From the inside out, each with what it needs and no more. Node comes with its maker's signature, which would let
# others debug it and slip libraries into it.
sign --entitlements "$here/Node.entitlements" --identifier io.kaikoh.pact.node "$app/Contents/MacOS/node"
# sherpa-onnx-node's libraries, which the voice detector and the open models load: signed too, before what holds them.
while IFS= read -r library; do sign "$library"; done < <(find "$app/Contents/Resources" -path '*sherpa-onnx*' -type f \( -name '*.node' -o -name '*.dylib' \))
if [[ -f "$app/Contents/MacOS/PactVoice" ]]; then sign --identifier io.kaikoh.pact.voice "$app/Contents/MacOS/PactVoice"; fi
# PactClean in a sandbox of its own (PactClean.entitlements) only when asked for, until it has been seen to start and to
# download that way: PACT_CLEAN_SANDBOX=1 mac/build.sh
clean=(--identifier io.kaikoh.pact.clean)
if [[ "${PACT_CLEAN_SANDBOX:-}" == 1 ]]; then clean+=(--entitlements "$here/PactClean.entitlements"); fi
if [[ -f "$app/Contents/MacOS/PactClean" ]]; then sign "${clean[@]}" "$app/Contents/MacOS/PactClean"; fi
sign --entitlements "$here/Pact.entitlements" --identifier io.kaikoh.pact "$app"
codesign --verify --strict --deep "$app"
