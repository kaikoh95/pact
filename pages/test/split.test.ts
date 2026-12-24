// The pages of a job split between friends, against the stand-in service. Build the pages first.
import assert from "node:assert/strict"
import { describe, test } from "node:test"
import type { Job, PartLine, Stage, WorkList } from "../../service/src/contract.ts"
import { faintOn, spillsOn, unnamedOn } from "./look.ts"
import { button, dialog, heading, open, page, rig, sees, sent, stand, until } from "./rig.ts"
import { changeList, draft, friends, going, places, split } from "./stand-in-split.ts"
import type { StandIn } from "./stand-in.ts"

rig()

const job = (list: WorkList = draft(), more: Parameters<typeof split>[2] = {}) => ({ path: "/job/places", before: (stand: StandIn) => split(stand, list, more) })
const listed = () => page.getByRole("list", { name: "The list" })
const item = (title: string) => listed().getByRole("listitem").filter({ hasText: title })

describe("what comes back from friends", () => {
  const theirs = `# Found\n![x](https://evil.example/p.png)\n<script>window.hit = 1</script>\n<img src="https://evil.example/q.png" onerror="window.hit = 2">\n[your bank](https://evil.example/login)\n\n| Place | Page |\n|---|---|\n| <iframe src="https://evil.example/f"> | [https://bank.example](https://evil.example/pay) |`

  test("is text: nothing in it loads or runs, and a link shows its real address", async () => {
    const list = going()
    list.parts[0]!.title = `<img src="https://evil.example/t.png"> Places`
    list.parts[0]!.note = theirs
    list.parts[0]!.checks = [{ by: "chi", how: "read", right: false, why: theirs }]
    const asked: string[] = []
    await open({
      path: "/job/places",
      before: (stand) => {
        page.on("request", (request) => asked.push(request.url()))
        split(stand, list, { state: "done", result: theirs })
      },
    })
    const result = page.getByRole("region", { name: "What Claude Code says" })
    await result.getByRole("link", { name: "https://evil.example/login" }).waitFor()
    await result.getByText("your bank").waitFor()
    await result.getByRole("link", { name: "https://evil.example/pay" }).waitFor()
    assert.equal(await result.getByRole("link", { name: "https://bank.example" }).count(), 0, "a name that looks like another address is only words")
    await page.waitForTimeout(500)
    const here = new URL(stand.url("/")).host
    assert.deepEqual(asked.filter((url) => new URL(url).host !== here), [])
    assert.equal(await page.locator("main iframe, main script, main img[src*=evil]").count(), 0)
    assert.equal(await page.evaluate(() => (window as any).hit), undefined)
  })
})

describe("the list before it is sent", () => {
  test("shows every part, who may take it, what it waits for, and what is in it", async () => {
    await open(job())
    await heading("Your list", 2)
    assert.equal(await listed().getByRole("listitem").count(), 5)
    await item("Places 1 to 12").getByText("anyone · 30 min").waitFor()
    await item("Best three").getByText("after 1 to 4 · anyone · 30 min").waitFor()
    await item("Places 25 to 36").getByText("This part holds your address.").waitFor()
    await item("Places 25 to 36").getByRole("button", { name: /^3 ?Places 25 to 36/ }).click()
    await item("Places 25 to 36").getByText("Find places near 12 Elm Street.").waitFor()
    await sees("Ben, Chi, Dee and Eli see the titles. Helpers see their part.")
  })

  test("is sent with one press", async () => {
    await open(job())
    await page.getByRole("region", { name: "Your list" }).getByRole("button", { name: "Send", exact: true }).click()
    await until(() => sent("list").length === 1, "list")
    assert.deepEqual(sent("list"), [{ list: "l1", send: true }])
    await sees("0 of 5 back")
  })

  test("can be left unsent", async () => {
    await open(job())
    await button("Not now").click()
    await until(() => sent("list").length === 1, "list")
    assert.deepEqual(sent("list"), [{ list: "l1", stop: true }])
    await listed().waitFor({ state: "detached" })
  })

  const whole = () => (sent("list")[0] as any).parts
  const change = async (title: string) => {
    await item(title).getByRole("button", { name: new RegExp(`More about ${title}`) }).click()
    await page.getByRole("menuitem", { name: "Change" }).click()
  }

  test("has its words changed: the whole list goes again, the rest by their ids", async () => {
    await open(job())
    await change("Places 13 to 24")
    await dialog().getByRole("textbox", { name: "What to do" }).fill("Only with breakfast.")
    await dialog().getByRole("combobox", { name: "Who" }).selectOption("chi")
    await dialog().getByRole("button", { name: "Save" }).click()
    await until(() => sent("list").length === 1, "list")
    assert.deepEqual(whole(), [{ id: "p1" }, { title: "Places 13 to 24", words: "Only with breakfast.", columns: ["Place", "Price"], after: [], minutes: 30, for: "chi" }, { id: "p3" }, { id: "p4" }, { id: "p5" }])
  })

  test("has a part dropped, and what waited for it waits for the rest", async () => {
    await open(job())
    await item("Places 13 to 24").getByRole("button", { name: /More about/ }).click()
    await page.getByRole("menuitem", { name: "Leave it out" }).click()
    await until(() => sent("list").length === 1, "list")
    const parts = whole()
    assert.equal(parts.length, 4)
    assert.deepEqual(parts.slice(0, 3), [{ id: "p1" }, { id: "p3" }, { id: "p4" }])
    assert.deepEqual(parts[3].after, [1, 2, 3])
  })

  test("is put in another order", async () => {
    await open(job())
    await item("Places 25 to 36").getByRole("button", { name: /More about/ }).click()
    await page.getByRole("menuitem", { name: "Move up" }).click()
    await until(() => sent("list").length === 1, "list")
    assert.deepEqual(whole().slice(0, 3), [{ id: "p1" }, { id: "p3" }, { id: "p2" }])
  })

  test("takes a file for a part", async () => {
    await open(job())
    await item("Places 1 to 12").getByRole("button", { name: /More about/ }).click()
    await page.getByRole("menuitem", { name: "Add a file" }).click()
    await until(() => sent("addFile").length === 1, "addFile")
    assert.deepEqual(sent("addFile"), [{ job: "places", list: "l1", part: "p1" }])
  })

  for (const [width, scheme] of [[390, "light"], [1280, "dark"]] as const) {
    test(`fits with fifty parts and a very long title, ${width} ${scheme}`, async () => {
      const list = draft()
      list.parts = Array.from({ length: 50 }, (_, i) => ({ ...list.parts[0]!, id: `q${i}`, n: i + 1, title: i ? `Places ${i}` : "Donaudampfschifffahrtsgesellschaft ".repeat(6).trim() }))
      await open({ ...job(list), width, scheme })
      await heading("Your list", 2)
      assert.deepEqual(await spillsOn(page), [])
      assert.deepEqual(await faintOn(page), [])
      assert.deepEqual(await unnamedOn(page), [])
    })
  }
})

const WORDS: Record<PartLine["state"], string> = { waiting: "Waiting", open: "Open", working: "Working", checking: "Being checked", right: "Checked", used: "Used, not checked", disputed: "Disputed", stuck: "Stuck" }

describe("the list under way", () => {
  test("says every state in a word, and a check by name and how", async () => {
    const list = going()
    list.parts = (Object.keys(WORDS) as PartLine["state"][]).map((state, i) => ({ id: `s${i}`, n: i + 1, title: `Part ${state}`, state, minutes: 30, after: [], checks: [], times: {}, ...(state !== "open" && state !== "waiting" && { who: "ben" }) }))
    list.parts[4]!.checks = [{ by: "chi", how: "looked", right: true }]
    await open(job(list))
    for (const [state, words] of Object.entries(WORDS)) await item(`Part ${state}`).getByText(words, { exact: true }).waitFor()
    await item("Part right").getByText("Pages opened again by Chi").waitFor()
  })

  test("says how much is back and who has what", async () => {
    await open(job(going()))
    await sees("2 of 5 back")
    await item("Places 25 to 36").getByText("Dee · 9 of 12").waitFor()
    assert.equal(await page.getByRole("progressbar").count(), 0, "it waits without a spinner")
  })

  test("asks before changing what somebody is on", async () => {
    await open(job(going()))
    await item("Places 25 to 36").getByRole("button", { name: /More about/ }).click()
    await page.getByRole("menuitem", { name: "Leave it out" }).click()
    await dialog().getByText("Dee is on this one. Ask for it again?").waitFor()
    assert.deepEqual(sent("list"), [])
    await dialog().getByRole("button", { name: "Yes, leave it out" }).click()
    await until(() => sent("list").length === 1, "list")
    assert.deepEqual(sent("list"), [{ list: "l1", drop: "p3" }])
  })

  for (const [press, key] of [["Do it on my Mac", "mine"], ["Use it anyway", "use"], ["Leave it out", "drop"]] as const) {
    test(`stuck: ${press}`, async () => {
      const list = going()
      list.parts[3] = { ...list.parts[3]!, state: "stuck" }
      list.stuck = { part: "p4", words: "Nobody is left who can do “Places 37 to 48”." }
      await open(job(list))
      const card = page.getByRole("group", { name: "Nobody is left who can do “Places 37 to 48”." })
      await card.getByRole("button", { name: press }).click()
      await until(() => sent("list").length === 1, "list")
      assert.deepEqual(sent("list"), [{ list: "l1", [key]: "p4" }])
    })
  }

  test("changes by itself as the record does", async () => {
    await open(job(going()))
    await sees("2 of 5 back")
    changeList(stand, (list) => void (list.parts[2]!.state = "checking"))
    await sees("3 of 5 back")
  })
})

describe("getting help", () => {
  test("asks which circle and who", async () => {
    await open({ path: "/job/flights" })
    await button("Get help").click()
    await dialog().getByRole("combobox", { name: "Which circle" }).selectOption("friends")
    await dialog().getByRole("checkbox", { name: "Eli" }).uncheck()
    await dialog().getByRole("button", { name: "Ask them" }).click()
    await until(() => sent("getHelp").length === 1, "getHelp")
    assert.deepEqual(sent("getHelp"), [{ job: "flights", circle: "friends", people: ["ben", "chi", "dee"] }])
  })
})

/** Ana's list, as Ben sees the room: you are the helper. */
const forBen = (you: WorkList["you"] = "asked") => (stand: StandIn) => {
  const list = going()
  Object.assign(list, { asker: "ben", you, asks: undefined, job: undefined, helpers: you === "helping" ? ["ana"] : [] })
  if (you === "helping") Object.assign(list.parts[2]!, { who: "ana" })
  stand.set("room/places", places({ opener: "ben", people: friends(), lists: [list] }))
  stand.set("helping", { mine: { minutes: 60, keep: 20 }, always: [] })
}
const offer = () => page.getByRole("group", { name: "Help Ben?" })

describe("being asked to help", () => {
  test("says what would happen, what it costs and who sees what", async () => {
    await open({ path: "/room/places", before: forBen() })
    assert.equal(await page.locator(".streams").count(), 0, "no streams before anybody helps")
    for (const words of ["Places to stay", "5 parts", /in a clean window\. It can’t see your things\./, /Your AI is used, and its maker’s terms may not foresee this\./, /Sites in Ben’s parts see your internet address\./, "Up to 1 hour of your AI’s work, keeping 20% of its plan."]) await offer().getByText(words).first().waitFor()
  })

  test("is taken with one press, as it stands", async () => {
    await open({ path: "/room/places", before: forBen() })
    await offer().getByRole("button", { name: "Help", exact: true }).click()
    await until(() => sent("help").length === 1, "help")
    assert.deepEqual(sent("help"), [{ room: "places", list: "l1", yes: true, minutes: 60, keep: 20 }])
    await offer().waitFor({ state: "detached" })
    await button("Stop helping").waitFor()
  })

  test("takes other limits, and can cover next time until a date", async () => {
    await open({ path: "/room/places", before: forBen() })
    await offer().getByRole("button", { name: "Change" }).click()
    await offer().getByRole("combobox", { name: "At most" }).selectOption("30")
    await offer().getByRole("combobox", { name: "Keep of your plan" }).selectOption("50")
    await offer().getByRole("checkbox", { name: /Also next time, until/ }).check()
    const before = Date.now()
    await offer().getByRole("button", { name: "Help", exact: true }).click()
    await until(() => sent("help").length === 1, "help")
    const { always, ...said } = sent("help")[0] as any
    assert.deepEqual(said, { room: "places", list: "l1", yes: true, minutes: 30, keep: 50 })
    assert.ok(always > before + 29 * 86_400_000 && always < before + 31 * 86_400_000)
  })

  test("can be turned down", async () => {
    await open({ path: "/room/places", before: forBen() })
    await offer().getByRole("button", { name: "Not now" }).click()
    await until(() => sent("help").length === 1, "help")
    assert.deepEqual(sent("help"), [{ room: "places", list: "l1", yes: false }])
    await offer().waitFor({ state: "detached" })
  })

  test("is a card on Now too", async () => {
    await open({ before: (stand) => stand.change("now", (now: any) => void (now.asks = [{ id: "h1", job: "l1", jobTitle: "", kind: "help", title: "Help Ben?", lines: ["Places to stay, 5 parts"], yes: "Help", no: "Not now", ahead: "Also next time", at: 1 }])) })
    await page.getByRole("group", { name: "Help Ben?" }).getByRole("button", { name: "Help", exact: true }).click()
    await until(() => sent("answer").length === 1, "answer")
    assert.deepEqual(sent("answer"), [{ question: "h1", yes: true }])
  })
})

/** A part of Ben's job on this Mac. */
const mine = (stand: StandIn) => {
  forBen("helping")(stand)
  stand.set("job/part", { ...stand.get<Job>("job/flights"), id: "part", title: "Places 25 to 36", questions: [], chat: [], state: "working", control: "pact", part: { for: "Ben", room: "places", sent: "| Place | Price |\n|---|---|\n| Harbour House | $90 [book](https://stay.example/h) |" } })
}

describe("the helper’s own page while working", () => {
  test("says who it is for and how far it is, and shows what goes to them", async () => {
    await open({ path: "/job/part", before: mine })
    await sees("For Ben · 9 of 12")
    await page.getByRole("progressbar", { name: "9 of 12 found" }).waitFor()
    assert.equal(await page.getByText("Harbour House").count(), 0)
    await button("What goes to Ben").click()
    await page.getByRole("cell", { name: "Harbour House" }).waitFor()
    await page.getByRole("link", { name: "https://stay.example/h" }).waitFor()
  })

  test("stops helping rather than stopping", async () => {
    await open({ path: "/job/part", before: mine })
    await button("Stop helping").click()
    await until(() => sent("help").length === 1, "help")
    assert.deepEqual(sent("help"), [{ room: "places", list: "l1", yes: false }])
    assert.equal(await button("Stop").count(), 0)
    assert.equal(await button("Get help").count(), 0)
  })
})

describe("the layer over a helper’s window", () => {
  test("says Stop helping where it says Stop", async () => {
    await open({
      path: "/stage",
      before: (stand) => {
        mine(stand)
        stand.set("stage", { job: "part", window: 1, avatar: { at: "home", mood: "working" }, line: "Looking", bar: { words: "Looking", why: "For Ben" }, control: "pact", recording: false } satisfies Stage)
      },
    })
    await button("Stop helping").click()
    await until(() => sent("help").length === 1, "help")
    assert.equal(await button("Stop").count(), 0)
  })
})

const table = () => page.getByRole("table", { name: "Who did what" })
const row = (title: string) => table().getByRole("row").filter({ hasText: title })
const shared = (edit: (list: WorkList) => void = () => {}) => ({
  path: "/room/places",
  before: (stand: StandIn) => {
    const list = going()
    edit(list)
    split(stand, list)
  },
})
const flowing = () => page.locator(".streams path[data-flowing]")

describe("who did what, in the room", () => {
  test("is one table with headings: each part, on whose Mac, and how it was checked", async () => {
    await open(shared())
    await heading("Who did what", 2)
    assert.deepEqual(await table().getByRole("columnheader").allTextContents(), ["Part", "Done by", "Checked"])
    for (const words of ["Ben’s Mac", "Checked", "Pages opened again by Chi"]) await row("Places 1 to 12").getByText(words, { exact: true }).waitFor()
    await row("Places 25 to 36").getByText("Dee’s Mac").waitFor()
    await row("Best three").getByText("after 1 to 4").waitFor()
    await sees("Asked by you")
  })

  test("names the Mac where a person has several", async () => {
    await open(shared((list) => void (list.parts[0]!.mac = "Ben’s mini")))
    await row("Places 1 to 12").getByText("Ben’s mini").waitFor()
  })

  test("can be said to be right, or wrong with why, by anyone but who did it", async () => {
    await open(shared((list) => void Object.assign(list.parts[1]!, { who: "ana" })))
    assert.equal(await row("Places 13 to 24").getByRole("button").count(), 0)
    assert.equal(await row("Places 37 to 48").getByRole("button").count(), 0, "nothing is back")
    await row("Places 1 to 12").getByRole("button", { name: "It’s right" }).click()
    await until(() => sent("checkPart").length === 1, "checkPart")
    await row("Places 1 to 12").getByText("You say it’s right").waitFor()
    assert.equal(await row("Places 1 to 12").getByRole("button").count(), 0)
    assert.deepEqual(sent("checkPart"), [{ room: "places", list: "l1", part: "p1", right: true }])
  })

  test("asks what is wrong", async () => {
    await open(shared())
    await row("Places 1 to 12").getByRole("button", { name: "Something’s wrong" }).click()
    await dialog().getByRole("textbox", { name: "What is wrong?" }).fill("The price is old")
    await dialog().getByRole("button", { name: "Send" }).click()
    await until(() => sent("checkPart").length === 1, "checkPart")
    assert.deepEqual(sent("checkPart"), [{ room: "places", list: "l1", part: "p1", right: false, why: "The price is old" }])
  })

  test("shows how far each helper is, under their avatar", async () => {
    await open(shared())
    const people = page.getByRole("list", { name: "Who is in the room" })
    await people.getByRole("listitem").filter({ hasText: "Dee" }).getByText("9 of 12").waitFor()
    await page.getByText("Ana’s Mac").waitFor()
    await sees("2 of 5 back")
  })

  test("says the news politely, at most once in ten seconds", async () => {
    await open(shared())
    const news = page.locator("[aria-live=polite].news")
    await until(async () => (await news.textContent()) === "2 of 5 back", "the news")
    changeList(stand, (list) => void (list.parts[2]!.state = "checking"))
    await sees("3 of 5 back")
    assert.equal(await news.textContent(), "2 of 5 back")
  })

  test("moves a stream only when a result travels", async () => {
    await open(shared())
    await table().waitFor()
    await page.waitForTimeout(300)
    assert.equal(await flowing().count(), 0, "still while nothing comes")
    changeList(stand, (list) => void (list.parts[2]!.state = "checking"))
    await flowing().first().waitFor()
    assert.equal(await flowing().count(), 1)
    await until(async () => (await flowing().count()) === 0, "it stops")
  })

  test("keeps the streams still with reduced motion", async () => {
    await open({ ...shared(), motion: "reduce" })
    await table().waitFor()
    changeList(stand, (list) => void (list.parts[2]!.state = "checking"))
    await sees("3 of 5 back")
    assert.equal(await page.evaluate(() => document.getAnimations().filter((a) => (a.effect as KeyframeEffect).target?.closest(".streams")).length), 0)
  })

  for (const [width, scheme] of [[390, "light"], [390, "dark"], [768, "light"], [1280, "dark"]] as const) {
    test(`fits and reads, ${width} ${scheme}`, async () => {
      await open({ ...shared((list) => void (list.parts[0]!.title = "Donaudampfschifffahrtsgesellschaft ".repeat(6).trim())), width, scheme })
      await table().waitFor()
      assert.deepEqual(await spillsOn(page), [])
      assert.deepEqual(await faintOn(page), [])
      assert.deepEqual(await unnamedOn(page), [])
    })
  }
})

describe("what is disputed or used without a check", () => {
  const spoiled = () => {
    const list = going()
    Object.assign(list.parts[0]!, { state: "disputed", checks: [{ by: "chi", how: "looked", right: true }, { by: "dee", how: "person", right: false, why: "Old prices" }] })
    Object.assign(list.parts[4]!, { state: "right", who: "eli" })
    Object.assign(list.parts[1]!, { state: "used", checks: [{ by: "dee", how: "read", right: false }] })
    Object.assign(list.parts[3]!, { state: "used", who: "ana", checks: [] })
    return list
  }

  for (const [where, where_, find] of [["on the job’s page", "/job/places", (title: string) => item(title)], ["in the room", "/room/places", (title: string) => row(title)]] as const) {
    test(`is marked, with the parts built on it, ${where}`, async () => {
      await open({ path: where_, before: (stand) => split(stand, spoiled()) })
      await find("Places 1 to 12").getByText("Disputed", { exact: true }).waitFor()
      await find("Places 1 to 12").getByText("Part 5 was built on it.").waitFor()
      await find("Places 13 to 24").getByText("Used although Dee says something’s wrong").waitFor()
      await find("Places 37 to 48").getByText("Nobody else has checked this").waitFor()
    })
  }
})

/** An own part: a helper's Pact does it in their own places, and nothing goes without their press. */
const own = (question: Record<string, unknown>) => (stand: StandIn) => {
  mine(stand)
  stand.change("job/part", (job: any) => void (job.questions = [{ id: "o1", job: "part", jobTitle: "", at: 1, ...question }]))
}
const leaves = own({ kind: "leaves", title: "This would go to Ben", lines: [], shows: "Flight NZ 123, **Tuesday**\nSeat <img src=x onerror=alert(1)>", yes: "Send to Ben", no: "Not this" })

describe("an own part", () => {
  test("asks first, naming the places", async () => {
    await open({ path: "/job/part", before: own({ kind: "own", title: "Let your Pact do this?", lines: ["Ben asks for: your flight’s number.", "It uses Mail, signed in as you."], yes: "Let my Pact do it", no: "Not this" }) })
    await sees("It uses Mail, signed in as you.")
    await button("Let my Pact do it").click()
    await until(() => sent("answer").length === 1, "answer")
    assert.deepEqual(sent("answer"), [{ question: "o1", yes: true }])
  })

  test("shows all of what would go, as text, and sends it unchanged", async () => {
    await open({ path: "/job/part", before: leaves })
    const box = page.getByRole("textbox", { name: "Exactly this goes" })
    assert.equal(await box.inputValue(), "Flight NZ 123, **Tuesday**\nSeat <img src=x onerror=alert(1)>")
    assert.equal(await page.locator("main img[src=x]").count(), 0)
    await button("Send to Ben").click()
    await until(() => sent("answer").length === 1, "answer")
    assert.deepEqual(sent("answer"), [{ question: "o1", yes: true }])
  })

  test("sends what was changed, and takes a file", async () => {
    await open({ path: "/job/part", before: leaves })
    await button("Add a file").click()
    await until(() => sent("addFile").length === 1, "addFile")
    assert.deepEqual(sent("addFile"), [{ job: "part", list: "l1", part: "p3" }])
    await page.getByRole("textbox", { name: "Exactly this goes" }).fill("Flight NZ 123")
    await button("Send to Ben").click()
    await until(() => sent("answer").length === 1, "answer")
    assert.deepEqual(sent("answer"), [{ question: "o1", yes: true, words: "Flight NZ 123" }])
  })

  test("keeps it all with Not this", async () => {
    await open({ path: "/job/part", before: leaves })
    await button("Not this").click()
    await until(() => sent("answer").length === 1, "answer")
    assert.deepEqual(sent("answer"), [{ question: "o1", yes: false }])
  })
})

/** Ana's Pact wants to pay $31.00 for the room. */
const paying = (stand: StandIn) => {
  forBen()(stand)
  stand.change("room/places", (room: any) => void Object.assign(room, { lists: [], people: friends().slice(0, 3) }))
  const question = { id: "m1", job: "flights", jobTitle: "A lamp", kind: "room", title: "Pay $31.00?", lines: ["lamps.example", "Lamp C is the cheapest"], money: { cents: 3100, currency: "USD" }, yes: "Ask the room, then pay", no: "Not now", at: 1 }
  stand.change("job/flights", (job: any) => void Object.assign(job, { room: "places", state: "asking", questions: [question] }))
}
const pays = () => page.getByRole("combobox", { name: "Who pays" })
const askRoom = () => button("Ask the room, then pay")

describe("shares on the card that pays", () => {
  test("is I pay unless they say otherwise", async () => {
    await open({ path: "/job/flights", before: paying })
    assert.equal(await pays().inputValue(), "me")
    await askRoom().click()
    await until(() => sent("answer").length === 1, "answer")
    assert.deepEqual(sent("answer"), [{ question: "m1", yes: true }])
  })

  test("splits equally, with what is left over a cent each to the first", async () => {
    await open({ path: "/job/flights", before: paying })
    await pays().selectOption("equal")
    await sees("You $10.34 · Ben $10.33 · Chi $10.33")
    await askRoom().click()
    await until(() => sent("answer").length === 1, "answer")
    assert.deepEqual(sent("answer"), [{ question: "m1", yes: true, shares: { pays: "ana", cents: { ana: 1034, ben: 1033, chi: 1033 } } }])
  })

  test("keeps Ask off until chosen shares add up", async () => {
    await open({ path: "/job/flights", before: paying })
    await pays().selectOption("choose")
    const box = (who: string) => page.getByRole("textbox", { name: `${who}, in USD` })
    assert.equal(await askRoom().isDisabled(), true)
    await box("You").fill("20")
    await box("Ben").fill("10")
    await sees("$1.00 still to share out")
    assert.equal(await askRoom().isDisabled(), true)
    await box("Ben").fill("12")
    await sees("$1.00 too much")
    await box("Ben").fill("11")
    await askRoom().click()
    await until(() => sent("answer").length === 1, "answer")
    assert.deepEqual(sent("answer"), [{ question: "m1", yes: true, shares: { pays: "ana", cents: { ana: 2000, ben: 1100 } } }])
  })

  test("needs two people to share", async () => {
    await open({ path: "/job/flights", before: paying })
    await pays().selectOption("choose")
    await page.getByRole("textbox", { name: "You, in USD" }).fill("31")
    assert.equal(await askRoom().isDisabled(), true)
  })
})

const step = { step: "s1", title: "Pay $31.00 for Lamp C?", lines: ["lamps.example"], by: "ana", at: 1, until: 9_999_999_999_999, state: "waiting", you: true, of: 3, answers: {}, without: [], checked: {} }
const owing = (you: "ben" | "ana", state: string, paid = false) => (stand: StandIn) => {
  forBen()(stand)
  const people = friends().map((person) => ({ ...person, you: person.id === you }))
  const share = (from: string, cents: number) => ({ step: "s1", from, to: "ana", cents, currency: "USD", paid })
  stand.change("room/places", (room: any) => void Object.assign(room, { lists: [], people, steps: [{ ...step, state }], shares: [share("ben", 1033), share("chi", 1033)] }))
}

describe("a share of something bought together", () => {
  test("asks for one’s own share by name", async () => {
    await open({ path: "/room/places", before: owing("ben", "waiting") })
    const card = page.getByRole("group", { name: "Pay $10.33 to Ana?" })
    await card.getByText("Pay $31.00 for Lamp C?").waitFor()
    await card.getByRole("button", { name: "Yes" }).click()
    await until(() => sent("vote").length === 1, "vote")
    assert.equal(await page.getByText("Ben owes Ana").count(), 0, "nothing is owed before it is bought")
  })

  test("says who owes what, and Pay Ana back is a job of one’s own", async () => {
    await open({ path: "/room/places", before: owing("ben", "done") })
    await sees("You owe Ana $10.33")
    await sees("Chi owes Ana $10.33")
    assert.equal(await button("Ana got it").count(), 0)
    await button("Pay Ana back").click()
    await until(() => sent("ask").length === 1, "ask")
    assert.deepEqual(sent("ask"), [{ words: "Pay Ana back $10.33. It was for: Pay $31.00 for Lamp C", room: "places" }])
  })

  test("is Ana’s to say that it came", async () => {
    await open({ path: "/room/places", before: owing("ana", "done") })
    await sees("Ben owes you $10.33")
    assert.equal(await button("Pay Ana back").count(), 0)
    await page.getByRole("listitem").filter({ hasText: "Ben owes you" }).getByRole("button", { name: "I got it" }).click()
    await until(() => sent("paid").length === 1, "paid")
    assert.deepEqual(sent("paid"), [{ room: "places", step: "s1", member: "ben" }])
  })

  test("says when it came", async () => {
    await open({ path: "/room/places", before: owing("ben", "done", true) })
    await sees("You paid Ana back $10.33")
    assert.equal(await button("Pay Ana back").count(), 0)
  })
})

describe("what fits", () => {
  const table = [`| ${Array.from({ length: 20 }, (_, i) => `Column ${i}`).join(" | ")} |`, `|${"---|".repeat(20)}`, ...Array.from({ length: 2000 }, (_, row) => `| ${Array.from({ length: 20 }, (_, i) => `${row}.${i}`).join(" | ")} |`)].join("\n")

  for (const [width, scheme] of [[390, "dark"], [768, "light"], [1280, "light"]] as const) {
    test(`a result of 2,000 rows and 20 columns, ${width} ${scheme}`, async () => {
      await open({ ...job(going(), { state: "done", result: table }), width, scheme })
      await page.getByRole("region", { name: "What Claude Code says" }).getByRole("columnheader", { name: "Column 19" }).waitFor()
      assert.deepEqual(await spillsOn(page), [])
    })

    test(`a stuck list with nobody helping, ${width} ${scheme}`, async () => {
      const list = Object.assign(going(), { helpers: [], stuck: { part: "p4", words: "Nobody is left who can do “Places 37 to 48”." } })
      await open({ ...job(list), width, scheme })
      await sees("2 of 5 back · Nobody is helping yet")
      assert.deepEqual(await spillsOn(page), [])
      assert.deepEqual(await faintOn(page), [])
      assert.deepEqual(await unnamedOn(page), [])
    })
  }
})
