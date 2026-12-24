// pnpm deploy:portal: builds the landing site and the portal's pages, and deploys them with the meeting point as one
// Worker, with the settings in relay/.env. The landing site is at "/" and the portal at /portal.
// With --dry-run nothing is deployed: it shows what would be.
import { buildServed, run } from "./build.ts"
import { envFile, readSettings } from "./env.ts"

const settings = readSettings()
if (!settings) throw new Error(`There is no ${envFile}. Copy relay/.env.example to relay/.env and fill it in.`)
if (!settings.PORTAL) throw new Error("PORTAL is empty in relay/.env. It is your portal's own address, such as https://pact.example.com.")
const portal = new URL(settings.PORTAL)

buildServed()
run("node_modules/wrangler/bin/wrangler.js", [
  "deploy", "--config", "relay/wrangler.jsonc", "--domain", portal.host,
  ...Object.entries({ ...settings, PORTAL: portal.origin }).flatMap(([name, value]) => ["--var", `${name}:${value}`]),
  ...process.argv.slice(2),
])
