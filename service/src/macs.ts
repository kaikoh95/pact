// A person's second Mac. It is added as a phone is: a code from the main Mac, and three words on both. The other Mac
// then keeps a sealed line to the main one and speaks as one of its windows does: it asks the main Mac to hold what it is
// about to pay, tells it what it paid, and follows its limits. Each Mac keeps its own keys, record, history and files.
import { open, pair, type Paired, type Socket } from "../../sealed/src/browser.ts"
import { say, type Sealed } from "../../sealed/src/seal.ts"
import { words as wordList } from "../../sealed/src/words.ts"
import type { Limits } from "../../engine/src/types.ts"
import type { Macs } from "./contract.ts"
import { Sorry } from "./line.ts"
import type { TillAnswer, TillSaid } from "./till.ts"

export type MainKept = { id: "main"; paired: Omit<Paired, "sign">; since: number; name?: string } // name: the main Mac's, as it last said
/** On a Mac that was made the main one by hand: the Mac before it. paired: it couldn't be told then, so this Mac still
 *  looks for it, and when it comes back both think they are the main one. */
export type WasMain = { id: "wasMain"; name: string; paired?: MainKept["paired"] }
/** Two Macs both think they are the main one. picked: the person picked this Mac, or the other one. */
export type Both = { id: "both"; name: string; picked?: "this" | "other" }
/** While this is so, the Mac asks before every payment: nobody knows the month's total until the person has picked. */
export const unsettled = (both: Both | undefined): boolean => !!both && both.picked !== "this"

/** Another main Mac is picked by hand. On a Mac that has a main Mac: it is the main one from now on, and that Mac is
 *  the one missing from the month's total. On the main Mac itself: the note about the missing one goes. */
export function pickMain(main: Pick<MainKept, "name"> | undefined): { becomes: boolean; missing?: string } {
  return main ? { becomes: true, missing: main.name ?? "Your earlier main Mac" } : { becomes: false }
}
declare module "./private.ts" {
  interface Kinds {
    main: MainKept // on a Mac that isn't the main one: how it reaches it
    wasMain: WasMain
    both: Both
    held: import("./till.ts").Held
    owed: { id: string; said: TillSaid }
  }
}

type Dial = (url: string, protocols: string[]) => Socket

/** Speaks to the main Mac as one of its windows: asks get answers by their number, and its limits come as a view. */
export function windowOn(line: Pick<Sealed, "send">, o: { limits?(all: Limits): void; name?(name: string): void; circles?(): void; macs?(view: Macs): void }) {
  const waiting = new Map<number, { done(got: unknown): void; fail(error: Error): void }>()
  let ids = 0
  line.send(0, JSON.stringify({ hello: { paired: true } }))
  // each only where somebody listens for it
  line.send(0, JSON.stringify({ watch: { ...o.limits && { limits: 0 }, ...o.name && { me: 0 }, ...o.circles && { circles: 0 } }, hidden: true }))
  return {
    ask<T>(what: string, details: unknown): Promise<T> {
      const id = ++ids
      return new Promise<T>((done, fail) => {
        waiting.set(id, { done: done as (got: unknown) => void, fail })
        line.send(0, JSON.stringify({ id, do: what, with: details }))
      })
    },
    heard(text: string) {
      let told: { id?: number; ok?: boolean; got?: unknown; why?: string; view?: string; all?: unknown } = {}
      try { told = Object(JSON.parse(text)) } catch { return }
      if (told.view === "limits" && told.all && typeof told.all === "object") {
        // the limits only: how much is used, and what was stopped, are the main Mac's own
        // nor who says a second yes, which each Mac is given for itself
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
      else asked.fail(new Error(typeof told.why === "string" ? told.why : "The main Mac said no."))
    },
    close() {
      for (const asked of waiting.values()) asked.fail(new Error("The line to the main Mac is gone."))
      waiting.clear()
    },
  }
}

export function openMacs(o: {
  at?: string | undefined // the portal's address. Without one no Mac can be added
  name(): string // this Mac's
  now(): number
  later(ms: number, done: () => void): () => void
  kept: { get(): MainKept | undefined; put(value: MainKept): void; remove(): void }
  socket?: Dial
  /** The main Mac's limits, to be this Mac's too. */
  limits(all: Limits): void
  /** There is a line to the main Mac again: what it hasn't been told can go. */
  line(): void
  changed(): void
  /** The main Mac's circles changed: this Mac comes into the new ones. */
  circles?(): void
  /** This Mac was made the main one by hand: its total starts from what it has itself paid. */
  alone?(): void
  /** The Mac that was the main one before, which is missing from the total. */
  was?: { get(): WasMain | undefined; put(value: WasMain): void; remove(): void }
  /** Two Macs that both think they are the main one, until the person picks. */
  both?: { get(): Both | undefined; put(value: Both): void; remove(): void }
}) {
  let joining: { words?: string[]; note?: string } | undefined
  let dialled: { close(): void; check(): void } | undefined
  let window: ReturnType<typeof windowOn> | undefined
  let found: ReturnType<typeof windowOn> | undefined // on a Mac made the main one by hand: the earlier main Mac, which came back
  let here = false

  /** The person picked the earlier main Mac: this one is a second Mac of it again, on the line it had. */
  function back() {
    const was = o.was?.get()
    if (!was?.paired) return
    o.kept.put({ id: "main", paired: was.paired, since: o.now(), name: was.name })
    o.was!.remove()
    o.both?.remove()
    dial()
    o.changed()
  }

  /** The earlier main Mac is there again, and still thinks it is the main one. Both ask before every payment until
   *  the person picks one, on either. */
  function cameBack(line: Sealed, was: WasMain) {
    let watching = false
    // It is told who this Mac is. Its answer says whether the person has picked it, now or while this Mac was away.
    const ask = () => mine.ask<{ main?: true }>("mac", { both: o.name() }).then(said => {
      if (said?.main) return back()
      if (!watching) line.send(0, JSON.stringify({ watch: { macs: 0 }, hidden: true })) // from now on: whether they pick it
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
        // the main Mac took this one off: it is by itself again
        if (s === "removed") {
          if (main) o.kept.remove()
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

  return {
    handlers: {
      /** On the Mac that is being added: the code from the main Mac's "Add a phone or a Mac". leave: it is by itself again. */
      async mac(details: { join: string } | { leave: true } | { main: true } | { both: string; picked?: true }): Promise<{ words?: string[]; main?: true }> {
        if ("both" in details) {
          // Said by another Mac of this person's that was made the main one by hand, to the one it took over from.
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
          const main = o.kept.get(), was = o.was?.get()
          const other = window ?? found // the other Mac, told right now that this one is picked, if it answers in two seconds
          const told = !!other && await Promise.race([other.ask("mac", { both: o.name(), picked: true }).then(() => true, () => false), new Promise<boolean>(done => o.later(2000, () => done(false)))])
          if (!main) {
            // The main one already. With two that both think so, this is the person's pick.
            const both = o.both?.get()
            if (was?.paired) o.was!.put({ id: "wasMain", name: was.name }) // told or not, it isn't looked for any more
            else if (both) o.both!.put({ ...both, picked: "this" }) // the other one is told when it asks next
            else o.was?.remove()
            if (was?.paired) o.both?.remove()
            dialled?.close()
            dialled = undefined
            found?.close()
            found = undefined
            o.changed()
            return {}
          }
          // Told just now, the earlier main Mac knows. Otherwise this Mac keeps looking for it.
          o.was?.put({ id: "wasMain", name: pickMain(main).missing!, ...!told && { paired: main.paired } })
          o.both?.remove()
        }
        if ("leave" in details || "main" in details) {
          o.kept.remove()
          dialled?.close()
          dialled = undefined
          window?.close()
          window = undefined
          here = false
          joining = undefined
          if ("main" in details) { o.alone?.(); dial() }
          else o.both?.remove()
          o.changed()
          return {}
        }
        if (!o.at) throw new Sorry("Pact was given no portal, so no Mac can be added.")
        if (o.kept.get()) throw new Sorry("This Mac already has a main Mac. Leave it first.")
        const code = String(details.join).trim().split("#").at(-1)!.replace(/^\w+=/, "") // the whole link, or the code alone
        joining = {}
        o.changed()
        const three = new Promise<string[]>((shown, fail) => {
          pair(o.at!, code, { name: o.name() }, { words: places => shown(places.map(place => wordList[place]!)), ...o.socket && { socket: o.socket } }).then(({ sign: _, ...paired }) => {
            o.kept.put({ id: "main", paired, since: o.now() })
            o.was?.remove() // there is a main Mac again, which keeps the total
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
    /** The line to the main Mac, for the till. Nothing on a Mac that is its own main one. */
    /** Asks the main Mac anything that one of its windows may. It rejects while there is no line. */
    ask<T>(what: string, details: unknown): Promise<T> {
      return window ? window.ask<T>(what, details) : Promise.reject(new Error("away"))
    },
    toMain(): ((said: TillSaid) => Promise<TillAnswer>) | undefined {
      if (!o.kept.get()) return
      return said => window ? window.ask<TillAnswer>("till", said) : Promise.reject(new Error("away"))
    },
    /** 0.4: any other question to the main Mac, on the same line. Nothing on a Mac that is its own main one. */
    askMain<T>(what: string, details: unknown): Promise<T> | undefined {
      if (!o.kept.get()) return
      return window ? window.ask<T>(what, details) : Promise.reject(new Error("away"))
    },
    view(): Macs {
      const main = o.kept.get()
      const missing = main ? undefined : o.was?.get()?.name, both = main ? undefined : o.both?.get()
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
    /** Two Macs both think they are the main one, and the person hasn't picked. */
    both: (): boolean => !o.kept.get() && unsettled(o.both?.get()),
  }
}
