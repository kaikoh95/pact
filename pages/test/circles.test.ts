// The pages of circles, in a real browser, against the stand-in service. Build the pages first.
import assert from "node:assert/strict"
import { describe, test } from "node:test"
import { faintOn, spillsOn, unnamedOn } from "./look.ts"
import { button, dialog, heading, open, page, rig, sees, sent, stand, until } from "./rig.ts"
import { changeCircle } from "./stand-in-circles.ts"

rig()

const nav = () => page.getByRole("navigation", { name: "Pages" })
const place = (name: string) => nav().getByRole("link", { name, exact: true })
const names = async () => (await nav().getByRole("link").allInnerTexts()).map((words) => words.trim())

describe("the places", () => {
  test("has Circles between Recipes and Passport, with each circle under it", async () => {
    await open()
    await place("Friends").waitFor()
    assert.deepEqual(await names(), ["Now", "History", "Recipes", "Circles", "Friends", "Family", "Passport", "Limits", "Settings"])
    await place("Family").click()
    await heading("Family")
    assert.equal(await place("Family").getAttribute("aria-current"), "page")
  })

  test("keeps six on a phone, with Limits first in Settings", async () => {
    await open({ width: 390, height: 844 })
    await place("Circles").waitFor()
    assert.deepEqual(await names(), ["Now", "Circles", "History", "Recipes", "Passport", "Settings"])
    await place("Settings").click()
    await page.getByRole("main").getByRole("link", { name: /Limits/ }).click()
    await heading("Limits")
  })

  test("leaves Settings without that line where the places are all there", async () => {
    await open({ path: "/settings" })
    await heading("Settings")
    assert.equal(await page.getByRole("main").getByRole("link", { name: /Limits/ }).count(), 0)
  })
})

describe("the list of circles", () => {
  test("shows each with how many are in it and whether a room is open", async () => {
    await open({ path: "/circles" })
    await heading("Circles")
    const friends = page.getByRole("main").getByRole("link", { name: /Friends/ })
    await friends.getByText("5 people · Room open").waitFor()
    await page.getByRole("main").getByRole("link", { name: /Family/ }).getByText("3 people").waitFor()
    await friends.click()
    await heading("Friends")
  })

  test("with none yet, says what a circle is and offers the two ways in", async () => {
    await open({ scene: "empty", path: "/circles" })
    await sees(/people you know/)
    await button("New circle").waitFor()
    await button("I have an invitation").waitFor()
    assert.equal(await page.getByRole("main").getByRole("link").count(), 0)
  })

  test("says who would like to join, with the words to compare, and lets them in", async () => {
    await open({ path: "/circles" })
    const ask = page.getByRole("group", { name: "Mia would like to join Family" })
    for (const word of ["lantern", "maple", "harbour"]) await ask.getByText(word).waitFor()
    await ask.getByRole("button", { name: "They’re not" }).waitFor()
    await ask.getByRole("button", { name: "They’re the same" }).click()
    await ask.waitFor({ state: "detached" })
    assert.deepEqual(sent("letIn"), [{ circle: "family", id: "ask-mia", yes: true }])
  })

  test("turns away with one press", async () => {
    await open({ path: "/circles" })
    await page.getByRole("group", { name: /Mia would like/ }).getByRole("button", { name: "They’re not" }).click()
    await until(() => sent("letIn").length === 1, "letIn")
    assert.deepEqual(sent("letIn"), [{ circle: "family", id: "ask-mia", yes: false }])
  })

  test("is also told on Now", async () => {
    await open()
    await page.getByRole("group", { name: "Mia would like to join Family" }).waitFor()
  })
})

describe("a new circle and an invitation", () => {
  test("starts one with a name for it, for you in it, and an avatar you don't use elsewhere", async () => {
    await open({ path: "/circles" })
    await button("New circle").click()
    await dialog().getByRole("textbox", { name: "Its name" }).fill("Climbing")
    assert.equal(await dialog().getByRole("textbox", { name: "Your name in it" }).inputValue(), "")
    await dialog().getByRole("button", { name: "Use “Ana”" }).click()
    // Fire is Ana's in Friends and water in Family.
    assert.equal(await dialog().getByRole("radio", { name: "Fern" }).isChecked(), true)
    await dialog().getByRole("button", { name: "Start it" }).click()
    await heading("Climbing")
    assert.deepEqual(sent("newCircle"), [{ name: "Climbing", me: { name: "Ana", avatar: "grass" } }])
  })

  test("says what is missing before asking", async () => {
    await open({ path: "/circles" })
    await button("New circle").click()
    await dialog().getByRole("button", { name: "Start it" }).click()
    await dialog().getByRole("alert").waitFor()
    assert.deepEqual(sent("newCircle"), [])
  })

  test("takes a link, a name and an avatar, and shows the three words to compare", async () => {
    await open({ path: "/circles" })
    await button("I have an invitation").click()
    await dialog().getByRole("textbox", { name: "The invitation" }).fill("https://pact.example/#join=abc")
    await dialog().getByRole("textbox", { name: "Your name in it" }).fill("Mia")
    await dialog().getByRole("button", { name: "Join" }).click()
    await dialog().waitFor({ state: "detached" })
    const card = page.getByRole("group", { name: "Compare the three words" })
    for (const word of ["lantern", "maple", "harbour"]) await card.getByText(word).waitFor()
    await card.getByRole("button", { name: "Stop" }).click()
    await card.waitFor({ state: "detached" })
    assert.equal((sent("joinCircle")[0] as { code: string }).code, "https://pact.example/#join=abc")
    assert.equal(sent("stopJoining").length, 1)
  })

  test("says that it waits for the other Mac, and that one that came to nothing can be closed", async () => {
    await open({ path: "/circles", before: (stand) => stand.set("joining", [{ id: "j1", waiting: "Waiting for Robin’s Mac. It goes on by itself when it’s there." }, { id: "j2", note: "That invitation didn’t work. It may be used or too old. Ask for a new one." }]) })
    await sees(/Waiting for Robin’s Mac/)
    await sees(/too old/)
    await page.getByRole("button", { name: "Close" }).click()
    await until(() => sent("stopJoining").length === 1, "close")
    assert.deepEqual(sent("stopJoining"), [{ id: "j2" }])
  })

  test("says only what is being waited for while the first circle isn't here yet", async () => {
    await open({ scene: "empty", path: "/circles", before: (stand) => stand.set("joining", [{ id: "j", words: ["one", "two", "three"] }]) })
    await sees("Compare the three words")
    assert.equal(await page.getByText(/people you know/).count(), 0)
  })

  test("shows the old invitation's words when it is refused", async () => {
    await open({ path: "/circles" })
    stand.fail("joinCircle", "That invitation didn’t work. It may be used or too old. Ask for a new one.")
    await button("I have an invitation").click()
    await dialog().getByRole("textbox", { name: "The invitation" }).fill("x")
    await dialog().getByRole("textbox", { name: "Your name in it" }).fill("Mia")
    await dialog().getByRole("button", { name: "Join" }).click()
    await dialog().getByRole("alert").getByText(/too old/).waitFor()
  })
})

describe("one circle", () => {
  test("shows who is in it, the room that is on, and what others see of you", async () => {
    await open({ path: "/circles/friends" })
    await heading("Friends")
    const people = page.getByRole("list", { name: "People" })
    for (const name of ["You", "Ben", "Chi", "Dee", "Eli"]) await people.getByText(name, { exact: true }).waitFor()
    await people.getByRole("listitem").filter({ hasText: "Eli" }).getByText("Not here").waitFor()
    await page.getByRole("link", { name: /Five desk lamps/ }).waitFor()
    await sees("Ana, with Ember")
  })

  test("says your avatar's name while your Pact has none of its own", async () => {
    await open({ path: "/circles/friends", before: (stand) => changeCircle(stand, "friends", (circle) => void (circle.people[0]!.pact = "Ana's Pact")) })
    await heading("Friends")
    assert.equal(await page.locator(".circle-side .name").textContent(), "Ana, with Ember")
  })

  test("makes an invitation with a code to scan, a link to copy, and how long it works", async () => {
    await open({ path: "/circles/friends" })
    await button("Invite someone").click()
    await dialog().getByRole("img", { name: "Code to scan" }).waitFor()
    await dialog().getByText(/Works once, until tomorrow/).waitFor()
    await dialog().getByRole("button", { name: "Copy link" }).click()
    await dialog().getByText("Copied").waitFor()
    assert.match(await page.evaluate(() => navigator.clipboard.readText()), /#join=B+$/)
    assert.deepEqual(sent("invite"), [{ circle: "friends" }])
  })

  test("shows somebody's words in the invitation as they arrive", async () => {
    await open({ path: "/circles/friends" })
    await button("Invite someone").click()
    await dialog().getByRole("img", { name: "Code to scan" }).waitFor()
    changeCircle(stand, "friends", (circle) => void (circle.asks = [{ id: "a", name: "Kim", words: ["one", "two", "three"] }]))
    await dialog().getByRole("group", { name: /Kim would like to join/ }).waitFor()
    assert.equal(await page.locator(".asks-in").count(), 1, "asked once on the screen")
  })

  test("lets your Pact send it, as an ordinary job", async () => {
    await open({ path: "/circles/friends" })
    await button("Invite someone").click()
    await dialog().getByRole("button", { name: "Let my Pact send it" }).click()
    await dialog().getByRole("textbox", { name: "To" }).fill("Kim")
    await dialog().getByRole("textbox", { name: "On" }).fill("WhatsApp")
    await dialog().getByRole("button", { name: "Send it" }).click()
    await until(() => sent("ask").length === 1, "ask")
    assert.match((sent("ask")[0] as { words: string }).words, /^Send this invitation to Kim on WhatsApp: https:\/\/pact\.example\/#join=/)
    await heading(/^Send this invitation/)
  })

  test("takes back an invitation that is out", async () => {
    await open({ path: "/circles/family" })
    await button("Take back").click()
    await until(() => sent("circle").length === 1, "circle")
    assert.deepEqual(sent("circle"), [{ id: "family", uninvite: "inv-1" }])
    await button("Take back").waitFor({ state: "detached" })
  })

  test("lets only whoever started it invite, rename or remove", async () => {
    await open({ path: "/circles/friends", before: (stand) => changeCircle(stand, "friends", (circle) => void (circle.starter = "ben")) })
    await heading("Friends")
    await sees("Only Ben can invite people.")
    assert.equal(await button("Invite someone").count(), 0)
    assert.equal(await button("Rename").count(), 0)
    assert.equal(await page.getByRole("button", { name: /More about/ }).count(), 0)
  })

  test("renames it", async () => {
    await open({ path: "/circles/friends" })
    await button("Rename").click()
    await dialog().getByRole("textbox", { name: "Its name" }).fill("Climbers")
    await dialog().getByRole("button", { name: "Save" }).click()
    await heading("Climbers")
    assert.deepEqual(sent("circle"), [{ id: "friends", name: "Climbers" }])
  })

  test("removes somebody after asking, and hands the circle over", async () => {
    await open({ path: "/circles/friends" })
    await button("More about Chi").click()
    await page.getByRole("menuitem", { name: "Remove" }).click()
    await dialog().getByRole("button", { name: "Remove Chi" }).click()
    await until(() => sent("circle").length === 1, "removed")
    await button("More about Ben").click()
    await page.getByRole("menuitem", { name: "Let Ben look after it" }).click()
    await dialog().getByRole("button", { name: "Hand it over" }).click()
    await until(() => sent("circle").length === 2, "handed over")
    assert.deepEqual(sent("circle"), [{ id: "friends", remove: "chi" }, { id: "friends", starter: "ben" }])
  })

  test("changes what others see of you", async () => {
    await open({ path: "/circles/friends" })
    await button("Change").click()
    await dialog().getByRole("textbox", { name: "Your name in it" }).fill("Ana T")
    await dialog().getByRole("radio", { name: "Dew" }).check()
    await dialog().getByRole("switch", { name: "Show my Pact’s own words" }).click()
    await dialog().getByRole("button", { name: "Save" }).click()
    await dialog().waitFor({ state: "detached" })
    assert.deepEqual(sent("circle"), [{ id: "friends", me: { name: "Ana T", avatar: "water" }, shows: "words" }])
  })

  test("says, before the starter leaves, that leaving ends it for everyone unless it is handed over", async () => {
    await open({ path: "/circles/friends" })
    await button("Leave").click()
    await dialog().getByText(/ends it for everyone/).waitFor()
    await dialog().getByRole("combobox", { name: "Who looks after it" }).selectOption("ben")
    await dialog().getByRole("button", { name: "Hand it over and leave" }).click()
    await heading("Circles")
    assert.deepEqual(sent("circle"), [{ id: "friends", starter: "ben" }, { id: "friends", leave: true }])
  })

  test("leaves one that somebody else looks after", async () => {
    await open({ path: "/circles/friends", before: (stand) => changeCircle(stand, "friends", (circle) => void (circle.starter = "ben")) })
    await button("Leave").click()
    await dialog().getByRole("button", { name: "Leave Friends" }).click()
    await heading("Circles")
    assert.deepEqual(sent("circle"), [{ id: "friends", leave: true }])
  })

  test("says when you were removed, and takes it off your list", async () => {
    await open({ path: "/circles/friends", before: (stand) => changeCircle(stand, "friends", (circle) => Object.assign(circle, { starter: "ben", people: circle.people.slice(0, 1), rooms: [], note: "You are no longer in this circle." })) })
    await sees("You are no longer in this circle.")
    assert.equal(await button("Open a room").count(), 0)
    assert.equal(await button("Leave").count(), 0)
    await button("Take it off your list").click()
    await heading("Circles")
    assert.deepEqual(sent("circle"), [{ id: "friends", leave: true }])
  })

  test("offers to join what somebody sent along", async () => {
    await open({ path: "/circles/friends", before: (stand) => changeCircle(stand, "friends", (circle) => void (circle.brought = { circle: "Climbing", code: "https://pact.example/#join=xyz", by: "Ben" })) })
    await sees("Ben sent you an invitation to Climbing.")
    await button("Join Climbing").click()
    assert.equal(await dialog().getByRole("textbox", { name: "The invitation" }).inputValue(), "https://pact.example/#join=xyz")
  })

  test("says when there is no such circle", async () => {
    await open({ path: "/circles/nothing", before: (stand) => stand.set("circle/nothing", null) })
    await sees("That circle isn’t here any more.")
  })

  test("says how to add someone who brought themselves", async () => {
    await open({ path: "/circles/family", before: (stand) => changeCircle(stand, "family", (circle) => void (circle.asks = [{ id: "a", name: "Mia", words: ["x", "y", "z"], by: "Mum" }])) })
    await sees("Brought by Mum")
  })
})

const PAGES: [string, string][] = [["/circles", "Circles"], ["/circles/friends", "Friends"], ["/circles/family", "Family"]]

describe("circle pages", () => {
  for (const scheme of ["light", "dark"] as const) {
    for (const width of [390, 768, 1280]) {
      test(`fit and read at ${width} in ${scheme}, with very long names and with none`, { timeout: 90_000 }, async () => {
        const bad: string[] = []
        for (const scene of ["full", "long", "empty"] as const) {
          await open({ scene, scheme, width, path: "/circles", motion: "reduce" })
          for (const [path] of scene === "empty" ? PAGES.slice(0, 1) : PAGES) {
            await page.evaluate((path) => (history.pushState(null, "", path), dispatchEvent(new PopStateEvent("popstate"))), path)
            await page.getByRole("heading", { level: 1 }).waitFor()
            await until(async () => (await page.locator(".loading").count()) === 0, path)
            bad.push(...(await spillsOn(page)).map((what) => `${scene} ${path}: ${what}`), ...(await faintOn(page)).map((what) => `${scene} ${path}: ${what}`), ...(await unnamedOn(page)).map((what) => `${scene} ${path}: ${what}`))
          }
          await page.context().close()
          await stand.close()
        }
        assert.deepEqual(bad, [])
      })
    }
  }
})
