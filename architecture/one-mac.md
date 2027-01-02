# One Mac

Pact works fully on one Mac. It needs no portal and no Pact account. You do need an AI: Claude Code or Codex with the
sign-in you already have, or a model running on your Mac.

## From asking to done

```mermaid
sequenceDiagram
  actor You
  participant Service as Service
  participant AI
  participant Gate as Gate (engine)
  participant Hands as Mac app
  You->>Service: Ask for something
  Service->>AI: The job, and Pact's tools
  loop Until the job is done
    AI->>Service: Look at the screen
    Service->>Hands: See
    Hands-->>AI: What is there, private fields hidden
    AI->>Service: Do one step
    Service->>Gate: May this happen?
    alt Allowed
      Gate-->>Service: Yes
    else It needs you
      Service->>You: Ask
      You-->>Service: Yes or no, signed
      Service->>Gate: And now?
    else Refused
      Gate-->>AI: No, and why
    end
    Service->>Hands: Do it, only if allowed
    Service->>Service: Write down what happened
  end
  Service->>You: The result
```

1. **You ask**, on the Now page or on a call. On an open call `for-pact.ts` first asks the quick model whether the words were
   said to Pact. Holding to talk, its name and answers to its questions need no asking. `jobs.ts` starts a job and opens a record for it.
2. **The AI picks one step at a time.** It gets Pact's tools and nothing else (`tools.ts`, `mcp.ts`). It can't click, type or
   read a file by itself.
3. **Pact works out what the step means.** `engine/src/meaning.ts` reads the control and the page and says, for example,
   "pay", "send", "harmless" or "unsure". The AI's own description of the step
   doesn't count. Its word that a press is ordinary does, but never alone: a Book, Sign in, Reply or Share that it says only opens
   something is taken so only where the whole window, and anything over it, holds nothing yet to do it with (`onlyOpens`).
   What that button did before on a page that looks the same counts too ([What Pact knows](knowledge.md)).
   Paying, deleting and giving access are never let through this way.
4. **The gate decides.** `engine/src/gate.ts` allows it, refuses it or asks you.
5. **The Mac app does it**, and Pact looks at what happened.
6. **It is written down.** Each entry is signed and holds the hash of the one before, so a later change shows.

## The floating Pact

`pages/src/stage` draws Pact over other apps, in a window of the app that lets presses through everywhere but on Pact itself
(`mac/Sources/Pact/Stage.swift`). It shows whenever Pact's own window isn't in use, with or without a job, unless the person hid
it. Over an app that fills the screen it shows only while a job has the display or the shortcut was pressed. Where it was dragged
to, whether it shows and its shortcut are settings of that Mac, found only in its app. The shortcut is named in a plain form ("alt+space"), and only
`mac/Sources/Hand/HotKey.swift` knows how macOS takes keys, so another system needs just its own version of that file.

What opens from it is the panel that opens from the circle in the app and the portal (`pages/src/app/panel.tsx`): a card for
each job and one for a new one, with one open at a time. What is typed or said in a card goes to that job. Which card opens
first is in `pages/src/app/cards.ts`. A job's box and its row of buttons (`pages/src/app/job-box.tsx`) is the job page's too,
where it stays at the bottom of the screen while the job goes on, with the chat folded above it,
and Now has the same box without a job (`TaskForm` in `pages/src/app/ask-box.tsx`).

## What a job comes to

The AI ends a job with `finish`. Its words are the result, and are what calls, notices, the record and the proof use.
With them it may give the same result as pieces to look at (`show`: choices, one fact, a comparison, a chart, a receipt,
a list, writing, buttons). `found.ts` keeps only what can be shown, the job page draws it (`pages/src/look/found.tsx`)
and so does the job's video (`pages/src/film/found.ts`). A button is only its words: a press says them to the job,
with the name, detail and price shown beside it, and nothing an AI could have put out of sight. What Pact itself knows
was paid or sent stands above the pieces.

A job's recordings become one video once it is over (`weave.ts`). It opens with what was asked and the way to the Mac.
Where more was said or typed after that, the screen then stands beside a chat until the result, and each line comes at
its own moment. A spoken line is told once, as the call has it. A job with no more words keeps the screen at full width.

## How the gate decides

The gate goes through its checks in order and stops at the first that applies:

1. The job is over, paused, or you have control: **refuse**.
2. You switched off this app or site: **refuse**.
3. You already said no to this: **refuse**.
4. It only looks, or is harmless: **allow**.
5. It sends a message, and your limits say never or drafts only: **refuse**.
6. A shared job's group has to agree first: **ask the group**.
7. It costs more than your limits, or the amount isn't clear: **ask**, and say so.
8. Your limits let it: a payment under the amount you set, or a message to someone you named: **allow**. Booking, deleting, sharing
   and signing in are asked every time, and so is sending to anyone else.
9. Anything else: **ask**.

This is a summary. A second yes, spoken answers and parts of a shared job add steps, and the code is the authority.

A yes covers one exact action, once.

## Who has the screen

There is one screen, one pointer and one keyboard, so **one job has the desktop at a time**. The others wait their turn
(`desktop.ts`).

When you use the Mac, the job stops. It carries on after a few quiet seconds and a short notice. Both times are in
`limits.json`, as `job.quietSeconds` and `job.noticeSeconds`.

After Take over, Pact waits for Hand back. If there is no sign of you for `job.awaySeconds`, on the Mac or from afar, the job
says for `job.awayNoticeSeconds` that it is handing back, and then does. Any touch keeps the screen yours. It never does so
at a step that Pact handed to you, while a private field has the keyboard, or while somebody you let in has control.

Passwords, card numbers and codes are yours to type. Pact hands over, stops looking, and carries on when you hand back.

## What Now shows

Now is the first page. With nothing going on it is a box to ask in. Otherwise it shows, from the top:

- the box to ask in
- shared jobs in your rooms
- **Needs you**: questions waiting for your answer
- **Working**: jobs under way, and jobs that others let you into
- **Promises**: jobs that sleep and come back
- your Macs

With more than one Mac it covers all of them. See [Several Macs](several-macs.md#what-now-shows).

## What starts what

The Mac app starts the service, which listens on `127.0.0.1` only and answers only its own pages. Without the app the service
can run, but it has no hands, so it can't see or do anything on the screen.
