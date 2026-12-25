// A circle's own chat: what its members write to each other, job or no job. A line goes only over the circle's sealed
// lines between its members' Macs, and is kept on each of them, the newest 500. No server keeps or sees one.
//
// A line is signed by a Mac of whoever wrote it, for one reason: another member may pass it on to someone who was
// away, and nobody can then put words into another's mouth. It is no part of any signed record, as a job's chat isn't.
// Only what a current member wrote is taken, and only from a current member's Mac.
import { limits } from "../../engine/src/limits.ts"
import { createHash } from "node:crypto"
import { sign, signed } from "../../engine/src/crypto.ts"
import type { Id } from "../../engine/src/types.ts"
import { CHAT, type Between, type Card, type Signed, type Wrote } from "./between.ts"
import type { ChatLine, CircleChat, Commands, Room } from "./contract.ts"
import { newId, type Keyring } from "./keys.ts"
import { Sorry, type Handlers } from "./line.ts"
import type { From, Mesh } from "./mesh.ts"
import type { Private } from "./private.ts"

/** A line as it is kept. signed: what a member wrote. job: a shared job began or ended here, which this Mac saw itself. */
export type ChatKeptLine = { id: Id; at: number; signed?: Signed<Wrote>; job?: { room: Id; title: string; is: "started" | "ended"; by?: Id } }
/** unseen: the lines of others that came while the chat wasn't looked at. jobs: the shared jobs a line was written for.
 *  mute: no notice of it. pact: this person's Pact may answer here. */
export type ChatKept = { circle: Id; lines: ChatKeptLine[]; unseen: Id[]; jobs: Record<Id, "started" | "ended">; mute?: true; pact?: true }
declare module "./private.ts" {
  interface Kinds { chat: ChatKept }
}

/** What a notice of a chat may hold: the room, who wrote, and whether a job began. Never a word that was written. */
export type ChatNotice = { circle: Id; room: string; by: string[]; job: boolean }
/** What this person's Pact is given to answer a line: the room's own words, and nothing else of this Mac. */
export type PactAsk = { room: string; owner: string; pact: string; people: string[]; lines: { name: string; words: string; pact: boolean }[]; asked: { name: string; words: string } }

type Circle = { me: Id; keys: Keyring; mesh: Mesh | undefined; cards: Record<Id, Card>; members: Id[]; name: string }

const WORDS = limits.chat.letters
const PAGE = 60 // the lines a page is first shown, and gets with each "Show earlier"
const SOON = 4000 // how long a notice waits for more lines, to be one notice for all of them
const APART = 60_000 // two notices of one chat are at least this far apart
const AHEAD = 5 * 60_000 // a line from further in the future than this is another Mac's wrong clock, or a lie
const FRESH = 2 * 60_000 // a Pact answers only what was written just now, never what is caught up on
const HAS_AGAIN = 15_000 // how often one Mac is told every id that is here
const BEFORE = 30 // the lines a Pact is shown to answer one

const real = (s: Signed<Wrote>) => signed(["pact/1 wrote", s.what], s.sig, s.key)
const order = (a: ChatKeptLine, b: ChatKeptLine) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** Words as lines of the chat, none longer than a line may be and no letter cut in two. */
export function linesOf(words: string): string[] {
  const lines: string[] = []
  let line = ""
  for (const letter of words) {
    if (line.length + letter.length > WORDS) { lines.push(line); line = "" }
    line += letter
  }
  return [...lines, line].map(one => one.trim()).filter(Boolean)
}

/** Whether these words speak to that Pact: "@pact", or its name as a word of its own. */
export function addresses(words: string, pact: string): boolean {
  const flat = (text: string) => text.normalize("NFKC").toLowerCase()
  const said = flat(words), name = flat(pact).trim()
  const word = (one: string) => one !== "" && new RegExp(`(^|[^\\p{L}\\p{N}])@?${one.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}\\p{N}])`, "u").test(said)
  return /(^|[^\p{L}\p{N}])@pact($|[^\p{L}\p{N}])/u.test(said) || word(name)
}

export type Chat = ReturnType<typeof openChat>

export function openChat(o: {
  /** of: a circle this Mac is in, or it throws. gone: this Mac is out of it, or it is no longer here. */
  circles: { list(): { id: Id }[]; of(circle: Id): Circle; gone(circle: Id): boolean; onChange(listen: (circle: Id) => void): () => void }
  rooms?: { list(): Pick<Room, "id" | "circle" | "title" | "state" | "opener">[]; onChange(listen: (room: Id) => void): () => void }
  private: Private
  now(): number
  later(ms: number, done: () => void): () => void
  changed?(circle: Id): void
  notify?(notice: ChatNotice): void
  /** This person's Pact, asked for a few words. Nothing: it has none to give now. It can do nothing but answer. */
  answer?(ask: PactAsk): Promise<string | undefined>
}) {
  const store = o.private
  const listened = new WeakSet<object>()
  const waits = new Map<Id, { off?: () => void; last: number }>() // by circle: a notice that is on its way, and when the last one went
  const hasSaid = new Map<string, number>() // by Mac: when it was last told every id
  const answering = new Map<Id, { busy: boolean }>() // by circle: this person's Pact at work on an answer
  const stops: (() => void)[] = []
  let closed = false

  const circleOf = (circle: unknown): Circle | undefined => {
    if (typeof circle !== "string") return
    try { return o.circles.of(circle) } catch { return }
  }
  const here = (circle: unknown): Circle => {
    const found = circleOf(circle)
    if (!found) throw new Sorry("That room isn’t here any more.")
    return found
  }
  const roomsOf = (circle: Id) => (o.rooms?.list() ?? []).filter(room => room.circle === circle)
  /** What is kept of it. The first time, the shared jobs that are there already get no line: they aren't news. */
  function kept(circle: Id): ChatKept {
    const found = store.get("chat", circle)
    if (found) return found
    const made: ChatKept = { circle, lines: [], unseen: [], jobs: Object.fromEntries(roomsOf(circle).map(room => [room.id, room.state === "over" ? "ended" as const : "started" as const])) }
    store.put("chat", circle, made)
    return made
  }
  const save = (chat: ChatKept) => {
    store.put("chat", chat.circle, chat)
    o.changed?.(chat.circle)
  }
  const print = (chat: ChatKept) => createHash("sha256").update(chat.lines.flatMap(line => line.signed ? [line.id] : []).sort().join(" ")).digest("hex")
  const nameOf = (c: Circle, member: Id) => c.cards[member]?.name ?? "Someone"

  /** Puts a line in its place by its time. Says whether it is new and was kept. */
  function put(chat: ChatKept, line: ChatKeptLine): boolean {
    if (chat.lines.some(one => one.id === line.id)) return false
    const lines = [...chat.lines, line].sort(order).slice(-CHAT)
    if (!lines.includes(line)) return false // older than all that is kept
    chat.lines = lines
    const there = new Set(lines.map(one => one.id))
    chat.unseen = chat.unseen.filter(id => there.has(id))
    return true
  }

  /** Whether a current member wrote it, with a Mac that their card names. */
  const theirs = (c: Circle, circle: Id, s: Signed<Wrote>) =>
    s.what.circle === circle && c.members.includes(s.what.member) && !!c.cards[s.what.member]?.macs.some(mac => mac.key === s.key) && real(s)

  // ---------- Notices ----------

  /** Something came that isn't seen yet: one notice for all that comes in a short while, and none while it is muted. */
  function tell(circle: Id) {
    const wait = waits.get(circle) ?? { last: -APART }
    waits.set(circle, wait)
    if (wait.off) return
    wait.off = o.later(Math.max(SOON, wait.last + APART - o.now()), () => {
      wait.off = undefined
      const c = circleOf(circle), chat = c && store.get("chat", circle)
      if (closed || !c || !chat || chat.mute || !chat.unseen.length) return // seen meanwhile: they have it open
      wait.last = o.now()
      const lines = chat.lines.filter(line => chat.unseen.includes(line.id))
      const by = [...new Set(lines.flatMap(line => line.signed ? [line.signed.what.member] : line.job?.by ? [line.job.by] : []))].map(member => nameOf(c, member))
      o.notify?.({ circle, room: c.name, by, job: lines.some(line => line.job) })
    })
  }

  // ---------- What other Macs say ----------

  function took(circle: Id, c: Circle, s: Signed<Wrote>, from: From) {
    const now = o.now()
    if (!theirs(c, circle, s) || s.what.at > now + AHEAD || !s.what.words.trim()) return
    const chat = kept(circle)
    if (!put(chat, { id: s.what.id, at: s.what.at, signed: s })) return
    const mine = s.what.member === c.me
    if (!mine) chat.unseen = [...chat.unseen, s.what.id]
    save(chat)
    if (!mine) tell(circle)
    // only what its writer's own Mac said just now is answered: nothing that was passed on
    if (from.member === s.what.member && Math.abs(now - s.what.at) < FRESH) void pactAnswers(circle, s.what)
  }

  function heard(circle: Id, from: From, m: Between) {
    if (closed || !("wrote" in m || "chatAt" in m || "chatHas" in m || "know" in m)) return
    const c = circleOf(circle)
    // whoever is out, or has left, is heard no more
    if (!c?.mesh || !c.members.includes(from.member)) return
    const mesh = c.mesh
    if ("wrote" in m) return took(circle, c, m.wrote, from)
    const chat = kept(circle)
    // the first words on every line: each then says how far its chat is
    if ("know" in m) return mesh.pour(from, [{ chatAt: { circle, print: print(chat) } }])
    const all = (back?: true): Between => {
      const lines = chat.lines.filter(line => line.signed)
      return { chatHas: { circle, ids: lines.map(line => line.id), from: chat.lines.length >= CHAT ? chat.lines[0]!.at : 0, ...back && { back } } }
    }
    if ("chatAt" in m) {
      if (m.chatAt.circle !== circle || m.chatAt.print === print(chat)) return
      const mac = `${circle} ${from.member} ${from.mac}`
      if ((hasSaid.get(mac) ?? -HAS_AGAIN) + HAS_AGAIN > o.now()) return
      hasSaid.set(mac, o.now())
      return mesh.pour(from, [all()])
    }
    if (m.chatHas.circle !== circle) return
    const have = new Set(m.chatHas.ids), mine = new Set(chat.lines.map(line => line.id))
    // what they lack of what current members wrote. A line of someone who is out since is passed on no more
    const lack = chat.lines.filter(line => line.signed && !have.has(line.id) && line.at >= m.chatHas.from && theirs(c, circle, line.signed))
    mesh.pour(from, [...lack.map(line => ({ wrote: line.signed! })), ...!m.chatHas.back && m.chatHas.ids.some(id => !mine.has(id)) ? [all(true)] : []])
  }

  function listen(circle: Id) {
    const mesh = circleOf(circle)?.mesh
    if (!mesh || listened.has(mesh)) return
    listened.add(mesh)
    mesh.on((from, m) => heard(circle, from, m))
  }

  // ---------- Writing ----------

  /** It comes after everything that is here already, also when another Mac's clock is ahead of this one's. */
  function write(circle: Id, c: Circle, words: string, pact?: true): Wrote {
    const chat = kept(circle)
    const what: Wrote = { circle, id: newId(), member: c.me, at: Math.max(o.now(), (chat.lines.at(-1)?.at ?? 0) + 1), words, ...pact && { pact } }
    const s: Signed<Wrote> = { what, key: c.keys.person.key, sig: sign(["pact/1 wrote", what], c.keys.person.secret) }
    put(chat, { id: what.id, at: what.at, signed: s })
    save(chat)
    c.mesh?.send("all", { wrote: s })
    return what
  }

  // ---------- This person's Pact ----------

  /** A line that speaks to this person's Pact gets a few words from it, if they said it may answer here. It is given
   *  the room's last lines and can do nothing but answer. What a Pact wrote is never answered, so two never go in rounds. */
  async function pactAnswers(circle: Id, asked: Wrote) {
    if (!o.answer || asked.pact) return
    const c = circleOf(circle), chat = c && store.get("chat", circle), card = c?.cards[c.me]
    if (!c || !chat?.pact || !card || !addresses(asked.words, card.pact.name)) return
    const mine = answering.get(circle) ?? { busy: false }
    answering.set(circle, mine)
    // one answer at a time in a room: a line that comes while it is at work on one isn't answered
    if (mine.busy) return
    mine.busy = true
    o.changed?.(circle)
    try {
      const lines = chat.lines.filter(line => line.signed).slice(-BEFORE).map(line => ({ name: nameOf(c, line.signed!.what.member), words: line.signed!.what.words, pact: !!line.signed!.what.pact }))
      const words = (await o.answer({ room: c.name, owner: card.name, pact: card.pact.name, people: c.members.map(member => nameOf(c, member)), lines, asked: { name: nameOf(c, asked.member), words: asked.words } }))?.trim()
      // still in it, and still allowed to: both can have changed while it thought
      const still = circleOf(circle)
      // all of it is written. One line holds what every Mac takes as a line, so a longer answer goes on in the next
      if (!closed && words && still && store.get("chat", circle)?.pact) for (const line of linesOf(words)) write(circle, still, line, true)
    } catch {
      console.error("Pact: an answer in a room's chat couldn't be given.")
    } finally {
      mine.busy = false
      o.changed?.(circle)
    }
  }

  // ---------- Shared jobs ----------

  /** A shared job that began or ended gets a line. Each Mac writes it for itself, of the jobs it knows of. */
  function jobs(circle: Id) {
    const c = circleOf(circle)
    if (!c) return
    const chat = kept(circle)
    let wrote = false, news = false
    for (const room of roomsOf(circle)) {
      const was = chat.jobs[room.id], is = room.state === "over" ? "ended" as const : "started" as const
      if (was === is || was === "ended") continue
      for (const step of was === undefined && is === "ended" ? ["started", "ended"] as const : [is]) {
        const line: ChatKeptLine = { id: newId(), at: o.now(), job: { room: room.id, title: room.title, is: step, ...step === "started" && c.members.includes(room.opener) && { by: room.opener } } }
        if (!put(chat, line)) continue
        if (step === "started" && room.opener !== c.me) {
          chat.unseen = [...chat.unseen, line.id]
          news = true
        }
      }
      chat.jobs = { ...chat.jobs, [room.id]: is }
      wrote = true
    }
    if (wrote) save(chat)
    if (news) tell(circle)
  }

  // ---------- What a window sees and asks ----------

  const shown = (c: Circle, line: ChatKeptLine): ChatLine => line.signed
    ? { id: line.id, at: line.at, who: line.signed.what.member, words: line.signed.what.words, ...line.signed.what.pact && { pact: true as const } }
    : { id: line.id, at: line.at, job: { room: line.job!.room, title: line.job!.title, is: line.job!.is }, ...line.job!.by && { who: line.job!.by } }

  function view(circle: Id): CircleChat | null {
    const c = circleOf(circle)
    if (!c) return null
    const chat = kept(circle)
    return {
      circle, lines: chat.lines.slice(-PAGE).map(line => shown(c, line)), more: chat.lines.length > PAGE, unseen: chat.unseen.length,
      mute: !!chat.mute, pact: !!chat.pact, pactName: c.cards[c.me]?.pact.name ?? "Pact", ...answering.get(circle)?.busy && { answering: true as const },
    }
  }

  /** The circle is gone here, or this Mac is out of it: what was written in it goes from this Mac too. */
  function forget(circle: Id) {
    waits.get(circle)?.off?.()
    waits.delete(circle)
    answering.delete(circle)
    if (store.get("chat", circle)) store.remove("chat", circle)
  }

  function look(circle: Id) {
    if (closed) return
    if (o.circles.gone(circle)) return forget(circle)
    if (!circleOf(circle)) return // it can't be opened just now: what is kept stays
    listen(circle)
    jobs(circle) // also what began or ended while Pact wasn't running
  }

  const handlers: Pick<Handlers, "chat"> = {
    async chat(details): Promise<Commands["chat"][1]> {
      const circle = String(details.circle), c = here(circle), chat = kept(circle)
      if (details.say !== undefined) {
        const words = String(details.say).trim().slice(0, WORDS)
        if (!words) return
        const what = write(circle, c, words)
        void pactAnswers(circle, what) // their own Pact, spoken to by themselves
      }
      if (details.seen && chat.unseen.length) {
        const now = kept(circle)
        now.unseen = []
        save(now)
      }
      if (details.mute !== undefined || details.pact !== undefined) {
        const now = kept(circle)
        if (details.mute !== undefined) { if (details.mute === true) now.mute = true; else delete now.mute }
        if (details.pact !== undefined) { if (details.pact === true) now.pact = true; else delete now.pact }
        save(now)
      }
      if (details.before !== undefined) {
        const all = kept(circle).lines, at = all.findIndex(line => line.id === details.before)
        if (at < 0) return { lines: [], more: false }
        return { lines: all.slice(Math.max(0, at - PAGE), at).map(line => shown(c, line)), more: at > PAGE }
      }
    },
  }

  stops.push(o.circles.onChange(look))
  if (o.rooms) stops.push(o.rooms.onChange(id => {
    const room = o.rooms!.list().find(one => one.id === id)
    if (room && !closed) jobs(room.circle)
  }))
  for (const { id } of o.circles.list()) look(id)
  for (const one of store.list("chat")) if (o.circles.gone(one.circle)) forget(one.circle)

  return {
    handlers,
    view,
    /** What a circle's line in a list says of its chat. by: who wrote what isn't seen, by name. */
    mark(circle: Id): { unseen: number; mute?: true; by?: string[]; job?: true } | undefined {
      const c = circleOf(circle), chat = c && store.get("chat", circle)
      if (!c || !chat || (!chat.unseen.length && !chat.mute)) return
      const lines = chat.lines.filter(line => chat.unseen.includes(line.id))
      const by = [...new Set(lines.flatMap(line => line.signed ? [line.signed.what.member] : line.job?.by ? [line.job.by] : []))].map(member => nameOf(c, member))
      return { unseen: chat.unseen.length, ...chat.mute && { mute: true }, ...by.length && { by }, ...lines.some(line => line.job) && { job: true } }
    },
    /** This person's own Pact writes a line of its own accord: a look of a promise they started here, or how it ended.
     *  False: this Mac isn't in that room. */
    says(circle: Id, words: string): boolean {
      const c = circleOf(circle), said = words.trim().slice(0, WORDS)
      if (closed || !c || !said) return false
      write(circle, c, said, true)
      return true
    },
    /** The newest line this person wrote here themselves, at this very Mac: signed with this Mac's own key, and not their
     *  Pact's. before: their own few lines before it. Nothing of what anybody else wrote, and nothing that came over the
     *  room's lines, is ever given here: it is what their own Pact may read as theirs. */
    own(circle: Id): { id: Id; at: number; words: string; before: string[]; room: string } | undefined {
      const c = circleOf(circle), chat = c && store.get("chat", circle)
      if (closed || !c || !chat) return
      const mine = chat.lines.flatMap(line => line.signed && line.signed.what.member === c.me && !line.signed.what.pact && line.signed.key === c.keys.person.key && real(line.signed) ? [line.signed.what] : [])
      const last = mine.at(-1)
      return last && { id: last.id, at: last.at, words: last.words, before: mine.slice(-4, -1).map(one => one.words), room: c.name }
    },
    /** Whether this Mac is in that room now. */
    here: (circle: Id) => !closed && !!circleOf(circle),
    /** What another Mac of a circle said. Open so that a test can say what no honest Mac would. */
    heard,
    close() {
      closed = true
      for (const stop of stops) stop()
      for (const wait of waits.values()) wait.off?.()
    },
  }
}
