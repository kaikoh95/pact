# Pact landing site

One page: pick Dew, Ember or Fern, watch a job go from asking to done, then watch the film. TypeScript and CSS in `src/`, static files in `public/`, and a small Worker (`worker.ts`) that takes the email form.

It needs Node 25 or newer and pnpm.

    pnpm install
    node serve.ts    # http://127.0.0.1:4173

`node serve.ts` builds the site into `dist/` and serves it. It makes it again when a file in `src/` or `public/` changes.

The local server answers the way Cloudflare does. Nothing is deployed yet. Locally the email form is a stand-in: it keeps nothing.

## Checks

    pnpm check

This runs formatting, lint, types, the quick tests and the browser tests.

- `pnpm test` runs the quick tests in `test/`. They give the same answer on every run.
- `pnpm test:browser` runs the browser tests in `test/browser/`.

When in doubt about how the site behaves, add one more row to a table in a test. Don't write a script.
