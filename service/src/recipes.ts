// Recipes: what worked in a job, kept to be done again, and doing an exact one step by step without an AI.
// What a recipe holds is read from the signed record, and each step still goes through the gate like any other.
import { canon } from "../../engine/src/canon.ts"
import { print } from "../../engine/src/crypto.ts"
import { alike, fill, recipeWith } from "../../engine/src/recipe.ts"
import type { Act, Id, Private as Theirs, Recipe, RecipeStep, Where } from "../../engine/src/types.ts"
import { fitting, handWords, readWhat, type Acted, type Wanted } from "./act.ts"
import type { Stuck } from "./brief.ts"
import type { Draft } from "./contract.ts"
import type { Control, Sight } from "./hand.ts"
import { newId, type Keyring } from "./keys.ts"
import { fits, Sorry, type Handlers } from "./line.ts"
import type { JobKept, Private, RecipeKept } from "./private.ts"
import { hide, hideText, privateField } from "./private-fields.ts"
import type { Ledger } from "./record.ts"
import type { Views } from "./views.ts"

type Outcome = "done" | "stopped" | "failed"
type Did = Parameters<typeof recipeWith>[0]["did"][number]

const WAITS = 10_000 // how long a step waits for what it needs
const OFFERED_FROM = 30 // the newest done jobs a new one is compared with
const ALIKE = 0.6
const PRESSES = 3 // fewer than this says too little about two jobs

const weighty = new Set(["pay", "book", "send", "delete", "share", "sign_in"])
const unseen = new Set<Act>(["look", "scroll", "wait"])

// ---------- What was done ----------

/** What a job did on the screen, from its record, in order. Nothing if its words were cleaned up. */
export function didOf(o: { record: Ledger; private: Private }, job: Id): Did[] | undefined {
  const asked = new Map<Id, Extract<ReturnType<Ledger["entries"]>[number]["event"]["body"], { kind: "action.asked" }>["action"]>()
  const did: Did[] = []
  for (const { event: { body } } of o.record.entries(job)) {
    if (body.kind === "action.asked") asked.set(body.action.id, body.action)
    else if (body.kind === "private.done") {
      const before = did.at(-1)
      if (before) did.push({ words: "", act: "type", where: before.where, meaning: "harmless", yours: body.what })
    } else if (body.kind === "action.done" && body.result === "done") {
      const action = asked.get(body.action)!
      if (unseen.has(action.act)) continue
      const kept = o.private.get("print", action.what)?.text
      if (kept === undefined) return
      const what = readWhat(kept)
      const typed = action.act === "choose" ? what.option : what.words
      const control = what.role === undefined ? undefined : {
        role: what.role as NonNullable<Did["control"]>["role"], name: String(what.name ?? ""),
        ...(what.near !== undefined && { near: String(what.near) }), ...(what.nth !== undefined && { nth: Number(what.nth) }),
      }
      did.push({
        words: o.private.get("step", body.action)?.words ?? "Working on it", act: action.act, where: action.where as Where, meaning: action.meaning,
        ...(what.address !== undefined && { url: String(what.address) }), ...(control && { control }),
        ...(typed !== undefined && { typed: String(typed) }), ...(what.key !== undefined && { keys: String(what.key) }),
      })
    }
  }
  return did
}

/** The person had the window for something that wasn't a private step of theirs. */
function didSomeThemselves(record: Ledger, job: Id): boolean {
  let theirs = false
  for (const { event: { body } } of record.entries(job)) {
    if (body.kind === "control.taken") theirs = true
    else if (body.kind === "private.done") theirs = false
    else if (body.kind === "control.returned" && theirs) return true
  }
  return false
}

const pressed = (did: Did[]) => did.filter(d => d.control && (d.act === "press" || d.act === "choose" || d.act === "point")).length

// ---------- Keeping ----------

/** The plan, with what they did alone where they did it. It takes the place of a step the AI had planned as theirs. */
const planned = ({ plan, privates = [] }: JobKept) => {
  const alone = (at: number) => [...new Set(privates.filter(one => one.at === at).map(one => one.what))].map(yours => ({ yours }))
  return [...alone(-1), ...plan.flatMap((step, at) => {
    const theirs = alone(at)
    return theirs.length && step.who === "you" ? theirs : [...theirs, step.words]
  })]
}

/** filled: what stands in its blanks this time. */
export type Following = { recipe: Id; name: string; exact: boolean; wish: string; steps: RecipeStep[]; filled: Record<string, string> }

/** What the person's own log signs: everything but how it has gone since. */
const signable = ({ worked: _, failed: __, avatar: ___, unfinished: ____, ...recipe }: RecipeKept): Recipe => JSON.parse(JSON.stringify(recipe))
const changed = "This recipe was changed outside Pact, so it isn't used."

export type Recipes = ReturnType<typeof openRecipes>

export function openRecipes(o: { record: Ledger; private: Private; views: Views; keys: Keyring; now: () => number }) {
  const { record, private: store, views } = o
  let offering: Promise<unknown> = Promise.resolve()

  /** What would be kept from this job, or why nothing can be. stood: what was in its blanks, which is no part of it. */
  function make(job: Id, kind: Recipe["kind"]): { draft: Draft; stood: Record<string, string> } | null {
    const cannot = (words: string) => ({ draft: { about: "", needs: { macs: 1, apps: [], signedIn: [] }, blanks: [], steps: [], cannot: words }, stood: {} })
    const kept = store.get("job", job)
    if (!kept || (kind !== "steps" && kind !== "exact")) return null
    const did = didOf({ record, private: store }, job)
    if (!did) return cannot("Its words were cleaned up, so Pact can't make a recipe from it.")
    if (!did.some(one => !one.yours)) return cannot("Nothing was done on the screen in this job.")
    const deeds = Object.values(record.state(job).deeds)
    if (kind === "exact" && deeds.some(deed => deed.result === "unknown" && weighty.has(deed.action.meaning))) {
      return cannot("Pact can't tell whether one step happened, so it can't repeat this exactly.")
    }
    const { recipe: { about, needs, blanks, steps }, stood } = recipeWith({
      id: "", name: "", about: kept.wish, kind, person: o.keys.person.id, job, at: 0, plan: planned(kept), did, wish: kept.wish, theirs: [store.get("me", "me")!.name],
    })
    const note = kind === "exact" && didSomeThemselves(record, job) && { note: "You did part of this yourself. Pact can't repeat that part, so its AI may have to help there." }
    return { draft: { about, needs, blanks, steps, ...note }, stood }
  }

  function sign(recipe: RecipeKept) {
    record.write(record.own, "person", { kind: "recipe.signed", recipe: recipe.id, version: recipe.version, print: print(canon(signable(recipe)), recipe.id) })
  }

  /** The recipe as the person's own log signed it, or not at all. */
  function genuine(recipe: RecipeKept): boolean {
    if (!record.checked(record.own).ok) return false
    const last = record.entries(record.own).map(entry => entry.event.body)
      .findLast(body => (body.kind === "recipe.signed" || body.kind === "recipe.ended") && body.recipe === recipe.id)
    return last?.kind === "recipe.signed" && last.version === recipe.version && last.print === print(canon(signable(recipe)), recipe.id)
  }

  const known = (id: unknown): RecipeKept => {
    const recipe = typeof id === "string" ? store.get("recipe", id) : undefined
    if (!recipe) throw new Sorry("Pact doesn't know that recipe.")
    return recipe
  }
  const words = (value: unknown, most: number, what: string, missing: string) => {
    const line = typeof value === "string" ? hideText(value).replace(/\s+/g, " ").trim() : ""
    fits(line, most, what)
    if (!line) throw new Sorry(missing)
    return line
  }

  const handlers: Pick<Handlers, "saveRecipe" | "changeRecipe"> = {
    async saveRecipe({ job: id, kind, name }) {
      const job = typeof id === "string" ? store.get("job", id) : undefined
      if (!job) throw new Sorry("Pact doesn't know that job.")
      if (job.ended === undefined) throw new Sorry("That job isn't finished yet.")
      const title = words(name, 100, "That name", "Give it a name.")
      const made = make(id, kind)
      if (!made) throw new Sorry("Pact couldn't use that. Check what you entered and try again.")
      if (made.draft.cannot) throw new Sorry(made.draft.cannot)
      const { note: _, cannot: __, ...holds } = made.draft
      const unfinished = job.state !== "done" && { unfinished: true as const } // it can still be a recipe, and says so
      const recipe: RecipeKept = {
        id: newId(), version: 1, name: title, kind, ...holds, made: { by: o.keys.person.id, at: o.now(), from: id },
        worked: 0, failed: 0, avatar: store.get("me", "me")!.avatar, ...unfinished,
      }
      sign(recipe)
      store.put("recipe", recipe.id, recipe)
      const { offer: ___, ...now } = store.get("job", id)!
      store.put("job", id, { ...now, recipe: recipe.id, stood: { ...now.stood, [recipe.id]: made.stood } }, id)
      return { recipe: recipe.id, ...unfinished }
    },
    async changeRecipe({ id, name, about, remove }) {
      const recipe = known(id)
      if (remove) {
        record.write(record.own, "person", { kind: "recipe.ended", recipe: recipe.id })
        return store.remove("recipe", recipe.id)
      }
      if (!genuine(recipe)) throw new Sorry(changed) // signing it again would make it genuine
      const next: RecipeKept = {
        ...recipe, version: recipe.version + 1,
        ...(name !== undefined && { name: words(name, 100, "That name", "Give it a name.") }),
        ...(about !== undefined && { about: words(about, 2000, "That description", "Say what it does.") }),
      }
      sign(next)
      store.put("recipe", next.id, next)
    },
  }

  /** The recipe with everything filled in, ready to be followed. */
  function ready(id: Id, blanks: unknown): Following {
    const recipe = known(id)
    if (!genuine(recipe)) throw new Sorry(changed)
    const given = (typeof blanks === "object" && blanks !== null ? blanks : {}) as Record<string, unknown>
    const values: Record<string, string> = {}, mine: Record<string, string> = {}
    for (const blank of recipe.blanks) {
      if (blank.private) { values[blank.id] = "…"; continue }
      const value = Object.hasOwn(given, blank.id) ? given[blank.id] : undefined
      fits(value, 2000, `“${blank.ask}”`)
      if (typeof value !== "string" || !value.trim()) throw new Sorry(`Fill in “${blank.ask}” first.`)
      if (hide([value])[0] !== value) throw new Sorry("Card details are only typed by you, when it's time.")
      values[blank.id] = mine[blank.id] = value.trim()
    }
    const filled = (text: string) => fill(text, values)
    // in an address a value is only ever a value: it can't add a part to it
    const inAddress = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, encodeURIComponent(value)]))
    return {
      recipe: recipe.id, name: recipe.name, exact: recipe.kind === "exact", wish: filled(recipe.about), filled: mine,
      steps: recipe.steps.map(step => ({
        ...step, words: filled(step.words),
        ...(step.url !== undefined && { url: fill(step.url, inAddress) }),
        ...(step.find && { find: { ...step.find, name: filled(step.find.name), ...(step.find.near !== undefined && { near: filled(step.find.near) }) } }),
        ...(step.type !== undefined && { type: filled(step.type) }),
      })),
    }
  }

  // ---------- After a job ----------

  function count(id: Id, how: "worked" | "failed") {
    const recipe = store.get("recipe", id)
    if (recipe) store.put("recipe", id, { ...recipe, [how]: recipe[how] + 1 })
  }

  let closed = false
  /** Has a job like this one been done before? If so, Pact offers to keep it. */
  async function offer(job: Id) {
    if (closed || store.get("settings", "settings")?.offerRecipes === false) return
    const mine = didOf({ record, private: store }, job)
    if (!mine || pressed(mine) < PRESSES) return
    const others = store.list("job").filter(one => one.id !== job && one.state === "done" && !one.recipe).sort((a, b) => b.started - a.started).slice(0, OFFERED_FROM)
    for (const [i, other] of others.entries()) {
      if (i % 5 === 4) await new Promise(setImmediate) // a few at a time: nothing is held up
      if (closed) return
      const theirs = didOf({ record, private: store }, other.id)
      if (!theirs || pressed(theirs) < PRESSES || alike(mine, theirs) < ALIKE) continue
      const now = store.get("job", job)
      if (now && !now.recipe) store.put("job", job, { ...now, offer: true }, job)
      return
    }
  }

  function ended(job: Id, outcome: Outcome) {
    const kept = store.get("job", job)
    if (!kept) return
    const follows = kept.follows
    if (follows) {
      // if the person said something, stopped it or said no, it says nothing about the recipe
      if (follows.blameless || outcome === "stopped") return
      return count(follows.recipe, outcome === "done" && (!follows.exact || follows.alone) ? "worked" : "failed")
    }
    if (outcome !== "done" || kept.recipe) return
    offering = offering.then(() => new Promise(setImmediate)).then(() => offer(job)).catch((error: unknown) => {
      console.error(`Pact couldn't compare a job with earlier ones: ${error instanceof Error ? error.name : "unknown"}`)
    })
  }

  views.provide("draft/", name => {
    const [, job, kind] = name.split("/")
    return make(job ?? "", kind as Recipe["kind"])?.draft ?? null
  }, again => store.onChange(() => again()))

  /** Keeps a recipe that came from someone else among the person's own, signed in their own log. */
  function adopt(recipe: Recipe): Id {
    const kept: RecipeKept = { ...recipe, worked: store.get("recipe", recipe.id)?.worked ?? 0, failed: store.get("recipe", recipe.id)?.failed ?? 0, avatar: store.get("me", "me")!.avatar }
    sign(kept)
    store.put("recipe", kept.id, kept)
    return kept.id
  }
  /** One of the person's recipes, if it is as their own log signed it. */
  const own = (id: Id): RecipeKept | undefined => {
    const recipe = store.get("recipe", id)
    return recipe && genuine(recipe) ? recipe : undefined
  }

  return { handlers, ready, ended, adopt, own, async idle() { await offering }, close() { closed = true } }
}

// ---------- Following one ----------

export type Followed = { is: "done"; shows: string[] } | { is: "stopped"; at: number } | { is: "ended" } | { is: "stuck"; at: number; why: Stuck }

function wantedOf(step: RecipeStep, at: number): Wanted | undefined {
  const telling = { say: step.words, step: at + 1 }
  const { find, type } = step
  switch (step.act) {
    case "open": return { ...telling, act: "open", ...(step.url !== undefined ? { address: step.url } : { app: step.where!.app }) }
    case "press": return find && { ...telling, act: "press", on: find }
    case "choose": return find && type !== undefined ? { ...telling, act: "choose", on: find, option: type } : undefined
    case "type": return type !== undefined ? { ...telling, act: "type", words: type, ...(find && { on: find }) } : undefined
    case "keys": return step.keys ? { ...telling, act: "keys", keys: step.keys, ...(find && { on: find }) } : undefined
  }
}

const looks = (sight: Sight) => JSON.stringify([sight.window.title, sight.window.url, sight.words, sight.controls.map(one => [one.role, one.name, one.value, one.on])])

/** One exact recipe, step by step, without an AI. */
export async function follow(o: {
  steps: RecipeStep[]; signal: AbortSignal
  act(wanted: Wanted): Promise<Acted>
  hand(what: Theirs, words: string, there: { sight: Sight; control: Control }): Promise<Acted>
  look(): Promise<Sight | undefined>
  changed(ms: number): Promise<boolean> // the window shows something else or the person said something. false: the time is over
}): Promise<Followed> {
  let before: Sight | undefined, last: Acted | undefined
  for (const [at, step] of o.steps.entries()) {
    const stuck = (why: Stuck): Followed => ({ is: "stuck", at, why })
    let until: number | undefined
    /** Waits for the window to show something else, for ten seconds in all. */
    const waited = async () => {
      until ??= performance.now() + WAITS
      const left = Math.ceil(until - performance.now())
      return left > 0 && o.changed(left)
    }
    /** What a step that wasn't done comes to. Nothing: try it again. */
    const after = async (acted: Acted): Promise<Followed | undefined> => {
      if (acted.how === "unknown") return stuck("unknown")
      switch (acted.why) {
        case "taken": until = undefined; return
        case "gone": return await waited() ? undefined : stuck("gone")
        case "no": return { is: "stopped", at }
        case "said": return stuck("said")
        case "ended": return { is: "ended" }
        default: return stuck("refused")
      }
    }
    if (at === o.steps.length - 1 && !step.yours) before = await o.look()
    for (;;) {
      if (o.signal.aborted) return { is: "ended" }
      let acted: Acted
      if (step.yours) {
        const sight = await o.look()
        const control = sight?.controls.find(one => privateField(one) === step.yours)
        if (sight && control) acted = await o.hand(step.yours, handWords[step.yours], { sight, control })
        else {
          const next = o.steps[at + 1]
          if (sight && next?.find && fitting(sight.controls, next.find).length) break // it isn't needed this time
          if (!await waited()) return stuck("gone")
          continue
        }
      } else {
        const wanted = wantedOf(step, at)
        if (!wanted) return stuck("gone")
        acted = await o.act(wanted)
      }
      if (acted.how === "done") { last = acted; break }
      const over = await after(acted)
      if (over) return over
    }
  }
  if (o.signal.aborted) return { is: "ended" }
  const now = await o.look()
  if (before && now && last && looks(before) === looks(now)) return { is: "stuck", at: o.steps.length - 1, why: "same" }
  const seen = new Set(before?.words)
  return { is: "done", shows: (now?.words ?? []).filter(line => !seen.has(line)).slice(0, 3) }
}
