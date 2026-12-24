// 0.4, a job for several people, put together: the lists between Macs, this Mac's AI doing a part in the clean window,
// shares of something bought together, and what the pages are shown of all three. Everything the service's other parts
// need of it comes from here, so that main.ts only opens it.
import { mkdirSync, rmSync } from "node:fs"
import { homedir, hostname, userInfo } from "node:os"
import { join } from "node:path"
import { canon } from "../../engine/src/canon.ts"
import { print } from "../../engine/src/crypto.ts"
import { without } from "../../engine/src/room.ts"
import type { Id, RoomBody, Step } from "../../engine/src/types.ts"
import type { Ais } from "./ais.ts"
import { asRecipeParts, fromRecipeParts } from "./asker.ts"
import { readAgain } from "./checking.ts"
import type { Job, JobLine, Room, Views as Shown } from "./contract.ts"
import { openDoorway, type Doorway } from "./doorway.ts"
import type { Hands } from "./hands.ts"
import type { Jobs } from "./jobs.ts"
import { newId, type Keyring } from "./keys.ts"
import { Sorry, type Handlers } from "./line.ts"
import { openLists, type ListKept } from "./lists.ts"
import { sharesOf, unfit, usedCents } from "./owe.ts"
import { openParts, type CleanWindow, type Starting } from "./parts.ts"
import type { Private, RecipeKept } from "./private.ts"
import type { Ledger } from "./record.ts"
import type { Group, Rooms, Under } from "./rooms.ts"
import { shown } from "./tools.ts"
import type { Views } from "./views.ts"

/** A part that this Mac's AI did for somebody, as its person's page shows it once it is over. */
export type PartJob = { job: Id; for: string; room?: Id; sent?: string }
declare module "./private.ts" {
  interface Kinds { partJob: PartJob; listRecipe: { job: Id; recipe: Id; blanks: Record<string, string> } }
}

const HOUR = 3_600_000

export function openSeveral(o: {
  home: string
  rooms: Rooms
  circles: Under
  jobs: Jobs
  hands: Hands
  ais: Pick<Ais, "pick">
  views: Views
  shown: { job(id: string): Job | null; now(): Shown["now"] } // the views of a person's own jobs, as they were
  private: Private
  record: Ledger
  keys: Keyring
  macName(): string
  now(): number
  later(ms: number, done: () => void): () => void
  saveRecipe: Handlers["saveRecipe"] // of a job that had no list
  /** For tests: a clean window that isn't the Mac's. */
  window?(part: Id): CleanWindow
}) {
  const store = o.private, { rooms } = o
  let doorway: Promise<Doorway> | undefined

  // ---------- The clean window, through the hands ----------

  /** A window of PactClean's for this part: signed in to nothing, out only through the doorway, gone when the part ends. */
  const cleanWindow = (part: Id): CleanWindow => {
    const folder = join(o.home, "parts", part.replace(/[^\w-]/g, ""))
    let window: number | undefined
    return {
      async open(address) {
        const door = await (doorway ??= openDoorway())
        mkdirSync(folder, { recursive: true, mode: 0o700 })
        const opened = await o.hands.ask("open", { url: address, ...(window !== undefined && { window }), clean: { part, door: door.port, folder } })
        window = opened.window.id
        const sight = await o.hands.ask("see", { window, blank: [], settle: 3000, all: true })
        // the page's words alone, without the numbers an AI presses by
        return shown(sight, true).split("\n").slice(1).map(line => line.replace(/^\| /, "").replace(/^\d+ /, "")).join("\n")
      },
      end() {
        void o.hands.ask("cleanEnd", { part }).catch(() => {})
        // nothing that came with a file goes anywhere in this version: what the window left is taken away
        try { rmSync(folder, { recursive: true, force: true }) } catch { /* it wasn't made */ }
      },
    }
  }
  const window = o.window ?? cleanWindow

  // ---------- A part, as a job on this Mac's own page ----------

  type Running = { line: JobLine; wish: string; ai: string; part: PartJob }
  const running = new Map<Id, Running>()
  const me = () => store.get("me", "me")
  /** What must never be in anything that leaves: this person's names and this Mac's. */
  const own = (): string[] => {
    const user = (() => { try { return userInfo().username } catch { return "" } })()
    const circleNames = o.circles.list().flatMap(c => { try { const of = o.circles.of(c.id); return [of.cards[of.me]?.name ?? ""] } catch { return [] } })
    return [me()?.name ?? "", user, homedir(), o.macName(), hostname(), ...circleNames].filter(Boolean)
  }

  const parts = openParts({
    brain: () => o.ais.pick(), window, own, now: o.now, later: o.later, paused: () => me()?.paused === true,
    shown: {
      open(p: Starting) {
        const job = newId()
        running.set(job, {
          line: { id: job, title: p.ask.title.slice(0, 60), line: "Getting started", state: "working", started: o.now() },
          wish: p.ask.words, ai: o.ais.pick()?.brain.name ?? "", part: { job, for: p.for, ...(p.room !== undefined && { room: p.room }) },
        })
        o.views.changed("now")
        return job
      },
      line(job, words) {
        const one = running.get(job)
        if (!one) return
        one.line.line = words
        o.views.changed("now")
        o.views.changed(`job/${job}`)
      },
      close(job, outcome, sent) {
        const one = running.get(job)
        if (!one) return
        running.delete(job)
        // kept only once it is over, so that nothing ever carries a stranger's words on as this person's own job
        try {
          store.put("job", job, { ...one.line, state: outcome, line: outcome === "done" ? "Handed in" : "Given back", ended: o.now(), wish: one.wish, ai: one.ai, control: "pact", plan: [], ...(sent !== undefined && { result: sent }) }, job)
          store.put("partJob", job, { ...one.part, ...(sent !== undefined && { sent }) }, job)
        } catch { /* the page forgets it */ }
        o.views.changed("now")
        o.views.changed("history")
        o.views.changed(`job/${job}`)
      },
    },
  })

  const lists = openLists({
    rooms, circles: o.circles, private: store, parts, window: () => window(`check-${newId()}`), now: o.now, later: o.later,
    ai: () => o.ais.pick()?.brain.id ?? "", paused: () => me()?.paused === true,
    jobTitle: job => store.get("job", job)?.title,
    changed({ room, job, helping }) {
      if (room !== undefined) o.views.changed(`room/${room}`)
      if (job !== undefined) o.views.changed(`job/${job}`)
      if (helping) o.views.changed("helping")
    },
    read(ask, result) {
      const picked = o.ais.pick()
      return picked ? readAgain({ ...picked, window: window(`read-${newId()}`), later: o.later }, ask, result) : Promise.resolve(null)
    },
  })
  o.jobs.several(lists.several)

  // ---------- What is shown ----------

  o.views.provide("helping", () => lists.helping())
  o.views.provide("room/", name => {
    const room = rooms.list().find(one => `room/${one.id}` === name)
    if (!room) return null
    const state = rooms.record(room.id).state()
    return { ...room, lists: lists.of(room.id), shares: sharesOf(state), usedCents: usedCents(state), ...(state.terms?.most && { most: state.terms.most }) } satisfies Room
  })
  o.views.provide("now", () => {
    const now = o.shown.now()
    return { ...now, jobs: [...[...running.values()].map(one => one.line), ...now.jobs] }
  })
  o.views.provide("job/", name => {
    const id = name.slice("job/".length), one = running.get(id)
    if (one) {
      return {
        ...one.line, wish: one.wish, ai: one.ai, control: "pact", plan: [], steps: [], chat: [], questions: [], recordings: [], why: [],
        labels: { allowed: "enforced", happened: "claimed" }, proof: { entries: 0, ok: true }, part: one.part,
      } satisfies Job
    }
    const job = o.shown.job(id)
    if (!job) return null
    const list = lists.forJob(id), part = store.get("partJob", id)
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
        // their press was their yes, to their own share too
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
    store.put("recipe", recipe.id, recipe)
    const now = store.get("job", job)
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
        if (room === undefined || !question) throw new Sorry("Only something asked in a room can be shared.")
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

    async paid({ room, step, member }) {
      if (typeof room !== "string" || typeof step !== "string" || typeof member !== "string") throw new Sorry("Pact couldn't use that. Check what you entered and try again.")
      await rooms.record(room).sign("person", { kind: "share.paid", step, member })
    },

    /** A part that this Mac does for somebody is stopped by giving it back. */
    async stop(details) {
      if (typeof details.job === "string" && (lists.stop(details.job) || parts.stop(details.job))) return
      return base.stop(details)
    },
  }

  return {
    handlers, lists, parts,
    close() {
      lists.close()
      parts.close()
      void doorway?.then(door => door.close()).catch(() => {})
    },
  }
}
