# Working on Pact

For people and coding agents who change this repository.

## How it fits together

- [`architecture/`](architecture/README.md) explains the parts, and which names differ between the screen and the code.
  When a change makes a page there wrong, correct the page in the same change.

## Limits

- Pact adds no limits of its own to what a person's Pact may do: no cap, quota or count of what a person may ask for.
  What a person allows is theirs to set, in the app.
- A bound the platform must have (how many, how long, how large) is never hard-coded. It is a number in
  [`limits.json`](limits.json): add it there or change it there, add its name to the list in
  [`engine/src/limits.ts`](engine/src/limits.ts) together with any relation it has to other numbers, and give it a
  line in the table under "Platform limits" in the [README](README.md#platform-limits).
- Code and tests read the number through `engine/src/limits.ts`. A sentence on screen that names it takes it from
  there too.
- A fork sets its own values in `limits.json` and rebuilds the pages, the app and the portal.
- Sizes that a protocol or a cipher fixes, layout, animation and how long a key is held are not platform bounds. They
  stay where they are used.

## Comments

- Write no comment that restates what the code does. Keep only one that records a decision or a fragile rule the code
  cannot show.
