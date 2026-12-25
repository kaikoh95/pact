import { spawn, type ChildProcess } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { createServer, type AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Readable } from "node:stream"
import { fileURLToPath } from "node:url"

const relay = fileURLToPath(new URL("..", import.meta.url))
const placeholder = fileURLToPath(new URL("placeholder", import.meta.url))
const tool = fileURLToPath(new URL("../../node_modules/wrangler/bin/wrangler.js", import.meta.url))

async function freePort() {
  const server = createServer()
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done))
  const { port } = server.address() as AddressInfo
  await new Promise(done => server.close(done))
  return port
}

export type Local = {
  at: string
  ws: string
  folder: string
  output(): string
  saw(what: () => boolean): Promise<void>
  stop(): Promise<void>
  remove(): void
}

export async function startLocal(o: { main?: string; assets?: string; portal?: string; name?: string; port?: number; vars?: Record<string, string> } = {}): Promise<Local> {
  const folder = mkdtempSync(join(tmpdir(), "pact-relay-")), port = o.port ?? await freePort(), at = `http://${o.name ?? "127.0.0.1"}:${port}`
  let output = ""
  // Its group also ends when this process does, however that ends: cat then has nothing more to read.
  const child = spawn("/bin/sh", ["-c", '(cat <&3 >/dev/null; kill -KILL 0) & exec "$@" 3<&-', "sh", process.execPath,
    tool, "dev", ...o.main ? [o.main] : [], "--local", "--config", join(relay, "wrangler.jsonc"), "--ip", "127.0.0.1", "--port", String(port),
    "--inspector-port", "0", "--persist-to", join(folder, "state"), "--show-interactive-dev-session=false", "--var", `PORTAL:${o.portal ?? at}`,
    "--assets", o.assets ?? placeholder, ...Object.entries(o.vars ?? {}).flatMap(([name, value]) => ["--var", `${name}:${value}`]),
  ], {
    cwd: folder,
    detached: true,
    stdio: ["ignore", "pipe", "pipe", "pipe"],
    env: {
      PATH: process.env.PATH, TMPDIR: folder, HOME: folder, XDG_CONFIG_HOME: folder, CI: "1",
      WRANGLER_SEND_METRICS: "false", WRANGLER_SEND_ERROR_REPORTS: "false", WRANGLER_HIDE_BANNER: "true",
      WRANGLER_LOG_PATH: join(folder, "log"), WRANGLER_REGISTRY_PATH: join(folder, "registry"), WRANGLER_CACHE_DIR: join(folder, "cache"),
      WRANGLER_NO_SKILLS_UPDATE_PROMPTS: "true", CLOUDFLARE_CF_FETCH_ENABLED: "false", X_LOCAL_OBSERVABILITY: "false",
    },
  }) as ChildProcess & { stdout: Readable; stderr: Readable }
  const signal = (name: NodeJS.Signals) => { try { process.kill(-child.pid!, name) } catch { /* already gone */ } }
  const atExit = () => signal("SIGKILL")
  process.on("exit", atExit)
  const gone = new Promise<void>(done => child.once("exit", () => done()))
  let stopped: Promise<void> | undefined
  const stop = () => stopped ??= (async () => {
    process.off("exit", atExit)
    signal("SIGTERM")
    const late = setTimeout(() => signal("SIGKILL"), 4000)
    await gone
    clearTimeout(late)
    signal("SIGKILL")
  })()
  await new Promise<void>((done, fail) => {
    const late = setTimeout(() => fail(new Error("The local tool didn't start in 30 s.")), 30_000)
    const hear = (data: Buffer) => {
      output += data
      if (output.includes("Ready on")) { clearTimeout(late); done() }
    }
    child.stdout.on("data", hear)
    child.stderr.on("data", hear)
    child.once("exit", () => { clearTimeout(late); fail(new Error(`The local tool stopped while starting:\n${output}`)) })
  }).catch(async error => {
    await stop()
    rmSync(folder, { recursive: true, force: true })
    throw error
  })
  const saw = (what: () => boolean) => new Promise<void>(done => {
    if (what()) return done()
    const look = () => { if (what()) { child.stdout.off("data", look); done() } }
    child.stdout.on("data", look) // after the listener that collects, so it sees what has just come
  })
  return { at, ws: at.replace("http", "ws"), folder, output: () => output, saw, stop, remove: () => rmSync(folder, { recursive: true, force: true }) }
}
