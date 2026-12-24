// pnpm deploy:landing: builds the landing site and sends it to Cloudflare as plain files, at LANDING.
// The settings come from the environment, or else from relay/.env. With --dry-run nothing is deployed.
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { build, list, setting } from "./build.ts"

const landing = setting("LANDING")
if (!landing)
  throw new Error(
    "LANDING is not set. It is the landing site's own address, such as https://landing.example.com, in relay/.env.",
  )
const to = list()
if (!to)
  console.warn("No SUPABASE_URL and SUPABASE_KEY, so the page is built without its email form.")
await build(undefined, undefined, to)

const wrangler = fileURLToPath(new URL("../node_modules/wrangler/bin/wrangler.js", import.meta.url))
const done = spawnSync(
  process.execPath,
  [wrangler, "deploy", "--domain", new URL(landing).host, ...process.argv.slice(2)],
  { cwd: fileURLToPath(new URL(".", import.meta.url)), stdio: "inherit" },
)
process.exit(done.status ?? 1)
