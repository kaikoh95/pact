# What Pact knows

Notes, recipes and promises are one graph. It is worked out from what is kept, so there is nothing else to keep in step
(`service/src/graph.ts`).

## Layers

| Layer | What is in it | Who changes it |
| --- | --- | --- |
| Pact | The gate's rules and your limits. Nothing learned goes over them. | You, in Limits |
| Promises | What Pact keeps an eye on. Never merged or set aside. | You |
| Recipes | Steps that worked, tied to the sites or apps they use | You |
| Notes | What you told Pact, and what it found out about a site or app | You and Pact |
| Habits | What you usually ask for, counted from your jobs | Pact |

## Two labels

- **Place:** the site or app. Pact takes it from the window the job was in, a recipe's steps or what a promise found.
- **Task:** such as "booking a haircut". The quick model names it once, in the same answer that picks the notes for a job,
  and uses a name that is already there if one fits. Notes and recipes from that job take it over.

## Finding what fits a job

1. Up to `graph.offered` things are all offered. Of more, Pact takes the likeliest (`shortlist`): those that share words with
   the request, rare words counting most, and then what is at the same place, for the same task, or for a task that earlier
   jobs asked for in similar words. No AI is asked for this.
2. The quick model picks from that list. It sees titles and first lines only.
3. At a site or app, the notes for it go along the first time the job is there: all of yours, and at most
   `graph.placeNotes` of Pact's own.

A promise that may already cover the request goes along too, so that the AI says so before it does the same twice.

## Keeping it tidy

- A note that says the same isn't added. One that corrects another names it and takes its place, on every Mac.
- As a job ends, its AI says which notes helped. Those come first from then on.
- One of Pact's own that went along `graph.unhelpful` times without helping is set aside.
- What you wrote is never replaced or set aside. What was set aside can be used again, in Learnings.

These counts stay on the Mac whose jobs they come from.

## The path of a run

Every job writes down what it met in what Pact knows, in the order it met it (`walk` in `service/src/graph.ts`): what went
along, what its AI said helped, and what it found out. A promise's job runs again and again, so each look keeps its own
path. Only ids are kept: a note you forget leaves every path too. Jobs from before 0.1.44 show only what was picked for
them, and earlier looks of a promise show none.

The page draws it as the way the avatar went (`pages/src/app/run-path.tsx`), with a list beside it.

## What a button did

After pressing something that books, sends, shares or signs in, Pact keeps what the window then showed
(`service/src/presses.ts`): a receipt means it acted, a new step to confirm or a field to fill in means it only opened.
Anything else teaches nothing.

- It is used only on a page with the same address, buttons and fields. Otherwise the press is judged afresh.
- One that acted is always asked about there, even if nothing on the page says that it acts.
- One that only opened the next step isn't held up by a time or a price on the page. The AI still has to say that the press
  is ordinary, and nothing may be filled in or chosen.
- Paying, deleting and giving access are never learned, and never eased.
- It stays on the Mac that saw it.
