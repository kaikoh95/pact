import assert from "node:assert/strict"
import { test } from "node:test"
import { due, endsAfar, NOTICE, QUIET, standing, turn, yielding, type Screen, type Waiting } from "../src/desktop.ts"

test("the desktop stays with the job that holds it, and then goes to the one that joined first and can go", () => {
  const a: Waiting = { id: "a", joined: 1, able: true }, b: Waiting = { id: "b", joined: 2, able: true }, c: Waiting = { id: "c", joined: 3, able: true }
  const not = (one: Waiting): Waiting => ({ ...one, able: false })
  const rows: [string, Waiting[], string | undefined, string | undefined][] = [
    ["nobody waits", [], undefined, undefined],
    ["nobody waits and the holder has gone", [], "a", undefined],
    ["the first to join", [b, a, c], undefined, "a"],
    ["nothing takes it from the holder", [a, b, c], "c", "c"],
    ["the holder ended", [b, c], "a", "b"],
    ["the holder sleeps or has no AI", [not(a), b, c], "a", "b"],
    ["one that can't go is passed over", [not(a), c, b], undefined, "b"],
    ["one that woke joined anew, behind those that waited", [{ ...a, joined: 4 }, b, c], undefined, "b"],
    ["one that got its AI back waits for the holder, though it joined first", [a, b], "b", "b"],
    ["one that asks gives way to one that does not", [{ ...a, asking: true }, b], "a", "b"],
    ["one that asks keeps it where only others that ask want it", [{ ...a, asking: true }, { ...b, asking: true }], "b", "b"],
    ["none can go", [not(a), not(b)], "a", undefined],
    ["joined at the same moment, the earlier in the list", [{ ...c, joined: 2 }, b], undefined, "c"],
  ]
  for (const [name, waiting, holder, next] of rows) assert.equal(turn(waiting, holder), next, name)
})

test("the screen is theirs at any touch, and Pact's again after the quiet and the notice with none", () => {
  const pact: Screen = { is: "pact" }
  const theirs = (last: number, used = false): Screen => ({ is: "theirs", used, last })
  const returning = (from: number, used = false): Screen => ({ is: "returning", used, from })
  const rows: [string, Screen, { at: number; input?: "move" | "use"; secure?: boolean }, Screen][] = [
    ["time alone changes nothing", pact, { at: 1000 }, pact],
    ["the pointer moved", pact, { at: 1000, input: "move" }, theirs(1000)],
    ["a button or a key", pact, { at: 1000, input: "use" }, theirs(1000, true)],
    ["a move after a use is still a use", theirs(1000, true), { at: 2000, input: "move" }, theirs(2000, true)],
    ["a use after a move", theirs(1000), { at: 2000, input: "use" }, theirs(2000, true)],
    ["not quiet for long enough", theirs(1000), { at: 1000 + QUIET - 1 }, theirs(1000)],
    ["quiet for long enough", theirs(1000, true), { at: 1000 + QUIET }, returning(1000 + QUIET, true)],
    ["the notice starts when it is seen, however late", theirs(1000), { at: 1000 + QUIET + 700 }, returning(1000 + QUIET + 700)],
    ["a touch during the notice", returning(9000), { at: 9500, input: "move" }, theirs(9500)],
    ["a touch during the notice keeps the use", returning(9000, true), { at: 9500, input: "move" }, theirs(9500, true)],
    ["the notice is not over", returning(9000), { at: 9000 + NOTICE - 1 }, returning(9000)],
    ["the notice is over", returning(9000, true), { at: 9000 + NOTICE }, pact],
    ["quiet proves nothing while keys may go unheard", theirs(1000, true), { at: 1000 + QUIET * 9, secure: true }, theirs(1000, true)],
    ["the notice is called off while keys may go unheard", returning(9000, true), { at: 9000 + NOTICE, secure: true }, theirs(9000 + NOTICE, true)],
    ["a touch counts all the same", pact, { at: 1000, input: "use", secure: true }, theirs(1000, true)],
    ["Pact's screen stays Pact's", pact, { at: 1000, secure: true }, pact],
  ]
  for (const [name, was, news, next] of rows) assert.deepEqual(yielding(was, news), next, name)
  const same = theirs(1000)
  assert.equal(yielding(same, { at: 1001 }), same, "the same value where nothing changed")
})

test("the time alone is looked at again when the quiet or the notice could be over", () => {
  const rows: [string, Screen, number, number | undefined][] = [
    ["nothing to wait for", { is: "pact" }, 1000, undefined],
    ["the rest of the quiet", { is: "theirs", used: false, last: 1000 }, 3000, QUIET - 2000],
    ["the quiet is over already", { is: "theirs", used: true, last: 1000 }, 1000 + QUIET + 5, 0],
    ["the rest of the notice", { is: "returning", used: false, from: 9000 }, 9100, NOTICE - 100],
  ]
  for (const [name, screen, at, ms] of rows) assert.equal(due(screen, at), ms, name)
})

test("a job that could go and doesn't says why, and when it carries on", () => {
  const pact: Screen = { is: "pact" }, theirs: Screen = { is: "theirs", used: false, last: 1000 }, returning: Screen = { is: "returning", used: true, from: 9000 }
  const rows: [string, Parameters<typeof standing>[0], ReturnType<typeof standing>][] = [
    ["it has the desktop and the screen", { holds: true, screen: pact, begun: true }, undefined],
    ["another job has the desktop", { holds: false, after: "Book the gym", screen: pact, begun: false }, { line: "Waiting its turn, after “Book the gym”" }],
    ["queued comes before whose the screen is", { holds: false, after: "Book the gym", screen: theirs, begun: true }, { line: "Waiting its turn, after “Book the gym”" }],
    ["no job has the desktop yet", { holds: false, screen: pact, begun: false }, { line: "Waiting its turn" }],
    ["they are using the Mac", { holds: true, screen: theirs, begun: true }, { line: "Paused while you use your Mac" }],
    ["they went quiet", { holds: true, screen: returning, begun: true }, { line: "Carrying on in a moment", resumes: 9000 + NOTICE }],
    ["it just got the desktop", { holds: true, screen: returning, begun: false }, { line: "Starting in a moment", resumes: 9000 + NOTICE }],
  ]
  for (const [name, o, want] of rows) assert.deepEqual(standing(o), want, name)
})

test("End lets Pact go on only where all of it came from afar", () => {
  const pact: Screen = { is: "pact" }
  const after = (...news: Parameters<typeof yielding>[1][]) => news.reduce(yielding, pact)
  const far = { at: 1000, input: "use", afar: true } as const, near = { at: 1500, input: "move" } as const
  const rows: [string, Screen, boolean, boolean][] = [
    ["nothing to end", pact, false, false],
    ["only from afar", after(far, { ...far, at: 2000 }), false, true],
    ["during the notice", after(far, { at: 1000 + QUIET }), false, true],
    ["somebody at the Mac since", after(far, near), false, false],
    ["somebody at the Mac first", after(near, { ...far, at: 2000 }), false, false],
    ["keys may go unheard", after(far), true, false],
  ]
  for (const [name, screen, secure, ends] of rows) assert.equal(endsAfar(screen, secure), ends, name)
})
