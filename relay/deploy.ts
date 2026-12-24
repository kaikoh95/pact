// pnpm deploy:portal: builds the portal's pages and deploys the meeting point with the settings in relay/.env.
// With --dry-run nothing is deployed: it shows what would be.
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { envFile, readSettings } from "./env.ts"

const settings = readSettings()
if (!settings) throw new Error(`There is no ${envFile}. Copy relay/.env.example to relay/.env and fill it in.`)
if (!settings.PORTAL) throw new Error("PORTAL is empty in relay/.env. It is your portal's own address, such as https://pact.example.com.")
const portal = new URL(settings.PORTAL)

const root = fileURLToPath(new URL("..", import.meta.url))
const run = (program: string, args: string[]) => {
  const done = spawnSync(process.execPath, [fileURLToPath(new URL(`../node_modules/${program}`, import.meta.url)), ...args], { cwd: root, stdio: "inherit" })
  if (done.status !== 0) process.exit(done.status ?? 1)
}
run("vite/bin/vite.js", ["build", "pages", "--mode", "portal"])
run("wrangler/bin/wrangler.js", [
  "deploy", "--config", "relay/wrangler.jsonc", "--domain", portal.host,
  ...Object.entries({ ...settings, PORTAL: portal.origin }).flatMap(([name, value]) => ["--var", `${name}:${value}`]),
  ...process.argv.slice(2),
])
