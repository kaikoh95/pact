# Platform limits

Pact adds no limits of its own to what a person's Pact may do. What a person allows is theirs to set, in the app.

The platform itself does have bounds: how many people a room holds, how long an invitation works, how much one
message carries. Every one of them is a number in [`limits.json`](../limits.json) at the top of the repository, and
nowhere else. Nothing in the app changes them: whoever builds Pact sets them there and rebuilds everything, which is
the pages, the app and the portal. A fork sets its own values there.

The engine, the service, the pages and the meeting point all read that one file through
[`engine/src/limits.ts`](../engine/src/limits.ts), and every sentence on screen that names one of these numbers takes it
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
| `room.perInvitation` | 12 | Rooms one invitation can add somebody to. Their codes travel in one sealed message of at most 2,048 characters. |
| `room.mailedDays` | 7 | Days a mailed invitation or its link works. |
| `room.mailedBytes` | 32768 | Bytes one request to the function that mails invitations may hold. |
| `room.placeDays` | 7 | Days a place is kept for someone who confirmed, until their Mac joins. |
| `room.leftDays` | 30 | Days a room's last words are kept for a Mac that doesn't come. |
| `chat.lines` | 500 | Lines of a room's chat that a Mac keeps. |
| `chat.letters` | 4000 | Letters of one line: in a room's chat, in a shared job and on a call. |
| `call.overSeconds` | 60 | Seconds a call waits for more words after its job is over, before it ends. |
| `call.forPactSeconds` | 4 | Seconds a call waits to learn whether words were said to Pact. After that they count as said to it. |
| `found.blocks` | 12 | Pieces a finished job's result is made of. |
| `found.options` | 8 | Choices in one piece. |
| `found.rows` | 30 | Rows of one comparison or receipt. |
| `found.columns` | 6 | Columns of one comparison. |
| `found.points` | 60 | Points of one chart. |
| `found.items` | 12 | Things in one list of a result. |
| `found.lines` | 6 | Extra lines of one choice. |
| `found.buttons` | 4 | Free buttons in one piece. |
| `found.sources` | 8 | Places a result names as its sources. |
| `found.letters` | 200 | Letters of one name, line or cell. |
| `found.wordLetters` | 4000 | Letters of one piece of writing. |
| `found.buttonLetters` | 60 | Letters on one button. |
| `found.addressLetters` | 2000 | Letters of one web address. |
| `film.quietSeconds` | 60 | Seconds the making of a job's video may show no progress before Pact gives it up and keeps the recording as it is. |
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
| `graph.offered` | 60 | Notes, recipes and promises the quick model chooses from for a job. Of more than this, Pact first finds the likeliest itself. |
| `graph.placeNotes` | 20 | Notes of Pact's own that go along for one site or app, the most helpful first. What a person wrote always goes along. |
| `graph.unhelpful` | 8 | Jobs a note of Pact's own can go along with and never be a help in before it is set aside. |
| `graph.tasks` | 60 | Names of tasks the quick model can choose from before it makes a new one, the commonest first. |
| `promise.whatLetters` | 500 | Letters of what a promise is about that the others in its room are sent. The promise itself has no such bound. |
| `promise.beatSeconds` | 60 | Seconds between two times Pact checks whether a look is due. |
| `promise.daysAfter` | 7 | Days after its date that a promise's record still takes entries. A promise without a date has no end: it runs until its person releases it. |
| `job.visitMinutes` | 240 | Minutes a visit to a job can be asked for. |
| `job.recipeSteps` | 200 | Steps of a recipe that someone else shared. |
| `job.quietSeconds` | 5 | Seconds without a touch of the mouse or keyboard after which a job that stopped for its person gets ready to carry on. |
| `job.noticeSeconds` | 3 | Seconds a job says that it is about to carry on, before it does. |
| `job.awaySeconds` | 300 | Seconds without a sign of a person who pressed Take over, after which the job gets ready to carry on. |
| `job.awayNoticeSeconds` | 10 | Seconds the job then says so, before it does. |
| `app.codeSeconds` | 120 | Seconds a code for one of the Mac's own windows works. |
| `app.codes` | 20 | Such codes at once. |
| `app.windows` | 100 | Windows on the Mac that are remembered. |
| `app.commandsAtOnce` | 50 | Commands of one window under way. |
| `app.saidBytes` | 1048576 | Bytes a window or a paired browser may say at once. |
| `app.unreadBytes` | 33554432 | Bytes waiting for a window that isn't reading, after which it starts again. |
| `app.updateMegabytes` | 500 | Megabytes of a newer Pact that a Mac downloads to update itself. A release larger than this is not taken. |
| `app.macAnswerSeconds` | 30 | Seconds one Mac waits for another Mac of the same person to answer something asked of it. |
| `app.farFiles` | 20 | Files of your other Macs, such as a job's video, that are held here for a moment so they needn't be fetched twice. |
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
  in [`relay/wrangler.jsonc`](../relay/wrangler.jsonc). `pnpm deploy:portal` and `pnpm portal` stop if that line and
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

## For whoever changes this repository

People and coding agents alike:

- Add no limit of Pact's own to what a person's Pact may do: no cap, quota or count of what a person may ask for.
- A bound the platform must have is never written into the code. Add it to `limits.json`, or change it there, add its
  name to the list in `engine/src/limits.ts` (with the relation it has to other numbers, if any), and give it a line
  in the table above.
- Code reads it through `engine/src/limits.ts`, and so do tests. A sentence on screen that names the number takes it
  from there too.
- Sizes that a protocol or a cipher fixes, layout, animation and how long a key is held are not platform bounds, and
  stay where they are used.
