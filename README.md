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
mac/install.sh    # puts it in /Applications. With Pact open, it waits for Pact to close by itself and opens the new one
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

`pnpm portal` is `pnpm start` with the portal beside it, all on this Mac: it builds the Mac's pages, the landing site and the portal's pages, runs the
meeting point on a free port of 127.0.0.1 and gives Pact that address. Open Pact's pages as above and pair a browser
there to get a link to the portal. To let someone into a job for a while, open the job and press “Let someone in”.
Ctrl-C stops both.

To sign in on that portal, set `PACT_PASSPORT_CLIENT` to a registration at the sign-in server in `relay/.env` whose
callback is `http://localhost:4281/`. The portal then runs at exactly that address. Without it, pairing with a code is the way in.

## Deploy your own portal

The portal is one Cloudflare Worker at one address: the landing site ([`site/`](site/README.md)) at `/`, the pages your
browsers see at `/portal`, and the meeting point between your Mac and those browsers. It
passes sealed packets that it can't open, and it stores no account. Your deployment's settings go in `relay/.env`,
which is never committed. None of them is a secret.

```sh
pnpm install && pnpm --dir site install
cp relay/.env.example relay/.env     # then fill it in
pnpm deploy:portal                   # builds the landing site and the portal's pages, and deploys. Add --dry-run to only see what would be
pnpm build && mac/build.sh && mac/install.sh   # the app, built for the PORTAL in relay/.env
```

| Setting | What it is |
| --- | --- |
| `PORTAL` | Your portal's own address, such as `https://pact.example.com`. The Worker is deployed to that host, and the landing site names it as its own. |
| `SUPABASE_URL` | The [Supabase](https://supabase.com) project that people sign in with. The landing site's email form uses it too. |
| `SUPABASE_KEY` | That project's publishable key. |
| `PASSPORT_CLIENT` | The id of the OAuth client you registered in that project for your portal, with `PORTAL` followed by `/` as its only callback. A sign-in that comes back there is sent on to `/portal/`. |
| `SIGN_IN_NAME` | What the pages call the sign-in, as in “Continue with example.com”. Empty: they say “Sign in”. |
| `INVITE_URL` | Optional. The address of the `pact-invite` function in that project, which mails an invitation to say a second yes: `https://<project>.supabase.co/functions/v1/pact-invite`. See [Invitations by email](supabase/README.md#invitations-by-email). Empty: that invitation is a link you pass on yourself. |

Only `PORTAL` is needed. Sign-in goes through the project's own sign-in page (its OAuth 2.1 server), so the project
needs that turned on and the client registered. Leave the sign-in settings empty and the portal offers pairing with a
code only, which needs no account anywhere.

With `INVITE_URL` set and the Mac signed in, “A second yes” asks for an email address instead of a name, and only that
address can accept. The function, its table and its mail are in [supabase](supabase/README.md#invitations-by-email).
Its mail provider's key, the sender and the portal's origin are secrets of your own project, never in this repository.

The app uses the portal it was built for. `PACT_PORTAL` names another one for a single start. Built without a
`relay/.env`, it has no portal.

## Platform limits

Three numbers belong to the platform, not to a person using it. They are in [`limits.json`](limits.json) at the top of
the repository, with a fourth that follows from the first. Nothing in the app changes them: whoever builds Pact sets
them there and rebuilds everything, which is the pages, the app and the portal.

| In `limits.json` | Today | What it is |
| --- | --- | --- |
| `people` | 30 | How many people a room holds, and so how many one shared job or one list of parts can name. |
| `devices` | 10 | How many devices one person has in a shared job at once. |
| `entries` | 5000 | How many entries one shared job's record takes. From there on nothing new is asked or added, and what was asked is still finished. |
| `lines` | 32 | How many connections the meeting point gives one Mac at once. Each other person in a room holds one, and three are for the Mac's own phones and browsers, so it has to be at least `people` + 2. |

The engine, the service, the pages and the meeting point all read that one file ([`engine/src/limits.ts`](engine/src/limits.ts)).
The numbers have to be whole and above zero, and `lines` large enough for `people`. If not, `pnpm build`,
`pnpm deploy:portal` and `pnpm start` stop with a line that says which one is wrong.

Builds with different numbers don't fit together, and nothing here mends that. A Mac checks every shared job by its
own numbers. One built with a smaller `people` can't read a room with more people in it, and takes no shared job that
names more. One built with a smaller `devices` or `entries` refuses the entry that goes past its own number and
everything after it, while the others carry on. A portal with fewer `lines` than its Macs were built for turns the
later connections away. So everyone in a room needs a Pact built with the same `limits.json`, and a portal built
with it too.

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
| `supabase/` | The database schema for the website's email list, with its own instructions |

The service listens on this Mac only. An AI gets Pact's tools and nothing else: it can't click, type or read a file by
itself. What a page says is never taken as something you said.

The plans and the design are kept outside this repository for now.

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
pnpm check            # types, the linter and the tests: well under a minute
pnpm build            # the pages
```

The tests are small and repeatable. They call the rules, sealing and the service's own functions with made-up input
and compare what comes back: no service is started, no browser is opened, and nothing waits on the clock.
`swift build --build-tests --package-path mac` compiles the Mac app's tests, which are of the same kind.

## Licence

MIT, Copyright (c) 2026 Kai Koh: see [LICENSE](LICENSE). What comes from others is named in [NOTICE.md](NOTICE.md).

Pact is made by Kai Koh, [kaikoh.io](https://kaikoh.io).
