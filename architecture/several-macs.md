# Several Macs

Your Macs work as one Pact. **Each keeps its own jobs, record and recipes**, and one of them, the main Mac, connects
them. Notes and learnings are used by all of them: each Mac keeps a copy of the others' (`service/src/all-notes.ts`).

```mermaid
flowchart LR
  phone["Your phone"] <--> main
  main["Main Mac<br/>keeps your limits"]
  main <--> second["Second Mac<br/>its own jobs"]
  main <--> third["Third Mac<br/>its own jobs"]
```

Each line is sealed and goes through the meeting point. The main Mac says which Macs there are, lets one into another and
passes on an update. Everything else goes straight from Mac to Mac.

## Using a job on another Mac

Open a job of another Mac and it works as it does from your phone: its live screen, Take over, Hand back, a call about it,
help from a circle, its shared list and friends you let in. From that Mac's card you can open its whole screen, unlock it,
pause it, choose its AI, set its See and Click switches and save a copy.

For that, the Mac you are at opens a sealed line of its own to the other Mac (`service/src/hop.ts`), as a paired browser
would. One line carries what every page shows. A page that watches, controls or calls has one more for itself.

1. It asks for a way in. The main Mac passes that on and says which Mac is asking, so no Mac can ask in another's name.
2. The other Mac gives a code that works once. Nothing has to be compared, as both are yours already.
3. Over this line it may do what a paired browser may, except what `NOT_FROM_A_MAC` in `service/src/reach.ts` lists with a
   reason for each. What is left depends on [whether both are on one account](#on-the-same-account). It can't go on to a
   third Mac.
4. A yes that has to be signed is signed by the Mac you are at. From your phone it is signed by the phone first, and
   checked before it goes on.

### On the same account

**A Mac on the same account may do there what the portal signed in to it may:** add and remove phones and browsers, and
revoke Macs. A Mac that was only paired with a code can't, and isn't shown that Mac's devices. Another person's second yes
stays theirs either way.

The Mac that is asked finds out by itself, and never takes the other's word for it:

1. The Mac that asks comes to it a second time, through the portal, the way a browser that signed in does. It gives the
   same keys as its way in, and its own sign-in.
2. The Mac that is asked has the sign-in server say whose sign-in that is. Only if it is its own account does it mark that
   way in.
3. The mark is in memory only and is looked at each time something is asked. It ends with the way in, and when the Mac that
   is asked signs out.

The way in is kept in memory only, and isn't shown under Pairings. **When you remove a Mac, its ways in end at once**, with
anything that is open.

A browser that is paired with the other Mac goes to it straight. One that isn't goes by the Mac it is paired with, and then
a password typed to unlock passes through that Mac on its way. It is never kept.

## How they find each other

**Pact doesn't search your network.** Macs find each other because they are signed in to the same account:

1. Each signed-in Mac keeps a connection to the portal, grouped by account.
2. Whenever a Mac comes or goes, the others on that account are told which Macs are connected.
3. Each Mac says when it signed in, and whether it is alone, the main one, joined to another, or meant to stay by itself.
4. From that, every Mac works out the same answer to who leads (`service/src/together.ts`). Only the leading Mac acts: it asks
   the others to join it.

The main Mac is the one you chose last with "Make main". If you never chose, it is the first that signed in. A Mac only joins one
that comes before it in that order, so two Macs can't each follow the other.

A Mac you revoke, or use by itself, stays off until you press "Stamp again" or "Join again". Without an account, you can add
a Mac with a pairing code.

## One passport, a stamp for each Mac

You have one passport, and each Mac is a stamp in it (`service/src/stamps.ts`). A stamp shows the number of that Mac's own
key. The key is made on that Mac and never leaves it.

- **Pause** stops everything on one Mac, or on all of them, until you resume. Every Mac keeps what was last said of each,
  with the time it was said, and **the later one counts**. So a Mac that was off catches up, whichever Mac it hears it
  from, and an older pause never undoes a newer resume.
- **Revoke** takes a Mac off. What runs there stops, it makes another key, and it is by itself from then on. Its history
  stays, and can be checked with the old key.
- **Stamp again** lets it back in, with its new key.

The main Mac keeps which ones are revoked and tells the others. From that moment a revoked Mac is told only that it is
revoked, and can see and do nothing more. If it is off, it is off your other Macs at once, and the rest happens when it is
back.

| You revoke | What happens |
| --- | --- |
| The only Mac | It gets a new key at once, and you go on using it. |
| The Mac you are at | It goes on by itself, with a new key. |
| The main Mac | Another Mac on the account that is on becomes the main one. With none on, Pact says so and does nothing. |
| A Mac that was paired with a code | It leaves, and its jobs go on, as it may be on somebody else's account. It gets a new key when you add it again. |

Two times come from two clocks. A Mac whose clock is ahead can win over one that spoke a little later.

## Limits and spending

The main Mac keeps your limits, and the others copy them. There is one monthly total, kept by the main Mac
(`service/src/till.ts`):

- Before another Mac pays, it asks the main Mac to set that amount aside and to say what the month comes to.
- If the main Mac can't be reached, the total isn't known, so **Pact asks you**.
- Limits can't be changed from another Mac while the main one is out of reach.

## What Now shows

Now puts the jobs and questions of all your Macs in one list, newest job first and longest-waiting question first. A job on
another Mac says which one. Answer it from anywhere, and your answer goes to the Mac that has the job.

History, recipes, notes, learnings and promises work the same way (`service/src/all-kept.ts`). Everything about them can be
done from any Mac or the portal: replay a job, save its video or its proof, forget it, use or rename a recipe, change a note
or a promise. It is done on the Mac that has it.

A video or a picture of another Mac is fetched a part at a time, when it is wanted, over the same lines
(`service/src/far-files.ts`). Nothing of it is kept here unless you save it.

## Which Mac takes a new job

You can name one. Otherwise `pickMac` in `service/src/pick-mac.ts` chooses, with no AI involved:

1. It has to be on, within reach and have Pact open. If you start from a recipe, it has to have that recipe.
2. Macs known to have the apps and sign-ins the recipe needs come first.
3. Then unlocked ones.
4. Then those with the fewest jobs running.
5. Then the one you are at, and then the main one.

A locked Mac can still be picked. Its Pact asks you to unlock it, and never does so by itself.

**A call follows the same choice.** One Mac takes the whole call: it listens, speaks, and does any new job asked for on it.
The page picks it the moment you press Call, and the call says which Mac it is on. A call about a job is taken by the Mac
that has the job. If the Mac you named can't be reached, Pact says so and offers the others. It never takes another by
itself.

## When a Mac is off

| What is off | What happens |
| --- | --- |
| A second Mac | Its jobs wait there. It shows as offline or asleep, and the others carry on. |
| The main Mac | The others keep doing their own jobs, and ask you before paying. They can't see each other until it is back, or until you make another one main. |
| All of them | Nothing runs. The portal shows what your browser saw last. |

A job still uses the notes and learnings of a Mac that is off, from the copy. When a Mac stops being one of yours, its
copy is deleted at once.

## What isn't shared

Recipes and promises show on all your Macs but stay where they were made: a recipe runs on the Mac that has it, and so
does a promise. You can share either to a circle from any of your Macs. A note from a circle is used only on its own Mac.
