# Trust and data

## What Pact assumes

- **The AI can be wrong or misled.** A page can try to give it orders. So the AI proposes, and plain code decides.
- **A page can lie about its own buttons.** When Pact can't tell what one does, it treats it as unsure, not harmless.
- **The meeting point may be hostile.** It gets only sealed packets, and a Mac trusts nothing it says.
- **Other people's Macs may be hostile.** What they send is checked for its shape, its signature and the rules.

## Who can see what

| Who | What they can see |
| --- | --- |
| You, on your Mac or your own paired browser | Everything |
| Your AI's provider | What you ask, and what Pact shows the AI of the screen. A model on your Mac sends nothing out. |
| The meeting point | Which Mac and which line are connected, when, how much is sent, and network addresses. For a signed-in Mac, also its name and account. Never what is said. |
| The sign-in server | Your account, and when you sign in |
| The invitation function | The address it mails to. It keeps hashes and sealed words, and never an address in the clear. |
| GitHub | That your Mac asks for the newest release, once a day. Nothing about you or your Pact is in the question. |
| Your phone's notification service, if you turn notices on | Your Mac's address, which phone, and when. Not what the notice is about. |
| Someone you let into a job | That job's window, or the whole screen if you show it |
| Someone who gives a second yes | The payment you are asking about |
| Members of a room | The room's chat, its shared jobs, and a short line about what each Pact is doing |

Passwords, card numbers and codes are covered in what the AI and other people see. On your own browser nothing is covered while
you watch alone.

## Where it is kept

Everything below is on your Mac, in `~/Library/Application Support/Pact` unless it says otherwise.

| What | Where |
| --- | --- |
| The signed record. Entries hold fingerprints of contents, not the contents. | `record.sqlite` |
| The contents: jobs, questions, chats, limits, notes and recipes | `private.sqlite` |
| Your copy of the keys and checkpoints that the record is checked against | `kept.json` |
| Your signing keys. Each Mac has its own, and they never leave it. | `keys.json` |
| Paired browsers and Macs | `portal.json` |
| Your sign-in | `account.json` |
| Recordings and saved proofs | `~/Movies/Pact` |

These files are readable only by your user on the Mac, but Pact doesn't encrypt them itself. Turn on FileVault to protect them if
the Mac is lost.

Away from your Mac:

| Where | What |
| --- | --- |
| A paired browser | Its own keys, its sign-in, and a copy of what it saw last |
| The meeting point | Fingerprints of who may connect, and of codes that are open |
| The database, if set up | The website's email list, and invitations as described in [supabase/](../supabase/README.md#invitations) |

## Keeping the record honest

- **Your device**, **your Pact** and **the gate** each have a key. An entry shows which of them signed it.
- Each entry holds the hash of the one before. Changing one breaks every entry after it.
- `kept.json` holds signed checkpoints, so a record that was cut short or signed again from the start can be noticed.
- A saved proof can be checked on any computer with `node engine/src/verify.ts`. See
  [Check a proof](build.md#check-a-proof).

The record can't be edited, but you can delete a whole job. Then only what counts toward the month's total stays.

## What Pact can't protect you from

- **A page that does something other than its button says.** Nothing can tell beforehand.
- **Someone who controls your Mac or your user on it.** They can use the keys, and on a Mac that is signed in also do on your
  other Macs what the portal can. Revoke that Mac and sign it out of your account.
- **A dishonest portal.** It can't read your line, but it serves the pages that your browser runs. Use one you trust, or run your own.
- **A dishonest sign-in server.** It says which account a browser or a Mac belongs to, and with that what it may do. Pairing with a code doesn't depend on it.
- **Your AI's provider.** What happens to what you send is between you and them.

A proof shows what Pact allowed and did. It doesn't show that a shop saw it.

To report a problem, see [SECURITY.md](../SECURITY.md).
