// What a person can take away from Pact, and have it forget: a job's proof, a copy of everything, a job.
import { constants, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { copyFile, mkdir, stat } from "node:fs/promises"
import { basename, extname, isAbsolute, join } from "node:path"
import { setImmediate as breathe } from "node:timers/promises"
import type { Id, Proof } from "../../engine/src/types.ts"
import type { Commands } from "./contract.ts"
import type { Hands } from "./hands.ts"
import { stillsOf } from "./jobs.ts"
import { Sorry, type Handlers } from "./line.ts"
import type { JobKept, Kinds, Private } from "./private.ts"
import type { Ledger } from "./record.ts"
import { asRead, day, freeFile, inside, roomIn, roomNeeded, safeName, type Room } from "./recordings.ts"

/** Everything in the private store that goes into a copy. Kept contents and known buttons stay out. */
const copied: (keyof Kinds)[] = ["me", "settings", "limits", "ai", "like", "job", "step", "message", "question", "recipe"]

const clock = (at: number) => {
  const time = new Date(at)
  return [time.getHours(), time.getMinutes()].map(part => String(part).padStart(2, "0")).join(":")
}
const over = (job: JobKept) => job.state === "done" || job.state === "stopped" || job.state === "failed"
const text = (value: unknown) => {
  if (typeof value !== "string" || !value || value.length > 100) throw new Sorry("Pact couldn't use that. Check what you entered and try again.")
  return value
}
const folderAt = (path: string) => { mkdirSync(path, { recursive: true, mode: 0o700 }); return path }
const write = (path: string, contents: string) => writeFileSync(path, contents, { mode: 0o600, flag: "wx" })

export function openProof(o: {
  home: string; folder: string; private: Private; record: Ledger; hands: Hands; now: () => number
  copies: string // where a copy goes when nobody was asked where: Documents › Pact copies
  settled?: (job: Id) => Promise<unknown> // whatever is still being written about an ended job
  roomPart?: (job: Id) => Proof["room"] // what the room of a job says about what it was asked for it
  twoStories?: (room: Id) => string | undefined // the proof that a room's keeper told two stories, as a file's text
  room?: Room; clone?: (from: string, to: string) => Promise<void> // clone: a copy that takes no room, or it throws
  /** The sound files of this job's calls that no other job uses. They go to the Trash with it. */
  calls?(job: string): string[]
}): { handlers: Pick<Handlers, "saveProof" | "saveCopy" | "forget"> } {
  const { private: store, record, hands, now } = o
  const room = o.room ?? roomIn
  const clone = o.clone ?? ((from: string, to: string) => copyFile(from, to, constants.COPYFILE_FICLONE_FORCE))

  function job(id: unknown): JobKept {
    const kept = store.get("job", text(id))
    if (kept) return kept
    throw new Sorry("Pact doesn't know that job.")
  }

  /** The job's signed record, sealed if it still takes that. */
  function proof(id: Id): string {
    try {
      record.seal(id)
    } catch (error) {
      console.error(`Pact couldn't seal a record: ${error instanceof Error ? error.name : "unknown"}`)
    }
    const room = o.roomPart?.(id)
    return `${JSON.stringify({ pact: 1, entries: record.entries(id), ...(room && { room }) } satisfies Proof, null, 2)}\n`
  }

  async function saveProof(details: Commands["saveProof"][0]) {
    if ("room" in details) {
      const proof = o.twoStories?.(text(details.room))
      if (proof === undefined) throw new Sorry("There is no proof to save for this shared job.")
      const file = freeFile(folderAt(join(o.folder, "Proofs")), `Pact proof ${day(now())} two stories`, ".json")
      write(file, proof)
      await hands.ask("reveal", { file }, { ms: 5000 }).catch(() => {}) // saved all the same
      return { file: asRead(file) }
    }
    const kept = job(details.job)
    if (record.state(kept.id).status === "new") throw new Sorry("Pact no longer has the record of this job.")
    record.seal(kept.id) // a record that was changed is not handed out as proof
    // not named after the wish, which the proof itself keeps to itself
    const file = freeFile(folderAt(join(o.folder, "Proofs")), `Pact proof ${day(kept.started)}`, ".json")
    write(file, proof(kept.id))
    await hands.ask("reveal", { file }, { ms: 5000 }).catch(() => {}) // saved all the same
    return { file: asRead(file) }
  }

  // ---------- A copy ----------

  function page(kept: JobKept): string {
    const part = (title: string, lines: string[]) => lines.length ? [`## ${title}`, "", ...lines, ""] : []
    const who = { you: "You", pact: "Pact" }
    return [
      `# ${kept.title}`, "", `${day(kept.started)}, ${kept.state}`, "",
      ...part("What was asked", [kept.wish]),
      ...part("Steps", store.list("step", kept.id).map(step =>
        `- ${clock(step.at)} ${step.words}${step.who === "you" ? " (you)" : ""}${step.why ? `. ${step.why}` : ""}${step.reason ? `. ${step.reason}` : ""}`)),
      ...part("What was said", store.list("message", kept.id).map(message => `- ${who[message.from]}: ${message.words}`)),
      ...part("Result", kept.result ? [kept.result] : []),
    ].join("\n")
  }

  /** Films take no room where they can be cloned. Where not, all of them are copied or none. */
  function filmCopier(all: string[]) {
    let how: "clone" | "copy" | "none" = "clone"
    let left = all.reduce((sum, file) => sum + (statSync(file, { throwIfNoEntry: false })?.size ?? 0), 0)
    return {
      get without() { return how === "none" },
      async take(from: string, to: string) {
        const size = statSync(from).size
        if (how === "clone") {
          try {
            await clone(from, to)
            left -= size
            return
          } catch {
            const { free, total } = await room(o.folder)
            how = free - left >= roomNeeded(total) ? "copy" : "none"
          }
        }
        if (how === "copy") await copyFile(from, to, constants.COPYFILE_EXCL)
      },
    }
  }

  const films = (kept: JobKept) => (kept.recordings ?? []).filter(film => film.seconds !== undefined && existsSync(film.file)).map(film => film.file)

  async function fill(root: string, at: number) {
    const jobs = store.list("job")
    const copier = filmCopier(jobs.flatMap(films))
    folderAt(join(root, "Jobs"))
    for (const { id } of jobs) {
      await breathe() // a job at a time, so that running ones go on
      const kept = store.get("job", id)
      if (!kept) continue
      const folder = freeFile(join(root, "Jobs"), `${day(kept.started)} ${safeName(kept.title)}`, "")
      folderAt(folder)
      write(join(folder, "job.md"), page(kept))
      if (record.entries(id).length) write(join(folder, "proof.json"), proof(id))
      for (const file of films(kept)) await copier.take(file, join(folder, basename(file)))
      if (kept.picture && inside(join(o.home, "files"), kept.picture) && existsSync(kept.picture)) {
        writeFileSync(join(folder, `picture${extname(kept.picture)}`), readFileSync(kept.picture), { mode: 0o600 })
      }
    }
    folderAt(join(root, "Recipes"))
    for (const recipe of store.list("recipe")) write(freeFile(join(root, "Recipes"), safeName(recipe.name), ".json"), JSON.stringify(recipe, null, 2))
    const everything = Object.fromEntries(copied.map(kind => [kind, store.list(kind)]))
    write(join(root, "everything.json"), JSON.stringify({ ...everything, own: { pact: 1, entries: record.entries(record.own) } }, null, 2))
    write(join(root, "Read me.txt"), [
      `This is a copy of what Pact kept on your Mac on ${day(at)} at ${clock(at)}.`,
      "Jobs has a folder for each job: what was asked and done, its proof, its picture and its films.",
      "Recipes has your recipes, and everything.json has the rest, for programs to read.",
      `${copier.without ? "The films are not in it, because there wasn't room for them. " : ""}Your keys, sign-ins and passwords are not in it.`,
    ].join("\n") + "\n")
  }

  /** into: the folder the person chose at the Mac. The copy is a new folder in it, and is shown in the Finder. */
  async function saveCopy({ into }: Commands["saveCopy"][0]) {
    if (into !== undefined && (typeof into !== "string" || !isAbsolute(into) || !(await stat(into).catch(() => undefined))?.isDirectory())) {
      throw new Sorry("Pact couldn't find that folder. Choose another one.")
    }
    const at = now()
    let root: string | undefined
    try {
      // Not mkdirSync: the Mac may first ask whether Pact may use this folder, and everything else goes on meanwhile.
      if (into === undefined) await mkdir(o.copies, { recursive: true, mode: 0o700 })
      const made = freeFile(into ?? o.copies, `Pact ${day(at)} ${clock(at).replace(":", ".")}`, "")
      await mkdir(made, { mode: 0o700 })
      await fill(root = made, at)
    } catch (error) {
      if (root) rmSync(root, { recursive: true, force: true })
      console.error(`Pact couldn't save a copy: ${error instanceof Error ? error.name : "unknown"}`)
      const refused = ["EACCES", "EPERM"].includes((error as NodeJS.ErrnoException)?.code ?? "")
      throw new Sorry(refused
        ? "Pact isn't allowed to save there. Allow it on your Mac in System Settings, under Privacy & Security, Files and Folders, or choose another folder."
        : "Pact couldn't save a copy. Check that there is room on your disk, then try again.")
    }
    if (into !== undefined) await hands.ask("reveal", { file: root }, { ms: 5000 }).catch(() => {}) // saved all the same
    return { file: asRead(root) }
  }

  // ---------- Forgetting ----------

  const remove = (folder: string, file: string) => { if (inside(folder, file)) rmSync(file, { force: true }) }

  /** Films and picture, then the signed part, then the words: cut off anywhere, it can be done again. */
  async function forget({ job: id, record: signed }: Commands["forget"][0]) {
    if (signed !== undefined && typeof signed !== "boolean") throw new Sorry("Pact couldn't use that. Check what you entered and try again.")
    const found = job(id)
    if (!over(found)) throw new Sorry("Stop this job first.")
    await o.settled?.(found.id)
    const kept = job(found.id)
    for (const film of kept.recordings ?? []) {
      // one that never ended may still be running
      if (film.seconds === undefined && hands.here) await hands.ask("recordEnd", { file: film.file }, { ms: 5000 }).catch(() => {})
      remove(o.folder, film.file)
    }
    const files = join(o.home, "files"), stills = stillsOf(kept.id)
    for (const name of existsSync(files) ? readdirSync(files) : []) if (name.startsWith(stills)) remove(files, join(files, name))
    if (kept.picture) remove(files, kept.picture)
    const sounds = (o.calls?.(kept.id) ?? []).filter(file => inside(o.folder, file) && existsSync(file))
    if (sounds.length && hands.here) await hands.ask("trash", { files: sounds }, { ms: 5000 }).catch(() => {})
    if (signed) record.drop(kept.id)
    store.forget(kept.id)
  }

  return { handlers: { saveProof, saveCopy, forget } }
}
