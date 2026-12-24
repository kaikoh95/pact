# Pact landing site

One page: pick Dew, Ember or Fern, watch a job go from asking to done, then watch the film. TypeScript and CSS in `src/`, static files in `public/`. It is all static: there is no server code. The email form posts from the page straight to a Supabase function, [`pact.register_interest`](../supabase/README.md).

It needs Node 25 or newer and pnpm.

    pnpm install
    node serve.ts    # http://127.0.0.1:4173

`node serve.ts` builds the site and serves it, and makes it again when a file in `src/` or `public/` changes. Each build goes to a new folder in `.preview/` (or in the folder `PACT_PREVIEW` names), and the server moves to it only when the build is whole, so a build that fails leaves the one before being served. Stopping it removes those folders, and what a preview that was killed left behind goes the next time one starts. Set `PORT` to listen somewhere other than 4173 (0 picks a free port).

`node build.ts` makes `dist/`, the folder that is deployed. The list's address and publishable key are deployment settings and are never committed: the build takes `SUPABASE_URL` and `SUPABASE_KEY` from the environment, or else from `relay/.env`. It writes them into the form and lets the page connect to exactly that project in `_headers`. With neither set, the page is built without the form. The form needs scripts: without them it isn't shown.

The local server answers the way Cloudflare does. Locally the email form is a stand-in: it keeps nothing.

## Deploy

Install the list's schema in your Supabase project first, as [supabase/README.md](../supabase/README.md) says. Then, from the repository root, with `LANDING` (the site's own address), `SUPABASE_URL` and `SUPABASE_KEY` in `relay/.env`:

    pnpm deploy:landing    # add --dry-run to only see what would be

This builds the site and sends `dist/` to Cloudflare as static files at that address. A push to `main` does the same when the repository has `LANDING` among its variables.

## Checks

    pnpm check

This runs formatting, lint, types, the quick tests and the browser tests.

- `pnpm test` runs the quick tests in `test/`. They give the same answer on every run.
- `pnpm test:browser` runs the browser tests in `test/browser/`.

When in doubt about how the site behaves, add one more row to a table in a test. Don't write a script.
