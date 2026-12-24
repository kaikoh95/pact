// The pages of a job split between friends, against the stand-in service. Build the pages first.
import assert from "node:assert/strict"
import { describe, test } from "node:test"
import type { PartLine, WorkList } from "../../service/src/contract.ts"
import { faintOn, spillsOn, unnamedOn } from "./look.ts"
import { button, dialog, heading, open, page, rig, sees, sent, stand, until } from "./rig.ts"
import { changeList, draft, going, split } from "./stand-in-split.ts"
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
    const result = page.getByRole("region", { name: "Result" })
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
