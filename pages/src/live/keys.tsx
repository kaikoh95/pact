// Pact's own keyboard under the live picture, with what a phone's keyboard lacks: escape, tab, the four keys that are
// held, arrows, the F keys. As a US keyboard is laid out. What is pressed goes the way the phone's keyboard goes, and
// nothing of it is shown or kept here.
import { useState } from "react"

type Held = "ctrl" | "alt" | "cmd" | "shift"
/** One key. is: what it writes, and what with Shift. name: what the Mac's hands call it. hold: it stays down for the next key. */
type Key = { show: string; label?: string; is?: [string, string]; name?: string; hold?: Held; wide?: number }
export type Struck = { back?: number; words?: string; key?: string }

const signs = (pairs: string): Key[] => pairs.split(" ").map((pair) => ({ show: pair[0]!, is: [pair[0]!, pair[1]!] }))
const named = (show: string, label: string, name: string, wide?: number): Key => ({ show, label, name, ...(wide && { wide }) })
const hold = (show: string, label: string, hold: Held): Key => ({ show, label, hold })

const F_KEYS: Key[][] = [[1, 2, 3, 4, 5, 6], [7, 8, 9, 10, 11, 12]].map((row) => row.map((n) => named(`F${n}`, `F${n}`, `f${n}`)))
const TOP: Key[] = [named("esc", "Escape", "escape"), named("tab", "Tab", "tab"), hold("⌃", "Control", "ctrl"), hold("⌥", "Option", "alt"), hold("⌘", "Command", "cmd"), hold("⇧", "Shift", "shift")]
const MOVES: Key[] = [named("home", "Home", "home"), named("end", "End", "end"), named("pg↑", "Page up", "pageup"), named("pg↓", "Page down", "pagedown"), named("⌦", "Forward delete", "forwarddelete")]
const ROWS: Key[][] = [
  signs("1! 2@ 3# 4$ 5% 6^ 7& 8* 9( 0)"),
  signs("qQ wW eE rR tT yY uU iI oO pP"),
  signs("aA sS dD fF gG hH jJ kK lL `~"),
  [...signs("zZ xX cC vV bB nN mM"), named("⌫", "Delete", "backspace", 3)],
  signs("-_ =+ [{ ]} \\| ;: '\" ,< .> /?"),
  [named("←", "Left", "arrowleft"), named("↓", "Down", "arrowdown"), named("↑", "Up", "arrowup"), named("→", "Right", "arrowright"), { show: "space", label: "Space", is: [" ", " "], name: "space", wide: 3 }, named("return", "Return", "return", 3)],
]
const ORDER: Held[] = ["cmd", "ctrl", "alt", "shift"]

/** What one key sends, with what is held. Letters and signs go as words, as from the phone's keyboard, so that they
 *  come out right whatever keyboard the Mac has. With ⌃, ⌥ or ⌘ held, and for the keys with a name, it is one key. */
export function struck(key: Key, held: ReadonlySet<Held>): Struck {
  const chord = held.has("ctrl") || held.has("alt") || held.has("cmd")
  if (key.is && !chord) return { words: key.is[held.has("shift") ? 1 : 0] }
  const name = key.name ?? key.is![0]
  if (!held.size && name === "backspace") return { back: 1 }
  if (!held.size && name === "return") return { key: "Return" }
  return { key: [...ORDER.filter((one) => held.has(one)), name].join("+") }
}

export function FullKeyboard({ say }: { say: (keys: Struck) => void }) {
  const [held, setHeld] = useState<ReadonlySet<Held>>(new Set())
  const [f, setF] = useState(false)
  function press(key: Key) {
    if (key.hold) {
      const next = new Set(held)
      if (!next.delete(key.hold)) next.add(key.hold)
      return setHeld(next)
    }
    say(struck(key, held))
    // Held for one key, as sticky keys are.
    if (held.size) setHeld(new Set())
  }
  const row = (keys: Key[], i: number | string) => (
    <div key={i} className="board-row">
      {keys.map((key) => (
        <button key={key.show} type="button" className="board-key" style={key.wide ? { flexGrow: key.wide } : undefined} data-named={!key.is || key.name ? true : undefined} aria-label={key.label ?? (key.is && held.has("shift") ? key.is[1] : undefined)} aria-pressed={key.hold ? held.has(key.hold) : undefined} onClick={() => press(key)}>
          {key.is && !key.name ? key.is[held.has("shift") ? 1 : 0] : key.show}
        </button>
      ))}
    </div>
  )
  return (
    <div className="board" role="group" aria-label="Full keyboard">
      {row(TOP, "top")}
      <div className="board-row">
        <button type="button" className="board-key" data-named aria-pressed={f} aria-label="F keys" onClick={() => setF(!f)}>
          fn
        </button>
        {MOVES.map((key) => (
          <button key={key.show} type="button" className="board-key" data-named aria-label={key.label} onClick={() => press(key)}>
            {key.show}
          </button>
        ))}
      </div>
      {f && F_KEYS.map((keys, i) => row(keys, `f${i}`))}
      {ROWS.map(row)}
    </div>
  )
}
