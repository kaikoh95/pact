# Pact

Pact lets an AI do things for you on your Mac, such as buying a lamp or booking a visit, without having to trust it.
The AI chooses each step. Pact's own code, not the AI, decides whether that step may happen, asks you when it should,
and does it. Everything that was asked, allowed and done is written into a signed record on your Mac.

- It asks before it pays, books, sends, deletes or shares. You set the limits. It also asks each time before it answers a prompt of the Mac itself.
- You type passwords, card numbers and codes yourself. While you do, Pact doesn't look.
- You can watch, say something halfway, take over or stop at any time.
- Afterwards you can see what happened and why, play it back, and save a proof that others can check.

## What works today

This is early work. The app runs on a Mac, and the portal lets your phone and other browsers reach it.

Works:

- Whole jobs on your Mac's screen, in any app and across windows. Pact shows an avatar where it is, and records the job.
  When you use the Mac yourself it stops, and goes on once you have been still for a moment.
- Watching a job, answering its questions, telling it something, taking over and stopping, on the Mac or from a paired
  phone or browser.
- Limits, history, Why?, replay and recordings, saving a proof, and forgetting a job.
- Saving a job as a recipe: steps for an AI to follow, or an exact one that runs again with no AI.
- Several Macs as one Pact, with their jobs and questions in one place.
- Working with other people: a Circle, rooms, and a second yes from someone you trust.
- Claude Code and Codex, with the sign-in you already have. What you ask, and what the screen shows, is sent to the
  company that makes the AI.
- An AI on your Mac, through Ollama or LM Studio. This was only tried against a pretend server, not with a real local AI.

Not yet:

- Much use on real shops and sites. Most of the trying so far was on the pretend shop, clinic and mailbox that come with
  this repository, and working across the whole screen is new.
- Screens other than the main one.
- Sharing notes and recipes between your Macs: each Mac keeps its own. A promise shows on all of them and runs on its own Mac.
- Windows, Linux and Macs with an Intel processor.

Know this before you try it: Pact goes by what a page shows. A page can be built to do something other than what its
button says, and nothing can tell that beforehand. When the page then says that something was bought or booked and you
weren't asked to pay, Pact tells you.

## Build and start it on a Mac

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
| `INVITE_URL` | Optional. The address of the `pact-invite` function in that project, which mails an invitation to say a second yes: `https://<project>.supabase.co/functions/v1/pact-invite`. See [Invitations by email](supabase/README.md#invitations). Empty: that invitation is a link you pass on yourself. |

Only `PORTAL` is needed. Sign-in goes through the project's own sign-in page (its OAuth 2.1 server), so the project
needs that turned on and the client registered. Leave the sign-in settings empty and the portal offers pairing with a
code only, which needs no account anywhere.

With `INVITE_URL` set and the Mac signed in, “A second yes” asks for an email address instead of a name, and only that
address can accept. The function, its table and its mail are in [supabase](supabase/README.md#invitations).
Its mail provider's key, the sender and the portal's origin are secrets of your own project, never in this repository.

The app uses the portal it was built for. `PACT_PORTAL` names another one for a single start. Built without a
`relay/.env`, it has no portal.

## Platform limits

Pact adds no limits of its own to what a person's Pact may do. What a person allows is theirs to set, in the app.

The platform itself does have bounds: how many people a room holds, how long an invitation works, how much one
message carries. Every one of them is a number in [`limits.json`](limits.json) at the top of the repository, and
nowhere else. Nothing in the app changes them: whoever builds Pact sets them there and rebuilds everything, which is
the pages, the app and the portal. A fork sets its own values there.

The engine, the service, the pages and the meeting point all read that one file through
[`engine/src/limits.ts`](engine/src/limits.ts), and every sentence on screen that names one of these numbers takes it
from there. The numbers have to be whole and above zero, and each name below has to be there. If not, `pnpm build`,
`pnpm deploy:portal` and `pnpm start` stop with a line that says which one is wrong.

| In `limits.json` | Today | What it bounds |
| --- | --- | --- |
| `people` | 30 | People in one room, and so named in one shared job or one list of parts. |
| `devices` | 10 | Devices one person has in a shared job at once. |
| `entries` | 5000 | Entries in one shared job's record. From there on nothing new is asked or added, and what was asked is still finished. |
| `lines` | 32 | Connections the meeting point gives one Mac at once. |
| `room.macs` | 10 | Macs of one person on their card in one room, and as many phones. |
| `room.nameLetters` | 60 | Letters of a person's name, a room's name and the name of an AI on a card. A Pact's name takes twice that. |
| `room.cardVersions` | 500 | Times one person's card changes in one room. |
| `room.sharedJobs` | 20 | Shared jobs one person has open in one room at once. |
| `room.wishes` | 5 | Wishes to bring someone in that a room's starter is asked at once. |
| `room.invitationHours` | 24 | Hours an invitation with a code works, and a wish to bring someone in. |
| `room.invitationTries` | 3 | Times an invitation may be shut before the words, before it is taken to be no good. |
| `room.invitationWords` | 20 | Times one invitation may show new words to compare. Both sides hold to it. |
| `room.mailedAtOnce` | 10 | Addresses in one send of invitations. |
| `room.mailedOpen` | 40 | Mailed invitations of one person that wait for an answer at once. |
| `room.mailedDays` | 7 | Days a mailed invitation or its link works. |
| `room.mailedBytes` | 32768 | Bytes one request to the function that mails invitations may hold. |
| `room.placeDays` | 7 | Days a place is kept for someone who confirmed, until their Mac joins. |
| `room.leftDays` | 30 | Days a room's last words are kept for a Mac that doesn't come. |
| `chat.lines` | 500 | Lines of a room's chat that a Mac keeps. |
| `chat.letters` | 4000 | Letters of one line: in a room's chat, in a shared job and on a call. |
| `sharedJob.devicesAdded` | 20 | Devices one person adds to a shared job in all, gone ones too. |
| `sharedJob.questionsOpen` | 10 | Questions of one person open at once. |
| `sharedJob.questionsPerKey` | 100 | Questions of one person with one Pact key. |
| `sharedJob.questionsEver` | 200 | Questions of one person in all, whatever keys they bring. |
| `sharedJob.joinMinutes` | 10 | Minutes the first question waits for those who haven't said. |
| `sharedJob.questionMinutes` | 60 | Minutes a question waits for its answers. |
| `sharedJob.days` | 7 | Days a shared job lasts at most. |
| `sharedJob.chatLines` | 500 | Lines said in a shared job that a Mac keeps. |
| `sharedJob.entriesAhead` | 1000 | Entries ahead of its own record that a Mac holds until the ones between come. |
| `sharedJob.signedWaiting` | 200 | Things one person signed that the record's keeper hasn't put in yet. |
| `list.parts` | 50 | Parts in one list. |
| `list.versions` | 50 | Times one list is changed. |
| `list.offers` | 10 | Offers of help from one person for one list. |
| `list.takings` | 3 | Times one person takes one part. |
| `list.places` | 12 | Places that a part for someone's own accounts names. |
| `list.perPerson` | 200 | Lists or new versions one person makes in a shared job, and parts they take. |
| `list.partLetters` | 20000 | Letters of one part's words. |
| `list.files` | 10 | Files that go with one part. |
| `list.megabytes` | 100 | Megabytes of one file, and of one part's files together. |
| `watch.letters` | 60 | Letters of the few words a room is told to keep an eye out for. |
| `watch.words` | 8 | Words in them. |
| `watch.perPerson` | 200 | Such watches of one person that a room reads. |
| `watch.tipHours` | 24 | Hours after which a tip says nothing about now. |
| `promise.whatLetters` | 500 | Letters of what a promise is about that the others in its room are sent. The promise itself has no such bound. |
| `promise.beatSeconds` | 60 | Seconds between two times Pact checks whether a look is due. |
| `promise.daysAfter` | 7 | Days after its date that a promise's record still takes entries. A promise without a date has no end: it runs until its person releases it. |
| `job.visitMinutes` | 240 | Minutes a visit to a job can be asked for. |
| `job.recipeSteps` | 200 | Steps of a recipe that someone else shared. |
| `job.quietSeconds` | 5 | Seconds without a touch of the mouse or keyboard after which a job that stopped for its person gets ready to carry on. |
| `job.noticeSeconds` | 3 | Seconds a job says that it is about to carry on, before it does. |
| `app.codeSeconds` | 120 | Seconds a code for one of the Mac's own windows works. |
| `app.codes` | 20 | Such codes at once. |
| `app.windows` | 100 | Windows on the Mac that are remembered. |
| `app.commandsAtOnce` | 50 | Commands of one window under way. |
| `app.saidBytes` | 1048576 | Bytes a window or a paired browser may say at once. |
| `app.unreadBytes` | 33554432 | Bytes waiting for a window that isn't reading, after which it starts again. |
| `app.updateMegabytes` | 500 | Megabytes of a newer Pact that a Mac downloads to update itself. A release larger than this is not taken. |
| `app.macAnswerSeconds` | 30 | Seconds one Mac waits for another Mac of the same person to answer something passed on to it. |
| `app.unlockSeconds` | 10 | Seconds a Mac has to unlock after its person gave the password from their phone, before Pact says that it is still locked. |
| `portal.browsers` | 100 | Browsers paired with one Mac. |
| `portal.visitors` | 8 | Browsers of one account that are let in for it at once. |
| `portal.codes` | 5 | Codes of each kind open at once, and so invitations with a code. |
| `portal.codeSeconds` | 120 | Seconds a pairing code works. |
| `portal.homeCodeMinutes` | 10 | Minutes the code for a Home Screen copy works. |
| `portal.askSeconds` | 120 | Seconds a browser's "let me in?" waits for an answer. |
| `portal.savingDays` | 7 | Days a browser keeps the part it has of a recording that was not saved to the end. |
| `relay.passes` | 100 | Passes the meeting point keeps for one Mac. |
| `relay.turnedAway` | 64 | Connections turned away and still there, at once. |
| `relay.packetBytes` | 65535 | Bytes of one sealed packet. |
| `relay.signInMinutes` | 10 | Minutes a sign-in, and the code that adds a Mac to an account, works. |
| `relay.wrongCodes` | 5 | Wrong codes from one Mac before it has to wait. |
| `relay.requests` | 600 | Requests one address may make of the meeting point, |
| `relay.requestsSeconds` | 60 | in these many seconds. |

Some numbers depend on each other, and a build stops with a plain line when one of these doesn't hold:

- `people` is at least 2, which is what a shared job takes.
- `lines` is at least `people` + 2: each other person in a room holds one, and three are for the Mac's own phones
  and browsers.
- `relay.passes` is at least `people` − 1 and at least `portal.browsers`: every other person and every paired browser
  needs a pass.
- `portal.visitors` is no more than `portal.browsers`.
- `relay.packetBytes` is no more than 65,535, the longest message a sealed line has.
- `relay.requestsSeconds` is 10 or 60, which is what the host counts over.
- `sharedJob.devicesAdded` is at least `devices`.
- `sharedJob.questionsOpen` ≤ `sharedJob.questionsPerKey` ≤ `sharedJob.questionsEver`.
- `sharedJob.joinMinutes` and `sharedJob.questionMinutes` are no longer than `sharedJob.days`.
- `room.mailedAtOnce` is no more than `room.mailedOpen`.

Some numbers can't be read from the file by what uses them, so they are written a second time:

- The requests one address may make are counted by the meeting point's host, which reads them from `"ratelimits"`
  in [`relay/wrangler.jsonc`](relay/wrangler.jsonc). `pnpm deploy:portal` and `pnpm portal` stop if that line and
  `relay.requests`, `relay.requestsSeconds` differ.
- Mailed invitations are kept by the function in `supabase/`, whose own code has how many go in one send and how
  large a request may be, and whose database has the days an invitation works and a place is kept. Change both
  places: `pnpm test` fails while they differ from `room.mailedAtOnce`, `room.mailedBytes`, `room.mailedDays` and
  `room.placeDays`. A changed number of days needs a new migration.

Builds with different numbers don't fit together, and nothing here mends that. A Mac checks every shared job by its
own numbers. One built with a smaller `people` can't read a room with more people in it, and takes no shared job that
names more. One built with a smaller `devices` or `entries` refuses the entry that goes past its own number and
everything after it, while the others carry on. A portal with fewer `lines` than its Macs were built for turns the
later connections away. So everyone in a room needs a Pact built with the same `limits.json`, and a portal built
with it too.

### For whoever changes this repository

People and coding agents alike:

- Add no limit of Pact's own to what a person's Pact may do: no cap, quota or count of what a person may ask for.
- A bound the platform must have is never written into the code. Add it to `limits.json`, or change it there, add its
  name to the list in `engine/src/limits.ts` (with the relation it has to other numbers, if any), and give it a line
  in the table above.
- Code reads it through `engine/src/limits.ts`, and so do tests. A sentence on screen that names the number takes it
  from there too.
- Sizes that a protocol or a cipher fixes, layout, animation and how long a key is held are not platform bounds, and
  stay where they are used.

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
| `sealed/` | Pairing and the encrypted line between a Mac and a browser or another Mac |
| `relay/` | The meeting point that passes sealed packets, and the Worker that serves the website and the portal |
| `site/` | The website, with its own instructions |
| `supabase/` | The website's email list, and invitations, with their own instructions |

The service listens on this Mac only. An AI gets Pact's tools and nothing else: it can't click, type or read a file by
itself. What a page says is never taken as something you said.

[How Pact works](architecture/README.md) explains this in full: one Mac, the portal, several Macs, other people, and who can see what.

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
