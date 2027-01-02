# Other people

There are four ways to do something with someone else. Each gives them only what it says.

| | What they get | Do they need Pact on a Mac? | How long |
| --- | --- | --- | --- |
| **Your Circle** | Nothing by itself. You can invite them faster. | No | Until you remove them |
| **Letting someone in** | One job: to watch, or to control as well | No, a browser is enough | The time you set |
| **A second yes** | A question when a payment is over the amount you set | No, a browser is enough | Until you change it |
| **A room** | A group chat, shared jobs and calls | Yes | Until they leave or are removed |

**Nobody can search for you.** People meet through an invitation: an email, a link or a code to scan. Adding someone to your
Circle needs a portal with [invitations set up](../supabase/README.md#invitations). Without that, a room still has its own link
and code, and you can still let someone into a job.

In the code, a room is a `circle` and a shared job is a `room`. See
[the list of names](README.md#words-on-screen-and-in-the-code).

## Letting someone into a job

You choose the job, whether they may watch or control, and for how long. They open it in a browser.

- They see that job's window and nothing else on your Mac, unless you choose to show the whole screen.
- Private fields, and the apps and sites you switched off, stay hidden from them.
- When they press something that matters, **you** are asked. What your limits let your own Pact do without asking doesn't count for
  them.
- You can end it at any moment. It also ends when Pact restarts.

## A second yes

You choose a person and an amount. When a payment is above it, or its amount isn't clear, your own yes isn't enough: Pact asks
them too. They see what the payment is, and can't see or do anything else on your Mac. Their answer is signed by their browser
and goes into the job's record.

## Rooms

A room is a lasting group. Each person has their own Pact on their own Mac, and **no server holds the room**.

```mermaid
flowchart TB
  subgraph room["A room"]
    a["Ana's Mac<br/>Ana's Pact and AI"]
    b["Ben's Mac<br/>Ben's Pact and AI"]
    c["Chen's Mac<br/>Chen's Pact and AI"]
  end
  a <-->|sealed| b
  b <-->|sealed| c
  a <-->|sealed| c
```

- Every Mac has a sealed line to each of the others. The lines go through the meeting points, which can't open them. A line is made
  when there is something to say, and closes soon after (`service/src/mesh.ts`).
- To join, you open the invitation on your Mac, and both of you compare three words.
- The person who started the room signs its list of members. Each member signs a card with their own keys and Macs. That is how
  every Mac knows who is who.
- Messages reach a Mac when it and one that has them are both on.

## Shared jobs

A shared job is work that a room does together, such as buying a gift.

```mermaid
sequenceDiagram
  participant A as Ana's Mac (started it)
  participant B as Ben's Mac
  participant C as Chen's Mac
  A->>B: A shared job, signed
  A->>C: A shared job, signed
  B->>A: Joined
  C->>A: Joined
  Note over B: Ben's Pact wants to pay
  B->>A: Ask the group, signed
  A->>B: The question, in order
  A->>C: The question, in order
  C->>A: Yes, signed
  A->>B: Chen's yes, in order
  Note over A,C: Every Mac counts the answers itself
  Note over B: Enough yeses, so Ben's gate can allow it
```

- **Each Pact works on its own person's Mac, under that person's limits.** Nobody's Pact can use another Mac unless its owner
  shares that job's window.
- **The group agrees by a rule**: everyone, most people, or one named person. Anyone who pays a share has to say yes too.
- **There is one signed record, and everyone has a copy.** The Mac that started the shared job puts the entries in order. It
  can't decide anything or answer for anyone, because every entry is signed by its author and every Mac counts for itself.
- If that Mac shows two people different stories, its own signatures prove it.
- While that Mac is off, new entries wait for it.

Members see a short line about what each Pact is doing, such as "Comparing" or "Waiting for a yes". Names and prices aren't in it.

A job can also be split into a list of parts for people to take (`service/src/lists.ts`). A part is done in a clean window, or in
the places its own person allows.

## Calls

A call in a room sends sound over the same sealed lines. Each person's Pact can take part.
