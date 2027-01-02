import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { limits } from "../../engine/src/limits.ts"
import { onlyOpens } from "../../engine/src/meaning.ts"
import { farPath } from "../src/all-kept.ts"
import { countUse, pathOf, pathShown, placesOf, promisePlaces, shortlist, taskNamed, tasksOf, walk, type Point } from "../src/graph.ts"
import type { Control, Sight } from "../src/hand.ts"
import { likesShown, noteHow, notesFor, offeredNotes } from "../src/likes.ts"
import { asking, chosen, kindSaid } from "../src/picking.ts"
import { keepPress, openerOf, pressesShown, whatItDid } from "../src/presses.ts"
import { openPrivate, type JobKept, type LikeKept } from "../src/private.ts"

const T = Date.parse("2027-01-02T09:00:00Z")
function kept(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), "pact-graph-")), store = openPrivate(home)
  t.after(() => { store.close(); rmSync(home, { recursive: true, force: true }) })
  const like = (id: string, words: string, more: Partial<LikeKept> = {}) => store.put("like", id, { id, words, at: T, ...more })
  return { store, like }
}
const job = { id: "job", wish: "Find a lamp", state: "working" } as JobKept
const window = { app: "Safari", url: "https://www.salon.example/book/12" }

// Each asks for the thing in other words than the thing itself uses, where a person would.
const WANTED: [id: string, title: string, text: string, place: string, task: string, earlier: string, wish: string][] = [
  ["salon", "Dates come before times", "The calendar only shows times after a stylist is chosen", "salon.example", "booking a haircut", "get me a trim with Mia", "I need a trim on Friday"],
  ["dentist", "Ring for Saturdays", "Saturday slots are never online", "smile.example", "booking a dentist", "book a tooth check-up", "my tooth hurts, get me seen"],
  ["power", "Bills are under Usage", "The PDF is behind the Usage tab", "power.example", "paying a bill", "pay the electricity", "sort out the electricity"],
  ["parcel", "Tracking needs the long number", "The short one fails", "post.example", "tracking a parcel", "where is my package", "has my package landed yet"],
  ["flights", "Turn off flexible dates", "Flexible dates hide the cheapest", "air.example", "finding flights", "cheapest way to fly to Tokyo", "fly me to Osaka cheaply"],
  ["courts", "Courts open at midnight", "New days appear at midnight", "courts.example", "booking a court", "badminton tonight", "badminton with Ben on Sunday"],
  ["mail", "Search from: first", "Searching by sender is quickest", "Mail", "finding an email", "dig up the email from the landlord", "what did the landlord write"],
  ["lunch", "The basket empties after 10 minutes", "Order at once", "lunch.example", "ordering food", "order sushi for lunch", "sushi for four please"],
  ["visa", "Photos must be under 2 MB", "Larger photos fail silently", "visa.example", "filling in a form", "apply for the visa", "finish the visa application"],
  ["phone", "Plans are compared under Support", "The shop page leaves out the cheap plan", "telco.example", "comparing plans", "a cheaper phone plan", "my mobile plan costs too much, find a cheaper phone plan"],
  ["rent", "Filters reset on going back", "Open homes in a new tab", "homes.example", "finding a home", "two bedroom flat near the park", "look for a flat near school"],
  ["tax", "The year is picked twice", "Once on top and once in the form", "tax.example", "filing taxes", "do my tax return", "start this year's tax return"],
]
// Written after the finder was settled, and never used to settle it.
const UNSEEN: typeof WANTED = [
  ["bins", "The council calls it kerbside", "Pick kerbside, then the street", "council.example", "looking up a date", "which bin goes out this week", "is it the red bin tonight"],
  ["car", "The plate goes in without spaces", "Spaces give an error", "garage.example", "booking a service", "my car needs a warrant", "car warrant runs out soon"],
  ["print", "Duplex hides under Layout", "Not under Copies", "Preview", "printing something", "print the contract on both sides", "print this lease"],
  ["gift", "Gift wrap is asked at the end", "After the address", "shop.example", "buying a gift", "flowers for mum", "send flowers to grandma"],
  ["school", "Forms need the student number", "It is on the card", "school.example", "signing a form", "the school trip form", "fill in the camp form from school"],
  ["train", "Return fares show after the first leg", "They are cheaper", "rail.example", "booking a train", "get train tickets to Wellington", "two seats on the train home"],
  ["doctor", "Repeat scripts are under Messages", "Not under Appointments", "clinic.example", "renewing a prescription", "more of my asthma medicine", "I'm nearly out of asthma medicine"],
  ["news", "The digest skips paid articles", "Open them one by one", "paper.example", "summing up news", "what's new in chips", "anything new about chips today"],
]
const filler = (n: number): Point[] => {
  const subjects = ["invoice", "calendar", "playlist", "garden", "recipe box", "gym", "library", "ferry", "museum", "insurance", "printer", "wallpaper", "router", "spreadsheet", "newsletter", "podcast"]
  const facts = ["The menu opens on the left", "Save is at the bottom", "A window asks twice", "The first result is an advert", "Sorting resets after a while", "It needs a country first"]
  return Array.from({ length: n }, (_, i) => ({ id: `f${i}`, kind: i % 9 ? "note" : "recipe", title: `${facts[i % 6]} (${subjects[i % 16]} ${i})`, first: "", text: `${facts[(i * 5) % 6]} for the ${subjects[(i * 7) % 16]}`, places: [`site${i % 200}.example`], task: `handling a ${subjects[(i * 3) % 16]}`, worth: 0.5 }))
}
const points = (n: number): Point[] => {
  const wanted = [...WANTED, ...UNSEEN].map(([id, title, text, place, task]): Point => ({ id, kind: "note", title, first: text, text, places: [place], task, worth: 0.5 }))
  const all = filler(n - wanted.length)
  wanted.forEach((one, i) => all.splice(Math.floor((i + 0.5) * all.length / wanted.length), 0, one))
  return all
}
const earlier = new Map([...[...WANTED, ...UNSEEN].map(([, , , , task, said]) => [task, said] as const), ...["invoice", "gym", "garden", "ferry"].map(one => [`handling a ${one}`, `sort the ${one} out for me please`] as const)])

test("the finder keeps what fits at 50 and at 1,000 things, in a room that stays the same size", t => {
  for (const many of [50, 1000]) {
    const all = points(many)
    const began = performance.now()
    const asked = [...WANTED, ...UNSEEN]
    const found = asked.filter(([id, , , , , , wish]) => shortlist(wish, all, earlier, limits.graph.offered).some(one => one.id === id))
    const took = (performance.now() - began) / asked.length
    const size = Math.max(...asked.map(one => asking(one[6], shortlist(one[6], all, earlier, limits.graph.offered)).length))
    t.diagnostic(`${many} things: ${found.length} of ${asked.length} found, ${Math.round(took)} ms each, ${size} letters sent instead of ${asking(WANTED[0]![6], all).length}`)
    assert.deepEqual(asked.map(one => one[0]).filter(id => !found.some(one => one[0] === id)), [])
    assert.ok(size < 12_000)
  }
  const few = points(50)
  assert.equal(shortlist("anything", few, earlier, 60), few, "what fits in the room is offered whole, as before")
})

test("a site named in the request brings its notes, a recipe brings those of its sites, and other scripts are read", () => {
  const at = (id: string, title: string, places: string[], task?: string): Point => ({ id, kind: "note", title, first: "", text: title, places, ...(task && { task }), worth: 0.5 })
  const all = [...filler(300), at("named", "Press twice", ["zebra.example"]), at("recipe", "Weekly shop", ["grocer.example"]), at("linked", "It logs out early", ["grocer.example"]), at("zh", "预约理发要先选日期", ["lifa.example"])]
  const ids = (wish: string) => shortlist(wish, all, new Map(), 20).map(one => one.id)
  assert.ok(ids("check zebra.example for me").includes("named"))
  assert.ok(ids("do the weekly shop").includes("recipe") && ids("do the weekly shop").includes("linked"))
  assert.ok(ids("帮我预约理发").includes("zh"))
})

test("places come from where a recipe works and what a promise found, and a task keeps the name it has", () => {
  const needs = { macs: 1, apps: ["com.apple.mail"], signedIn: [] as string[] }
  assert.deepEqual(placesOf({ needs, steps: [{ words: "Open it" }] }), ["Mail"])
  assert.deepEqual(placesOf({ needs: { ...needs, signedIn: ["www.Shop.example"] }, steps: [{ words: "Go", url: "https://shop.example/a" }, { words: "Go", where: { app: "x", site: "pay.example" } }] }), ["shop.example", "pay.example"])
  assert.deepEqual(promisePlaces({ looks: [{ where: "www.air.example" }, {}], seen: [{ where: "air.example" }] }), ["air.example"])
  assert.equal(taskNamed(" Booking  a haircut. ", ["booking a haircut"]), "booking a haircut")
  for (const bad of [undefined, 3, "", "x".repeat(41), "paying 4242 4242 4242 4242"]) assert.equal(taskNamed(bad, []), undefined)
  assert.equal(kindSaid('{"use":[1],"kind":"paying a bill"}'), "paying a bill")
  assert.equal(kindSaid("nonsense"), undefined)
  assert.equal(chosen("null", []).length, 0)
  assert.deepEqual(JSON.parse(asking("a", [{ id: "p", kind: "promise", title: "Watch flights", first: "" }], ["paying a bill"])), { task: "a", notes: [], recipes: [], promises: [[1, "Watch flights", ""]], kinds: ["paying a bill"] })
})

test("a note that corrects another takes its place on every Mac, and one written by the person never goes", t => {
  const { store, like } = kept(t)
  store.put("job", "job", { ...job, title: "Trim", task: "booking a haircut" } as JobKept)
  like("mine", "Ask for Mia", { where: "salon.example" })
  like("old", "Times show at once", { where: "salon.example", noted: true, at: T - 5 })
  store.put("farLike", "mac/far", { id: "mac/far", words: "times show at once.", where: "salon.example", noted: true, at: T - 9, mac: "mac", stamp: "s", under: "" })
  const note = (words: string, instead?: string, at = T) => noteHow(store, { id: `n${at}`, job: "job", window, words, ...(instead && { instead }), at })
  note("Times show after a stylist is chosen", "Times show at once")
  note("Nobody called Mia works there", "Ask for Mia", T + 1)
  const words = notesFor(store, job, "salon.example")!
  assert.ok(!/at once/i.test(words) && words.includes("after a stylist") && words.includes("Ask for Mia"), words)
  assert.deepEqual(likesShown(store).filter(one => one.aside).map(one => [one.id, one.aside]), [["old", "replaced"]])
  assert.equal(store.get("like", `n${T}`)!.task, "booking a haircut")
  note("TIMES show after a stylist is chosen!", undefined, T + 2)
  assert.equal(store.list("like").length, 4, "what says the same isn't added")
  note("Times show at once", "Times show after a stylist is chosen", T + 3)
  const again = notesFor(store, job, "salon.example")!
  assert.ok(again.includes("at once") && !again.includes("after a stylist"), "the newest word holds, also when it goes back")
  store.put("like", `n${T}`, { ...store.get("like", `n${T}`)!, keep: true })
  assert.ok(notesFor(store, job, "salon.example")!.includes("after a stylist"), "brought back, it stays")
})

test("what helps comes first, what never helps is set aside, and a crowded site stays bounded", t => {
  const { store, like } = kept(t)
  const many = limits.graph.placeNotes
  like("person", "Written by me", { where: "salon.example", at: T - 999 })
  for (let i = 0; i < many + 15; i++) like(`n${i}`, `Lesson number ${i} holds`, { where: "salon.example", noted: true, at: T + i })
  const had = new Set<string>()
  notesFor(store, job, "salon.example", had)
  assert.equal(had.size, many + 1)
  assert.ok(had.has("person") && !had.has("n0"))
  countUse(store, ["n0", "n1"], ["Lesson number 0 holds"], T)
  const next = new Set<string>()
  notesFor(store, job, "salon.example", next)
  assert.ok(next.has("n0"))
  for (let i = 0; i < limits.graph.unhelpful; i++) countUse(store, ["n5", "person"], [], T)
  assert.deepEqual(likesShown(store).filter(one => one.aside).map(one => [one.id, one.aside]), [["n5", "unused"]])
  assert.ok(!offeredNotes(store, job).some(one => one.id === "n5") && offeredNotes(store, job).some(one => one.id === "person"))
  noteHow(store, { id: "x", job: "job", window, words: "Lesson number 5 holds", at: T + 99 })
  assert.equal(likesShown(store).find(one => one.id === "n5")!.aside, undefined, "found out again, it gets another turn")
})

test("tasks in use come the commonest first", t => {
  const { store, like } = kept(t)
  like("a", "x", { task: "paying a bill" }); like("b", "y", { task: "booking a haircut" }); like("c", "z", { task: "booking a haircut" })
  assert.deepEqual(tasksOf(store), ["booking a haircut", "paying a bill"])
})

const button = (mark: number, name: string, role: Control["role"] = "button") => ({ mark, role, name, at: [0, 0, 10, 10] }) as unknown as Control
const sight = (words: string[], controls: Control[], url = window.url): Sight => ({ window: { id: 1, app: "Safari", bundle: "com.apple.Safari", title: "", url, frame: [0, 0, 1, 1], front: true }, scale: 1, controls, words, more: { up: false, down: false } })

test("what a button did is learned only from what the window plainly shows, and only for a page that looks the same", t => {
  const { store } = kept(t)
  const book = button(1, "Book"), words = ["Mia's Salon", "Open 9:00 to 17:00", "Cuts from $40"]
  const first = sight(words, [book, button(2, "About us")])
  const opener = openerOf(store, first, book, "book")
  assert.equal(opener.before, undefined)
  const calendar = sight(["Pick a day"], [button(3, "Monday"), button(4, "Confirm booking")])
  assert.equal(whatItDid(opener, first, calendar), "opens")
  assert.equal(whatItDid(opener, first, sight(["Loading"], [book])), undefined, "nothing plain, nothing learned")
  assert.equal(whatItDid(opener, first, sight(["Booking confirmed"], [button(4, "Confirm another")])), "acts", "a receipt outweighs the rest")

  keepPress(store, opener, "opens", T)
  const thing = { act: "press" as const, app: "com.apple.Safari", control: { role: "button" as const, name: "Book" }, page: words }
  assert.equal(onlyOpens(thing, "book", false), false, "times and prices on the page: it would be asked about")
  assert.equal(onlyOpens(thing, "book", false, openerOf(store, first, book, "book").before === "opens"), true)
  assert.equal(openerOf(store, sight(["News"], [book, button(2, "About us")], "https://salon.example/book/13"), book, "book").before, "opens", "other words and numbers are the same page")
  assert.equal(openerOf(store, sight(words, [book, button(2, "About us"), button(5, "Pay now")]), book, "book").before, undefined, "another button makes it a page to judge afresh")
  assert.equal(openerOf(store, sight(words, [book, button(2, "About us")], "https://other.example/book/12"), book, "book").before, undefined)

  keepPress(store, openerOf(store, first, book, "book"), "acts", T + 1)
  keepPress(store, openerOf(store, first, book, "book"), "opens", T + 2)
  assert.deepEqual(pressesShown(store), [{ id: opener.id, name: "Book", where: "salon.example", did: "acts", at: T + 2 }], "once it acted there, it is taken to act")
})

test("nothing learned ever eases paying, deleting, giving access, or a press with something chosen", () => {
  const press = (name: string, page = ["One line", "Another line"]) => ({ act: "press" as const, app: "a", control: { role: "button" as const, name }, page })
  for (const meaning of ["pay", "delete", "access"] as const) assert.equal(onlyOpens(press("Book"), meaning as never, false, true), false, meaning)
  assert.equal(onlyOpens(press("Book"), "book", true, true), false)
  assert.equal(onlyOpens(press("Confirm booking"), "book", false, true), false)
  assert.equal(onlyOpens(press("Book", ["Total to pay", "$40.00"]), "book", false, true), false)
})

test("a run's path holds each thing once, in the order it met it, and nothing that was forgotten", t => {
  const { store, like } = kept(t)
  like("a", "Ask for Mia", { where: "salon.example" }); like("b", "Gone soon")
  const run: Pick<JobKept, "path"> = {}
  assert.deepEqual([walk(run, { id: "a", kind: "note", how: "given" }, 1), walk(run, { id: "b", kind: "note", how: "new" }, 2), walk(run, { id: "a", kind: "note", how: "given" }, 3), walk(run, { id: "a", kind: "note", how: "helped" }, 4), walk(run, { id: "b", kind: "note", how: "given" }, 5)], [true, true, false, true, false])
  assert.deepEqual(run.path, [{ at: 1, id: "a", kind: "note", how: "helped" }, { at: 2, id: "b", kind: "note", how: "new" }])
  store.remove("like", "b")
  assert.deepEqual(pathShown(store, run.path!), { path: [run.path![0]], met: [{ id: "a", title: "Ask for Mia", where: "salon.example" }] })
  assert.equal(pathShown(store, []), undefined)
  assert.deepEqual(pathOf({ ...job, started: 7, using: { notes: ["a"], recipes: ["r"] } } as JobKept).map(one => [one.id, one.at]), [["a", 7], ["r", 7]], "a run from before shows what was picked for it")
  const far = farPath({ path: [{ at: 1, id: "r", kind: "recipe", how: "given" }, run.path![0]!], met: [{ id: "r", title: "Cut" }] }, { id: "mac", name: "Studio", reach: "here" } as never)
  assert.ok(far.path![0]!.id !== "r" && far.met![0]!.id === far.path![0]!.id && far.path![1]!.id === "a")
})
