import { renameSync } from "node:fs"
import react from "@vitejs/plugin-react"
import { defineConfig, type Plugin } from "vite"
import pack from "../package.json" with { type: "json" }
import { releasePage, repositoryOf } from "../service/src/newer.ts"
import "../engine/src/limits.ts" // a limits.json that can't be is said here, before anything is built

const here = new URL(".", import.meta.url).pathname
const repository = repositoryOf((pack as { repository?: unknown }).repository)
if (!repository) throw new Error('package.json: "repository" has to name the GitHub repository that releases this Pact, such as "github:owner/name".')

function asIndex(): Plugin {
  let out = ""
  return { name: "as-index", configResolved: (config) => void (out = config.build.outDir), closeBundle: () => renameSync(`${out}/portal.html`, `${out}/index.html`) }
}

export default defineConfig(({ mode }) => {
  const portal = mode === "portal"
  return {
    root: here,
    base: portal ? "/portal/" : "/",
    define: { __PACT_VERSION__: JSON.stringify(pack.version), __PACT_RELEASE__: JSON.stringify(releasePage(repository)) },
    plugins: [react(), ...(portal ? [asIndex()] : [])],
    publicDir: portal ? "public" : false,
    // Nothing goes inside the code as data: addresses, because the service's security rules don't allow them.
    build: {
      outDir: portal ? `${here}dist-portal` : "dist", emptyOutDir: true, assetsInlineLimit: 0,
      rollupOptions: { input: portal ? [`${here}portal.html`] : [`${here}index.html`, `${here}stage.html`, `${here}film.html`] },
    },
  }
})
