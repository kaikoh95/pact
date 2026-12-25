// How a recipe's runs are counted from the jobs that are kept, and what making recipes from several jobs says for each.
// A store in a folder of its own and a record made up here: no clock, no network.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import type { Keyring } from "../src/keys.ts"
import { openPrivate, type JobKept } from "../src/private.ts"
import { howOf, runsOf } from "../src/recipe-runs.ts"
import { openRecipes } from "../src/recipes.ts"
import type { Ledger } from "../src/record.ts"
import { openViews } from "../src/views.ts"

type Ran = Parameters<typeof runsOf>[0][number]
const follows = (recipe: string, more: Partial<NonNullable<JobKept["follows"]>> = {}) => ({ recipe, name: recipe, exact: true, alone: true, steps: [], ...more })
const run = (state: JobKept["state"], ended: number, recipe = "r"): Ran => ({ state, started: ended - 1, ended, follows: follows(recipe) })

test("a recipe's runs: finished, stopped by the person and couldn't finish are counted apart", () => {
  const jobs: Ran[] = [
    ...Array.from({ length: 10 }, (_, i) => run("done", 10 + i)),
    run("stopped", 30), run("failed", 5),
    run("done", 40, "other"),
    { state: "done", started: 1, ended: 2 }, // used no recipe
    { state: "working", started: 50, follows: follows("r") }, // still going: not a run yet
  ]
  const all = runsOf(jobs)
  assert.deepEqual(all.get("r"), { ran: 12, finished: 10, stopped: 1, failed: 1, last: 30, failing: 0 })
  assert.deepEqual(all.get("other"), { ran: 1, finished: 1, stopped: 0, failed: 0, last: 40, failing: 0 })
  assert.equal(runsOf([]).get("r"), undefined)
})

test("the newest runs in a row that couldn't finish, whatever order the jobs are kept in", () => {
  const cases: [JobKept["state"][], number][] = [
    [["done", "failed", "failed", "failed"], 3],
    [["failed", "failed", "failed", "done"], 0],
    [["failed", "failed", "stopped", "failed"], 1], // stopped by the person is a run that isn't one of them
    [["failed", "failed", "failed", "failed"], 4],
    [["done"], 0],
  ]
  for (const [states, failing] of cases) {
    const jobs = states.map((state, i) => run(state, i + 1))
    assert.equal(runsOf(jobs).get("r")!.failing, failing, states.join())
    assert.equal(runsOf(jobs.reverse()).get("r")!.failing, failing, `${states.join()} kept the other way round`)
  }
})

test("a run says whether it replayed exactly, an AI stepped in, or an AI followed the steps", () => {
  assert.equal(howOf(follows("r")), "exact")
  assert.equal(howOf(follows("r", { alone: false })), "helped")
  assert.equal(howOf(follows("r", { exact: false, alone: false })), "steps")
})

test("recipes from several jobs: each is made or says why not, and one that didn't finish says so", async t => {
  const home = mkdtempSync(join(tmpdir(), "pact-recipes-"))
  const store = openPrivate(home)
  t.after(() => { store.close(); rmSync(home, { recursive: true, force: true }) })
  store.put("me", "me", { name: "Ana", avatar: "fire", pact: "Ember", setUp: "done", paused: false })
  const logs: Record<string, object[]> = {}, deeds: Record<string, object> = {}
  const record = {
    own: "own",
    entries: (log: string) => (logs[log] ?? []).map(body => ({ event: { body } })),
    state: (log: string) => ({ deeds: deeds[log] ?? {} }),
    write: (log: string, _: string, body: object) => void (logs[log] ??= []).push(body),
    checked: () => ({ entries: 0, ok: true }),
  } as unknown as Ledger
  const recipes = openRecipes({ record, private: store, views: openViews(), keys: { person: { id: "ana" } } as Keyring, now: () => 1000 })
  t.after(() => recipes.close())

  const job = (id: string, state: JobKept["state"]) => store.put("job", id, { id, title: `Lamp ${id}`, line: "", state, wish: "Buy the desk lamp", ai: "An AI", control: "pact", plan: [], started: 5, ended: 9 }, id)
  /** One press that was done. kept: whether its words are still there. */
  const pressed = (id: string, kept = true) => {
    const what = kept ? store.keep(JSON.stringify(["press", "Safari", "shop.example", "button", "Add to basket"]), id) : "gone"
    logs[id] = [
      { kind: "action.asked", action: { id: `a-${id}`, grant: "g", act: "press", meaning: "harmless", where: { app: "Safari", site: "shop.example" }, what } },
      { kind: "action.done", action: `a-${id}`, result: "done", evidence: "e" },
    ]
  }
  job("fine", "done"); pressed("fine")
  job("unfinished", "failed"); pressed("unfinished")
  job("stopped", "stopped"); pressed("stopped")
  job("forgotten", "done"); pressed("forgotten", false)
  job("nothing", "done")
  job("unsure", "done"); pressed("unsure")
  deeds.unsure = { pay: { result: "unknown", action: { meaning: "pay" } } }

  const made: Record<string, string> = {}
  for (const id of ["fine", "unfinished", "stopped", "forgotten", "nothing", "unsure", "nowhere"]) {
    made[id] = await recipes.handlers.saveRecipe!({ job: id, kind: "exact", name: `Lamp ${id}` }).then(got => (got.unfinished ? "made, unfinished" : "made"), (why: Error) => why.message)
  }
  assert.deepEqual(made, {
    fine: "made",
    unfinished: "made, unfinished",
    stopped: "made, unfinished",
    forgotten: "Its words were cleaned up, so Pact can't make a recipe from it.",
    nothing: "Nothing was done on the screen in this job.",
    unsure: "Pact can't tell whether one step happened, so it can't repeat this exactly.",
    nowhere: "Pact doesn't know that job.",
  })
  // one refusal stops nothing else: three were made, each its own, and only those from a job that didn't finish say so
  const kept = store.list("recipe")
  assert.deepEqual(kept.map(recipe => [recipe.name, recipe.unfinished ?? false]), [["Lamp fine", false], ["Lamp unfinished", true], ["Lamp stopped", true]])
  assert.equal(new Set(kept.map(recipe => recipe.id)).size, 3)
  // the same job as steps only, where an uncertain step doesn't matter
  assert.deepEqual(Object.keys(await recipes.handlers.saveRecipe!({ job: "unsure", kind: "steps", name: "Lamp steps" })), ["recipe"])
  // the note is no part of what the person's log signed: the recipe is still genuine
  for (const recipe of kept) assert.ok(recipes.own(recipe.id), recipe.name)
})
