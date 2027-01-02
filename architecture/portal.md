# The portal

The portal is Pact's pages in any browser, such as the one on your phone. **It is a window onto a Mac, not a Pact of its own.**
Your jobs, limits, record and AI stay on the Mac.

## What works when

| | What you can do in the portal |
| --- | --- |
| No Mac linked, not signed in | Sign in, or open a pairing link from a Mac |
| Signed in, no Mac on your account | Add a Mac |
| Linked, and a Mac is on | What the Mac's own window does, including watching and using its screen |
| Linked, and every Mac is off | See what this browser saw last, with each Mac shown as offline. Nothing can start. |
| Someone let you into a job | That one job, until the visit ends |

The copy for when every Mac is off stays in that browser. It holds no questions, chats or screens, and goes when you sign out
(`pages/src/portal/last.ts`).

A portal built without the sign-in settings offers pairing with a code only.

## Two ways in

### Pairing with a code

No account is needed.

```mermaid
sequenceDiagram
  actor You
  participant Mac
  participant Meet as Meeting point
  participant Browser
  You->>Mac: Add a device
  Mac->>Meet: Let this code in, once
  Mac-->>You: A link, also as a picture to scan
  You->>Browser: Open the link
  Browser->>Meet: Connect
  Meet->>Mac: Someone came
  Mac<<->>Browser: Agree on keys, sealed
  Mac-->>You: Three words
  Browser-->>You: Three words
  You->>Mac: They match
  Mac->>Browser: Paired
```

The code names the Mac's meeting point and its key, and carries a one-time secret. It sits after the `#` in the link, which
browsers don't send to a server. The three words are how you know that nobody sits in between.

### Signing in

Sign in on the Mac and in the browser with the same account. The browser asks which of that account's Macs are connected, and
asks one to let it in. **The Mac checks the account itself** before it does. There are no words to compare, so here you
trust the sign-in server.

Your other Macs on the account show a Mac the same way that they are on it, and may then do there what the portal may: see
[On the same account](several-macs.md#on-the-same-account).

To add a Mac that isn't signed in yet, press "Add a Mac" in the portal. It shows a short code, which you type on the Mac under
Settings, then Account. The portal then asks you to confirm with "Link this Mac".

## How the line works

- Each Mac has its own **meeting point**, and keeps a connection open to it. Your Mac needs no open port.
- A browser connects to the same meeting point. Everything between the two is **sealed from end to end**
  (`sealed/src/seal.ts`), so the meeting point can't read or change it.
- The Mac gives its meeting point a list of fingerprints of who may connect. Remove a browser, and its line is shut.
- The Mac decides what each browser may see and do from one list (`service/src/reach.ts`). **Anything not on the list is
  refused.**

## Seeing and using the Mac's screen

Live pictures go over the same sealed line. So do your mouse, keyboard and touches.

### Taking over, and handing back

```mermaid
sequenceDiagram
  actor You
  participant Browser as Your phone
  participant Mac
  participant AI
  Mac->>AI: What the screen shows, private fields covered
  You->>Browser: Take over
  Browser->>Mac: Stop, it's mine
  Mac--xAI: Nothing, from now on
  You->>Browser: Tap, type, enter a card number
  Browser->>Mac: Sealed, straight into the field
  You->>Browser: Hand back
  Mac->>Mac: Put the privacy covers up
  Mac->>AI: A fresh look, with private fields covered
```

- While you have it, the AI gets no picture and can do nothing, and what it was asking you is withdrawn.
- A password, card number or code has a box of its own on the phone. Pact passes it on without keeping it.
- Handing back is a choice you make. The job then says "Putting privacy covers up", and the AI sees the screen again only once a
  picture with everything private covered has been taken (`covered` in `service/src/jobs.ts`).
- Both turns are signed into the record: who took over, and when it was handed back.

There is also code for a direct WebRTC connection (`service/src/direct.ts`). It is bound to `127.0.0.1` today, so only a
browser on the Mac itself can use it. From anywhere else, pictures go through the meeting point.

## What runs where

One Cloudflare Worker (`relay/worker.ts`) has it all:

| Address | What it is |
| --- | --- |
| `/` | The website |
| `/portal` | The portal's pages |
| `/mac/…`, `/line/…` | The meeting point: the Mac's side and the browser's side |
| `/account/…` | Which Macs of an account are connected now, and adding a Mac |

To run your own, see [Deploy your own portal](deploy-portal.md).
