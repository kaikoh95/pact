import assert from "node:assert/strict"
import { test } from "node:test"
import { reply } from "../src/menu.ts"
import type { Reply } from "../src/menu.ts"

const THEMES = ["Light", "Dark", "System"]
const PLACES = ["Home", "Journey", "Install", "FAQs", "Other platforms"]

const nothing: Reply = { do: "nothing" }
const open = (index: number): Reply => ({ do: "open", index })
const focus = (index: number): Reply => ({ do: "focus", index })
const close = (prevent: boolean): Reply => ({ do: "close", prevent })

// active is the focused option, -1 while the focus is on the button.
type Row = { name: string; key: string; active?: number; names?: string[]; gives: Reply }

function check(rows: Row[], shown: boolean, modified: boolean) {
  for (const { name, key, active = -1, names = THEMES, gives } of rows)
    assert.deepEqual(reply({ key, open: shown, active, names, modified }), gives, name)
}

test("shut, only the arrows open it", () => {
  check(
    [
      { name: "down opens on the first", key: "ArrowDown", gives: open(0) },
      { name: "up opens on the last", key: "ArrowUp", gives: open(2) },
      { name: "Enter is the button's own", key: "Enter", gives: nothing },
      { name: "Escape", key: "Escape", gives: nothing },
      { name: "Tab", key: "Tab", gives: nothing },
      { name: "a letter", key: "l", gives: nothing },
    ],
    false,
    false,
  )
})

test("open, the keys move, close and find by letter", () => {
  check(
    [
      { name: "down", key: "ArrowDown", active: 0, gives: focus(1) },
      { name: "down from the last", key: "ArrowDown", active: 2, gives: focus(0) },
      { name: "up from the first", key: "ArrowUp", active: 0, gives: focus(2) },
      { name: "up", key: "ArrowUp", active: 2, gives: focus(1) },
      { name: "Home", key: "Home", active: 1, gives: focus(0) },
      { name: "End", key: "End", active: 0, gives: focus(2) },
      { name: "d", key: "d", active: 0, gives: focus(1) },
      { name: "D", key: "D", active: 0, gives: focus(1) },
      { name: "a letter nothing starts with", key: "x", active: 0, gives: nothing },
      { name: "Enter is the button's own press", key: "Enter", active: 0, gives: nothing },
      { name: "space is the button's own press", key: " ", active: 0, gives: nothing },
      { name: "Escape", key: "Escape", active: 0, gives: close(true) },
      { name: "Tab goes on its way", key: "Tab", active: 0, gives: close(false) },
      { name: "f for FAQs", key: "f", active: 0, names: PLACES, gives: focus(3) },
      { name: "o for Other platforms", key: "o", active: 0, names: PLACES, gives: focus(4) },
      { name: "h for Home", key: "h", active: 2, names: PLACES, gives: focus(0) },
    ],
    true,
    false,
  )
})

test("with a modifier it leaves the key alone", () => {
  check([{ name: "down, shut", key: "ArrowDown", gives: nothing }], false, true)
  check(
    [
      { name: "d, open", key: "d", active: 0, gives: nothing },
      { name: "Escape, open", key: "Escape", active: 0, gives: nothing },
      { name: "Tab, open", key: "Tab", active: 0, gives: nothing },
    ],
    true,
    true,
  )
})
