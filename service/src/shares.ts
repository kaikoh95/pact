// Watch and Control in a room. Each person has two switches for every other person there, both off until they turn
// one on: Watch shows the window that this room's job works in, Control lets that person, and their Pact, use it.
// One hand at a time. It ends by its time, by End, when the room is over, when either leaves it or the circle, and
// when the line is lost. Whoever a window is shown to also sees whose turn it is. "Recording" shows to all.
import type { Hex, Id } from "../../engine/src/types.ts"
import type { Acted, Wanted } from "./act.ts"
import type { Between, Card } from "./between.ts"
import type { JobLine, Room, Sharing } from "./contract.ts"
import { far, notDone, type Far, type FarActed, type FarAsk, type FarWanted } from "./far.ts"
import type { Sight } from "./hand.ts"
import { newId, type Keyring } from "./keys.ts"
import { Sorry } from "./line.ts"
import { readFar, signFar, type MemberHands } from "./member-hands.ts"
import { goesOut, lineFor, LINES, type Doing } from "./share-rules.ts"
import type { From, Mesh } from "./mesh.ts"

const NOT_UNDERSTOOD = "Pact couldn't use that. Check what you entered and try again."
const HAND = 5000 // how long a hand that does nothing keeps its turn
export const START = Uint8Array.of(1), STOP = Uint8Array.of(0) // what a watching Mac says about the pictures, beside a picture's number

export { LINES }
type Sign = Sharing["signs"][string]

/** What a room reads of a job: one of the ten lines, never a name or a price. */
export function signOf(job: JobLine | undefined, own: boolean, recording: boolean, doing: Doing = []): Sign {
  if (!job || job.state === "done" || job.state === "stopped" || job.state === "failed") return { line: "Resting", mood: "resting", recording }
  const mood = job.state === "yours" ? "yours" : job.state === "working" ? "working" : "waiting"
  return { line: own ? job.line.slice(0, 200) : lineFor(job, doing), mood, recording }
}

/** What the owner reads before Control goes on. ai: what that person's Pact says its AI is. */
export const sentence = (name: string, ai: string) =>
  `${name} and ${name}’s Pact can click here. What this window shows then goes to ${name}’s AI${ai ? `, ${ai}` : ""}.`

/** A window as it goes to somebody else's Pact: the window alone. What lies over it stays with its owner, both its
 *  words and any picture it is in. */
export function theirWindow(sight: Sight): Sight {
  if (!sight.over?.length) return sight
  const { over: _, picture: __, ...rest } = sight
  return rest
}

type Grant = { watch: boolean; control: boolean; until: number; ai: string }
type Stream = { arrived(n: number): void; fresh(): void; to(window: number): void; stop(): void }
type Circle = { me: Id; mesh?: Mesh | undefined; cards: Record<Id, Card>; keys?: Keyring }

export function openShares(o: {
  now(): number
  later(ms: number, done: () => void): () => void
  circles: { list(): { id: Id }[]; of(circle: Id): Circle; onChange(listen: (circle: Id) => void): () => void }
  rooms: { list(): Room[]; onChange(listen: (room: Id) => void): () => void }
  /** Whether the person lets their Pact's own words into this circle's rooms. */
  words?(circle: Id): boolean
  /** The window that this room's job works in here, if it has one. */
  window(job: Id): number | undefined
  /** The person is in control of that job themselves. */
  holds(job: Id): boolean
  recording(job: Id): boolean
  /** The live picture of a window, piece by piece, for as long as may() says so. */
  live(watch: { window: number; may(): boolean; meeting(piece: Uint8Array): void }): Stream
  /** Does it in this Mac's own window, as everything is done there: read, weighed, asked about. */
  act(job: Id, wanted: Wanted): Promise<Acted>
  /** A window's width and height, for a finger that names a share of the picture. */
  frame?(window: number): Promise<[width: number, height: number] | undefined>
  /** They are typing something private into that job's window, which never goes out. */
  typing?(job: Id): boolean
  /** The last few things a job did, for which of the ten lines it shows. */
  doing?(job: Id): Doing
  /** What that job's window shows now, with private fields blanked, for a member's Pact that has control. */
  see?(job: Id): Promise<Sight | undefined>
  /** What a member's Pact was last shown of that job's window: the numbers it names are from there. */
  shown?(job: Id, sight: Sight): void
  /** A member's signed touches in this Mac's own record. Without it they are told apart in words only. */
  hands?: MemberHands
  /** Somebody gave this person control of their window, so this person's Pact can use it. */
  given?(room: Id, owner: Id): void
  changed(room: Id): void
}) {
  const gave = new Map<Id, Map<Id, Grant>>() // by room, by person: what they may do here
  const got = new Map<Id, Map<Id, { may: "watch" | "control"; until: number }>>() // by room, by owner
  const signs = new Map<Id, Map<Id, Sign>>() // by room, by person, as they said
  const said = new Map<Id, string>() // by room: this Mac's own sign, as last sent
  const hands = new Map<Id, { who: Id; pact: boolean; off(): void; busy: number }>() // by room: whose turn it is here
  const streams = new Map<string, { room: Id; member: Id; stream: Stream }>() // by circle, member and Mac
  const looking = new Map<string, { room: Id; take(piece: Uint8Array): void }>() // by circle and owner: a window here that watches
  const fars = new Map<string, Far>() // by room and owner
  const followed = new Map<Id, { mesh: unknown; offs: (() => void)[] }>()
  const keeping = new Set<Id>() // rooms whose window still goes out while its owner uses it themselves
  const entered = new Map<string, { job: Id; key: Hex }[]>() // by room and person: where they are a guest in this Mac's record
  let beat: (() => void) | undefined, closed = false

  const room = (id: Id) => o.rooms.list().find(one => one.id === id)
  const circle = (id: Id): Circle | undefined => { try { return o.circles.of(id) } catch { return undefined } }
  const inIt = (r: Room | undefined, person: Id) => r !== undefined && r.state === "in" && r.people.some(p => p.id === person && p.state === "in")
  const jobOf = (r: Room) => r.mine.jobs.find(job => o.window(job.id) !== undefined) ?? r.mine.jobs[0]
  const mayOf = (g: Grant | undefined): "watch" | "control" | null => !g ? null : g.control ? "control" : g.watch ? "watch" : null
  const key = (circleId: Id, from: From) => `${circleId} ${from.member} ${from.mac}`

  // ---------- Ending ----------

  function stopStreams(roomId: Id, person?: Id) {
    for (const [at, one] of streams) {
      if (one.room !== roomId || (person !== undefined && one.member !== person)) continue
      one.stream.stop()
      streams.delete(at)
    }
  }
  /** The turn of whoever had the hand ends in the record too. */
  const handBack = (roomId: Id) => { for (const all of entered) if (all[0].startsWith(`${roomId} `)) for (const one of all[1]) o.hands?.back(one.job) }
  function letGo(roomId: Id, who?: Id) {
    const hand = hands.get(roomId)
    if (!hand || (who !== undefined && hand.who !== who)) return
    hand.off()
    hands.delete(roomId)
    handBack(roomId)
  }
  /** For good: the room is over, or one of the two left it or the circle. Their visit ends in the record. */
  function out(roomId: Id, person: Id, why: "time" | "left") {
    const at = `${roomId} ${person}`
    for (const one of entered.get(at) ?? []) o.hands?.out(one.job, one.key, why)
    entered.delete(at)
  }

  /** Takes back what a person may do here, and tells them. Nothing of the window goes to them after this returns. */
  function end(roomId: Id, person: Id) {
    const all = gave.get(roomId)
    if (!all?.delete(person)) return
    if (!all.size) gave.delete(roomId)
    stopStreams(roomId, person)
    letGo(roomId, person)
    const r = room(roomId)
    if (r) circle(r.circle)?.mesh?.send(person, { shared: { room: roomId, may: null, until: 0 } })
    o.changed(roomId)
  }

  /** What was given me by someone is over. */
  function lose(roomId: Id, owner: Id) {
    const all = got.get(roomId)
    if (!all?.delete(owner)) return
    if (!all.size) got.delete(roomId)
    for (const [at, one] of looking) if (one.room === roomId && at.endsWith(` ${owner}`)) looking.delete(at)
    for (const [at, one] of fars) {
      if (!at.startsWith(`${roomId} ${owner}`)) continue
      one.close()
      fars.delete(at)
    }
    o.changed(roomId)
  }

  /** Everything that has run out, whose room is over, or whose person has left, gone from the circle or lost the line. */
  function look() {
    for (const [roomId, all] of [...gave]) {
      const r = room(roomId), c = r && circle(r.circle)
      for (const [person, grant] of [...all]) {
        const gone = !r || !c || !inIt(r, c.me) || !inIt(r, person) || !c.cards[person]
        if (gone || o.now() >= grant.until || c.mesh?.here(person) === false) end(roomId, person)
        if (gone) out(roomId, person, !r || r.state === "over" ? "time" : "left")
      }
    }
    for (const at of [...entered.keys()]) {
      const [roomId, person] = at.split(" ") as [Id, Id], r = room(roomId), c = r && circle(r.circle)
      if (!r || !c || !inIt(r, c.me) || !inIt(r, person) || !c.cards[person]) out(roomId, person, !r || r.state === "over" ? "time" : "left")
    }
    for (const [roomId, all] of [...got]) {
      const r = room(roomId), c = r && circle(r.circle)
      for (const [owner, mine] of [...all]) {
        if (!r || !c || !inIt(r, c.me) || !inIt(r, owner) || !c.cards[owner] || o.now() >= mine.until || c.mesh?.here(owner) === false) lose(roomId, owner)
      }
    }
    for (const r of o.rooms.list()) {
      // the owner has taken their window themselves: nobody else's hand is in it, which asked() refuses from that moment
      if (hands.has(r.id) && r.mine.jobs.some(job => o.holds(job.id))) { letGo(r.id); o.changed(r.id) }
      tell(r)
    }
    for (const id of [...signs.keys()]) if (room(id)?.state !== "in") signs.delete(id)
    for (const id of [...keeping]) if (room(id)?.state !== "in") keeping.delete(id)
    atItsTime()
  }

  /** This Mac's own sign, to everyone in the room, when it has changed. */
  function tell(r: Room) {
    const c = circle(r.circle)
    if (!c || !inIt(r, c.me)) return void said.delete(r.id)
    const job = jobOf(r)
    const sign = signOf(job, o.words?.(r.circle) ?? false, job !== undefined && o.recording(job.id), job && o.doing?.(job.id))
    const text = JSON.stringify(sign)
    if (said.get(r.id) === text) return
    said.set(r.id, text)
    for (const person of r.people) if (person.id !== c.me && person.state === "in") c.mesh?.send(person.id, { now: { room: r.id, ...sign } })
    o.changed(r.id)
  }

  /** What signs this Mac's touches in somebody else's window: its own key in that circle, and its Pact's. */
  const signer = (c: Circle): Pick<Parameters<typeof far>[0], "sign"> => c.keys ? {
    sign: (signing, wanted, pact) => signFar({ signing, wanted, pact, person: c.keys!.person.secret, pactKey: c.keys!.pact.secret, ids: [newId(), newId(), newId(), newId()] }),
  } : {}

  // ---------- One hand ----------

  /** Whether this one has the hand now. It is theirs if nobody has it. Their own Pact and they are two hands. */
  function takes(roomId: Id, who: Id, pact: boolean): boolean {
    const hand = hands.get(roomId)
    if (hand && (hand.who !== who || hand.pact !== pact)) return false
    hand?.off()
    const next = { who, pact, busy: hand?.busy ?? 0, off: () => {} }
    next.off = o.later(HAND, () => { if (hands.get(roomId) === next && !next.busy) { hands.delete(roomId); handBack(roomId); o.changed(roomId) } })
    hands.set(roomId, next)
    if (!hand) o.changed(roomId)
    return true
  }

  async function asked(circleId: Id, sender: From, ask: FarAsk): Promise<FarActed> {
    const from = sender.member
    const r = room(ask.room), c = circle(circleId), grant = gave.get(ask.room)?.get(from)
    if (!r || !c || r.circle !== circleId || !grant?.control || o.now() >= grant.until || !inIt(r, from)) return notDone("You can't use that window.")
    if ("pass" in ask) {
      letGo(ask.room, from)
      o.changed(ask.room)
      return { how: "done" }
    }
    const pact = ask.as === "pact", card = c.cards[from], name = card?.name ?? "Someone"
    // their AI is another one than the owner was told of: its hands wait until the owner has seen the new name
    if (pact && (c.cards[from]?.pact.ai ?? "") !== grant.ai) return notDone(`${r.people.find(p => p.you)?.name ?? "The owner"} hasn't seen ${name}'s new AI yet.`)
    const job = jobOf(r), window = job && o.window(job.id)
    if (!job || window === undefined) return notDone("There is no window to use yet.")
    if (o.holds(job.id)) return notDone(`${r.people.find(p => p.you)?.name ?? "The owner"} is using it now.`)
    if ("look" in ask) {
      // only looking: nobody's turn, and nothing for the record
      if (!pact || !o.see) return notDone(NOT_UNDERSTOOD)
      const sight = await o.see(job.id).catch(() => undefined)
      if (!sight) return notDone("Pact couldn't read that window just now.")
      o.shown?.(job.id, sight)
      return { how: "done", sight: theirWindow(sight) }
    }
    if (!takes(ask.room, from, pact)) {
      const hand = hands.get(ask.room)!
      return notDone(`${c.cards[hand.who]?.name ?? "Someone"}${hand.pact ? "’s Pact" : ""} is using it now.`)
    }
    const hand = hands.get(ask.room)!
    hand.busy++
    try {
      let wanted = ask.wanted as FarWanted
      if (typeof wanted !== "object" || wanted === null || typeof wanted.act !== "string") return notDone(NOT_UNDERSTOOD)
      // what is opened on a Mac is its owner's and their own Pact's to choose
      if (wanted.act === "open") return notDone("Only its owner opens something on that Mac.")
      let touch: { id: Id; grant: Id } | undefined
      if (o.hands) {
        // they are a guest of this job in this Mac's own record, and each touch is signed on their Mac with their key
        const mac = card?.macs.find(one => one.id === sender.mac)
        if (!card || !mac) return notDone("You can't use that window.")
        const signing = o.hands.enter(job.id, { key: mac.key, pact: card.pact.key }, Math.min(grant.until, r.until))
        const at = `${ask.room} ${from}`
        if (!entered.get(at)?.some(one => one.job === job.id && one.key === mac.key)) entered.set(at, [...entered.get(at) ?? [], { job: job.id, key: mac.key }])
        if (pact && !signing.pact) return notDone(`${name}’s Pact can use this window only from the Mac it first used it from.`)
        const signed = readFar(ask.signed, { signing, wanted: ask.wanted, pact })
        if (!signed) return { ...notDone("That wasn't signed for this window."), sign: { log: signing.log, guest: signing.guest } }
        touch = { id: o.hands.touch(job.id, signing.guest, signed), grant: signing.grant }
      }
      if ("share" in wanted) {
        const [x, y] = wanted.share, frame = await o.frame?.(window)
        if (!frame || !(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return notDone(NOT_UNDERSTOOD)
        wanted = { act: "point", at: [Math.round(x * frame[0]), Math.round(y * frame[1])] }
      }
      // the owner reads who it was in each step
      const who = `${name}${pact ? "’s Pact" : ""}`
      const acted = await o.act(job.id, { ...wanted, say: `${who}: ${String(wanted.say ?? "used the window").slice(0, 200)}`, ...touch && { touch } })
      if (pact && acted.sight) o.shown?.(job.id, acted.sight)
      // what the window shows goes back only to a Pact, which has to read it to use it. A person has the picture
      // what the owner said to their own Pact meanwhile, or that they took over, is told in Pact's words: theirs stay here
      if (acted.why === "said" || acted.why === "taken") return notDone(`${r.people.find(p => p.you)?.name ?? "The owner"} is using it now.`)
      return { how: acted.how, ...acted.words !== undefined && { words: acted.words }, ...acted.why && { why: acted.why }, ...pact && acted.sight && { sight: theirWindow(acted.sight) } }
    } catch (error) {
      return notDone(error instanceof Sorry ? error.message : "The other Mac couldn't do that.")
    } finally {
      hand.busy--
      if (hands.get(ask.room) === hand) takes(ask.room, from, pact) // its five seconds start again
    }
  }

  // ---------- What the other Macs say ----------

  function heard(circleId: Id, from: From, m: Between) {
    const c = circle(circleId)
    if (!c?.cards[from.member]) return
    if ("shared" in m) {
      const { room: id, may, until } = m.shared, r = room(id)
      if (!r || r.circle !== circleId || !r.people.some(p => p.id === from.member)) return
      if (may === null || until <= o.now() || !inIt(r, c.me) || !inIt(r, from.member)) return lose(id, from.member)
      const news = may === "control" && got.get(id)?.get(from.member)?.may !== "control"
      got.set(id, new Map(got.get(id)).set(from.member, { may, until }))
      if (news) o.given?.(id, from.member)
      atItsTime()
      return o.changed(id)
    }
    if ("now" in m) {
      const r = room(m.now.room)
      if (!r || r.circle !== circleId || !inIt(r, from.member)) return
      const { line, mood, recording } = m.now
      // one of the ten, or their Pact's own words: either way it is shown as what they say, cut to a line
      signs.set(r.id, new Map(signs.get(r.id)).set(from.member, { line: line.replace(/\s+/g, " ").slice(0, 200), mood, recording }))
      return o.changed(r.id)
    }
    if ("do" in m) {
      const ask = m.with as FarAsk | null
      const answer = (acted: Acted) => c.mesh?.send(from.member, { did: m.do, got: acted })
      if (typeof ask !== "object" || ask === null || typeof ask.room !== "string") return void answer(notDone(NOT_UNDERSTOOD))
      return void asked(circleId, from, ask).then(answer, () => answer(notDone("The other Mac couldn't do that.")))
    }
    if ("did" in m) for (const [at, one] of fars) if (at.endsWith(` ${from.member}`)) one.heard(m)
  }

  /** Pictures, and what is said about them: a number that arrived, start, stop. */
  function pictures(circleId: Id, from: From, b: Uint8Array) {
    const at = key(circleId, from)
    if (b.length > 4) return looking.get(`${circleId} ${from.member}`)?.take(b)
    const c = circle(circleId)
    if (!c?.cards[from.member]) return
    if (b.length === 4) return streams.get(at)?.stream.arrived(new DataView(b.buffer, b.byteOffset, 4).getUint32(0))
    if (b.length !== 1) return
    const on = streams.get(at)
    if (b[0] === 0) {
      on?.stream.stop()
      return void streams.delete(at)
    }
    if (on) return on.stream.fresh()
    // the room of this circle in which they may see a window, and where there is one
    for (const [roomId, all] of gave) {
      const r = room(roomId), job = r && jobOf(r), window = job && o.window(job.id)
      if (!r || r.circle !== circleId || !mayOf(all.get(from.member)) || window === undefined) continue
      const stream = o.live({
        window,
        // asked right before anything is sent: while the owner has the window themselves, nothing of it goes out
        may: () => !closed && streams.get(at)?.stream === stream && mayOf(gave.get(roomId)?.get(from.member)) !== null && o.now() < gave.get(roomId)!.get(from.member)!.until &&
          goesOut({ holds: o.holds(job!.id), keeps: keeping.has(roomId), typing: o.typing?.(job!.id) ?? false }),
        meeting: piece => c.mesh?.pictures(from, piece),
      })
      streams.set(at, { room: roomId, member: from.member, stream })
      return
    }
  }

  function follow(circleId: Id) {
    const c = circle(circleId)
    if (c?.mesh && followed.get(circleId)?.mesh !== c.mesh) {
      for (const off of followed.get(circleId)?.offs ?? []) off()
      followed.set(circleId, { mesh: c.mesh, offs: [c.mesh.on((from, m) => heard(circleId, from, m)), c.mesh.onPictures((from, b) => pictures(circleId, from, b))] })
    }
    look()
  }

  for (const c of o.circles.list()) follow(c.id)
  const offs = [o.circles.onChange(follow), o.rooms.onChange(() => look())]
  /** Looks again when the next thing given here or to this person runs out. Everything else that ends one is heard of:
   *  a room, a circle or a line that changed, and a job that did. */
  function atItsTime() {
    beat?.()
    beat = undefined
    const next = Math.min(...[...gave.values(), ...got.values()].flatMap(all => [...all.values()].map(one => one.until)))
    if (closed || !Number.isFinite(next)) return
    beat = o.later(Math.max(0, next - o.now()) + 1, () => { beat = undefined; look() })
  }

  return {
    handlers: {
      /** One switch for one person: Watch or Control, on or off. Control lets them see the window too. */
      async share(details: { room: string; person: string; watch?: boolean; control?: boolean; minutes?: number } | { room: string; keep: boolean }): Promise<void> {
        if ("keep" in details) {
          // keep it showing while one uses the window oneself: for everyone who may see it, until it is turned off or the room is over
          if (!room(details.room) || typeof details.keep !== "boolean") throw new Sorry(NOT_UNDERSTOOD)
          if (details.keep) keeping.add(details.room)
          else keeping.delete(details.room)
          return o.changed(details.room)
        }
        const { room: id, person, watch, control, minutes } = details
        const r = room(id), c = r && circle(r.circle)
        if (!r || !c || (watch !== undefined && typeof watch !== "boolean") || (control !== undefined && typeof control !== "boolean") || (minutes !== undefined && !(minutes > 0))) throw new Sorry(NOT_UNDERSTOOD)
        if (!inIt(r, c.me)) throw new Sorry("Join that shared job first.")
        if (person === c.me || !inIt(r, person) || !c.cards[person]) throw new Sorry("That person isn’t in the shared job.")
        const before = gave.get(id)?.get(person)
        const until = minutes !== undefined ? Math.min(o.now() + minutes * 60_000, r.until) : before?.until ?? r.until
        const next: Grant = { watch: watch ?? before?.watch ?? false, control: control ?? before?.control ?? false, until, ai: before?.ai ?? "" }
        // pressing Control is having seen the sentence, with the AI it names
        if (control) next.ai = c.cards[person]!.pact.ai
        if (!next.watch && !next.control) return end(id, person)
        gave.set(id, new Map(gave.get(id)).set(person, next))
        if (!next.control) letGo(id, person)
        c.mesh?.send(person, { shared: { room: id, may: mayOf(next), until } })
        atItsTime()
        o.changed(id)
      },
      /** A finger, words or Return in a window that somebody gave control of, or the hand passed on. */
      async reach({ room: id, person, point, words, key: pressed, pass }: { room: string; person: string; point?: [number, number]; words?: string; key?: "Return"; pass?: true }): Promise<void> {
        const r = room(id), c = r && circle(r.circle), mesh = c?.mesh
        if (!r || !mesh || got.get(id)?.get(person)?.may !== "control") throw new Sorry("You can't use that window.")
        const at = `${id} ${person}`
        const line = fars.get(at) ?? far({ mesh, owner: person, room: id, as: "person", later: o.later, ...signer(c!) })
        fars.set(at, line)
        if (pass) return line.pass()
        const wanted: FarWanted | undefined = Array.isArray(point) && point.length === 2 ? { act: "point", share: [Number(point[0]), Number(point[1])] }
          : typeof words === "string" && words && words.length <= 10_000 ? { act: "type", words }
          : pressed === "Return" ? { act: "keys", keys: "Return" } : undefined
        if (!wanted) throw new Sorry(NOT_UNDERSTOOD)
        const acted = await line.act(wanted)
        if (acted.how !== "done") throw new Sorry(acted.words ?? "That wasn't done.")
      },
    },
    /** One's own Pact in the window that this person gave control of. */
    pact(id: Id, owner: Id): Pick<Far, "act" | "look" | "pass"> | undefined {
      const r = room(id), c = r && circle(r.circle), mesh = c?.mesh
      if (!mesh || got.get(id)?.get(owner)?.may !== "control") return
      const at = `${id} ${owner} pact ${owner}` // found by its owner when an answer comes
      const line = fars.get(at) ?? far({ mesh, owner, room: id, as: "pact", later: o.later, ...signer(c!) })
      fars.set(at, line)
      return line
    },
    /** Who gave this person control of their window in a room, for this person's own Pact. */
    givers(id: Id): { id: Id; name: string }[] {
      const r = room(id)
      return [...got.get(id) ?? []].filter(([, mine]) => mine.may === "control").map(([owner]) => ({ id: owner, name: r?.people.find(p => p.id === owner)?.name ?? "Someone" }))
    },
    /** A window of this Mac's own pages looks at what that person shows. Nothing comes unless they allow it. */
    watch(id: Id, owner: Id, take: (piece: Uint8Array) => void): Stream | undefined {
      const r = room(id), c = r && circle(r.circle)
      if (!r || !c?.mesh || !got.get(id)?.has(owner)) return
      const mesh = c.mesh, at = `${r.circle} ${owner}`
      const macs = c.cards[owner]?.macs.map(mac => ({ member: owner, mac: mac.id })) ?? []
      const say = (b: Uint8Array) => { for (const to of macs) mesh.pictures(to, b) }
      const mine = { room: id, take }
      looking.set(at, mine)
      say(START)
      return {
        arrived(n) { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n); say(b) },
        fresh: () => say(START),
        to: () => {},
        stop() {
          if (looking.get(at) !== mine) return
          looking.delete(at)
          say(STOP)
        },
      }
    },
    view(id: Id): Sharing | null {
      const r = room(id), c = r && circle(r.circle)
      if (!r || !c) return null
      const others = r.people.filter(p => !p.you && p.state === "in")
      const mine = signOf(jobOf(r), true, r.mine.jobs.some(job => o.recording(job.id)))
      const hand = hands.get(id)
      const all = { ...Object.fromEntries(signs.get(id) ?? []), [c.me]: mine }
      return {
        room: id,
        gave: Object.fromEntries(others.map(p => {
          const grant = gave.get(id)?.get(p.id), ai = c.cards[p.id]?.pact.ai ?? ""
          return [p.id, {
            watch: grant?.watch ?? false, control: grant?.control ?? false, until: grant?.until ?? r.until, says: sentence(p.name, ai),
            ...grant?.control && grant.ai !== ai && { changed: ai || "another AI" },
          }]
        })),
        got: Object.fromEntries(got.get(id) ?? []),
        ...hand && { hand: { who: hand.who, pact: hand.pact } },
        signs: all,
        recording: Object.entries(all).filter(([, sign]) => sign.recording).map(([person]) => person),
        keeps: keeping.has(id),
      }
    },
    heard, pictures, look,
    close() {
      closed = true
      beat?.()
      for (const off of offs) off()
      for (const { offs: theirs } of followed.values()) for (const off of theirs) off()
      for (const { stream } of streams.values()) stream.stop()
      streams.clear()
      for (const hand of hands.values()) hand.off()
      for (const id of hands.keys()) handBack(id)
      for (const one of fars.values()) one.close()
    },
  }
}
export type Shares = ReturnType<typeof openShares>
