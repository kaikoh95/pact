# Several Macs

Your Macs work as one Pact. **Each keeps its own jobs, record, recipes and notes**, and one of them, the main Mac, connects
them.

```mermaid
flowchart LR
  phone["Your phone"] <--> main
  main["Main Mac<br/>keeps your limits"]
  main <--> second["Second Mac<br/>its own jobs"]
  main <--> third["Third Mac<br/>its own jobs"]
```

Each line is sealed and goes through the meeting point. Two Macs that aren't the main one never talk to each other directly:
the main Mac passes things on.

## How they find each other

**Pact doesn't search your network.** Macs find each other because they are signed in to the same account:

1. Each signed-in Mac keeps a connection to the portal, grouped by account.
2. Whenever a Mac comes or goes, the others on that account are told which Macs are connected.
3. Each Mac says when it signed in, and whether it is alone, the main one, joined to another, or meant to stay by itself.
4. From that, every Mac works out the same answer to who leads (`service/src/together.ts`). Only the leading Mac acts: it asks
   the others to join it.

The main Mac is the one you chose last with "Make main". If you never chose, it is the first that signed in. A Mac only joins one
that comes before it in that order, so two Macs can't each follow the other.

A Mac you take off, or use by itself, stays off until you press "Join again". Without an account, you can add a Mac with a
pairing code.

## Limits and spending

The main Mac keeps your limits, and the others copy them. There is one monthly total, kept by the main Mac
(`service/src/till.ts`):

- Before another Mac pays, it asks the main Mac to set that amount aside and to say what the month comes to.
- If the main Mac can't be reached, the total isn't known, so **Pact asks you**.
- Limits can't be changed from another Mac while the main one is out of reach.

## What Now shows

Now puts the jobs and questions of all your Macs in one list, newest job first and longest-waiting question first. A job on
another Mac says which one. Answer it from anywhere, and the main Mac passes your answer to the Mac that has the job.

History works the same way, and says when it can't reach a Mac.

## Which Mac takes a new job

You can name one. Otherwise `pickMac` in `service/src/all-macs.ts` chooses, with no AI involved:

1. It has to be on, within reach and have Pact open. If you start from a recipe, it has to have that recipe.
2. Macs known to have the apps and sign-ins the recipe needs come first.
3. Then unlocked ones.
4. Then those with the fewest jobs running.
5. Then the one you are at, and then the main one.

A locked Mac can still be picked. Its Pact asks you to unlock it, and never does so by itself.

## When a Mac is off

| What is off | What happens |
| --- | --- |
| A second Mac | Its jobs wait there. It shows as offline or asleep, and the others carry on. |
| The main Mac | The others keep doing their own jobs, and ask you before paying. They can't see each other until it is back, or until you make another one main. |
| All of them | Nothing runs. The portal shows what your browser saw last. |

## What isn't shared

Recipes and notes stay on the Mac that has them. A promise shows in Now on every Mac, but runs only on its own.
