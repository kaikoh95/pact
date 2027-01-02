// Another Mac of the person, used from here as from a browser paired with it. There is one sealed line to each of them for
// all that is shown of it and done on it, and one for each window that looks at a screen there, has its controls or is on a
// call. What may not be asked over them is in reach.ts. A window talks to its own Mac and doesn't notice.
import { open, pair, type Paired, type Socket } from "../../sealed/src/browser.ts"
import { say, type Sealed } from "../../sealed/src/seal.ts"
import { signEntry } from "../../sealed/src/sign.ts"
import { limits, seconds } from "../../engine/src/limits.ts"
import type { Event } from "../../engine/src/types.ts"
import type { Commands, Question, Views } from "./contract.ts"
import { Sorry, type Wire } from "./line.ts"
import { windowOn } from "./macs.ts"
import { farId, farOf } from "./mac-id.ts"
import { MY, NOT_FROM_A_MAC } from "./reach.ts"
import { soundWay, TOGETHER, unbundle } from "./sound.ts"

/** What belongs to the one window it is asked in, so that it goes over the line of that window. */
const OF_A_WINDOW = new Set(["live", "touch", "keys", "enter", "unlock", "copy", "paste", "take", "back", "call", "onCall", "hangUp", "hearIn"])
const QUIET = 60_000 // ms a line with nothing going on is kept
const AGAIN = 2000, LATEST = 60_000 // ms until a Mac that could not be reached is tried again

type Signer = NonNullable<NonNullable<Views["browsers"]>["signer"]>
type Details = Record<string, unknown>

export type Hop = {
  /** The other Mac a command is for, when it goes this way. */
  takes(name: string, details: unknown): string | undefined
  ask(mac: string, name: string, details: unknown): Promise<unknown>
  picture(data: Uint8Array): boolean
  sound(packet: Uint8Array): boolean
  close(): void
}

export function openHops(o: {
  at: string
  name(): string
  socket: (url: string, protocols: string[]) => Socket
  later(ms: number, done: () => void): () => void
  /** A code from that Mac that lets this one in, with no words to compare: both are the person's, and it came over their own lines. */
  code(mac: string): Promise<string>
  nameOf(mac: string): string
  /** What is asked, when its yes or no has to be signed. */
  signs(mac: string, question: string): Question["sign"]
  /** Whether a browser on the portal signed this itself. */
  signedBy(browser: string, event: unknown): event is Event
  /** The other Mac a call goes on at, when none goes on here. */
  callAt(): string | undefined
  /** The id of this Mac itself. */
  self(): string
  /** Whether that Mac is one of the person's, and within reach. */
  there(mac: string): boolean
  /** Shows that Mac that this one is on its account, which lets this one do more there. false: it isn't, or can't be asked. */
  prove?(paired: Paired): Promise<boolean>
}) {
  // One pairing for each other Mac, kept in memory only. That Mac ends it when it gives the next code, or when this Mac is taken off.
  const pairings = new Map<string, Promise<Paired>>()
  const away = (mac: string) => new Sorry(`Pact can't reach ${o.nameOf(mac)} right now. Check that it is on and Pact is open there.`)

  function pairing(mac: string): Promise<Paired> {
    const had = pairings.get(mac)
    if (had) return had
    const next = o.code(mac).then(code => pair(o.at, code, { name: o.name() }, { words() {}, socket: o.socket }))
    pairings.set(mac, next)
    void next.then(paired => proving(mac, paired)).catch(() => {})
    next.catch(() => { if (pairings.get(mac) === next) pairings.delete(mac) })
    return next
  }

  const proofs = new Map<Paired, Promise<boolean>>()
  function proving(mac: string, paired: Paired): Promise<boolean> {
    const had = proofs.get(paired)
    if (had) return had
    const next = (o.prove?.(paired) ?? Promise.resolve(false)).catch(() => false)
    proofs.set(paired, next)
    void next.then(yes => {
      if (!yes) proofs.delete(paired)
      else shared.fars.get(mac)?.here?.again(`${MY}browsers`)
    })
    return next
  }

  type Ask = ReturnType<typeof windowOn>["ask"]
  type Far = {
    here?: { ask: Ask; line: Sealed; watch(): void; again(name: string): void } | undefined
    paired?: Paired; signer?: Signer; waits: Set<() => void>; failed?: Error; off?: (() => void) | undefined; close(): void
  }
  const ends = new Set<(mac: string) => void>()

  function openFars(w: {
    names?(mac: string): string[]
    heard?(mac: string, name: string, value: unknown): void
    data?(mac: string, kind: number, data: Uint8Array): void
    /** The line was gone and is back. */
    back?(mac: string, ask: Ask): void
    busy(mac: string): boolean
    ended(mac: string): void
  }) {
    const fars = new Map<string, Far>()
    let closed = false

    function end(mac: string) {
      const far = fars.get(mac)
      if (!far) return
      fars.delete(mac)
      w.ended(mac)
      far.off?.()
      far.close()
      if (far.waits.size) far.failed ??= away(mac)
      for (const go of [...far.waits]) go()
    }

    function rest(mac: string) {
      const far = fars.get(mac)
      far?.off?.()
      if (far) far.off = w.busy(mac) ? undefined : o.later(QUIET, () => end(mac))
    }

    function dial(mac: string): Far {
      const far: Far = { waits: new Set(), close: () => {} }
      fars.set(mac, far)
      let anew = false
      const begin = () => void pairing(mac).then(paired => {
        if (fars.get(mac) !== far) return
        far.paired = paired
        let before = false, mine: ReturnType<typeof windowOn> | undefined
        const dialled = open(paired, {
          socket: o.socket, later: o.later,
          state(state) {
            if (state !== "here") { far.here = undefined; mine?.close(); mine = undefined }
            if (state !== "removed") return
            void pairings.get(mac)?.then(now => { if (now === paired) pairings.delete(mac) })
            dialled.close()
            // That Mac started again, or gave this one a newer code. One it has taken off gets no other.
            if (anew) return end(mac)
            anew = true
            pairings.delete(mac)
            begin()
          },
          ready(line) {
            const now = mine = windowOn(line, { more: { names: () => ["browsers", ...w.names?.(mac) ?? []], heard(name, value) {
              if (name !== "browsers") return w.heard?.(mac, name, value)
              const signer = (value as Views["browsers"] | null)?.signer
              if (!signer) return
              far.signer = signer
              far.here = { ask: now.ask, line, watch: now.watch, again: now.again }
              anew = false
              for (const go of [...far.waits]) go()
            } } })
            line.onmessage = (kind, data) => { if (kind === 0) now.heard(say(data)); else w.data?.(mac, kind, data) }
            line.onclose = () => { now.close(); if (mine === now) { mine = undefined; far.here = undefined } }
            if (!before) return void (before = true)
            w.back?.(mac, now.ask)
          },
        })
        far.close = () => dialled.close()
      }).catch((error: unknown) => {
        if (fars.get(mac) !== far) return // ended since: when Pact quits, what names that Mac is closed by now
        far.failed = error instanceof Sorry ? error : away(mac)
        end(mac)
      })
      begin()
      return far
    }

    function reach(mac: string): Promise<{ ask: Ask; far: Far }> {
      if (closed) return Promise.reject(away(mac))
      const far = fars.get(mac) ?? dial(mac)
      if (far.here) return Promise.resolve({ ask: far.here.ask, far })
      return new Promise((done, fail) => {
        const over = () => { far.waits.delete(go); off() }
        const go = () => {
          over()
          if (far.here) done({ ask: far.here.ask, far })
          else fail(far.failed ?? away(mac))
        }
        const off = o.later(seconds(limits.app.macAnswerSeconds), () => { over(); fail(away(mac)) })
        far.waits.add(go)
      })
    }
    ends.add(end)
    return {
      fars, reach, rest, end,
      close() {
        closed = true
        for (const mac of [...fars.keys()]) end(mac)
        ends.delete(end)
      },
    }
  }

  type Shown = { users: Set<(value: unknown) => void>; value?: unknown }
  const shown = new Map<string, Map<string, Shown>>()
  const tries = new Map<string, { failed: number; off?: (() => void) | undefined }>()
  const asking = new Map<string, number>()
  const told = (mac: string, name: string, value: unknown) => {
    const one = shown.get(mac)?.get(name)
    if (!one) return
    one.value = value
    for (const heard of [...one.users]) heard(value)
  }
  const shared = openFars({
    names: mac => [...shown.get(mac)?.keys() ?? []].map(name => MY + name),
    heard: (mac, name, value) => told(mac, name.slice(MY.length), value ?? null),
    busy: mac => !!shown.get(mac)?.size || !!asking.get(mac),
    ended: mac => { if (shown.get(mac)?.size) again(mac) },
  })

  function again(mac: string) {
    const one = tries.get(mac) ?? { failed: 0 }
    tries.set(mac, one)
    one.off?.()
    // One that can't be shown is said to be, so that nothing waits for it. What was shown before stays.
    for (const [name, { value }] of shown.get(mac) ?? []) if (value === undefined) told(mac, name, null)
    one.off = o.later(Math.min(LATEST, AGAIN * 2 ** one.failed++), () => { one.off = undefined; look(mac) })
  }

  function look(mac: string) {
    if (!shown.get(mac)?.size || shared.fars.has(mac) || tries.get(mac)?.off || !o.there(mac)) return
    void shared.reach(mac).then(() => tries.delete(mac), () => shared.end(mac))
  }

  function watch(mac: string, name: string, heard: (value: unknown) => void): () => void {
    const all = shown.get(mac) ?? new Map<string, Shown>()
    shown.set(mac, all)
    const one = all.get(name) ?? { users: new Set() }
    all.set(name, one)
    one.users.add(heard)
    if (one.value === undefined && tries.get(mac)?.off) one.value = null
    if (one.value !== undefined) heard(one.value)
    const follow = () => { shared.fars.get(mac)?.here?.watch(); shared.rest(mac) }
    if (one.users.size === 1) follow()
    look(mac)
    return () => {
      if (!one.users.delete(heard) || one.users.size) return
      if (all.get(name) === one) all.delete(name)
      follow()
    }
  }

  async function askMac<T>(mac: string, what: keyof Commands, details: unknown): Promise<T> {
    if (!o.there(mac)) throw away(mac)
    asking.set(mac, (asking.get(mac) ?? 0) + 1)
    try {
      const { ask, far } = await shared.reach(mac)
      if (NOT_FROM_A_MAC[what]?.same?.(details as Details)) await proving(mac, far.paired!)
      try { return await ask<T>(what, details) } catch (error) {
        throw error instanceof Sorry ? error : new Sorry(`The line to ${o.nameOf(mac)} went. Look at what it did there before you try again.`)
      }
    } finally {
      asking.set(mac, asking.get(mac)! - 1)
      shared.rest(mac)
    }
  }

  function window(wire: Wire, browser?: string): Hop {
    let watching: { mac: string; job: string } | undefined
    let call: { mac: string; id: string } | undefined
    const { fars, reach, rest, close } = openFars({
      data(mac, kind, data) {
        if (kind === 2) { if (watching?.mac === mac) wire.picture?.(data) }
        else if (kind === 4 && call?.mac === mac) {
          if (wire.together) wire.sound?.(data)
          else for (const packet of unbundle(data)) wire.sound?.(packet)
        }
      },
      back(mac, ask) {
        if (watching?.mac === mac) void ask("live", { job: watching.job, on: true }).catch(() => {})
        if (call?.mac === mac) void ask("call", { again: call.id }).catch(() => { call = undefined })
      },
      busy: mac => watching?.mac === mac || call?.mac === mac,
      ended(mac) {
        if (watching?.mac === mac) watching = undefined
        if (call?.mac === mac) call = undefined
      },
    })
    const voice = soundWay({ send: message => { if (call) fars.get(call.mac)?.here?.line.send(4, message) }, together: TOGETHER })

    const self: Hop = {
      takes(name, details) {
        const said = Object(details) as Details
        const far = farOf(said.job)
        if (name === "answer") {
          const asked = farOf(said.question)
          return asked && o.signs(asked.mac, asked.id) ? asked.mac : undefined
        }
        if (!OF_A_WINDOW.has(name)) return
        if (far) return far.mac
        if (name === "onCall" || name === "hangUp") return call?.mac
        if (name === "call" && said.job === undefined && said.room === undefined) return said.again !== undefined ? call?.mac : typeof said.mac === "string" ? said.mac === o.self() ? undefined : said.mac : o.callAt()
      },
      async ask(mac, name, details) {
        const { ...said } = Object(details) as Details
        const job = farOf(said.job)?.id
        if (job !== undefined) said.job = job
        if (name === "call") {
          delete said.mac
          if (!o.there(mac)) throw away(mac)
        }
        if (name === "live" && said.on === false) {
          if (watching?.mac !== mac || watching.job !== job) return
          watching = undefined
          rest(mac)
          const here = fars.get(mac)?.here
          return void (here && await here.ask("live", said))
        }
        const before = watching
        if (name === "live") {
          watching = { mac, job: job! }
          if (before && before.mac !== mac) {
            void fars.get(before.mac)?.here?.ask("live", { job: before.job, on: false }).catch(() => {})
            rest(before.mac)
          }
        }
        try {
          const { ask, far } = await reach(mac)
          if (name === "answer") {
            const question = farOf(said.question)!.id, about = o.signs(mac, question), { signer } = far
            if (!about || !signer) throw new Sorry("That was answered already.")
            const yes = said.yes === true, own = said.signed
            if (browser !== undefined) {
              if (!o.signedBy(browser, own)) throw new Sorry("That answer wasn't signed by this browser.")
              const body = own.body as Details
              if (own.log !== about.log || body.kind !== "action.answered" || body.action !== about.action || body.yes !== yes) throw new Sorry("That answer wasn't signed by this browser.")
              if (body.spoken === true) said.spoken = true
            }
            const aloud = said.spoken === true
            delete said.spoken
            const signed = signEntry(far.paired!.sign, about.log, { as: "person", id: signer.person, device: signer.device }, { kind: "action.answered", action: about.action, yes, ...(yes && about.over && { over: true }), ...(aloud && { spoken: true }) })
            return await ask("answer", { ...said, question, yes, signed })
          }
          // The Mac knows a call by the line it came over, so the one it goes on with is named by it.
          if (name === "call" && said.again !== undefined && call) said.again = call.id
          if (name === "call" && call && call.mac !== mac) await self.ask(call.mac, "hangUp", {}).catch(() => {})
          const got = await ask<unknown>(name, said)
          if (name === "call") call = { mac, id: (got as Commands["call"][1]).call }
          if (name === "hangUp") call = undefined
          return got
        } catch (error) {
          if (name === "live" && watching?.mac === mac && watching.job === job) watching = undefined
          throw error
        } finally {
          rest(mac)
        }
      },
      picture(data) {
        if (!watching) return false
        fars.get(watching.mac)?.here?.line.send(2, data as Uint8Array<ArrayBuffer>)
        return true
      },
      sound(packet) {
        if (!call) return false
        for (const one of unbundle(packet)) voice.send(one)
        return true
      },
      close,
    }
    return self
  }

  return {
    window,
    ask: askMac,
    watch,
    /** A Mac came within reach, or went: one that is watched is tried again at once. */
    stir(): void {
      for (const mac of shown.keys()) {
        if (!o.there(mac)) { tries.get(mac)?.off?.(); tries.delete(mac) }
        else look(mac)
      }
    },
    /** What is open to a Mac that isn't the person's any more ends at once, and what it showed is gone. */
    only(macs: string[]): void {
      for (const mac of new Set([...pairings.keys(), ...shown.keys()])) if (!macs.includes(mac)) {
        pairings.delete(mac)
        for (const end of [...ends]) end(mac)
        tries.get(mac)?.off?.()
        tries.delete(mac)
        for (const [name, { value }] of shown.get(mac) ?? []) if (value !== undefined) told(mac, name, undefined)
      }
    },
    close(): void {
      for (const one of tries.values()) one.off?.()
      shown.clear()
      shared.close()
    },
  }
}
export type Hops = ReturnType<typeof openHops>

/** A call on another Mac, as it is told here. One in a shared job belongs to that Mac alone. */
export const farCall = (call: Views["call"], { id: mac, name }: { id: string; name: string }): Views["call"] => call && call.room === undefined ? {
  ...call, there: { mac, name }, ...(call.job !== undefined && { job: farId(mac, call.job) }),
  ...(call.word && { word: { ...call.word, question: farId(mac, call.word.question) } }), ...(call.heard && { heard: { ...call.heard, question: farId(mac, call.heard.question) } }),
} : null
