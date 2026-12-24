// This Mac: how it is doing, what Pact keeps on it, and cleaning that up.
// Processor, memory and storage are measured as Luma's hub/resources.js does it (MIT, Kai Koh).
import { execFile } from "node:child_process"
import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs"
import { statfs } from "node:fs/promises"
import { cpus, freemem, totalmem } from "node:os"
import { join, resolve, sep } from "node:path"
import type { Machine } from "./contract.ts"
import { smallOf } from "./files.ts"
import { Away, type Hands } from "./hands.ts"
import { Sorry } from "./line.ts"
import type { JobKept, Private } from "./private.ts"

type What = Machine["kept"][number]["what"]
type Item = Machine["kept"][number]["items"][number]

export function gpuUse(ioreg: string): number | null {
  const found = [...ioreg.matchAll(/"Device Utilization %"\s*=\s*(\d+)/g)].map(match => Number(match[1]))
  return found.length ? Math.min(1, Math.max(...found) / 100) : null
}

/** From `ps -axo pid=,ppid=,%cpu=,rss=`: the processes named and all they started. cpu is in percent of one core. */
export function processUse(ps: string, roots: number[], not?: number): { cpu: number; memory: number } {
  const all = ps.split("\n").map(line => line.trim().split(/\s+/).map(Number)).filter(row => row.length === 4 && row.every(Number.isFinite))
  const ours = new Set(roots)
  for (let grew = true; grew;) {
    grew = false
    for (const [pid, parent] of all) if (ours.has(parent!) && !ours.has(pid!)) { ours.add(pid!); grew = true }
  }
  let cpu = 0, memory = 0
  for (const [pid, , percent, kb] of all) if (ours.has(pid!) && pid !== not) { cpu += percent!; memory += kb! * 1024 }
  return { cpu, memory }
}

function availableMemory(vm: string): number {
  const size = Number(vm.match(/page size of (\d+) bytes/)?.[1])
  const pages = Number(vm.match(/Pages free:\s+(\d+)/)?.[1]) + Number(vm.match(/Pages inactive:\s+(\d+)/)?.[1])
  return size && pages >= 0 ? size * pages : freemem()
}

function run(command: string, args: string[]): Promise<{ out: string; pid: number | undefined }> {
  return new Promise(done => {
    const child = execFile(command, args, { encoding: "utf8", timeout: 1500, maxBuffer: 8 * 1024 * 1024 }, (error, out) => done({ out: error ? "" : out, pid: child.pid }))
  })
}

const busy = () => cpus().reduce((sum, { times }) => {
  const total = times.user + times.nice + times.sys + times.idle + times.irq
  return { total: sum.total + total, idle: sum.idle + times.idle }
}, { total: 0, idle: 0 })

const size = (path: string): number => {
  const stat = statSync(path, { throwIfNoEntry: false })
  if (!stat) return 0
  return stat.isDirectory() ? readdirSync(path).reduce((sum, name) => sum + size(join(path, name)), 0) : stat.size
}
const names = (folder: string) => { try { return readdirSync(folder).filter(name => !name.startsWith(".")) } catch { return [] } }
const ended = (job: JobKept) => job.state === "done" || job.state === "stopped" || job.state === "failed"
const json = (value: unknown) => Buffer.byteLength(JSON.stringify(value))
const whats: What[] = ["recordings", "history", "files", "recipes", "ai"]

export function openMachine(o: { home: string; recordings: string; private: Private; hands: Hands; name: () => string; pids: () => number[] }): {
  measure(): Promise<Machine>
  tidy(what: What, ids: string[]): Promise<{ bytes: number }>
} {
  let last: ReturnType<typeof busy> | undefined
  const inside = (folder: string, path: string) => resolve(path).startsWith(resolve(folder) + sep)

  /** A job's films that are there, and are Pact's own. */
  const films = (job: JobKept) => (job.recordings ?? []).map(film => film.file).filter(file => inside(o.recordings, file) && size(file))

  function items(what: What): Item[] {
    if (what === "recordings") {
      return o.private.list("job").flatMap(job => {
        const bytes = ended(job) ? films(job).reduce((sum, file) => sum + size(file), 0) : 0
        return bytes ? [{ id: job.id, name: job.title, at: job.started, bytes }] : []
      })
    }
    if (what === "history") {
      const sizes = new Map(o.private.sizes(["message", "question", "print"]).map(one => [one.job, one.bytes]))
      return o.private.list("job").flatMap(job => ended(job) && sizes.has(job.id) ? [{ id: job.id, name: job.title, at: job.started, bytes: sizes.get(job.id)! }] : [])
    }
    if (what === "recipes") return o.private.list("recipe").map(recipe => ({ id: recipe.id, name: recipe.name, at: recipe.made.at, bytes: json(recipe) }))
    const folder = join(o.home, what)
    return names(folder).map(name => ({ id: name, name, at: statSync(join(folder, name), { throwIfNoEntry: false })?.mtimeMs ?? 0, bytes: size(join(folder, name)) }))
  }

  return {
    async measure() {
      if (!last) { last = busy(); await new Promise(done => setTimeout(done, 200)) }
      const next = busy()
      const total = next.total - last.total
      const all = total > 0 ? Math.max(0, Math.min(1, 1 - (next.idle - last.idle) / total)) : 0
      last = next
      const [ps, vm, ioreg] = await Promise.all([
        run("/bin/ps", ["-axo", "pid=,ppid=,%cpu=,rss="]),
        run("/usr/bin/vm_stat", []),
        run("/usr/sbin/ioreg", ["-r", "-c", "IOAccelerator", "-d", "1"]),
      ])
      const mine = processUse(ps.out, [process.pid, ...o.pids()], ps.pid)
      const disk = await statfs(o.home)
      const kept = whats.map(what => {
        const list = items(what)
        return { what, bytes: list.reduce((sum, item) => sum + item.bytes, 0), items: list }
      })
      const gpu = gpuUse(ioreg.out)
      const memory = totalmem()
      const store = ["record.sqlite", "private.sqlite"].reduce((sum, file) => sum + size(join(o.home, file)), 0)
      return {
        name: o.name(),
        cpu: { all, pact: Math.min(1, mine.cpu / 100 / Math.max(1, cpus().length)) },
        gpu: gpu === null ? null : { all: gpu, pact: 0 }, // macOS doesn't say whose it is
        memory: { all: memory - Math.min(memory, availableMemory(vm.out)), pact: mine.memory, total: memory },
        storage: {
          all: (disk.blocks - disk.bavail) * disk.bsize,
          // history is already inside the database files
          pact: store + kept.reduce((sum, one) => sum + (one.what === "history" || one.what === "recipes" ? 0 : one.bytes), 0),
          total: disk.blocks * disk.bsize,
          free: disk.bavail * disk.bsize,
        },
        kept,
      }
    },

    async tidy(what, ids) {
      if (!whats.includes(what) || !Array.isArray(ids) || !ids.every(id => typeof id === "string")) throw new Sorry("Pact didn't understand that.")
      if (!o.hands.here) throw new Away()
      // Only what is in the list can go, so an id can never name anything else.
      const wanted = new Set(ids)
      const chosen = items(what).filter(item => wanted.has(item.id))
      if (!chosen.length) return { bytes: 0 }
      const exported = what === "history" || what === "recipes"
      const files: string[] = []
      try {
        for (const item of chosen) {
          // a recording's smaller copy goes with it
          if (what === "recordings") files.push(...films(o.private.get("job", item.id)!).flatMap(film => (size(smallOf(film)) ? [film, smallOf(film)] : [film])))
          else if (!exported) files.push(join(o.home, what, item.id))
          else {
            // What is in the database can't go to the Trash, so a copy of it does.
            mkdirSync(join(o.home, "tidy"), { recursive: true, mode: 0o700 })
            const file = join(o.home, "tidy", `${what}-${item.id.replace(/[^A-Za-z0-9_-]/g, "")}-${Date.now()}.json`)
            const things = what === "recipes" ? o.private.get("recipe", item.id)
              : { job: o.private.get("job", item.id), messages: o.private.list("message", item.id), questions: o.private.list("question", item.id), prints: o.private.list("print", item.id) }
            writeFileSync(file, JSON.stringify(things, null, 2), { mode: 0o600 })
            files.push(file)
          }
        }
        const got = await o.hands.ask("trash", { files })
        for (const item of chosen) {
          if (what === "recipes") o.private.remove("recipe", item.id)
          if (what === "history") {
            for (const kind of ["message", "question"] as const) for (const one of o.private.list(kind, item.id)) o.private.remove(kind, one.id)
            o.private.dropPrints(item.id) // steps stay, for Why? and Replay
          }
          const job = what === "recordings" || what === "history" ? o.private.get("job", item.id) : undefined
          if (job) {
            // What is known of its films stays, for when one is put back. Put either way, so that windows look again.
            const { stood: _gone, ...rest } = job
            o.private.put("job", job.id, what === "history" ? rest : job)
          }
        }
        return got
      } catch (error) {
        if (exported) for (const file of files) rmSync(file, { force: true })
        throw error
      }
    },
  }
}
