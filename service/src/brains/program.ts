// An AI program on this Mac: where it is, how it is started so that nothing of it is left behind, and which of its own
// words a person may read.
import { execFile, spawn } from "node:child_process"
import { accessSync, constants, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { delimiter, dirname, join, resolve } from "node:path"

/** Variables that would change whose account pays, or what a program loads. */
export const THEIRS = /^(CLAUDE|ANTHROPIC|MCP_|AI_AGENT|OPENAI|CODEX_(?!HOME$))/

const runnable = (file: string) => {
  try { accessSync(file, constants.X_OK); return statSync(file).isFile() } catch { return false }
}
const newest = (folder: string) => {
  try { return readdirSync(folder).sort((a, b) => b.localeCompare(a, "en", { numeric: true }))[0] } catch { return undefined }
}

/** An app started from the Finder has almost no PATH, so these are looked in by name. */
export function find(name: string, more: string[] = []): string | undefined {
  const home = homedir()
  const nvm = join(home, ".nvm", "versions", "node")
  const node = newest(nvm)
  const folders = [
    join(home, ".local", "bin"), "/opt/homebrew/bin", "/usr/local/bin", join(home, ".claude", "local"), join(home, ".bun", "bin"),
    join(home, ".volta", "bin"), join(home, ".npm-global", "bin"), ...(node ? [join(nvm, node, "bin")] : []), ...more,
  ]
  return folders.map(folder => join(folder, name)).find(runnable)
}

/** Its own folder goes first, so that it finds its Node. */
function environment(file: string, without: RegExp, more: Record<string, string> = {}): Record<string, string | undefined> {
  const kept = Object.fromEntries(Object.entries(process.env).filter(([name]) => !without.test(name)))
  return { ...kept, ...more, PATH: [dirname(file), kept.PATH || "/usr/bin:/bin"].join(delimiter) }
}

/** What it prints when asked one thing, also when it then says it failed. */
export function printed(file: string, args: string[], o: { env?: Record<string, string>; folder: string }): Promise<string> {
  return new Promise(done => {
    execFile(file, args, { cwd: o.folder, env: environment(file, THEIRS, o.env), timeout: 10_000, killSignal: "SIGKILL", encoding: "utf8" }, (_, out) => done(out))
  })
}

// ---------- A folder for each run ----------

const swept = new Set<string>()

/** What a crash left behind goes, once, before this Pact makes its first. */
export function sweep(home: string) {
  if (swept.has(home)) return
  swept.add(home)
  rmSync(join(home, "runs"), { recursive: true, force: true })
  mkdirSync(join(home, "runs"), { recursive: true, mode: 0o700 })
}

/** work: the empty folder it starts in. brief: a file beside it, for what mustn't be in its arguments. */
export function room(home: string) {
  sweep(home)
  mkdirSync(join(home, "runs"), { recursive: true, mode: 0o700 })
  const folder = mkdtempSync(resolve(home, "runs", "run-")) // its program starts elsewhere, so no name may depend on where
  const work = join(folder, "work")
  mkdirSync(work, { mode: 0o700 })
  return { work, brief: join(folder, "brief"), end: () => rmSync(folder, { recursive: true, force: true }) }
}

// ---------- The program ----------

const live = new Set<number>()
const signal = (group: number, name: NodeJS.Signals | 0) => {
  try { process.kill(-group, name); return true } catch (error) { return (error as NodeJS.ErrnoException).code !== "ESRCH" }
}
// Pact ending takes its programs with it: one left alone would go on by itself, on the person's account.
process.on("exit", () => { for (const group of live) signal(group, "SIGKILL") })

export function begin(file: string, args: string[], o: {
  env?: Record<string, string>; without: RegExp; folder: string; grace?: number
  line(one: any): void // each line of JSON it prints
  ended(code: number | null): void // once nothing of it is left
}): { pid: number; send(one: unknown): void; stop(now?: boolean): Promise<void> } {
  const child = spawn(file, args, { cwd: o.folder, env: environment(file, o.without, o.env), detached: true, stdio: ["pipe", "pipe", "ignore"] })
  const pid = child.pid ?? 0 // nothing started: never signal group 0, which is Pact's own
  if (pid) live.add(pid)

  let part = ""
  child.stdout.setEncoding("utf8").on("data", (more: string) => {
    const lines = (part + more).split("\n")
    part = lines.pop()!
    for (const line of lines) {
      let one: unknown
      try { one = JSON.parse(line) } catch { continue }
      if (typeof one === "object" && one !== null) o.line(one)
    }
  })
  child.stdin.on("error", () => {})

  let stopping: Promise<void> | undefined
  function stop(now = false): Promise<void> {
    if (!live.has(pid)) return stopping ?? Promise.resolve()
    if (now) signal(pid, "SIGKILL")
    return stopping ??= (async () => {
      let left = signal(pid, now ? "SIGKILL" : "SIGTERM")
      const hard = setTimeout(() => signal(pid, "SIGKILL"), o.grace ?? 3000)
      // a group of processes has no news when it is empty, so this short wait asks
      while (left) {
        await new Promise(done => setTimeout(done, 10))
        left = signal(pid, 0)
      }
      clearTimeout(hard)
      live.delete(pid)
    })()
  }

  let told = false
  const ended = (code: number | null) => {
    if (told) return
    told = true
    o.ended(code)
  }
  child.on("error", () => ended(null))
  child.on("exit", async code => {
    const read = new Promise(done => child.once("close", done))
    await stop() // what it started goes with it
    const late = setTimeout(() => child.stdout.destroy(), 1000)
    await read
    clearTimeout(late)
    ended(code)
  })

  return {
    pid,
    send(one) { if (child.stdin.writable) child.stdin.write(`${JSON.stringify(one)}\n`) },
    stop,
  }
}

/** What a program said, short, and without anything that could be a key, an address or an account. */
export function quoted(said: string): string {
  const safe = said.replace(/\s+/g, " ")
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "…")
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, "…")
    .replace(/(?<![\w])[~.]?\/[^\s"'“”]+/g, "…")
    .replace(/\b(sk|rk|pk|key)-[\w-]{6,}/gi, "…")
    .replace(/[\w+=-]{24,}/g, "…")
    .replace(/["“”]/g, "'")
    .trim()
  return [...safe].slice(0, 200).join("").replace(/[.\s]+$/, "")
}
