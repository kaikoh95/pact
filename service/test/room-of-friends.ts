import { mkdirSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { print } from "../../engine/src/crypto.ts"
import type { Id, Kind, Step } from "../../engine/src/types.ts"
import type { Between, Card } from "../src/between.ts"
import { withoutPhones, withPhone } from "../src/cards.ts"
import type { Circles } from "../src/circles.ts"
import type { Circle, RoomLine } from "../src/contract.ts"
import { newId, openKeys, type Keyring } from "../src/keys.ts"
import { Sorry } from "../src/line.ts"
import { openLists } from "../src/lists.ts"
import type { From, Mesh } from "../src/mesh.ts"
import type { CleanWindow, PartAsk, PartResult } from "../src/parts.ts"
import { openPrivate } from "../src/private.ts"
import { openRooms, type Rooms, type Under } from "../src/rooms.ts"

import { PRACTICE } from "../src/reach.ts"
export { PRACTICE }

export type Script = {
  name: string; avatar: Kind
  joins?: number | "never"
  answers?: (step: Step) => { yes: boolean; after: number } | "never"
  leaves?: number
  buys?: boolean
  shares?: "watch"
  lists?: boolean
  helps?: "good" | "invents" | "quiet"
}

export const FRIENDS: Script[] = [
  { name: "Mo", avatar: "water", joins: 700, buys: true, lists: true },
  { name: "Kim", avatar: "grass", joins: 1400, shares: "watch", helps: "good" },
  { name: "Lee", avatar: "fire", joins: 2100, helps: "good" },
]

const LAMPS: Record<string, string> = { "Lamp A": "$18.00", "Lamp B": "$24.00", "Lamp C": "$31.00" }
const PAGE = "https://practice.shop/lamps"
const SHOP_PAGE = `The pretend shop\n${Object.entries(LAMPS).map(([name, price]) => `${name} ${price}`).join("\n")}`
export const SHOP_WINDOW: CleanWindow = { open: async address => address === PAGE ? SHOP_PAGE : Promise.reject(new Error("gone")), end() {} }
const LIST = {
  title: "Three lamps in the pretend shop",
  parts: Object.keys(LAMPS).map(name => ({ title: `The price of ${name}`, words: `Open practice.shop/lamps and find the price of ${name}. Nothing real is bought.`, columns: ["Lamp", "Price"], rows: [name], after: [], minutes: 5 })),
}

export function practiceResult(helps: NonNullable<Script["helps"]>, ask: PartAsk): PartResult | null {
  if (helps === "quiet") return null
  if (!ask.columns) return { text: helps === "good" ? SHOP_PAGE : "", pages: [PAGE], whole: true }
  const names = ask.rows?.length ? ask.rows : Object.keys(LAMPS)
  const rows = names.map(name => ({ cells: ask.columns!.map((_, i) => i === 0 ? name : LAMPS[name] ?? "not shown"), from: PAGE, seen: [`${name} ${LAMPS[name] ?? ""}`.trim()] }))
  return { rows: helps === "good" ? rows : rows.map(row => ({ ...row, cells: row.cells.slice(1) })), pages: [PAGE], whole: true }
}

const SOON = 800
const SHOP = { app: "io.kaikoh.pact.practice", site: "practice.shop" }
const BUTTON = "The button says “Buy now”"
const WORDS = "“Lamp B, in the pretend shop. Nothing real is bought.”"

type Hooks = Parameters<Circles["attach"]>[0]
type Node = { id: Id; keys: Keyring; card: Card; before: Card[]; under: Under; hooks?: Hooks; listeners: Set<(from: From, m: Between) => void> }
type Friend = Node & { script: Script; rooms: Rooms; close(): void }

export function openPractice(o: {
  home: string
  people?: Script[]
  now(): number
  later?(ms: number, done: () => void): () => void
  me(): { name: string; avatar: Kind }
  currency(): string
}) {
  const later = o.later ?? ((ms: number, done: () => void) => { const timer = setTimeout(done, ms); return () => clearTimeout(timer) })
  const people = o.people ?? FRIENDS
  const folder = join(o.home, "practice")
  const listeners = new Set<(circle: Id) => void>()
  const changed = () => { for (const listen of [...listeners]) listen(PRACTICE) }
  let you: Node | undefined
  let friends: Friend[] = []
  let hooks: Hooks | undefined
  const timers = new Set<() => void>()
  function after(ms: number, done: () => unknown) {
    const off = later(ms, () => {
      timers.delete(off)
      void Promise.resolve().then(done).catch(() => {})
    })
    timers.add(off)
  }

  const all = (): Node[] => you ? [you, ...friends] : []

  const deliver = (from: Node, to: Node, m: Between) => {
    const text = JSON.stringify(m)
    setImmediate(() => {
      if (!all().includes(to)) return
      const sender = { member: from.id, mac: from.keys.person.device }
      for (const listen of [...to.listeners]) listen(sender, JSON.parse(text) as Between)
    })
  }

  function node(keys: Keyring, name: string, avatar: Kind): Node {
    const me: Node = { id: keys.person.id, keys, card: card(keys, name, avatar), before: [], listeners: new Set(), under: undefined! }
    const mesh: Mesh = {
      here: member => all().some(one => one.id === member),
      open: () => () => {},
      send(member, m) { for (const one of all()) if (one !== me && (member === "all" || one.id === member)) deliver(me, one, m) },
      pour(to, series) { for (const m of series) for (const one of all()) if (one !== me && one.id === to.member) deliver(me, one, m) },
      pictures: () => {},
      on(listen) {
        me.listeners.add(listen)
        return () => { me.listeners.delete(listen) }
      },
      onPictures: () => () => {},
    }
    const cards = () => Object.fromEntries(all().map(one => [one.id, one.card])) as Record<Id, Card>
    const had = (member: Id): Card[] => all().filter(one => one.id === member).flatMap(one => [...one.before, one.card])
    me.under = {
      list: () => [{ id: PRACTICE }],
      of(circle) {
        if (circle !== PRACTICE) throw new Sorry("That room isn't here.")
        return {
          me: me.id, keys: me.keys, mesh, cards: cards(),
          history: (member: Id) => had(member),
          card: (member: Id, v: number) => had(member).find(one => one.v === v),
        }
      },
      attach(given) { me.hooks = given },
      touched: () => {},
      onChange: () => () => {},
    }
    return me
  }

  const card = (keys: Keyring, name: string, avatar: Kind): Card => ({
    circle: PRACTICE, member: keys.person.id, v: 1, name, avatar, practice: true,
    pact: { id: keys.pact.id, key: keys.pact.key, name: `${name}'s Pact`, ai: "" },
    macs: [{ id: keys.person.device, key: keys.person.key, line: "", meet: "" }], phones: [],
  })

  const keysIn = (name: string) => {
    const at = join(folder, name)
    mkdirSync(at, { recursive: true, mode: 0o700 })
    return { at, keys: openKeys(at, "Mac") }
  }

  function friend(script: Script, i: number): Friend {
    const { at, keys } = keysIn(`friend-${i + 1}`)
    const one = node(keys, `${script.name} (practice)`, script.avatar) as Friend
    const store = openPrivate(at)
    const planned = new Set<string>()
    const once = (what: string, ms: number, done: () => unknown) => {
      if (planned.has(what)) return
      planned.add(what)
      after(ms, done)
    }
    let rooms: Rooms
    function act(id: Id) {
      const room = rooms.list().find(r => r.id === id)
      if (!room || room.state === "over") return
      if (room.state === "asked") {
        if (script.joins !== "never") once(`join ${id}`, script.joins ?? SOON, () => rooms.handlers.room({ id, join: true }))
        return
      }
      if (script.leaves !== undefined) once(`leave ${id}`, script.leaves, () => rooms.handlers.room({ id, leave: true }))
      if (script.shares) once(`share ${id}`, SOON, () => { if (you) one.under.of(PRACTICE).mesh?.send(you.id, { shared: { room: id, may: script.shares!, until: room.until } }) })
      const state = rooms.record(id).state()
      for (const [step, asked] of Object.entries(state.steps)) {
        if (asked.by === one.id || !asked.voters.includes(one.id) || asked.answers[one.id] !== undefined || rooms.record(id).tally(step).is !== "waiting") continue
        const answer = script.answers ? script.answers(asked.step) : { yes: true, after: SOON }
        if (answer !== "never") once(`say ${step}`, answer.after, () => rooms.handlers.vote({ room: id, step, yes: answer.yes }))
      }
      if (!script.buys) return
      const mine = Object.entries(state.steps).find(([, asked]) => asked.by === one.id)
      if (mine) {
        const [step] = mine
        if (rooms.record(id).tally(step).is === "yes") once(`buy ${step}`, SOON, async () => {
          const group = rooms.group(id)
          await group.begin(step)
          await group.done(step, "done", print(step, newId()))
        })
      } else if (Object.values(state.members).every(m => m.joined || m.left)) {
        once(`ask ${id}`, SOON, () => rooms.group(id).ask({
          id: newId(), meaning: "pay", where: SHOP, money: { cents: 2400, currency: o.currency() }, own: print(id, newId()),
        }, [BUTTON, WORDS]))
      }
    }
    rooms = openRooms({ circles: one.under, private: store, now: o.now })
    const { helps } = script
    let busy = 0
    const lists = script.lists || helps ? openLists({
      rooms, circles: one.under, private: store, now: o.now, later, window: () => SHOP_WINDOW, ai: () => "other",
      parts: {
        busy: () => busy > 0, found: () => ({ found: 0 }), spentUp: () => false,
        start(p) {
          busy++
          let stop!: () => void
          const done = new Promise<PartResult | null>(resolve => {
            const result = helps ? practiceResult(helps, p.ask) : null
            if (helps !== "quiet") after(SOON, () => resolve(result))
            stop = () => resolve(null)
          }).finally(() => { busy-- })
          return { job: "", done, stop }
        },
      },
    }) : undefined
    const listed = (id: Id) => {
      if (!lists) return
      const state = rooms.record(id).state()
      if (helps) for (const list of lists.of(id)) if (list.you === "asked" && list.state === "going") once(`help ${list.id}`, SOON, () => lists.handlers.help({ room: id, list: list.id, yes: true }))
      if (script.lists && !Object.values(state.lists).some(list => list.asker === one.id) && Object.values(state.members).every(m => m.joined || m.left)) {
        once(`list ${id}`, 2 * SOON, async () => {
          const made = lists.draftIn(id, LIST.title, LIST.parts)
          if (typeof made === "string") await lists.handlers.list({ list: made, send: true })
        })
      }
    }
    const off = rooms.onChange(id => { act(id); try { listed(id) } catch {} })
    return Object.assign(one, {
      script, rooms,
      wake: () => { for (const room of rooms.list()) { act(room.id); listed(room.id) } },
      close() {
        off()
        lists?.close()
        rooms.close()
        store.close()
      },
    })
  }

  function open(): Id[] {
    if (!you) {
      const { keys } = keysIn("you")
      const { name, avatar } = o.me()
      you = node(keys, name, avatar)
      try {
        const kept = (JSON.parse(readFileSync(cardsAt(), "utf8")) as Card[]).map(one => ({ ...you!.card, v: one.v, phones: one.phones }))
        if (kept.length) [you.before, you.card] = [kept.slice(0, -1), kept.at(-1)!]
      } catch {}
      you.hooks = hooks
      // every node's rooms listen as they open, so all of them are there before anything is said
      friends = people.map(friend)
      changed()
      for (const one of friends) (one as Friend & { wake(): void }).wake()
      setImmediate(() => {
        for (const from of all()) {
          for (const to of all()) if (from !== to) deliver(from, to, { know: { list: 1, cards: {}, rooms: from.hooks?.seen(PRACTICE, to.id) ?? {} } })
        }
      })
    }
    return friends.map(one => one.id)
  }

  const cardsAt = () => join(folder, "you", "cards.json")
  function recard(next: Card) {
    if (!you || next === you.card) return
    you.before = [...you.before, you.card]
    you.card = next
    writeFileSync(cardsAt(), JSON.stringify([...you.before, you.card]), { mode: 0o600 })
    changed()
  }

  function close() {
    for (const off of timers) off()
    timers.clear()
    for (const one of friends) one.close()
    friends = []
    you = undefined
  }

  const under: Under = {
    list: () => you ? [{ id: PRACTICE }] : [],
    of(circle) {
      if (!you) throw new Sorry("That room isn't here.")
      return you.under.of(circle)
    },
    attach(given) {
      hooks = given
      if (you) you.hooks = given
    },
    touched: () => changed(),
    onChange(listen) {
      listeners.add(listen)
      return () => { listeners.delete(listen) }
    },
  }

  return {
    under,
    resume() { if (existsSync(join(folder, "you", "keys.json"))) open() },
    start: open,
    circle(): Circle | undefined {
      if (!you) return
      const me = you.id
      return {
        id: PRACTICE, name: "Practice", starter: me, invites: [], shows: "plain", rooms: (hooks?.lines(PRACTICE) ?? []) as RoomLine[],
        people: all().map(({ id, card }) => ({ id, name: card.name, avatar: card.avatar, pact: card.pact.name, ...id === me && { you: true as const }, here: true, practice: true as const, macs: 1 })),
      }
    },
    phone(given: unknown) {
      const { id, key } = Object(given) as Record<string, unknown>
      const next = you && typeof id === "string" && /^[\w-]{1,64}$/.test(id) && typeof key === "string" && /^[0-9a-f]{64}$/.test(key) ? withPhone(you.card, { id, key }) : undefined
      if (!next) throw new Sorry("Pact couldn't use that. Check what you entered and try again.")
      recard(next)
    },
    unphone(phones: Id[]) { if (you) recard(withoutPhones(you.card, phones)) },
    remove() {
      close()
      rmSync(folder, { recursive: true, force: true })
      changed()
    },
    close,
  }
}

export function withPractice(real: Under, practice: Under): Under {
  const which = (circle: Id) => circle === PRACTICE ? practice : real
  return {
    // a circle from outside that calls itself Practice is not one
    list: () => [...real.list().filter(c => c.id !== PRACTICE), ...practice.list()],
    of: circle => which(circle).of(circle),
    attach(hooks) {
      real.attach(hooks)
      practice.attach(hooks)
    },
    touched: circle => which(circle).touched(circle),
    onChange(listen) {
      const offs = [real.onChange(listen), practice.onChange(listen)]
      return () => { for (const off of offs) off() }
    },
  }
}
