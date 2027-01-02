# How Pact works

Pact is an app on your Mac that lets an AI do things for you while plain code decides what it may do. These pages explain
how the parts fit together. They describe the code as it is, not plans.

| Page | Read it to learn |
| --- | --- |
| [One Mac](one-mac.md) | What happens from the moment you ask for something until it is in the signed record |
| [The portal](portal.md) | How a phone or another browser reaches your Mac, and what works with no Mac |
| [Several Macs](several-macs.md) | How your Macs find each other, which one leads, and what Now shows |
| [Other people](people.md) | Your Circle, visits, the second yes, rooms and shared jobs |
| [Trust and data](trust.md) | Who can see what, where everything is kept, and what Pact can't protect you from |
| [Build and run](build.md) | Set up, tests, and checking a proof |
| [Deploy your own portal](deploy-portal.md) | Run your own portal and meeting point |
| [What Pact knows](knowledge.md) | How notes, recipes and promises are grouped, found for a job, merged and set aside |
| [Platform limits](limits.md) | Every fixed number, and how to change one |

## The parts

```mermaid
flowchart TB
  subgraph mac["Your Mac"]
    pages["Pact's window and avatar<br/>pages/"]
    service["The service<br/>service/"]
    engine["The rules and the signed record<br/>engine/"]
    app["The Mac app<br/>mac/"]
    ai["Your AI<br/>Claude Code, Codex or a local one"]
    apps["Safari and other apps"]
  end
  meet["The meeting point<br/>relay/"]
  browser["Your phone or another browser<br/>pages/src/portal/"]
  other["Another Mac with Pact"]

  pages <--> service
  ai <-->|"Pact's tools only"| service
  service --> engine
  service <--> app
  app --> apps
  service <-->|"sealed"| meet
  meet <-->|"sealed"| browser
  meet <-->|"sealed"| other
```

Everything that matters runs on your Mac. The meeting point only passes packets that it can't open.

## What each folder owns

| Folder | Owns | Uses |
| --- | --- | --- |
| `engine/` | What an action means, whether it may happen, the signed record, and checking a proof. It reaches no network, screen or database. | Nothing else here |
| `sealed/` | Pairing, the encrypted line, sign-in and invitations, for both ends of a line | `engine/` |
| `service/` | Jobs, questions, AIs, storage, pairings, Macs and rooms. It runs on your Mac and answers only there. | `engine/`, `sealed/` |
| `pages/` | Every screen: the Mac's window, the avatar and the portal | `engine/`, `sealed/`, types and small helpers from `service/`, and shared looks from `site/` |
| `mac/` | The app: it sees, clicks, types and records, and it starts the service | The service, over a local connection |
| `relay/` | The meeting point, and the Worker that serves the website and the portal | `engine/`, `sealed/` |
| `site/` | The website | Nothing else here |
| `supabase/` | The website's email list, and invitations | Nothing else here |
| `shop/` | A pretend shop, clinic and mailbox to try Pact on | Nothing else here |

`engine/` must stay free of the others. The same rules run on every Mac in a shared job, and in the checker that anyone can
use on a proof.

## Words on screen and in the code

Some names in the code are older than the words people see. **The middle rows are the ones that catch people out.**

| On screen | In the code | Where to start |
| --- | --- | --- |
| Job | `job` | `service/src/jobs.ts` |
| Your Circle: the people you added | `known`, `friend` | `service/src/known.ts` |
| Room: a lasting group | `circle` | `service/src/circles.ts` |
| Shared job: work done in a room | `room` | `service/src/rooms.ts`, `engine/src/room.ts` |
| Let someone in: a visit to one job | `friend`, `guest`, `visit` | `service/src/friends.ts` |
| Second yes | `second` | `service/src/browsers.ts` |
| Promise: a job that sleeps and comes back | `promise` | `service/src/promises.ts` |
| Now | `now` on one Mac, `allNow` across all of them | `pages/src/app/now.tsx`, `service/src/all-macs.ts` |
| Main Mac | `main` | `service/src/macs.ts`, `service/src/together.ts` |
| Limits | `limits` | `engine/src/gate.ts` |

Three more words appear only in the code: the **gate** decides about an action, the **hands** are the part of the Mac app
that sees and acts, and the **till** keeps one monthly total across your Macs.

`limits.json` is something else again. It holds the platform's bounds, such as how many people fit in a room. See
[Platform limits](limits.md).

## Finding your way in `service/src`

The folder is flat. `main.ts` starts everything and connects it, and `contract.ts` lists what a page can see and ask for.
The rest falls into these groups:

| Group | Files to start with |
| --- | --- |
| Doing a job | `jobs.ts`, `act.ts`, `tools.ts`, `questions.ts`, `desktop.ts` |
| AIs | `ais.ts`, `mcp.ts`, `brief.ts`, `brains/` |
| The Mac app | `hand.ts`, `hands.ts`, `viewing.ts`, `live.ts`, `fingers.ts` |
| Storage | `record.ts`, `private.ts`, `keys.ts`, `proof.ts` |
| Windows and browsers | `line.ts`, `views.ts`, `reach.ts`, `portal.ts`, `browsers.ts`, `account.ts` |
| Your other Macs | `macs.ts`, `all-macs.ts`, `together.ts`, `visit.ts`, `till.ts` |
| People and rooms | `known.ts`, `invites.ts`, `friends.ts`, `circles.ts`, `rooms.ts`, `mesh.ts`, `between.ts`, `shares.ts`, `lists.ts` |
| Coming back later | `promises.ts`, `recipes.ts`, `likes.ts`, `eyes.ts` |
| Calls and sound | `call.ts`, `room-call.ts`, `voice.ts`, `sound.ts`; `weave.ts` sets out a job's one video, and `filming.ts` has the app's `PactVoice` draw it from `pages/src/film/` |
