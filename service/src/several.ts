// 0.4, a job for several people, put together: the lists between Macs, this Mac's AI doing a part in the clean window,
// a person's own second Mac, shares of something bought together, files in pieces, and what the pages are shown of them
// all. Everything the service's other parts need of it comes from here, so that main.ts only opens it.
import { limits as platform } from "../../engine/src/limits.ts"
import { execFile } from "node:child_process"
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { homedir, hostname, userInfo } from "node:os"
import { extname, join } from "node:path"
import { canon } from "../../engine/src/canon.ts"
import { print } from "../../engine/src/crypto.ts"
import { without } from "../../engine/src/room.ts"
import type { Id, Limits, RoomBody, Step } from "../../engine/src/types.ts"
import type { Ais } from "./ais.ts"
import { asRecipeParts, fromRecipeParts } from "./asker.ts"
import { readAgain } from "./checking.ts"
import type { Room } from "./contract.ts"
import { openDoorway, type Doorway } from "./doorway.ts"
import { lineOfFile, openFetch } from "./fetch.ts"
import type { Hands } from "./hands.ts"
import type { Jobs } from "./jobs.ts"
import { newId, type Keyring } from "./keys.ts"
import { Sorry, type Handlers } from "./line.ts"
import { openLists, type ListKept } from "./lists.ts"
import { sharesOf, unfit, usedCents } from "./owe.ts"
import { openMate, openMateWorker, openOwnLists, type WorkAnswer, type WorkSaid } from "./own-list.ts"
import { openPartJobs } from "./part-job.ts"
import { leftOver, type CleanWindow, type FileLine } from "./parts.ts"
import type { Private, RecipeKept } from "./private.ts"
import { asRead, day, freeFile } from "./recordings.ts"
import type { Ledger } from "./record.ts"
import { PRACTICE } from "./practice.ts"
import type { Group, Rooms, Under } from "./rooms.ts"
import { openOwe } from "./share-job.ts"
import { openSmall } from "./small-job.ts"
import type { Till } from "./till.ts"
import { shown } from "./tools.ts"
import type { Views } from "./views.ts"

declare module "./private.ts" {
  interface Kinds { listRecipe: { job: Id; recipe: Id; blanks: Record<string, string> }; fileAt: { print: string; path: string } }
}

const HOUR = 3_600_000
const TYPES: Record<string, string> = { ".txt": "text/plain", ".md": "text/plain", ".csv": "text/csv", ".json": "application/json", ".pdf": "application/pdf", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".zip": "application/zip" }

export function openSeveral(o: {
  home: string
  rooms: Rooms
  circles: Under
  jobs: Jobs
  hands: Hands
  ais: Pick<Ais, "pick" | "list">
  views: Views
  shown: { job(id: string): import("./contract.ts").Job | null }
  private: Private
  record: Ledger
  keys: Keyring
  macName(): string
  now(): number
  later(ms: number, done: () => void): () => void
  saveRecipe: Handlers["saveRecipe"] // of a job that had no list
  saveProof: Handlers["saveProof"] // of a job
  proofs: string // the folder proofs are saved in
  /** One limit over this person's own Macs, where there is more than this one. */
  till?: Pick<Till, "active" | "hold" | "end" | "main">
  month(): number
  /** On a Mac that isn't the main one: a question to the main Mac. */
  toMain?(): (<T>(what: string, details: unknown) => Promise<T>) | undefined
  /** The pages of a circle that is only practice, if it is one. */
  pretend?(circle: Id | undefined): CleanWindow | undefined
  /** For tests: a clean window that isn't the Mac's. */
  window?(part: Id): CleanWindow
}) {
  const store = o.private, { rooms } = o
  let doorway: Promise<Doorway> | undefined
  const door = () => (doorway ??= openDoorway()).then(one => one.port)
  const me = () => store.get("me", "me")
  const limits = (): Limits => store.get("limits", "limits")!

  // ---------- Where a part's files lie ----------

  const partsHome = join(o.home, "parts")
  const folder = (part: Id) => join(partsHome, part.replace(/[^\w-]/g, ""))
  // what a part that didn't end properly left, unfinished downloads too, goes at the start
  try {
    for (const name of leftOver(existsSync(partsHome) ? readdirSync(partsHome) : [], new Set())) rmSync(join(partsHome, name), { recursive: true, force: true })
  } catch { /* nothing was left */ }
  const downloads = new Map<Id, string[]>() // by part: what its clean window downloaded, as the hands told
  const told = o.hands.onTold(news => {
    if (news.told !== "downloaded" || !news.file.startsWith(`${folder(news.part)}/`)) return
    downloads.set(news.part, [...(downloads.get(news.part) ?? []), news.file].slice(0, platform.list.files))
  })
  const fileAt = { at: (of: string) => store.get("fileAt", of)?.path, keep: (of: string, path: string) => store.put("fileAt", of, { print: of, path }) }
  const lineOf = (path: string): FileLine | undefined => {
    const line = lineOfFile(path, path.split("/").at(-1) ?? "file", TYPES[extname(path).toLowerCase()] ?? "application/octet-stream", newId())
    if (line) fileAt.keep(line.print, path)
    return line
  }
  /** Marked as downloaded from the internet, as the Mac marks what a browser saved. It is never opened by itself. */
  const mark = (file: string) => {
    execFile("/usr/bin/xattr", ["-w", "com.apple.quarantine", `0083;${Math.floor(o.now() / 1000).toString(16)};Pact;`, file], { timeout: 5000 }, () => {})
  }
  const pick = async () => (await o.hands.ask("pick", {}, { ms: 600_000 })).files.filter(file => typeof file === "string" && file.startsWith("/")).slice(0, platform.list.files)

  // ---------- The clean window, through the hands ----------

  /** A window of PactClean's for looking again: signed in to nothing, out only through the doorway, gone when it ends. */
  const cleanWindow = (part: Id): CleanWindow => {
    let window: number | undefined
    return {
      async open(address) {
        mkdirSync(folder(part), { recursive: true, mode: 0o700 })
        const opened = await o.hands.ask("open", { url: address, ...(window !== undefined && { window }), clean: { part, door: await door(), folder: folder(part) } })
        window = opened.window.id
        const sight = await o.hands.ask("see", { window, blank: [], settle: 3000, all: true })
        // the page's words alone, without the numbers an AI presses by
        return shown(sight, true).split("\n").slice(1).map(line => line.replace(/^\| /, "").replace(/^\d+ /, "")).join("\n")
      },
      end() { endWindow(part, false) },
    }
  }
  function endWindow(part: Id, keep: boolean) {
    downloads.delete(part)
    // what the window left is taken away once its program has gone, unless a result's files are still to be fetched:
    // those go at the next start
    void o.hands.ask("cleanEnd", { part }).catch(() => {}).finally(() => {
      if (!keep) try { rmSync(folder(part), { recursive: true, force: true }) } catch { /* it wasn't made */ }
    })
  }
  const window = o.window ?? cleanWindow

  // ---------- A part, as a job of this Mac's own ----------

  /** What must never be in anything that leaves: this person's names and this Mac's. */
  const own = (): string[] => {
    const user = (() => { try { return userInfo().username } catch { return "" } })()
    const circleNames = o.circles.list().flatMap(c => { try { const of = o.circles.of(c.id); return [of.cards[of.me]?.name ?? ""] } catch { return [] } })
    const email = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/
    return [me()?.name ?? "", user, homedir(), o.macName(), hostname(), ...circleNames, ...store.list("like").flatMap(like => like.words.match(email) ?? [])].filter(Boolean)
  }
  const gives = () => store.get("helping", "helping")?.mine ?? { minutes: 60, keep: 20 }
  const parts = openPartJobs({
    jobs: o.jobs, questions: o.jobs.desk.questions, door, folder: part => { mkdirSync(folder(part), { recursive: true, mode: 0o700 }); return folder(part) },
    endWindow, own, now: o.now, gives,
    planUsed: () => { const id = o.ais.pick()?.brain.id; return o.ais.list().find(ai => ai.id === id)?.plan?.used },
    lineOf, pick, downloads: part => downloads.get(part) ?? [],
  })

  // ---------- Small jobs: a share, and a friend's question that waits for a press ----------

  const small = openSmall({ record: o.record, private: store, keys: o.keys, limits, now: o.now, circleOf: rooms.circleOf, changed: job => { o.views.changed("now"); o.views.changed(`job/${job}`) } })
  // a question doesn't outlive a restart: what asked is closed, and asks again
  for (const left of small.left()) if (!store.list("share").some(share => share.job === left.id)) small.close(left.id, "stopped", "Pact was restarted")
  // 0.1.6 kept only the room of a small job. One from a practice room that is still here is marked as practice too.
  for (const job of store.list("job")) if (job.apart && job.room !== undefined && job.circle === undefined && rooms.circleOf(job.room) === PRACTICE) store.put("job", job.id, { ...job, circle: PRACTICE }, job.id)
  const owe = openOwe({
    rooms, circles: o.circles, record: o.record, private: store, small, questions: o.jobs.desk.questions, limits, now: o.now, month: o.month,
    spent: () => o.jobs.desk.paid(), till: () => o.till?.active() ? o.till : undefined,
  })

  /** Asks this Mac's own person something of a friend's, as a small job with one question. Their press, or nothing if it went. */
  async function askPerson(room: Id, title: string, question: Parameters<Jobs["desk"]["questions"]["ask"]>[1]): Promise<boolean | undefined> {
    const { job } = small.open(title, "Waiting for you", room)
    const reply = await o.jobs.desk.questions.ask(job, question).reply
    if ("gone" in reply) { small.close(job, "stopped", "It wasn’t answered"); return }
    small.close(job, reply.yes ? "done" : "stopped", reply.yes ? "You said yes" : "You said no")
    return reply.yes
  }

  // ---------- A second Mac of the same person ----------

  const mate = openMate({ now: o.now, later: o.later })
  const worker = openMateWorker({
    toMain: () => { const ask = o.toMain?.(); return ask && ((said: WorkSaid) => ask<WorkAnswer>("work", said)) },
    parts, mac: () => o.keys.person.device, later: o.later,
  })
  const ownLists = openOwnLists({
    record: o.record, private: store, parts, mate, mac: () => o.keys.person.device, ai: () => o.ais.pick()?.brain.id ?? "", now: o.now, later: o.later,
    jobTitle: job => store.get("job", job)?.title, changed: job => o.views.changed(`job/${job}`),
    files: { pick, add: (list, ask, paths) => lists.fileLines(list, ask, paths), came: part => join(folder(part), "came"), at: fileAt.at },
  })

  // ---------- Lists between Macs ----------

  const fetch = openFetch({ mesh: circle => { try { return o.circles.of(circle).mesh as import("./mesh.ts").Mesh | undefined } catch { return undefined } }, later: o.later })
  const lists = openLists({
    rooms, circles: o.circles, private: store, parts, now: o.now,
    // the pretend shop of a practice room is no real site: its page is read where it is, and nothing is opened
    window: room => o.pretend?.(rooms.circleOf(room)) ?? window(`check-${newId()}`),
    ai: () => o.ais.pick()?.brain.id ?? "", paused: () => me()?.paused === true,
    jobTitle: job => store.get("job", job)?.title,
    changed({ room, job, helping }) {
      if (room !== undefined) { o.views.changed(`room/${room}`); asksHelp(room) }
      if (job !== undefined) o.views.changed(`job/${job}`)
      if (helping) o.views.changed("helping")
    },
    read(ask, result) {
      const picked = o.ais.pick()
      return picked ? readAgain({ ...picked, window: window(`read-${newId()}`), later: o.later }, ask, result) : Promise.resolve(null)
    },
    fetch, mate,
    askOwn: ({ room, whom, title, places }) => askPerson(room, `${whom} asks for: ${title}`, {
      kind: "own", title: `${whom} asks for: ${title}`, yes: "Let my Pact do it", no: "Not this",
      lines: [`It uses ${places.join(", ")}, signed in as you.`, "Your Pact works only in these places, under your own limits.", `You see all of what would go before anything is sent to ${whom}.`],
    }),
    files: {
      pick, textOf: async file => (await o.hands.ask("textOf", { file }, { ms: 120_000 })).pages,
      came: part => join(folder(part), "came"),
      saved: (list, name) => join(o.home, "got", list.replace(/[^\w-]/g, ""), name.replace(/[\\/\0]/g, "_")),
      mark, ...fileAt,
      text(list, name, text) {
        const file = join(o.home, "got", list.replace(/[^\w-]/g, ""), "sent", name.replace(/[\\/\0]/g, "_"))
        mkdirSync(join(file, ".."), { recursive: true, mode: 0o700 })
        writeFileSync(file, text, { mode: 0o600 })
        return file
      },
    },
  })
  // the tools split and parts: in a room among friends, or over this person's own two Macs
  o.jobs.several((job, tool, details, signal) => lists.roomOf(job) === undefined && ownLists.may() ? ownLists.several(job, tool, details, signal) : lists.several(job, tool, details, signal))

  // ---------- "Ana would like help", on Now as well as in the room ----------

  const helpAsked = new Map<Id, Id>() // by list: the small job that asks
  function asksHelp(room: Id) {
    let all: ReturnType<typeof lists.of>
    try { all = lists.of(room) } catch { return }
    for (const list of all) {
      const asking = helpAsked.get(list.id)
      if (list.you !== "asked" || list.state !== "going") {
        // answered in the room, or over: the question goes
        if (asking !== undefined) { helpAsked.delete(list.id); o.jobs.desk.questions.withdraw(asking, "moot") }
        continue
      }
      if (asking !== undefined) continue
      let whom = "Someone"
      try { whom = o.circles.of(rooms.circleOf(room)!).cards[list.asker]?.name ?? whom } catch { /* the name it has */ }
      const { job } = small.open(`${whom} would like help`, "Waiting for you", room)
      helpAsked.set(list.id, job)
      const count = list.parts.length
      void o.jobs.desk.questions.ask(job, {
        kind: "help", title: `Help ${whom}?`, yes: "Help", no: "Not now",
        lines: [list.title, `${count === 1 ? "1 part" : `${count} parts`}`, "Your Pact opens web pages in a clean window. It can’t see your things.", "Your AI is used, and its maker’s terms may not foresee this.", `Sites in ${whom}’s parts see your internet address.`],
      }).reply.then(async reply => {
        helpAsked.delete(list.id)
        if ("gone" in reply) return small.close(job, "stopped", "It was answered in the shared job")
        await lists.handlers.help({ room, list: list.id, yes: reply.yes }).catch(() => {})
        small.close(job, reply.yes ? "done" : "stopped", reply.yes ? `Helping ${whom}` : "Not now")
      }).catch(() => {})
    }
  }
  for (const room of rooms.list()) asksHelp(room.id)

  // ---------- What is shown ----------

  o.views.provide("helping", () => lists.helping())
  o.views.provide("room/", name => {
    const room = rooms.list().find(one => `room/${one.id}` === name)
    if (!room) return null
    const state = rooms.record(room.id).state(), all = lists.of(room.id)
    // the Mac that keeps the order is also the one that asked: everything waits for it, and nobody goes on without it
    const waits = room.trouble?.goOn && all.some(list => list.state === "going" && list.asker === room.opener)
    return {
      ...room, lists: all, shares: sharesOf(state), usedCents: usedCents(state), ...(state.terms?.most && { most: state.terms.most }),
      ...(waits && { trouble: { words: `${room.trouble!.words}. The list is theirs, so everything waits for it.` } }),
    } satisfies Room
  })
  o.views.provide("job/", name => {
    const id = name.slice("job/".length)
    const job = o.shown.job(id)
    if (!job) return null
    const list = lists.forJob(id) ?? ownLists.forJob(id), part = store.get("job", id)?.part
    return { ...job, ...(list && { list }), ...(part && { part: { for: part.for, ...(part.room !== undefined && { room: part.room }), ...(part.sent !== undefined && { sent: part.sent }) } }) }
  })

  // ---------- Shares ----------

  const pending = new Map<Id, NonNullable<Step["shares"]>>() // by room: the shares its person chose for what their Pact asks next
  const plain = rooms.group
  /** The room's own asking, with the shares their person chose. Everybody with a share says yes themselves. */
  rooms.group = (room: Id): Group => {
    const group = plain(room)
    return {
      ...group,
      async ask(step, said) {
        const shares = pending.get(room)
        if (!shares) return group.ask(step, said)
        pending.delete(room)
        const record = rooms.record(room), state = record.state(), mine = o.circles.of(rooms.circleOf(room)!).me
        const body: RoomBody & { kind: "step.asked" } = { kind: "step.asked", step: { ...step, what: "", until: Math.min(o.now() + HOUR, state.terms!.until), shares }, without: without(state) }
        const entry = await record.ask(body, said)
        // their press was their yes, to their own share too: whoever pays has had the whole price through their own gate
        if (record.state().steps[step.id]!.voters.includes(mine) || Object.hasOwn(shares.cents, mine)) await record.sign("person", { kind: "step.answered", step: step.id, asked: entry.hash, yes: true })
      },
    }
  }

  // ---------- A recipe for several ----------

  /** The list of an ended job as a "steps" recipe, signed as every recipe is. */
  function saveListRecipe(job: Id, kept: ListKept, name: string): Id {
    const made = asRecipeParts(kept.parts, kept.asks)
    const title = name.replace(/\s+/g, " ").trim().slice(0, 100)
    if (!title) throw new Sorry("Give it a name.")
    const recipe: RecipeKept = {
      id: newId(), version: 1, name: title, about: store.get("job", job)?.wish ?? kept.title, kind: "steps",
      needs: { macs: made.people, apps: [], signedIn: [], people: made.people }, blanks: [],
      steps: made.parts.map(part => ({ words: part.title })), parts: made.parts,
      made: { by: o.keys.person.id, at: o.now(), from: job }, worked: 0, failed: 0, avatar: me()?.avatar ?? "fire",
    }
    const { worked: _, failed: __, avatar: ___, ...signed } = recipe
    o.record.write(o.record.own, "person", { kind: "recipe.signed", recipe: recipe.id, version: 1, print: print(canon(JSON.parse(JSON.stringify(signed))), recipe.id) })
    const now = store.get("job", job)
    store.put("recipe", recipe.id, { ...recipe, ...(now && now.state !== "done" && { unfinished: true as const }) })
    if (now) store.put("job", job, { ...now, recipe: recipe.id }, job)
    return recipe.id
  }

  const base = o.jobs.handlers
  const handlers: Partial<Handlers> = {
    ...lists.handlers,

    /** With a recipe for several, the people chosen are its person 1, person 2, and its list is there at once. */
    async getHelp(details) {
      const waits = typeof details.job === "string" ? store.get("listRecipe", details.job) : undefined
      const recipe = waits && store.get("recipe", waits.recipe)
      if (!recipe?.parts) return lists.handlers.getHelp(details)
      const people = Array.isArray(details.people) ? details.people : []
      const suggested = fromRecipeParts(recipe.parts, waits!.blanks, people)
      if ("no" in suggested) throw new Sorry(suggested.no)
      const got = await lists.handlers.getHelp(details)
      const no = lists.propose(details.job, recipe.name, suggested)
      if (no !== null) throw new Sorry(no)
      return got
    },

    async ask(details) {
      const recipe = typeof details.recipe === "string" ? store.get("recipe", details.recipe) : undefined
      if (!recipe?.parts) return base.ask(details)
      // its own words are the wish, and its list comes when the friends are asked: nothing is split again
      const blanks = Object.fromEntries(Object.entries((details.blanks ?? {}) as Record<string, unknown>).filter((one): one is [string, string] => typeof one[1] === "string"))
      const started = await base.ask({ words: recipe.about, ...(details.mostCents !== undefined && { mostCents: details.mostCents }), ...(details.record !== undefined && { record: details.record }) })
      store.put("listRecipe", started.job, { job: started.job, recipe: recipe.id, blanks }, started.job)
      return started
    },

    async saveRecipe(details) {
      const kept = typeof details.job === "string" ? store.list("list", details.job).filter(one => one.job === details.job && one.v > 0).at(-1) : undefined
      if (!kept || details.kind !== "steps") return o.saveRecipe(details)
      if (store.get("job", details.job)?.ended === undefined) throw new Sorry("That job isn't finished yet.")
      return { recipe: saveListRecipe(details.job, kept, String(details.name ?? "")) }
    },

    async answer(details) {
      if (details.shares !== undefined) {
        const job = typeof details.question === "string" ? store.get("question", details.question)?.job : undefined
        const question = typeof details.question === "string" ? store.get("question", details.question) : undefined
        const room = job === undefined ? undefined : store.get("job", job)?.room
        if (room === undefined || !question) throw new Sorry("Only something asked in a shared job can be shared.")
        const state = rooms.record(room).state()
        const shares = { pays: String(details.shares.pays), cents: { ...details.shares.cents } }
        const mine = o.circles.of(rooms.circleOf(room)!).me
        if (shares.pays !== mine) throw new Sorry("Whoever asks is who pays.")
        const why = unfit(shares, question.money, member => state.members[member]?.joined === true && !state.members[member]!.left)
        if (why) throw new Sorry(why)
        if (details.yes) pending.set(room, shares)
      }
      const { shares: _, ...rest } = details
      return base.answer(rest)
    },

    ...owe.handlers,

    /** A yes in the room to something with a share of one's own is the yes to that share: it goes through this person's
     *  own gate and holds the amount in their own month first. The room's vote alone is never enough. */
    async vote(details) {
      if (typeof details.room !== "string" || typeof details.step !== "string" || !owe.owes(details.room, details.step)) return rooms.handlers.vote(details)
      if (typeof details.yes !== "boolean") throw new Sorry("Pact couldn't use that. Check what you entered and try again.")
      await owe.vote(details.room, details.step, details.yes, details.signed)
    },

    /** A list in a room, or one over this person's own Macs. */
    async list(details) {
      return ownLists.has(details.list) ? ownLists.list(details) : lists.handlers.list(details)
    },

    /** A file for a part of one's own list, or one more for an own part that is about to be sent. */
    async addFile(details) {
      if (typeof details.job === "string" && await parts.addFile(details.job)) return
      if (ownLists.has(details.list)) return ownLists.addFile(details.list, details.part)
      return lists.handlers.addFile(details)
    },

    /** Anyone in the room can save the proof of a list, during and after. A job's own proof is as it was. */
    async saveProof(details) {
      if (!("list" in details)) return o.saveProof(details) // a job's, or a room's two stories
      if (typeof details.room !== "string" || typeof details.list !== "string") throw new Sorry("Pact couldn't use that. Check what you entered and try again.")
      const proof = lists.proof(details.room, details.list, details.results === true)
      const folder = join(o.proofs, "Proofs")
      mkdirSync(folder, { recursive: true, mode: 0o700 })
      const file = freeFile(folder, `Pact proof ${day(o.now())}`, ".json")
      writeFileSync(file, `${JSON.stringify(proof, null, 2)}\n`, { mode: 0o600, flag: "wx" })
      await o.hands.ask("reveal", { file }, { ms: 5000 }).catch(() => {}) // saved all the same
      return { file: asRead(file) }
    },

    /** A second Mac of this person's asks for a part to do. */
    async work(details) { return mate.heard(details) },

    /** Stop on a share's own small job is a no. Everything else is the jobs' own: a part that is stopped is given back. */
    async stop(details) {
      if (typeof details.job === "string" && owe.stop(details.job)) return
      return base.stop(details)
    },
  }

  return {
    handlers, lists, parts, owe, ownLists,
    close() {
      told()
      owe.close()
      worker.close()
      mate.close()
      ownLists.close()
      lists.close()
      parts.close()
      fetch.close()
      void doorway?.then(door => door.close()).catch(() => {})
    },
  }
}
