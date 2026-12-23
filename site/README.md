# Pact landing site

One page: pick Dew, Ember or Fern, watch a job go from asking to done, then watch the film. Plain HTML, CSS and JavaScript in `public/`, with no build step.

    node serve.mjs    # http://127.0.0.1:4173
    pnpm install      # once, for the tests
    pnpm test

The tests use Playwright's Chromium. `drawing.test.js` runs the real drawing; `page.test.js` uses a quick stand-in for it (`test/stand-in.js`). The local server answers the way Cloudflare does. Nothing is deployed yet. Locally the email form is a stand-in: it keeps nothing.
