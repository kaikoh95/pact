// Doing one part of somebody else's job. It runs as a job of this Mac's own, in its own record, with a grant that
// carries `part`: the gate then refuses everything outside the clean window and everything weighty, whatever this
// person's limits allow. It is on Now with everything a job has: watching, Stop, a recording, Why?. Plain code checks
// what was found before anything leaves. An own part uses this person's own apps, in only the places it names, and
// nothing of it leaves without their press on exactly what would go.
import { limits } from "../../engine/src/limits.ts"
import { existsSync, readFileSync, statSync } from "node:fs"
import { basename, join } from "node:path"
import type { Id } from "../../engine/src/types.ts"
import type { Got } from "./brains/brain.ts"
import type { Going, Jobs, PartHooks } from "./jobs.ts"
import { asRead } from "./join.ts"
import { atReserve, hourLeft, isWhole, ownBrief, partBrief, partFolder, said, scrub, sent, vetRow, wish, wordsOf, type FileLine, type PartResult, type Row, type Starting } from "./parts.ts"
import type { Questions } from "./questions.ts"

const MOST_FILES = limits.list.files, MOST_BYTES = limits.list.megabytes * 1024 * 1024, READ_MOST = 60_000
const quoted = (text: string) => text.split("\n").map(line => `| ${line}`).join("\n")

export type Parts = ReturnType<typeof openPartJobs>

export function openPartJobs(o: {
  jobs: Pick<Jobs, "parts" | "startPart" | "endPart" | "onEnded" | "keep">
  questions: Questions
  /** The doorway's port, opened when the first part needs it. */
  door(): Promise<number>
  /** Where a part's clean window puts what it downloads, and where the files that came with it lie. */
  folder(part: Id): string
  /** The part's window closes, and what it stored is gone. keep: its files are still to be fetched. */
  endWindow(part: Id, keep: boolean): void
  /** What must never leave this Mac in a result: its person's name, user name, home folder, the Mac's name, addresses. */
  own(): string[]
  now(): number
  /** What this person gives: an hour of their AI's work on one list, or null for as long as it takes, and how much of their plan to keep, in per cent. */
  gives(): { minutes: number | null; keep: number }
  /** How full their AI's plan is, 0 to 1, if it says. */
  planUsed(): number | undefined
  /** A file that the clean window downloaded in this part, or that came with it, as it goes on a line. */
  lineOf?(path: string): FileLine | undefined
  /** The Mac's own window for choosing files, for an own part. */
  pick?(): Promise<string[]>
  /** Whether a downloaded file is of this part: the hands told of it. */
  downloads?(part: Id): string[]
}) {
  type Doing = {
    p: Starting; job: Id; clean: boolean
    pages: Map<string, { text: string }>; at?: { text: string } // what was open, by address. at: the page that is open now
    rows: Row[]; of?: number
    since: number; waited: number // ms spent in `wait`, which cost nothing of the hour
    over: boolean
    finish(result: PartResult | null): void
    added: string[] // files its person picked by hand, for an own part
  }
  const going = new Map<Id, Doing>()
  const usedMs = new Map<Id, number>() // by list: what this Mac's AI has worked on it, without waiting

  const worked = (one: Doing) => Math.max(0, o.now() - one.since - one.waited)
  const used = (list: Id) => (usedMs.get(list) ?? 0) + [...going.values()].filter(one => one.p.list === list && !one.over).reduce((sum, one) => sum + worked(one), 0)
  /** Whether nothing more is given to this list: the hour is used, or the plan is down to what they keep. Told to nobody. */
  const spentUp = (list: Id): boolean => {
    const { minutes, keep } = o.gives()
    return hourLeft(minutes, used(list)) === 0 || atReserve(o.planUsed(), keep)
  }

  function end(one: Doing, result: PartResult | null, words?: string) {
    if (one.over) return
    one.over = true
    usedMs.set(one.p.list, (usedMs.get(one.p.list) ?? 0) + worked(one))
    going.delete(one.job)
    const files = result?.files?.length ?? 0
    o.endWindow(one.p.part, files > 0)
    if (result) {
      const went = sent(one.p.ask, result)
      o.jobs.keep(one.job, kept => { if (kept.part) kept.part.sent = went })
      o.jobs.endPart(one.job, "done", words ?? went)
    } else o.jobs.endPart(one.job, "stopped", words)
    one.finish(result)
  }

  /** The files that go with a result: what the clean window downloaded in this part, or what the helper picked by hand. */
  function filesOf(one: Doing): FileLine[] {
    const paths = one.clean ? o.downloads?.(one.p.part) ?? [] : one.added
    const lines: FileLine[] = []
    let bytes = 0
    for (const path of paths.slice(0, MOST_FILES)) {
      const line = o.lineOf?.(path)
      if (!line || bytes + line.bytes > MOST_BYTES) continue
      bytes += line.bytes
      lines.push(line)
    }
    return lines
  }

  /** What the AI handed in, as it would go: nothing of this person's own in it. left: how many things were taken out. */
  function made(one: Doing, d: Record<string, any>): { result: PartResult; left: number } {
    const text = typeof d.text === "string" ? d.text : typeof d.result === "string" ? d.result : undefined
    const files = filesOf(one)
    return scrub({
      ...(one.p.ask.columns ? { rows: one.rows } : { text: text ?? "" }),
      pages: [...one.pages.keys()].filter(address => URL.parse(address)?.href === address).slice(0, 2000),
      ...(files.length && { files }),
      ...(typeof d.note === "string" && d.note.trim() && { note: d.note.trim().slice(0, 2000) }),
      whole: isWhole(one.p.ask, one.rows, d.done === true),
    }, o.own())
  }

  const leftOut = (left: number) => left ? `\n\nPact left out ${left === 1 ? "one thing" : `${left} things`} of yours, and wrote “…” there.` : ""

  /** An own part: its person sees all of what would go, can change it, and presses. Without that press nothing leaves. */
  async function leaves(one: Doing, job: Going, d: Record<string, any>, signal: AbortSignal): Promise<Got> {
    const { result } = made(one, d)
    const shows = asRead(one.p.ask, result)
    const asked = o.questions.ask(job.id, {
      kind: "leaves", title: `Send this to ${one.p.for}?`, shows, yes: `Send to ${one.p.for}`, no: "Don’t send",
      lines: ["This is all of what would go. You can change it first.", ...(result.files?.length ? [`With ${result.files.length === 1 ? "one file" : `${result.files.length} files`}: ${result.files.map(file => file.name).join(", ")}`] : [])],
    })
    const cut = () => o.questions.withdraw(job.id, "moot", question => question.id === asked.id)
    signal.addEventListener("abort", cut)
    const reply = await asked.reply
    signal.removeEventListener("abort", cut)
    if ("gone" in reply || !reply.yes) {
      end(one, null, "You didn’t send it, so nothing left this Mac.")
      return { words: said.ended, ended: true }
    }
    // files picked while the question stood go too
    const files = filesOf(one)
    const changed = typeof reply.words === "string" && reply.words !== shows
    // what they changed goes as they wrote it: the bytes they saw are the bytes that go
    const last: PartResult = changed
      ? { text: reply.words!.slice(0, 1_000_000), pages: [], ...(files.length && { files }), whole: result.whole }
      : { ...result, ...(files.length ? { files } : {}) }
    end(one, last)
    return { words: said.ended, ended: true }
  }

  const hooks: PartHooks = {
    brief(job) {
      const one = going.get(job.id)
      const today = new Intl.DateTimeFormat("en-GB", { dateStyle: "full", timeZone: "UTC" }).format(o.now())
      if (!one) return { brief: said.ended, wish: said.ended, folder: partFolder() }
      const { ask, minutes, only } = one.p
      return {
        brief: only ? ownBrief({ today, places: only, minutes, ...(ask.columns && { columns: ask.columns }) }) : partBrief({ today, minutes, ...(ask.columns && { columns: ask.columns }), ...(ask.rows && { rows: ask.rows }) }),
        wish: wish(one.p), folder: partFolder(),
      }
    },

    clean(job) {
      const one = going.get(job.id)
      if (!one?.clean) return
      return o.door().then(door => ({ part: one.p.part, door, folder: o.folder(one.p.part) }))
    },

    saw(job, sight) {
      const one = going.get(job.id)
      if (!one) return
      const address = sight.window.url ?? `${sight.window.app}: ${sight.window.title}`
      const page = one.pages.get(address) ?? { text: "" }
      // what was scrolled past is still what the page said
      const words = wordsOf(sight)
      if (!page.text.includes(words)) page.text += `\n${words}`
      one.pages.set(address, page)
      const href = URL.parse(address)?.href
      if (href !== undefined) one.pages.set(href, page)
      one.at = page
    },

    async tool(job, tool, d, signal, usual) {
      const one = going.get(job.id)
      if (!one || one.over) return { words: said.ended, ended: true }
      // their hour for this list, and what they keep of their plan: when it is over the part is given back, and nobody is told why
      if (spentUp(one.p.list)) {
        end(one, null, "What you give to this list is used up, so the part was given back.")
        return { words: said.noTime, ended: true }
      }
      switch (tool) {
        case "open": {
          if (one.clean && (typeof d.address !== "string" || d.app !== undefined)) return { words: said.cannot }
          const got = await usual()
          // the page it asked for by this address is the one that is open now
          if (typeof d.address === "string" && one.at && got.window !== undefined) {
            one.pages.set(d.address, one.at)
            const href = URL.parse(d.address)?.href
            if (href !== undefined) one.pages.set(href, one.at)
          }
          return one.clean && got.window === undefined && !got.ended && !got.words ? { words: said.gone } : got
        }
        case "wait": {
          const from = o.now()
          try { return await usual() } finally { one.waited += Math.max(0, o.now() - from) }
        }
        case "look": case "press": case "choose": case "point": case "type": case "keys": case "scroll": case "plan": return usual()
        case "hand_over":
          // in the clean window there is no account and no card: only a check that asks for a person
          return one.clean && d.what !== "check" ? { words: said.notHere } : usual()
        case "ask": return one.clean ? { words: said.noAsk } : usual()
        case "found": {
          if (!one.p.ask.columns) return { words: said.text }
          const row: Row = { cells: Array.isArray(d.cells) ? d.cells.map(String) : [], from: String(d.from ?? ""), seen: Array.isArray(d.seen) ? d.seen.map(String) : typeof d.seen === "string" ? [d.seen] : [] }
          const opened = new Map([...one.pages].map(([address, page]) => [address, page.text]))
          // an own part reads from this person's own apps, and they see every row before it goes
          const wrong = one.clean ? vetRow(row, one.p.ask.columns, opened) : row.cells.length !== one.p.ask.columns.length ? `A row has ${one.p.ask.columns.length} cells, one for each column.` : null
          if (wrong) return { words: `${wrong} The row wasn't taken.` }
          one.rows.push(row)
          return { words: said.kept }
        }
        case "read": {
          const name = basename(String(d.file ?? d.name ?? ""))
          const file = join(o.folder(one.p.part), "came", name)
          if (!name || !one.p.ask.files?.some(line => line.name === name) || !existsSync(file)) return { words: said.noFile }
          const text = existsSync(`${file}.txt`) ? readFileSync(`${file}.txt`, "utf8") : statSync(file).size <= 4_000_000 ? readFileSync(file, "utf8") : ""
          return text.includes("\0") || !text ? { words: "That file can't be read as text." } : { words: "", window: quoted(text).slice(0, READ_MOST) }
        }
        case "hand_in": case "finish": {
          if (!one.clean) return leaves(one, job, d, signal)
          const { result, left } = made(one, d)
          end(one, result, sent(one.p.ask, result) + leftOut(left))
          return { words: said.ended, ended: true }
        }
        default: return { words: said.cannot }
      }
    },
  }
  o.jobs.parts(hooks)
  // however the job ended, its part is over: stopped, out of time, or no AI to do it with
  const unwatch = o.jobs.onEnded(job => { const one = going.get(job); if (one) end(one, null) })

  function start(p: Starting): { job: Id; done: Promise<PartResult | null>; stop(): void } {
    let finish!: (result: PartResult | null) => void
    const done = new Promise<PartResult | null>(resolve => { finish = resolve })
    const left = hourLeft(o.gives().minutes, used(p.list))
    // never longer than what is left of their hour for this list
    const minutes = Math.max(1, Math.min(p.minutes, left === null ? p.minutes : Math.ceil(left / 60_000)))
    const one: Doing = {
      p, job: "", clean: !p.only, pages: new Map(), rows: [], ...(p.ask.rows && { of: p.ask.rows.length }), since: o.now(), waited: 0, over: false, finish, added: [],
    }
    one.job = o.jobs.startPart({ grant: { ...(p.room !== undefined && { room: p.room }), list: p.list, part: p.part, ...(p.only && { only: p.only }) }, for: p.for, title: `${p.ask.title.slice(0, 44)} · for ${p.for}`.slice(0, 60), minutes }, `${p.ask.title}\n\n${p.ask.words}`)
    going.set(one.job, one)
    return { job: one.job, done, stop: () => end(one, null) }
  }

  return {
    start,
    found: (job: Id): { found: number; of?: number } => { const one = going.get(job); return { found: one?.rows.length ?? 0, ...(one?.of !== undefined && { of: one.of }) } },
    stop: (job: Id): boolean => { const one = going.get(job); if (one) end(one, null); return !!one },
    busy: () => going.size > 0,
    spentUp,
    /** A file its person picked by hand goes with an own part. */
    async addFile(job: Id): Promise<boolean> {
      const one = going.get(job)
      if (!one || one.clean || !o.pick) return false
      one.added = [...new Set([...one.added, ...await o.pick()])].slice(0, MOST_FILES)
      return true
    },
    close() {
      unwatch()
      for (const one of [...going.values()]) end(one, null)
    },
  }
}
