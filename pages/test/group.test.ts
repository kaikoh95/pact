// The group's question: in the room, on Now and on the layer. Build the pages first.
import assert from "node:assert/strict"
import { describe, test } from "node:test"
import type { Room, Stage, Views } from "../../service/src/contract.ts"
type Now = Views["now"]
import { faintOn, spillsOn, unnamedOn } from "./look.ts"
import { button, heading, open, page, rig, sees, sent, stand, until } from "./rig.ts"
import type { StandIn } from "./stand-in.ts"

rig()

/** Ben asks, and only Ben has answered. */
const bens = (edit: (room: Room) => void = () => {}) => (stand: StandIn) =>
  stand.change<Room>("room/lamps", (room) => {
    Object.assign(room.steps[0]!, { by: "ben", answers: { ben: true } })
    edit(room)
  })
const done = (state: "done" | "failed" | "unknown" = "done") => bens((room) => void Object.assign(room.steps[0]!, { state, answers: { ana: true, ben: true, chi: true, dee: true } }))
const card = () => page.getByRole("group", { name: "Pay $31.00?" })
const needs = () => page.getByRole("region", { name: /Needs you/ })

describe("the group’s question in the room", () => {
  test("says what was asked, who asks, how many said yes and what the room reads", async () => {
    await open({ path: "/room/lamps", before: bens() })
    for (const words of ["Ben asks · 1 of 4 said yes", "lamps.example", "Lamp C", "Eli hasn’t joined, so isn’t asked."]) await card().getByText(words).waitFor()
    assert.equal(await card().getByRole("listitem").filter({ hasText: "Chi" }).textContent(), "…Chi, no answer yet")
  })

  for (const [press, yes, words] of [["Yes", true, "You said yes"], ["Not now", false, "You said no"]] as const) {
    test(`is answered with ${press}, and then the buttons go`, async () => {
      await open({ path: "/room/lamps", before: bens() })
      await card().getByRole("button", { name: press }).click()
      await card().getByText(words).waitFor()
      assert.deepEqual(sent("vote"), [{ room: "lamps", step: "s1", yes }])
      assert.equal(await card().getByRole("button").count(), 0)
    })
  }

  test("has no buttons for somebody who isn’t counted", async () => {
    await open({ path: "/room/lamps", before: bens((room) => void delete room.steps[0]!.you) })
    await card().waitFor()
    assert.equal(await card().getByRole("button").count(), 0)
  })

  test("says under one leader who decides, and the others still say what they think", async () => {
    await open({ path: "/room/lamps", before: bens((room) => void (room.rule = { by: "leader", leader: "ben" })) })
    await card().getByText("Ben asks · Ben decides").waitFor()
    assert.equal(await card().getByRole("button", { name: "Yes" }).count(), 1)
  })

  for (const [press, right, words] of [["It’s right", true, "Checked by you"], ["Something’s wrong", false, "Disputed by you"]] as const) {
    test(`can be checked afterwards: ${press}`, async () => {
      await open({ path: "/room/lamps", before: done() })
      await card().getByRole("button", { name: press }).click()
      await card().getByText(words).waitFor()
      assert.deepEqual(sent("check"), [{ room: "lamps", step: "s1", right }])
      assert.equal(await card().getByRole("button").count(), 0)
    })
  }

  test("is not checked by whoever did it", async () => {
    await open({ path: "/room/lamps", before: (stand) => stand.change<Room>("room/lamps", (room) => void (room.steps[0]!.state = "done")) })
    await card().getByText("Done", { exact: true }).waitFor()
    assert.equal(await card().getByRole("button").count(), 0)
  })
})

describe("your own Pact in the room", () => {
  test("is asked there, and its jobs for the room are listed", async () => {
    await open({ path: "/room/lamps" })
    const box = page.getByRole("textbox", { name: "Ask your Pact" })
    await box.fill("Find a lamp")
    await box.press("Enter")
    await page.getByRole("region", { name: "Your Pact" }).getByRole("heading", { name: "Find a lamp" }).waitFor()
    assert.deepEqual(sent("ask"), [{ words: "Find a lamp", room: "lamps" }])
    assert.equal(await box.inputValue(), "")
    await heading("Five desk lamps")
  })

  test("asks there what it needs for one of them", async () => {
    await open({
      path: "/room/lamps",
      before: (stand) => {
        const job = stand.get<Now>("now").asks[0]!.job
        stand.change<Room>("room/lamps", (room) => void room.mine.jobs.push({ id: job, title: "Desk lamp", line: "Waiting", state: "waiting", started: 0, room: "lamps" }))
      },
    })
    await page.getByRole("region", { name: "Your Pact" }).getByRole("group", { name: "Pay $24.00?" }).waitFor()
  })

  test("shows a job that asks as its card alone, and as its row again where the card was", async () => {
    await open({
      path: "/room/lamps",
      before: (stand) => {
        const asking = stand.get<Now>("now").asks[0]!.job
        stand.change<Room>("room/lamps", (room) => void room.mine.jobs.push(
          { id: asking, title: "Desk lamp", line: "Waiting for your yes", state: "waiting", started: 1, room: "lamps" },
          { id: "other", title: "Compare bulbs", line: "Comparing", state: "working", started: 0, room: "lamps" },
        ))
      },
    })
    const mine = page.getByRole("region", { name: "Your Pact" })
    const card = mine.getByRole("group", { name: "Pay $24.00?" })
    await card.waitFor()
    assert.equal(await mine.getByRole("heading", { name: "Desk lamp" }).count(), 0, "no row beside its card")
    await mine.getByRole("heading", { name: "Compare bulbs" }).waitFor()
    // under the section's own heading, so that a page that is now shorter doesn't count as a move
    const under = async (one: typeof card) => (await one.boundingBox())!.y - (await mine.getByRole("heading", { name: "Your Pact" }).boundingBox())!.y
    const before = await under(card)
    await card.getByRole("button", { name: "Pay", exact: true }).click()
    const row = mine.getByRole("listitem").filter({ has: page.getByRole("heading", { name: "Desk lamp" }) })
    await row.waitFor()
    const after = await under(row)
    assert.ok(Math.abs(after - before) < 2, `in the card’s place: ${before}, ${after}`)
    await card.waitFor({ state: "detached" })
  })

  const reads = (stand: StandIn) =>
    stand.change<Now>("now", (now) => void Object.assign(now.asks[0]!, { kind: "room", title: "Pay $31.00?", lines: ["lamps.example", "Buy now", "Lamp C is the cheapest"], yes: "Ask the room, then pay", no: "Not now" }))

  test("shows what the room will read, and takes another last line", async () => {
    await open({ before: reads })
    const group = page.getByRole("group", { name: "Pay $31.00?" })
    const line = group.getByRole("textbox", { name: "The room will read this" })
    assert.equal(await line.inputValue(), "Lamp C is the cheapest")
    await group.getByText("Buy now", { exact: true }).waitFor()
    await line.fill("Lamp C, warm light")
    const id = stand.get<Now>("now").asks[0]!.id
    await group.getByRole("button", { name: "Ask the room, then pay" }).click()
    await until(() => sent("answer").length === 1, "answer")
    assert.deepEqual(sent("answer"), [{ question: id, yes: true, words: "Lamp C, warm light" }])
  })

  test("sends no words of its own when the line is left as it is", async () => {
    await open({ before: reads })
    const id = stand.get<Now>("now").asks[0]!.id
    await button("Ask the room, then pay").click()
    await until(() => sent("answer").length === 1, "answer")
    assert.deepEqual(sent("answer"), [{ question: id, yes: true }])
  })
})

describe("the group’s question on Now", () => {
  test("is there with its room, counts among what needs you and goes once answered", async () => {
    await open({ before: bens() })
    await needs().getByRole("group", { name: "Pay $31.00?" }).waitFor()
    await needs().getByRole("heading", { name: "Needs you 3" }).waitFor()
    await page.locator(".home").getByRole("button", { name: "3 need you", exact: true }).waitFor()
    await card().getByRole("button", { name: "Yes" }).click()
    await needs().getByRole("heading", { name: "Needs you 2" }).waitFor()
    assert.equal(await card().count(), 0)
  })

  test("opens its room", async () => {
    await open({ before: bens() })
    await card().getByRole("button", { name: "Five desk lamps" }).click()
    await heading("Five desk lamps")
  })

  test("goes when it is answered on another device, and a new one takes no focus", async () => {
    await open({ before: bens() })
    await card().waitFor()
    stand.change<Room>("room/lamps", (room) => void (room.steps[0]!.answers.ana = true))
    await card().waitFor({ state: "detached" })
    const box = page.getByRole("textbox", { name: "What would you like done?" })
    await box.focus()
    stand.change<Room>("room/lamps", (room) => void room.steps.push({ ...room.steps[0]!, step: "s2", title: "Book this?", answers: { ben: true } }))
    await page.getByRole("group", { name: "Book this?" }).waitFor()
    assert.equal(await box.evaluate((e) => e === document.activeElement), true)
  })

  test("is not there once you have answered", async () => {
    await open()
    await sees("Needs you")
    await page.getByRole("region", { name: "Rooms" }).waitFor()
    assert.equal(await card().count(), 0)
  })
})

describe("the group’s question on the layer", () => {
  test("is shown with its card, and answered there", async () => {
    await open({
      path: "/stage",
      before: (stand) => {
        bens()(stand)
        stand.change<Now>("now", (now) => void (now.asks = []))
        stand.set("stage", { job: "lamp", window: 1, avatar: { at: "home", mood: "working" }, line: "Comparing prices", bar: null, control: "pact", recording: false } satisfies Stage)
      },
    })
    await card().getByRole("button", { name: "Yes" }).click()
    await card().waitFor({ state: "detached" })
    assert.deepEqual(sent("vote"), [{ room: "lamps", step: "s1", yes: true }])
  })
})

describe("the group’s question fits and reads", () => {
  for (const [scheme, width] of [["light", 390], ["dark", 390], ["light", 768], ["dark", 1280], ["light", 1280]] as const) {
    for (const [what, before] of [["to answer", bens()], ["to check", done()]] as const) {
      test(`${what}, ${width} ${scheme}`, async () => {
        await open({ path: "/room/lamps", width, scheme, before })
        await card().waitFor()
        assert.deepEqual(await spillsOn(page), [])
        assert.deepEqual(await faintOn(page), [])
        assert.deepEqual(await unnamedOn(page), [])
      })
    }
  }
})
