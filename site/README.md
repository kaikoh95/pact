# Pact landing site

One page: pick Dew, Ember or Fern, watch a job go from asking to done, then watch the film. Plain HTML, CSS and JavaScript in `public/`, with no build step.

    node serve.mjs    # http://127.0.0.1:4173

The local server answers the way Cloudflare does. Nothing is deployed yet. Locally the email form is a stand-in: it keeps nothing.

There are no tests at the moment. The first set ran almost wholly in a browser on real time; it was taken out on 24 December 2026 and is being redone on a base of formatting, lint, types and tests that give the same answer on every run. The old set is in the history at `7580f86`.
