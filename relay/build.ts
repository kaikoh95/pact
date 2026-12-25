// The one folder the Worker serves, site/dist: the landing site (site/) at "/", and the portal's pages under /portal.
import { spawnSync } from "node:child_process"
import { appendFileSync, cpSync, readFileSync, renameSync, rmSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { limits } from "../engine/src/limits.ts" // a limits.json that can't be is said here, before anything is built or deployed

const root = fileURLToPath(new URL("..", import.meta.url))

// How many requests one address may make is counted by the host, which reads it from wrangler.jsonc and from nowhere
// else. limits.json holds the number, and the two have to say the same before anything is built or deployed.
const counted = /"simple":\s*\{\s*"limit":\s*(\d+),\s*"period":\s*(\d+)\s*\}/.exec(readFileSync(join(root, "relay/wrangler.jsonc"), "utf8"))
if (Number(counted?.[1]) !== limits.relay.requests || Number(counted?.[2]) !== limits.relay.requestsSeconds) {
  console.error(`relay/wrangler.jsonc: its "ratelimits" has to say "limit": ${limits.relay.requests}, "period": ${limits.relay.requestsSeconds}, as limits.json does (relay.requests, relay.requestsSeconds). Change it there too.`)
  process.exit(1)
}
export const served = join(root, "site/dist")

/** Runs one of the repository's own scripts, and ends this process if it fails. */
export function run(script: string, args: string[] = []) {
  const done = spawnSync(process.execPath, [join(root, script), ...args], { cwd: root, stdio: "inherit" })
  if (done.status !== 0) process.exit(done.status ?? 1)
}

/** Builds both and puts the portal's pages inside the landing site's folder. The landing takes its own address from PORTAL. */
export function buildServed() {
  run("site/build.ts")
  run("node_modules/vite/bin/vite.js", ["build", "pages", "--mode", "portal"])
  const portal = join(served, "portal")
  cpSync(join(root, "pages/dist-portal"), portal, { recursive: true })
  // The worker for notices stays at /notices.js, where browsers that allowed notices have it registered.
  renameSync(join(portal, "notices.js"), join(served, "notices.js"))
  // One file of security headers for the folder: the landing's rules, then the portal's own for /portal.
  appendFileSync(join(served, "_headers"), readFileSync(join(portal, "_headers")))
  rmSync(join(portal, "_headers"))
}
