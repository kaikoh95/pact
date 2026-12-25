// The one folder the Worker serves, site/dist: the landing site (site/) at "/", and the portal's pages under /portal.
import { spawnSync } from "node:child_process"
import { appendFileSync, cpSync, readFileSync, renameSync, rmSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import "../engine/src/limits.ts" // a limits.json that can't be is said here, before anything is built or deployed

const root = fileURLToPath(new URL("..", import.meta.url))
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
