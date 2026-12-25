import { renameSync } from "node:fs"
import react from "@vitejs/plugin-react"
import { defineConfig, type Plugin } from "vite"
import pack from "../package.json" with { type: "json" }
import { releasePage, repositoryOf } from "../service/src/newer.ts"
import "../engine/src/limits.ts" // a limits.json that can't be is said here, before anything is built

const here = new URL(".", import.meta.url).pathname
// The one place that names where Pact is released. A fork names its own repository there.
const repository = repositoryOf((pack as { repository?: unknown }).repository)
if (!repository) throw new Error('package.json: "repository" has to name the GitHub repository that releases this Pact, such as "github:owner/name".')

/** A portal answers every address with index.html, whatever the page it was built from is called. */
function asIndex(): Plugin {
  let out = ""
  return { name: "as-index", configResolved: (config) => void (out = config.build.outDir), closeBundle: () => renameSync(`${out}/portal.html`, `${out}/index.html`) }
}

export default defineConfig(({ mode }) => {
  // The Mac's pages, or with --mode portal the portal's, which the meeting point serves. Neither has the other's code.
  const portal = mode === "portal"
  return {
    root: here,
    base: portal ? "/portal/" : "/", // the portal shares its address with the landing page, which has "/"
    define: { __PACT_VERSION__: JSON.stringify(pack.version), __PACT_RELEASE__: JSON.stringify(releasePage(repository)) }, // said under Settings and on the portal's own screens, with where to download
    plugins: [react(), ...(portal ? [asIndex()] : [])],
    publicDir: portal ? "public" : false, // the portal's security headers
    // The avatars, the font and the logo come from the landing page. There is no dev server: the service only
    // answers its own address, so the built pages are looked at through it, or through test/stand-in.ts.
    // Nothing goes inside the code as data: addresses, because the service's security rules don't allow them.
    build: {
      outDir: portal ? `${here}dist-portal` : "dist", emptyOutDir: true, assetsInlineLimit: 0,
      rollupOptions: { input: portal ? [`${here}portal.html`] : [`${here}index.html`, `${here}stage.html`] },
    },
  }
})
