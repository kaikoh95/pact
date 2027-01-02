// The person has one passport, and each of their Macs is a stamp in it. A Mac is known by its meeting point, which stays
// when it is taken off and comes back. What was last said of a pause is kept by every Mac with the time it was said, and
// the latest counts, so a Mac that was off catches up. Revoked, a Mac is taken off, makes another key and is by itself.
// Only the main Mac keeps which ones are revoked. A Mac's key never leaves it.
import { limits, seconds } from "../../engine/src/limits.ts"
import { readPauses } from "./all-macs.ts"
import type { Commands, ForMac, MacLine, MacStamp, Pause, RevokedMac, Stamp, Views } from "./contract.ts"
import { Sorry } from "./line.ts"
import type { Private } from "./private.ts"

/**
 * mac: what the main Mac calls it, for as long as the two are paired. account: the account this Mac was signed in to when
 * the portal showed that Mac on it. said: what it last said of itself.
 */
export type StampKept = { id: string; name: string; mac?: string; account?: string; print?: string; pause?: Pause; said?: Pause; off?: { at: number; back?: true; code?: true } }
/** A new key is due. now: what goes on is stopped for it. idle: once nothing goes on. joined: when it joins another Mac. */
export type Renewal = { id: "renewal"; when: "now" | "idle" | "joined" }
declare module "./private.ts" {
  interface Kinds { stamp: StampKept; renewal: Renewal }
}

const AGAIN = 5000, TRIES = 3, KNOWN = 10_000 // ms
const SAME = "That can only be done from a Mac on the same account. Sign in to it here, or do it on your main Mac."
const later = (a: Pause | undefined, b: Pause | undefined) => (!a || (b && b.at > a.at) ? b : a)
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

export function openStamps(o: {
  private: Private
  now(): number
  later(ms: number, done: () => void): () => void
  main(): boolean
  lines(): MacLine[]
  /** Whether all the person's Macs are known now. A line that is lost takes none off. */
  known(): boolean
  meet(): string | undefined
  own(): MacStamp
  pause(pause: Pause): Promise<void>
  /** Stops all that goes on here. */
  stop(): Promise<void>
  /** Gives this Mac another key. Refused while something goes on. */
  renew(): Promise<void>
  account(): string | undefined
  onAccount(meet: string, line?: string): boolean
  /** Macs on the account that were taken off before there were stamps. */
  skipped(): { meet: string; name: string }[]
  pass(mac: string, what: keyof Commands, details: object): Promise<unknown>
  toMain(said: Commands["macTells"][0]): Promise<unknown>
  /** Takes that Mac off the cards of the person's rooms. */
  offCards(mac: string): void
  takeOff(meet: string | undefined, mac?: string): void
  bring(meet: string): Promise<void>
  /** This Mac is by itself from now on. */
  leave(): Promise<void>
  /** This Mac becomes the main one, and the one that was is told that it is revoked. */
  replace(): Promise<void>
  changed(): void
}) {
  const store = o.private
  const all = () => store.list("stamp"), of = (meet: string | undefined) => (meet === undefined ? undefined : store.get("stamp", meet))
  const revoked = (mac: string) => all().some(one => one.mac === mac && one.off !== undefined)
  const timed = new Set<string>()
  let bringing: string | undefined, renewing: Promise<boolean> | undefined, leaving = false, asking = false, closed = false, gone = () => {}

  function put(next: StampKept): boolean {
    if (JSON.stringify(store.get("stamp", next.id)) === JSON.stringify(next)) return false
    store.put("stamp", next.id, next)
    return true
  }
  const sameAccount = (meet: string | undefined): boolean => {
    const mine = o.account()
    return mine !== undefined && meet !== undefined && (o.onAccount(meet) || of(meet)?.account === mine)
  }
  const mainLine = () => o.lines().find(mac => mac.main)
  // The main Mac is known by its pairing, as one that is off or has revoked this one says nothing of itself.
  const mainToo = (): boolean => { const main = store.get("main", "main")?.paired; return main !== undefined && (o.onAccount(main.meet, main.mac) || (o.account() !== undefined && of(main.meet)?.account === o.account())) }
  const may = () => o.main() || mainToo()
  const pauseOf = (mac: MacLine): Pause | undefined => (mac.here ? o.own() : later(mac.stamp, of(mac.meet)?.pause))

  function hear(said: Record<string, Pause>): boolean {
    let news = false
    for (const [meet, pause] of Object.entries(said)) {
      if (meet === o.meet()) {
        if (pause.at > o.own().at) void o.pause(pause).then(o.changed, () => console.error("Pact couldn't pause or resume as another Mac of yours said."))
        continue
      }
      const one = of(meet)
      if (one && later(one.pause, pause) === pause) news = put({ ...one, pause }) || news
    }
    return news
  }

  function look() {
    if (closed) return
    let news = false
    const mine = o.account(), lines = o.lines().filter(mac => !mac.here)
    for (const mac of lines) {
      if (mac.meet === undefined) continue
      const had = of(mac.meet)
      // The list still has one that was revoked a moment ago.
      if (had?.off && (!o.main() || had.mac === mac.id)) continue
      const { off: _, ...one } = had ?? { id: mac.meet, name: mac.name }
      const pause = later(one.pause, mac.stamp && { on: mac.stamp.on, at: mac.stamp.at })
      news = put({
        ...one, name: mac.name, mac: mac.id, ...(mine !== undefined && o.onAccount(mac.meet) && { account: mine }),
        ...(mac.stamp && { print: mac.stamp.print, said: { on: mac.stamp.on, at: mac.stamp.at } }), ...(pause && { pause }),
      }) || news
    }
    if (o.known() && lines.every(mac => mac.meet !== undefined)) for (const one of all()) {
      if (one.off || lines.some(mac => mac.meet === one.id)) continue
      store.remove("stamp", one.id)
      news = true
    }
    comeBack()
    const due = store.get("renewal", "renewal")?.when
    if (due === "now" || due === "idle") void renew()
    if (news) o.changed()
  }

  function comeBack() {
    if (!o.main() || bringing !== undefined) return
    const next = all().find(one => one.off?.back && one.mac === undefined && o.onAccount(one.id))
    if (!next) return
    bringing = next.id
    o.bring(next.id).catch(() => {}).finally(() => o.later(AGAIN, () => { bringing = undefined; look() }))
  }

  /** false: something still goes on, and it is tried again. */
  function renew(): Promise<boolean> {
    return renewing ??= (async () => {
      try {
        if (store.get("renewal", "renewal")?.when === "now") await o.stop()
        await o.renew()
        store.remove("renewal", "renewal")
        o.changed()
        return true
      } catch { return false } finally { renewing = undefined }
    })()
  }

  /** whole: what goes on is stopped and the key is replaced. Without it that waits until this Mac joins another. */
  async function goOff(whole: boolean, tell?: () => Promise<unknown>) {
    if (leaving) return
    leaving = true
    try {
      store.put("renewal", "renewal", { id: "renewal", when: whole ? "now" : "joined" })
      if (whole) await renew()
      if (closed) return
      await tell?.().catch(() => {})
      if (!closed) await o.leave()
    } catch (error) {
      console.error(`Pact couldn't finish being revoked, and tries again when it starts: ${error instanceof Error ? error.name : "unknown"}`)
    } finally {
      leaving = false
      o.changed()
    }
  }

  /** Its pairing ends. What was said of it since, such as that it may come back, stays. */
  function end({ id, mac: paired }: StampKept) {
    const now = of(id)
    if (closed || !now?.off || now.mac !== paired) return
    const { mac, ...rest } = now
    put(rest)
    o.takeOff(id, mac)
    o.changed()
  }

  function takeOff(mac: string, done?: true) {
    const line = o.lines().find(one => one.id === mac), one = of(line?.meet) ?? all().find(one => one.mac === mac)
    if (!line || !one) {
      if (line) o.takeOff(line.meet, mac)
      return o.changed()
    }
    const next = { ...one, off: { at: o.now() } }
    put(next)
    o.offCards(mac)
    o.takeOff(one.id)
    if (done) o.later(200, () => end(next)) // the answer goes first
    o.changed()
  }

  async function revoke(mac: string): Promise<void> {
    const lines = o.lines(), line = lines.find(one => one.id === mac), others = lines.filter(one => !one.here)
    if (!line) throw new Sorry("That Mac isn't one of yours any more.")
    if (line.here && !others.length) {
      store.put("renewal", "renewal", { id: "renewal", when: "now" })
      if (!await renew()) throw new Sorry("Something is still going. Pact makes the new key as soon as it has stopped.")
      return
    }
    if (o.main()) {
      if (!line.here) return takeOff(mac)
      const near = others.filter(one => one.reach !== "away")
      if (!near.length) throw new Sorry("Your other Macs are off, and one of them has to become the main Mac first. Turn one on, then try again.")
      const next = near.filter(one => one.meet !== undefined && o.onAccount(one.meet)).sort((a, b) => (b.paired ?? 0) - (a.paired ?? 0))[0]
      if (!next) throw new Sorry("Make another Mac the main one first, in Pairings. Then revoke this one.")
      // That Mac takes over and ends the line this was asked over, maybe before it has answered.
      const over = new Promise<void>(done => { gone = done }), asked = o.pass(next.id, "stamp", { mac: line.id, do: "revoke" })
      await Promise.race([over, asked])
      return void asked.catch(() => {})
    }
    if (line.here) return goOff(true, () => o.toMain({ off: "asked" }))
    if (!mainToo()) throw new Sorry(SAME)
    if (!line.main) return void await o.pass(mainLine()!.id, "stamp", { mac, do: "revoke" })
    const { mac: _, ...one } = of(line.meet!) ?? { id: line.meet!, name: line.name }
    put({ ...one, off: { at: o.now() } })
    o.takeOff(one.id)
    const rest = others.flatMap(mac => (mac.main || mac.meet === undefined ? [] : [mac.meet]))
    await o.replace()
    o.changed()
    void follow(rest)
  }

  /** The other Macs follow the new main Mac. One whose main Mac is on does so by itself. */
  async function follow(macs: string[], tries = TRIES) {
    for (const meet of macs) if (!closed && o.onAccount(meet) && !o.lines().some(mac => mac.meet === meet)) await o.bring(meet).catch(() => {})
    const left = macs.filter(meet => !o.lines().some(mac => mac.meet === meet))
    if (left.length && tries > 1 && !closed) o.later(AGAIN, () => void follow(left, tries - 1))
  }

  async function again(meet: string): Promise<void> {
    if (!o.main()) {
      if (!may()) throw new Sorry(SAME)
      return void await o.pass(mainLine()!.id, "stamp", { mac: meet, do: "again" })
    }
    const one = of(meet)
    if (one && !one.off) return
    if (!one?.mac && o.onAccount(meet)) return o.bring(meet)
    if (!one || !sameAccount(meet)) throw new Sorry("That Mac isn't on your account. Add it again with a code.")
    put({ ...one, off: { ...one.off!, back: true } })
    o.changed()
  }

  async function pause(on: boolean, mac?: string): Promise<void> {
    const lines = o.lines(), asked = mac === undefined ? lines : lines.filter(one => one.id === mac)
    if (!asked.length) throw new Sorry("That Mac isn't one of yours any more.")
    const failed: unknown[] = []
    await Promise.all(asked.map(async line => {
      const at = Math.max(o.now(), (pauseOf(line)?.at ?? 0) + 1)
      if (line.here) return o.pause({ on, at }).catch(error => void failed.push(error))
      const one = line.meet === undefined ? undefined : of(line.meet) ?? { id: line.meet, name: line.name, mac: line.id }
      // A Mac with an older Pact takes only what is said to it directly.
      if (line.reach !== "away") {
        const told = o.pass(line.id, "pause", { on, ...(line.stamp && { at }) })
        if (line.stamp) told.catch(() => {})
        else try { await told } catch (error) { return void failed.push(error) }
      } else if (!one) return void failed.push(new Sorry(`Pact can't reach ${line.name} right now.`))
      if (one) put({ ...one, pause: { on, at } })
    }))
    o.changed()
    if (failed.length) throw failed[0]
  }

  const revokedMacs = (): RevokedMac[] => {
    const list = all().flatMap(({ id, name, print, off }): RevokedMac[] => off ? [{
      meet: id, name, at: off.at, ...(print !== undefined && { print }), ...(off.back && { back: true as const }), ...((o.main() ? !sameAccount(id) : off.code) && { code: true as const }),
    }] : [])
    const before = o.main() ? o.skipped().filter(one => !list.some(other => other.meet === one.meet)).map(one => ({ ...one, at: 0 })) : []
    return [...list, ...before].sort((a, b) => b.at - a.at)
  }
  const pauses = (): Record<string, Pause> => {
    const meet = o.meet(), { on, at } = o.own()
    return { ...Object.fromEntries(all().flatMap(one => (one.pause && !one.off ? [[one.id, one.pause]] : []))), ...(meet !== undefined && { [meet]: { on, at } }) }
  }

  return {
    look, pauses, revoked,
    paused: (mac: MacLine): boolean => pauseOf(mac)?.on === true,
    kept(mac: string): { meet: string; stamp?: MacStamp } | undefined {
      const one = all().find(one => one.mac === mac)
      return one && { meet: one.id, ...(one.said && one.print !== undefined && { stamp: { ...one.said, print: one.print } }) }
    },
    view(): Views["stamps"] {
      return {
        active: o.lines().map((mac): Stamp => {
          const one = mac.here ? undefined : of(mac.meet), print = mac.here ? o.own().print : mac.stamp?.print ?? one?.print
          const waits = mac.reach === "away" && one?.pause && one.pause.at > (one.said?.at ?? -1) && one.pause.on !== (one.said?.on ?? false) ? one.pause.on ? "pause" as const : "resume" as const : undefined
          return {
            id: mac.id, name: mac.name, ...(mac.here && { self: true as const }), ...(mac.main && { main: true as const }), ...(print !== undefined && { print }),
            ...(pauseOf(mac)?.on && { paused: true as const }), ...(waits && { waits }), reach: mac.reach, running: mac.running, ...(!mac.here && !sameAccount(mac.meet) && { code: true as const }),
          }
        }),
        revoked: revokedMacs(), may: may(),
      }
    },
    async handler(details: Commands["stamp"][0]): Promise<void> {
      const { mac, do: what } = Object(details) as { mac?: unknown; do?: unknown }
      if ((what === "pause" || what === "resume") && (mac === undefined || typeof mac === "string")) return pause(what === "pause", mac)
      if (typeof mac !== "string" || (what !== "revoke" && what !== "again")) throw new Sorry("Pact didn't understand that.")
      return what === "revoke" ? revoke(mac) : again(mac)
    },
    /** What another Mac said was last said of pauses. */
    heard(said: Record<string, Pause>): void {
      if (hear(said)) o.changed()
    },
    /** On the main Mac: what it tells each other one. */
    forMac(told: Record<string, ForMac> | null): Record<string, ForMac> | null {
      if (!told) return told
      const more = { pauses: pauses(), revoked: revokedMacs() }
      return {
        ...Object.fromEntries(Object.entries(told).map(([mac, one]) => [mac, { ...one, ...more }])),
        ...Object.fromEntries(all().flatMap(one => (one.off && one.mac !== undefined ? [[one.mac, { asks: [], watch: [] as [], off: { account: sameAccount(one.id) } }]] : []))),
      }
    },
    /** On the main Mac: which others are paired with it now. */
    paired(list: { id: string; here: boolean }[]): void {
      for (const one of all()) {
        if (!one.off || one.mac === undefined) continue
        const there = list.find(other => other.id === one.mac)
        if (!there) end(one)
        else if (there.here && !timed.has(one.mac)) {
          timed.add(one.mac)
          // One with an older Pact doesn't answer. It is taken off all the same.
          o.later(seconds(limits.app.macAnswerSeconds), () => { timed.delete(one.mac!); end(one) })
        }
      }
    },
    /** On the main Mac: another one takes itself off, or is done with what being revoked asks of it. */
    told(mac: string, said: "asked" | "done"): void {
      const one = all().find(one => one.mac === mac)
      if (said === "asked") takeOff(mac, true)
      else if (one?.off) o.later(200, () => end(one))
    },
    /** On another Mac: what the main Mac tells it. */
    fromMain(said: unknown): void {
      if (!isRecord(said) || o.main()) return
      if (isRecord(said.off)) {
        if (leaving || asking) return
        const done = () => o.toMain({ off: "done" })
        if (said.off.account !== true || o.account() === undefined) return void goOff(false, done)
        // The portal says by itself who is on the account, a moment after this Mac is on it.
        const ask = (left: number) => {
          asking = !closed && !mainToo() && left > 0
          if (asking) o.later(500, () => ask(left - 500))
          else if (!closed) void goOff(mainToo(), done)
        }
        return ask(KNOWN)
      }
      let news = isRecord(said.pauses) && hear(readPauses(said.pauses))
      if (Array.isArray(said.revoked)) {
        const list = said.revoked.filter((one): one is RevokedMac => isRecord(one) && typeof one.meet === "string" && typeof one.name === "string" && typeof one.at === "number" && one.meet !== o.meet())
        for (const one of all()) if (one.off && !list.some(other => other.meet === one.id)) { store.remove("stamp", one.id); news = true }
        for (const { meet, name, at, print, back, code } of list) {
          const { mac: _, ...had } = of(meet) ?? { id: meet }
          news = put({ ...had, id: meet, name: name.slice(0, 100), ...(typeof print === "string" && { print: print.slice(0, 40) }), off: { at, ...(back === true && { back: true as const }), ...(code === true && { code: true as const }) } }) || news
        }
      }
      if (news) o.changed()
    },
    /** This Mac was the main one, and another one that takes its place says that it is revoked. */
    async replaced(): Promise<void> {
      gone()
      o.later(200, () => void goOff(true))
    },
    /** This Mac has joined another. */
    joined(): void {
      if (store.get("renewal", "renewal")?.when === "joined") store.put("renewal", "renewal", { id: "renewal", when: "idle" })
    },
    close(): void { closed = true },
  }
}
