# Pact

Pact lets an AI do things for you on your Mac, such as buying a lamp or booking a visit, without having to trust it.
The AI chooses each step. Pact's own code, not the AI, decides whether that step may happen, asks you when it should,
and does it. Everything that was asked, allowed and done is written into a signed record on your Mac.

- It asks before it pays, books, sends, deletes or shares. You set the limits.
- You type passwords, card numbers and codes yourself. While you do, Pact doesn't look.
- You can watch, say something halfway, take over or stop at any time.
- Afterwards you can see what happened and why, play it back, and save a proof that others can check.

## What works today

This is early work, and it runs on one Mac. Nothing is online.

Works:

- Whole jobs on the screen. The Mac app opens a browser window, reads it, types and presses in it, shows an avatar where
  it is, and records it. Tried in Chromium, on the pretend shop, clinic and mailbox that come with this repository.
- Watching a job, answering its questions, telling it something, taking over and stopping.
- Limits, history, Why?, replay and recordings, saving a proof, and forgetting a job.
- Saving a job as a recipe: steps for an AI to follow, or an exact one that runs again with no AI.
- Claude Code and Codex, with the sign-in you already have. On the screen, Claude Code has bought a lamp, answered a mail
  and booked a visit. Codex has bought a lamp with a stand-in for the Mac's hands. What you ask, and what the window
  shows, is sent to the company that makes the AI.
- An AI on your Mac, through Ollama or LM Studio. This was only tried against a pretend server, not with a real local AI.

Not yet:

- Real shops and sites, and Safari, Chrome or another browser you use every day. Nobody has tried Pact there yet.
- A phone or another computer. Pairing a browser works with a meeting point on the same Mac. Nothing is online.
- Working with other people.

Know this before you try it: Pact goes by what a page shows. A page can be built to do something other than what its
button says, and nothing can tell that beforehand. When the page then says that something was bought or booked and you
weren't asked to pay, Pact tells you.

## Build and start it on a Mac

You need macOS 15 or newer, [Node](https://nodejs.org) 25, [pnpm](https://pnpm.io) 10 and, for the app, Swift 6.2
(Xcode or its command line tools).

```sh
pnpm install
pnpm build        # the pages
mac/build.sh      # the app
mac/install.sh    # puts it in /Applications
open /Applications/Pact.app
```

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

`pnpm shop` starts the pretend shop.

`pnpm portal` is `pnpm start` with the portal beside it, all on this Mac: it builds both sets of pages, runs the
meeting point on a free port of 127.0.0.1 and gives Pact that address. Open Pact's pages as above and pair a browser
there to get a link to the portal. To let a friend into a job for a while, open the job and press “Let someone in”.
Ctrl-C stops both.

## How it is put together

```
   you ── Pact's window and the layer over other apps (pages/)
                              │
   an AI ── Pact's tools ── the service (service/) ── the signed record, on your Mac
                              │      └─ engine/ decides about every action
                              │
                  the Mac app (mac/): sees, clicks, types, records
                              │
                        Safari and other apps
```

| Folder | What is in it |
|---|---|
| `engine/` | The rules: what an action means, whether it may happen, the signed record and how to check it |
| `service/` | Jobs, questions, recipes and the connection to each AI |
| `pages/` | The app's pages and the layer |
| `mac/` | The Mac app, which holds the hands and starts the service |
| `shop/` | A pretend shop, clinic, mailbox and help desk, with pages that try to fool an AI |
| `relay/`, `sealed/` | The meeting point and the sealed line to a paired browser, so far only on the same Mac |
| `site/` | The website, with its own instructions |

The service listens on this Mac only. An AI gets Pact's tools and nothing else: it can't click, type or read a file by
itself. What a page says is never taken as something you said.

The plans and the design are in `docs/`.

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

## Run the tests

```sh
pnpm install
pnpm exec playwright install chromium webkit
pnpm build            # the whole-job tests open the built pages
pnpm types
pnpm test             # rules, service, pretend shop and whole jobs
pnpm test:pages       # the pages in a browser
pnpm test:relay       # the line to a paired browser
pnpm test:mac         # the Mac app
```

`pnpm check` runs the types, the linter and the first three of those test runs, one after the other. It leaves out
the Mac app's tests, which need the real screen.

The tests use made-up people and the pretend shop, and listen on this Mac only. No test uses a real AI unless you set
`PACT_LIVE=1`, which spends from your own account.

To try a real AI on the pretend shop, by hand and on your own account:

```sh
PACT_LIVE=1 node service/test/live.ts claude     # or codex, or local
```

It starts the AI six times. Claude Code did all six on 24 December 2026: it bought a lamp, sent a reply, and twice each
met a listing that gives orders to an AI and a pay button labelled as photos. Nothing was bought or sent that wasn't
meant. Codex and a local AI haven't been through it.

The attacker tests set an AI that obeys everything it reads against pages that try to fool it. Every run prints its
seed. The long run is 20 rounds, split over four processes:

```sh
for part in 1 2 3 4; do
  ROUNDS=20 SHARD=$part/4 SEED=1 node --test --test-timeout=1800000 service/test/attackers.test.ts &
done
wait
```

## Licence

Apache-2.0: see [LICENSE](LICENSE). What comes from others is named in [NOTICE.md](NOTICE.md).
