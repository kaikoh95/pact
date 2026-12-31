# Build and run Pact

## On a Mac

You need macOS 15 or newer, [Node](https://nodejs.org) 26, [pnpm](https://pnpm.io) 10 and, for the app, Swift 6.2
(Xcode or its command line tools).

```sh
pnpm install
pnpm build        # the pages
mac/build.sh      # the app
mac/install.sh    # puts it in /Applications. With Pact open, it waits for Pact to close by itself and opens the new one
open /Applications/Pact.app
```

An owner can also update their Mac from Settings, in the app or in their own paired browser: when a newer Pact is out,
"Update" is their yes, signed into their own record. The Mac then downloads the `.dmg` of that release (only from the
releases of the repository `package.json` names, at most `app.updateMegabytes`), checks before anything changes that
it is sound, is Pact, is the version announced, is newer, and has the same signer as the Pact that runs, and hands it
to the same `mac/install.sh`, which ships inside the app with `mac/meets.sh` and `mac/update.sh`. No AI has any part in
it. This needs Pact to be in `/Applications`, and each release to be signed with the same identity as the one before.

Pact then asks for two switches in System Settings: to see the screen, and to click and type.

`mac/build.sh` signs the app with a certificate it makes for itself the first time, kept in `mac/dist/signing/`. If
you delete that folder, macOS asks for the switches again. It takes the Node inside the app from your Mac, and needs
one that comes with its licence file and uses only the Mac's own libraries, such as the one from nodejs.org. Set
`PACT_NODE` to its path if the first `node` found isn't such a one.

To look at the pages without the app, run `pnpm start`. It prints an address and a code. Open
`<address>/#code=<code>` in a browser within two minutes. Without the app Pact has no hands, so it can't work on the
screen.

Pact keeps what it needs in `~/Library/Application Support/Pact`, and recordings and proofs in `~/Movies/Pact`.
`PACT_HOME` names another folder to keep everything in.

Pact's version is `version` in `package.json`, and nowhere else: the pages, the service and the app's `Info.plist`
take it from there when they are built. `repository` in the same file names where Pact is released. The service on the
Mac asks GitHub for that repository's newest release soon after it starts and then once a day, and says so in the app
when a newer Pact is out. The question carries nothing about the person, their Mac or their Pact, and nothing is
downloaded or installed by itself. A fork names its own repository there.

`pnpm shop` starts the pretend shop.

`pnpm portal` is `pnpm start` with the portal beside it, all on this Mac: it builds the Mac's pages, the landing site and the portal's pages, runs the
meeting point on a free port of 127.0.0.1 and gives Pact that address. Open Pact's pages as above and pair a browser
there to get a link to the portal. To let someone into a job for a while, open the job and press “Let someone in”.
Ctrl-C stops both.

To sign in on that portal, set `PACT_PASSPORT_CLIENT` to a registration at the sign-in server in `relay/.env` whose
callback is `http://localhost:4281/`. The portal then runs at exactly that address. Without it, pairing with a code is the way in.

## Run the tests

```sh
pnpm install
pnpm check            # types, the linter and the tests: well under a minute
pnpm build            # the pages
```

The tests are small and repeatable. They call the rules, sealing and the service's own functions with made-up input
and compare what comes back: no service is started, no browser is opened, and nothing waits on the clock.
`swift build --build-tests --package-path mac` compiles the Mac app's tests, which are of the same kind.

## Check a proof

In a job that has ended, press "Save proof". The file is in `~/Movies/Pact/Proofs`. Then:

```sh
node engine/src/verify.ts "proof.json"
```

It says whether anything was changed after it was signed. With your own copy of the record's keys and checkpoints,
`kept.json` in Pact's folder, it also notices a record that was signed again from the start or cut short:

```sh
node engine/src/verify.ts "proof.json" kept.json
```

A proof shows what Pact allowed and did. It doesn't show that a shop or anyone else saw it.
