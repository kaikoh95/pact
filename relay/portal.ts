// Signing in needs this address registered at the sign-in server, which a free port can't be. With PACT_PASSPORT_CLIENT set
// to a registration whose callback is http://localhost:4281/ the portal runs at exactly that address, and signing in
// goes to the sign-in server named in relay/.env and back. Without it there is no signing in here, and pairing with a code works as before.
import { spawn, spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { buildServed, run, served } from "./build.ts"
import { readSettings } from "./env.ts"
import { startLocal } from "./test/local.ts"

const root = fileURLToPath(new URL("..", import.meta.url))
run("node_modules/vite/bin/vite.js", ["build", "pages"])
buildServed()

const voice = fileURLToPath(new URL("../mac/.build/debug/PactVoice", import.meta.url))
const made = spawnSync("swift", ["build", "--package-path", fileURLToPath(new URL("../mac", import.meta.url)), "--product", "PactVoice"], { cwd: root, stdio: "inherit" })
if (made.status !== 0) console.error("PactVoice couldn't be built, so calls will only show words. Everything else works.")

const client = process.env.PACT_PASSPORT_CLIENT
const { PORTAL: _, ...signIn } = readSettings() ?? {}
const local = await startLocal({ assets: served, ...client && { name: "localhost", port: 4281, vars: { ...signIn, PASSPORT_CLIENT: client } } })
console.log(`The portal is at ${local.at}. ${client ? "Sign in there, or in" : "In"} Pact's pages, pair a browser to get a link to it.`)
const service = spawn(process.execPath, ["--no-maglev-osr", fileURLToPath(new URL("../service/src/main.ts", import.meta.url))], { cwd: root, stdio: "inherit", env: { ...process.env, PACT_PORTAL: local.at, ...(made.status === 0 && { PACT_VOICE: process.env.PACT_VOICE ?? voice }) } })
// Ctrl-C reaches the service too, which closes by itself. The meeting point goes once it has.
process.on("SIGINT", () => {})
process.on("SIGTERM", () => service.kill("SIGTERM"))
service.once("exit", async code => {
  await local.stop()
  local.remove()
  process.exit(code ?? 0)
})
