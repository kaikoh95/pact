// The pages of a room, in a real browser, against the stand-in service. Build the pages first.
import assert from "node:assert/strict"
import { describe, test } from "node:test"
import type { Room } from "../../service/src/contract.ts"
import { faintOn, spillsOn, unnamedOn } from "./look.ts"
import { button, dialog, heading, open, page, rig, sees, sent, stand, until } from "./rig.ts"
import { changeCircle, person } from "./stand-in-circles.ts"
import type { StandIn } from "./stand-in.ts"

rig()

const room = (edit: (room: Room) => void) => (stand: StandIn) => stand.change<Room>("room/lamps", edit)
const inRoom = (edit: (room: Room) => void = () => {}) => open({ path: "/room/lamps", before: room(edit) })
const people = () => page.getByRole("list", { name: "Who is in the room" })
const one = (name: string) => people().getByRole("listitem").filter({ hasText: name })
const asked = (edit: (room: Room) => void = () => {}) =>
  inRoom((room) => {
    room.opener = "ben"
    room.state = "asked"
    room.people[0]!.state = "asked"
    room.steps = []
    edit(room)
  })

describe("opening a room", () => {
  test("starts with everyone in the circle, everyone says yes and two hours", async () => {
    await open({ path: "/circles/friends" })
    await button("Open a room").click()
    await dialog().getByRole("textbox", { name: "What is it for?" }).fill("Five desk lamps")
    for (const name of ["Ben", "Chi", "Dee", "Eli"]) assert.equal(await dialog().getByRole("checkbox", { name }).isChecked(), true, name)
    assert.equal(await dialog().getByRole("radio", { name: "Everyone says yes" }).isChecked(), true)
    await dialog().getByRole("button", { name: "Open it" }).click()
    await heading("Five desk lamps")
    assert.deepEqual(sent("openRoom"), [{ circle: "friends", words: "Five desk lamps", people: ["ben", "chi", "dee", "eli"], rule: { by: "all" }, minutes: 120 }])
  })

  test("can ask only some, with a leader, for longer", async () => {
    await open({ path: "/circles/friends" })
    await button("Open a room").click()
    await dialog().getByRole("textbox", { name: "What is it for?" }).fill("Trip")
    await dialog().getByRole("checkbox", { name: "Eli" }).uncheck()
    await dialog().getByRole("radio", { name: "One leader decides" }).check()
    await dialog().getByRole("combobox", { name: "Who decides" }).selectOption("chi")
    await dialog().getByRole("combobox", { name: "How long" }).selectOption("1440")
    await dialog().getByRole("button", { name: "Open it" }).click()
    await until(() => sent("openRoom").length === 1, "openRoom")
    assert.deepEqual(sent("openRoom")[0], { circle: "friends", words: "Trip", people: ["ben", "chi", "dee"], rule: { by: "leader", leader: "chi" }, minutes: 1440 })
  })

  test("says what is missing", async () => {
    await open({ path: "/circles/friends" })
    await button("Open a room").click()
    await dialog().getByRole("button", { name: "Open it" }).click()
    await dialog().getByRole("alert").getByText("Say what it is for.").waitFor()
    assert.deepEqual(sent("openRoom"), [])
  })

  test("can't be done with nobody else in the circle", async () => {
    await open({ path: "/circles/friends", before: (stand) => changeCircle(stand, "friends", (circle) => void (circle.people = circle.people.slice(0, 1))) })
    await heading("Friends")
    assert.equal(await button("Open a room").count(), 0)
    await sees("Invite somebody to open a room together.")
  })
})

describe("asked into a room", () => {
  test("says who opened it, on what terms and whose AI is used, then joins", async () => {
    await asked()
    await heading("Five desk lamps")
    const card = page.getByRole("group", { name: "Ben opened a room" })
    await card.getByText(/Everyone says yes/).waitFor()
    await card.getByText("Everyone’s own AI is used, each only for its own person.").waitFor()
    assert.equal(await page.getByRole("textbox", { name: "Say something to everyone" }).count(), 0)
    await card.getByRole("button", { name: "Join" }).click()
    await card.waitFor({ state: "detached" })
    assert.deepEqual(sent("room"), [{ id: "lamps", join: true }])
  })

  test("can say not this time", async () => {
    await asked()
    await button("Not this time").click()
    await sees("You’re no longer in this room.")
    assert.deepEqual(sent("room"), [{ id: "lamps", join: false }])
  })
})

describe("a room", () => {
  test("shows who is there, with a name and what they are doing", async () => {
    await inRoom()
    await heading("Five desk lamps")
    await sees(/5 people · everyone says yes · 1 h left/)
    // what the card says isn't said again under the avatars
    assert.equal(await people().getByText(/Said|Waiting to answer/).count(), 0)
    await one("Eli").getByText("Hasn’t joined").waitFor()
    // Two fires: Dee wears a mark, and each avatar says its kind.
    await one("Dee").getByRole("img", { name: "fire avatar" }).waitFor()
    assert.equal(await one("Dee").locator(".someone-mark").textContent(), "2")
  })

  test("shows what was asked, with everyone's answers and a sign beside each", async () => {
    await inRoom()
    const card = page.getByRole("group", { name: "Pay $31.00?" })
    await card.getByText(/3 of 4 said yes/).waitFor()
    await card.getByText(/Eli hasn’t joined, so isn’t asked/).waitFor()
    assert.deepEqual(await card.getByRole("listitem").allTextContents(), ["You, yes", "Ben, yes", "…Chi, no answer yet", "Dee, yes"])
    const [first, second] = await card.getByRole("listitem").all()
    assert.equal((await first!.boundingBox())!.y, (await second!.boundingBox())!.y, "one line of names")
  })

  test("says who is not here", async () => {
    await inRoom((room) => void (room.people[4]!.state = "in"))
    await one("Eli").getByText("Not here").waitFor()
  })

  test("takes what people write, and shows it as text", async () => {
    await inRoom()
    await sees("Lamp C is the one")
    const box = page.getByRole("textbox", { name: "Say something to everyone" })
    await box.fill("<img src=x onerror=alert(1)>")
    await box.press("Enter")
    await sees("<img src=x onerror=alert(1)>")
    assert.equal(await page.getByRole("main").locator("img[src=x]").count(), 0)
    assert.deepEqual(sent("room"), [{ id: "lamps", say: "<img src=x onerror=alert(1)>" }])
    assert.equal(await box.inputValue(), "")
  })

  test("keeps the words when they couldn't be said", async () => {
    await inRoom()
    stand.fail("room", "Ana’s Mac hasn’t answered.")
    const box = page.getByRole("textbox", { name: "Say something to everyone" })
    await box.fill("hello")
    await box.press("Enter")
    await sees("Ana’s Mac hasn’t answered.")
    assert.equal(await box.inputValue(), "hello")
  })

  test("waits for the Mac that keeps the order, and can go on without it", async () => {
    await inRoom((room) => {
      room.opener = "ben"
      room.trouble = { words: "Waiting for Ben’s Mac", goOn: true }
    })
    await sees("Waiting for Ben’s Mac")
    await button("Go on without Ben").click()
    await until(() => sent("openRoom").length === 1, "openRoom")
    const details = sent("openRoom")[0] as Record<string, unknown>
    assert.equal(details.after, "lamps")
    assert.equal(details.circle, "friends")
    assert.equal(details.words, "Five desk lamps")
    assert.ok((details.minutes as number) > 55 && (details.minutes as number) <= 60)
    await until(() => !page.url().endsWith("/lamps"), "to the new room")
  })

  test("shows other trouble with no button", async () => {
    await inRoom((room) => void (room.trouble = { words: "Ana’s Mac told different things to different people." }))
    await page.getByRole("alert").getByText(/told different things/).waitFor()
    assert.equal(await button(/Go on/).count(), 0)
  })

  test("is left after saying that there is no way back", async () => {
    await inRoom((room) => void (room.opener = "ben"))
    await button("Leave").click()
    await dialog().getByText(/can’t come back/).waitFor()
    await dialog().getByRole("button", { name: "Leave the room" }).click()
    await sees("You’re no longer in this room.")
    assert.deepEqual(sent("room"), [{ id: "lamps", leave: true }])
    assert.equal(await page.getByRole("textbox", { name: "Say something to everyone" }).count(), 0)
  })

  test("is closed by whoever opened it, who can also take somebody out", async () => {
    await inRoom()
    assert.equal(await one("You").getByRole("button").count(), 0)
    await button("More about Eli").click()
    await page.getByRole("menuitem", { name: "Take out Eli" }).click()
    await dialog().getByText(/can’t come back/).waitFor()
    await dialog().getByRole("button", { name: "Take out Eli" }).click()
    await dialog().waitFor({ state: "detached" })
    await button("Close the room").click()
    await dialog().getByRole("button", { name: "Close it" }).click()
    await sees("This room is over.")
    assert.deepEqual(sent("room"), [{ id: "lamps", remove: "eli" }, { id: "lamps", close: true }])
  })

  test("offers neither to anybody else", async () => {
    await inRoom((room) => void (room.opener = "ben"))
    await heading("Five desk lamps")
    assert.equal(await button("Close the room").count(), 0)
    assert.equal(await button(/More about/).count(), 0)
  })

  test("over, keeps what was asked and written, and has nothing to press", async () => {
    await inRoom((room) => void (room.state = "over"))
    await sees("This room is over.")
    await sees("Lamp C is the one")
    for (const name of ["Leave", "Close the room", /More about/]) assert.equal(await button(name).count(), 0, String(name))
    assert.equal(await page.getByRole("textbox", { name: "Say something to everyone" }).count(), 0)
  })

  test("with nobody else in it yet, says so and who was asked", async () => {
    await inRoom((room) => {
      room.steps = []
      room.chat = []
      room.people.slice(1).forEach((one) => void (one.state = "asked"))
    })
    await sees("Nobody else is here yet")
    await sees("Asked: Ben, Chi, Dee and Eli")
    await page.getByRole("link", { name: "Invite someone" }).waitFor()
    assert.equal(await people().getByRole("listitem").count(), 1)
  })

  test("says when there is no such room", async () => {
    await open({ path: "/room/none", before: (stand) => stand.set("room/none", null) })
    await sees("That room isn’t here any more.")
  })

  test("keeps your avatar in the circle at the top, and its line says what the room waits for", async () => {
    await inRoom((room) => void delete room.steps[0]!.answers.ana)
    await page.locator(".home .circle-line").getByText("3 need you").first().waitFor()
    assert.equal(await page.locator(".home .circle[data-out]").count(), 0)
  })

  test("puts people next to each other from the left", async () => {
    await inRoom((room) => void (room.people = room.people.slice(0, 2)))
    await heading("Five desk lamps")
    const [a, b] = await Promise.all((await people().getByRole("listitem").all()).map((item) => item.boundingBox()))
    assert.ok(b!.x - (a!.x + a!.width) <= 20, "a fixed distance")
    assert.ok(Math.abs(a!.x - (await page.getByRole("heading", { level: 1 }).boundingBox())!.x) < 24, "from the left")
  })

  test("has what happens on the left and what people write on the right, and on a phone one above the other", async () => {
    await inRoom()
    const asked = page.getByRole("region", { name: "Asked of the room" }), said = page.getByRole("region", { name: "What people write" })
    await said.waitFor()
    const beside = async () => (await said.boundingBox())!.x >= (await asked.boundingBox())!.x + (await asked.boundingBox())!.width
    assert.equal(await beside(), true)
    await page.setViewportSize({ width: 390, height: 844 })
    assert.equal(await beside(), false)
    assert.ok((await asked.boundingBox())!.y < (await said.boundingBox())!.y, "the question first")
  })
})

describe("an open room elsewhere", () => {
  test("is on Now, in its circle and in the avatar's list", async () => {
    await open()
    await page.getByRole("region", { name: "Rooms" }).getByRole("link", { name: /Five desk lamps/ }).click()
    await heading("Five desk lamps")
    await page.goto(stand.url("/history"))
    await button(/open the list/).click()
    await page.getByRole("dialog", { name: "Tasks" }).getByRole("button", { name: /Five desk lamps/ }).click()
    await heading("Five desk lamps")
  })

  test("says on Now that you are asked, also with nothing else going on", async () => {
    await open({
      scene: "empty",
      before: (stand) => {
        stand.set("circles", [{ id: "f", name: "Friends", people: [person("ana", "Ana", "fire", { you: true })], starter: "ben", invites: [], rooms: [{ id: "r", circle: "f", title: "Dinner", people: 1, state: "asked" }], shows: "plain" }])
      },
    })
    await page.getByRole("region", { name: "Rooms" }).getByRole("link", { name: /Dinner/ }).getByText("You’re asked").waitFor()
  })
})

const SHAPES: [string, (room: Room) => void][] = [
  ["in", () => {}],
  ["asked", (room) => { room.opener = "ben"; room.state = "asked"; room.people[0]!.state = "asked"; room.steps = [] }],
  ["alone", (room) => { room.steps = []; room.chat = []; room.people.slice(1).forEach((one) => void (one.state = "asked")) }],
  ["eight", (room) => {
    for (const [i, name] of ["Fay", "Gil", "Hana"].entries()) room.people.push({ ...person(`x${i}`, name, "grass"), state: "in" })
  }],
  ["trouble", (room) => { room.opener = "ben"; room.trouble = { words: "Waiting for Ben’s Mac", goOn: true } }],
  ["over", (room) => void (room.state = "over")],
]

describe("room pages", () => {
  for (const scheme of ["light", "dark"] as const) {
    for (const width of [390, 768, 1280]) {
      test(`fit and read at ${width} in ${scheme}`, { timeout: 90_000 }, async () => {
        const bad: string[] = []
        for (const scene of ["full", "long"] as const) {
          for (const [name, edit] of SHAPES) {
            await open({ scene, scheme, width, path: "/room/lamps", motion: "reduce", before: room(edit) })
            await page.getByRole("heading", { level: 1 }).waitFor()
            await until(async () => (await page.locator(".loading").count()) === 0, name)
            bad.push(...[...(await spillsOn(page)), ...(await faintOn(page)), ...(await unnamedOn(page))].map((what) => `${scene} ${name}: ${what}`))
            await page.context().close()
            await stand.close()
          }
        }
        assert.deepEqual(bad, [])
      })
    }
  }

  test("put eight people in one row on a wide window and two on a phone", async () => {
    await open({ path: "/room/lamps", before: room(SHAPES[3]![1]) })
    await heading("Five desk lamps")
    const rows = () => people().getByRole("listitem").evaluateAll((items) => new Set(items.map((item) => Math.round(item.getBoundingClientRect().top))).size)
    assert.equal(await rows(), 1)
    await page.setViewportSize({ width: 390, height: 844 })
    assert.equal(await rows(), 2)
  })

  test("draw eight avatars with one drawing context", async () => {
    await open({
      path: "/room/lamps",
      before: async (stand) => {
        room(SHAPES[3]![1])(stand)
        await page.addInitScript(() => {
          const real = HTMLCanvasElement.prototype.getContext
          const made = new Set<HTMLCanvasElement>()
          ;(window as any).webgl = made
          HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: any[]) {
            if (kind === "webgl2") made.add(this)
            return (real as any).call(this, kind, ...rest)
          } as any
        })
      },
    })
    await heading("Five desk lamps")
    await page.waitForTimeout(500)
    assert.equal(await page.evaluate(() => (window as any).webgl.size), 1)
  })
})
