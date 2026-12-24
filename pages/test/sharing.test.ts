// Watch and Control on a room's page, in a headless browser, against the stand-in service. Build the pages first.
import assert from "node:assert/strict"
import { describe, test } from "node:test"
import type { Sharing } from "../../service/src/contract.ts"
import { button, dialog, open, page, rig, sees, sent, stand, until } from "./rig.ts"

rig()

const SAYS = "Ben and Ben’s Pact can click here. What this window shows then goes to Ben’s AI, Claude Code."
const sharing = (more: Partial<Sharing> = {}): Sharing => ({
  room: "lamps",
  gave: Object.fromEntries(["ben", "chi", "dee"].map((id) => [id, { watch: false, control: false, until: Date.now() + 3_600_000, says: id === "ben" ? SAYS : "" }])),
  got: {}, signs: { ben: { line: "Reading", mood: "working", recording: false } }, recording: [], ...more,
})
const inRoom = (shown: Sharing) => open({ path: "/room/lamps", before: (stand) => stand.set("sharing/lamps", shown) })
const toggle = (name: string) => page.getByRole("switch", { name })

describe("who can use your Mac", () => {
  test("both switches are off for everyone, Watch goes on at a press, and Control is read about first", async () => {
    await inRoom(sharing())
    await page.getByRole("heading", { name: "Who can use your Mac" }).waitFor()
    for (const name of ["Ben", "Chi", "Dee"]) for (const what of ["watch", "control"]) assert.equal(await toggle(`${name} can ${what}`).getAttribute("aria-checked"), "false", `${name} ${what}`)
    assert.equal(await button("Stop all sharing").count(), 0)
    await sees("Reading") // what Ben's Pact shows of itself, under his avatar

    await toggle("Ben can watch").click()
    await until(() => sent("share").length === 1, "share")
    assert.deepEqual(sent("share")[0], { room: "lamps", person: "ben", watch: true })

    await toggle("Ben can control").click()
    await dialog().getByText(SAYS).waitFor()
    assert.equal(sent("share").length, 1, "nothing until they have read it")
    await dialog().getByRole("button", { name: "Turn on Control" }).click()
    await until(() => sent("share").length === 2, "control")
    assert.deepEqual(sent("share")[1], { room: "lamps", person: "ben", control: true })
  })

  test("shows who is recording, whose turn it is, a changed AI, and what others show", async () => {
    const shown = sharing({ recording: ["ben"], hand: { who: "ben", pact: true }, got: { chi: { may: "watch", until: Date.now() + 3_600_000 } } })
    shown.gave.ben = { ...shown.gave.ben!, watch: true, control: true, changed: "Codex" }
    await inRoom(shown)
    await sees("Recording: Ben")
    await sees("Ben’s Pact has the window now. Take over in your job to take it back.")
    await sees("Their Pact now uses Codex. Turn Control on again to let its hands in.")
    assert.equal(await toggle("Ben can control").getAttribute("aria-checked"), "false", "its hands wait")
    await button("Chi’s Mac · You can watch").waitFor()
    await button("Stop all sharing").click()
    await until(() => sent("share").length === 3, "all three")
    assert.deepEqual(sent("share")[0], { room: "lamps", person: "ben", watch: false, control: false })
    void stand
  })
})
