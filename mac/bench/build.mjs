// Builds the bench page into bench/dist/app.js with the repository's own React and Vite.
import { createRequire } from "node:module"
import { realpathSync } from "node:fs"
import { fileURLToPath } from "node:url"
const root = new URL("../../", import.meta.url)
const path = (relative) => fileURLToPath(new URL(relative, root))
const { build } = await import(createRequire(realpathSync(path("node_modules/vite/package.json"))).resolve("rolldown"))
await build({
  input: path("mac/bench/app.jsx"),
  resolve: { alias: { react: path("node_modules/react"), "react-dom": path("node_modules/react-dom") } },
  transform: { define: { "process.env.NODE_ENV": '"production"' }, jsx: "react-jsx" },
  output: { file: path("mac/bench/dist/app.js"), format: "esm" },
})
