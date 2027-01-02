import { open, pair, type Paired, type Socket } from "../../sealed/src/browser.ts"
import { say, type Sealed } from "../../sealed/src/seal.ts"
import { words as wordList } from "../../sealed/src/words.ts"
import type { Limits } from "../../engine/src/types.ts"
import type { Macs, Patch } from "./contract.ts"
import { Sorry } from "./line.ts"
import { patch } from "./patch.ts"
import type { TillAnswer, TillSaid } from "./till.ts"

export type MainKept = { id: "main"; paired: Omit<Paired, "sign">; since: number; name?: string }
/** off: this Mac revoked it while it was away, and tells it when it is back. */
export type WasMain = { id: "wasMain"; name: string; paired?: MainKept["paired"]; off?: true }
export type Both = { id: "both"; name: string; picked?: "this" | "other" }
export const unsettled = (both: Both | undefined): boolean => !!both && both.picked !== "this"

export function pickMain(main: Pick<MainKept, "name"> | undefined): { becomes: boolean; missing?: string } {
  return main ? { becomes: true, missing: main.name ?? "Your earlier main Mac" } : { becomes: false }
}
declare module "./private.ts" {
  interface Kinds {
    main: MainKept
    wasMain: WasMain
    both: Both
    held: import("./till.ts").Held
    owed: { id: string; said: TillSaid }
  }
}

const TOLD = 15_000, AGAIN = 5000 // ms

type Dial = (url: string, protocols: string[]) => Socket

export function windowOn(line: Pick<Sealed, "send">, o: { limits?(all: Limits): void; name?(name: string): void; circles?(): void; macs?(view: Macs): void; more?: { names(): string[]; heard(name: string, value: unknown): void } }) {
  const waiting = new Map<number, { done(got: unknown): void; fail(error: Error): void }>()
  const have = new Map<string, { v: number; value: unknown }>()
  let ids = 0
  // What is watched already is named with the version this Mac has, so that it isn't all sent again.
  const watch = () => {
    const names = [...o.limits ? ["limits"] : [], ...o.name ? ["me"] : [], ...o.circles ? ["circles"] : [], ...o.more?.names() ?? []]
    for (const name of have.keys()) if (!names.includes(name)) have.delete(name)
    line.send(0, JSON.stringify({ watch: Object.fromEntries(names.map(name => [name, have.get(name)?.v ?? 0])), hidden: true }))
  }
  line.send(0, JSON.stringify({ hello: { paired: true } }))
  watch()
  return {
    watch,
    /** Asks for a view whole again: who may see what in it has changed, and nothing in it has. */
    again(name: string) {
      if (have.delete(name)) watch()
    },
    ask<T>(what: string, details: unknown): Promise<T> {
      const id = ++ids
      return new Promise<T>((done, fail) => {
        waiting.set(id, { done: done as (got: unknown) => void, fail })
        line.send(0, JSON.stringify({ id, do: what, with: details }))
      })
    },
    heard(text: string) {
      let told: { id?: number; ok?: boolean; got?: unknown; why?: string; view?: string; v?: number; all?: unknown; set?: Patch } = {}
      try { told = Object(JSON.parse(text)) } catch { return }
      if (typeof told.view === "string" && typeof told.v === "number") {
        const had = have.get(told.view)
        if ("all" in told) have.set(told.view, { v: told.v, value: told.all })
        else if (had && Array.isArray(told.set)) have.set(told.view, { v: told.v, value: told.set.reduce(patch, had.value) })
        if (o.more?.names().includes(told.view)) return o.more.heard(told.view, have.get(told.view)?.value)
      }
      if (told.view === "limits" && told.all && typeof told.all === "object") {
        const limits = { ...told.all as Record<string, unknown> }
        for (const own of ["usedCents", "stopped", "secondName", "secondLeft", "second"]) delete limits[own]
        return o.limits?.(limits as unknown as Limits)
      }
      if (told.view === "macs") return o.macs?.(Object(told.all) as Macs)
      if (told.view === "circles") return o.circles?.()
      if (told.view === "me") {
        const name = (Object(told.all) as { mac?: { name?: unknown } }).mac?.name
        if (typeof name === "string" && name) o.name?.(name.slice(0, 100))
        return
      }
      const asked = typeof told.id === "number" ? waiting.get(told.id) : undefined
      if (!asked) return
      waiting.delete(told.id!)
      if (told.ok) asked.done(told.got)
      else asked.fail(new Sorry(typeof told.why === "string" ? told.why : "The main Mac said no."))
    },
    close() {
      for (const asked of waiting.values()) asked.fail(new Error("The line to the main Mac is gone."))
      waiting.clear()
    },
  }
}

export function openMacs(o: {
  at?: string | undefined
  name(): string
  now(): number
  later(ms: number, done: () => void): () => void
  kept: { get(): MainKept | undefined; put(value: MainKept): void; remove(): void }
  socket?: Dial
  limits(all: Limits): void
  line(): void
  changed(): void
  circles?(): void
  alone?(): void
  gone?(): void
  was?: { get(): WasMain | undefined; put(value: WasMain): void; remove(): void }
  both?: { get(): Both | undefined; put(value: Both): void; remove(): void }
  /** The person used this Mac by itself, made it the main one, or made it a second one. */
  settled?(as: "off" | "main" | "second"): void
  /** Tells the Mac that was the main one that it is revoked. */
  revoke?(paired: MainKept["paired"], ask: <T>(what: string, details: unknown) => Promise<T>): Promise<void>
}) {
  let joining: { words?: string[]; note?: string } | undefined
  let dialled: { close(): void; check(): void } | undefined
  let window: ReturnType<typeof windowOn> | undefined
  let found: ReturnType<typeof windowOn> | undefined
  let here = false
  const watched = new Map<string, Set<(value: unknown) => void>>()

  function back() {
    const was = o.was?.get()
    if (!was?.paired) return
    o.kept.put({ id: "main", paired: was.paired, since: o.now(), name: was.name })
    o.was!.remove()
    o.both?.remove()
    dial()
    o.changed()
  }

  function tellRevoked(line: Sealed, paired: MainKept["paired"]) {
    const mine = found = windowOn(line, {})
    line.onmessage = (kind, data) => { if (kind === 0) mine.heard(say(data)) }
    line.onclose = () => { if (found === mine) { found = undefined; mine.close() } }
    const ask = () => {
      if (found !== mine) return
      o.revoke?.(paired, mine.ask).then(() => {
        o.was!.remove()
        dial()
      }, () => { o.later(AGAIN, ask) })
    }
    ask()
  }

  function cameBack(line: Sealed, was: WasMain) {
    if (was.off) return tellRevoked(line, was.paired!)
    let watching = false
    const ask = () => mine.ask<{ main?: true }>("mac", { both: o.name() }).then(said => {
      if (said?.main) return back()
      if (!watching) line.send(0, JSON.stringify({ watch: { macs: 0 }, hidden: true }))
      watching = true
    }, () => {})
    const mine = found = windowOn(line, { macs: view => { if (view.role === "main" && !view.both) void ask() } })
    line.onmessage = (kind, data) => { if (kind === 0) mine.heard(say(data)) }
    line.onclose = () => { if (found === mine) { found = undefined; mine.close() } }
    o.both?.put({ id: "both", name: was.name })
    o.changed()
    void ask()
  }

  function dial() {
    const main = o.kept.get(), was = main ? undefined : o.was?.get()
    dialled?.close()
    dialled = undefined
    const to = main?.paired ?? was?.paired
    if (!to || !o.at) return
    dialled = open(to, {
      ...o.socket && { socket: o.socket }, later: o.later,
      state: s => {
        if (s !== "here") { here = false; window?.close(); window = undefined; found?.close(); found = undefined }
        if (s === "removed") {
          if (main) o.kept.remove()
          else if (was!.off) o.was!.remove()
          else o.was!.put({ id: "wasMain", name: was!.name })
          dialled?.close()
          dialled = undefined
        }
        o.changed()
      },
      ready(line) {
        if (!main) return cameBack(line, was!)
        const mine = window = windowOn(line, {
          limits: o.limits, ...o.circles && { circles: o.circles },
          more: { names: () => [...watched.keys()], heard: (name, value) => { for (const heard of watched.get(name) ?? []) heard(value) } },
          name(name) {
            const main = o.kept.get()
            if (main && main.name !== name) o.kept.put({ ...main, name })
          },
        })
        line.onmessage = (kind, data) => { if (kind === 0) mine.heard(say(data)) }
        line.onclose = () => { if (window === mine) { here = false; window = undefined; mine.close(); o.changed() } }
        here = true
        o.line()
        o.changed()
      },
    })
  }
  dial()

  /** off: the Mac that is the main one now is revoked, so it is told that instead. */
  async function lead(off?: true): Promise<void> {
    o.settled?.("main")
    const main = o.kept.get(), was = o.was?.get()
    const other = window ?? found
    const told = !!other && await Promise.race([
      (off && main ? o.revoke?.(main.paired, other.ask) ?? Promise.reject(new Error()) : other.ask("mac", { both: o.name(), picked: true })).then(() => true, () => false),
      new Promise<boolean>(done => o.later(off ? TOLD : 2000, () => done(false))),
    ])
    if (!main) {
      const both = o.both?.get()
      if (was?.paired) o.was!.put({ id: "wasMain", name: was.name })
      else if (both) o.both!.put({ ...both, picked: "this" })
      else o.was?.remove()
      if (was?.paired) o.both?.remove()
      dialled?.close()
      dialled = undefined
      found?.close()
      found = undefined
      return o.changed()
    }
    if (off && told) o.was?.remove()
    else o.was?.put({ id: "wasMain", name: pickMain(main).missing!, ...!told && { paired: main.paired }, ...off && { off } })
    o.both?.remove()
    leave()
    o.alone?.()
    dial()
    o.changed()
  }
  function leave() {
    o.kept.remove()
    dialled?.close()
    dialled = undefined
    window?.close()
    window = undefined
    here = false
    joining = undefined
  }

  return {
    /** This Mac becomes the main one in place of the one that is, which is revoked. */
    replace: () => lead(true),
    handlers: {
      async mac(details: { join: string } | { leave: true } | { main: true } | { both: string; picked?: true }): Promise<{ words?: string[]; main?: true }> {
        if ("both" in details) {
          const name = String(details.both).slice(0, 100), now = o.both?.get()
          if (o.kept.get() || !name) return {}
          if (now?.picked === "this" && !details.picked) {
            o.both!.remove()
            return { main: true }
          }
          o.both?.put({ id: "both", name, ...details.picked && { picked: "other" as const } })
          o.changed()
          return {}
        }
        if ("main" in details) {
          await lead()
          return {}
        }
        if ("leave" in details) {
          leave()
          o.both?.remove()
          o.settled?.("off")
          o.changed()
          return {}
        }
        if (!o.at) throw new Sorry("Pact was given no portal, so no Mac can be added.")
        if (o.kept.get()) throw new Sorry("This Mac already has a main Mac. Leave it first.")
        const code = String(details.join).trim().split("#").at(-1)!.replace(/^\w+=/, "")
        joining = {}
        o.changed()
        const three = new Promise<string[]>((shown, fail) => {
          pair(o.at!, code, { name: o.name(), mac: true }, { words: places => shown(places.map(place => wordList[place]!)), ...o.socket && { socket: o.socket } }).then(({ sign: _, ...paired }) => {
            o.kept.put({ id: "main", paired, since: o.now() })
            o.settled?.("second")
            o.was?.remove()
            o.both?.remove()
            joining = undefined
            dial()
            o.changed()
          }, (error: Error) => {
            joining = { note: error.message }
            o.changed()
            fail(new Sorry(error.message))
          })
        })
        const words = await three
        joining = { words }
        o.changed()
        return { words }
      },
    },
    ask<T>(what: string, details: unknown): Promise<T> {
      return window ? window.ask<T>(what, details) : Promise.reject(new Error("away"))
    },
    toMain(): ((said: TillSaid) => Promise<TillAnswer>) | undefined {
      if (!o.kept.get()) return
      return said => window ? window.ask<TillAnswer>("till", said) : Promise.reject(new Error("away"))
    },
    /** A view of the main Mac, for as long as it is watched. What was heard last stays when the line drops. */
    watch(name: string, heard: (value: unknown) => void): () => void {
      const all = watched.get(name) ?? new Set()
      watched.set(name, all)
      all.add(heard)
      if (all.size === 1) window?.watch()
      return () => {
        if (!all.delete(heard) || all.size) return
        watched.delete(name)
        window?.watch()
      }
    },
    here: (): boolean => here,
    /** The Mac that was the main one is a second Mac of this one now, so nothing is missing or in doubt. */
    whole(): void {
      if (o.kept.get() || (!o.was?.get() && !o.both?.get())) return
      o.was?.remove()
      o.both?.remove()
      dial()
      o.changed()
    },
    askMain<T>(what: string, details: unknown): Promise<T> | undefined {
      if (!o.kept.get()) return
      return window ? window.ask<T>(what, details) : Promise.reject(new Error("away"))
    },
    view(): Macs {
      const main = o.kept.get()
      const was = main ? undefined : o.was?.get(), missing = was?.off ? undefined : was?.name, both = main ? undefined : o.both?.get()
      return {
        role: main ? "other" : "main", ...main && { here }, ...joining && { joining }, ...missing !== undefined && { missing },
        ...both && unsettled(both) && { both: { name: both.name, ...both.picked === "other" && { picked: true as const } } },
      }
    },
    close() {
      dialled?.close()
      window?.close()
      found?.close()
    },
    both: (): boolean => !o.kept.get() && unsettled(o.both?.get()),
  }
}
