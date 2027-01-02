import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from "react"
import { TabList } from "../app/tabs.tsx"

type Held = "ctrl" | "alt" | "cmd" | "shift"
type Layer = "letters" | "digits" | "signs" | "more"
type Key = { show: string; label?: string; is?: [string, string]; up?: true; name?: string; hold?: Held; to?: Layer; wide?: number; lean?: "left" | "right"; again?: true }
export type Struck = { back?: number; words?: string; key?: string }

const PAUSE = 450 // ms
const EVERY = 90 // ms
const TWICE = 350 // ms

const written = new Map<string, Key>()
for (const pair of "aA bB cC dD eE fF gG hH iI jJ kK lL mM nN oO pP qQ rR sS tT uU vV wW xX yY zZ".split(" ")) written.set(pair[0]!, { show: pair[0]!, is: [pair[0]!, pair[1]!], again: true })
for (const pair of "1! 2@ 3# 4$ 5% 6^ 7& 8* 9( 0) -_ =+ [{ ]} \\| ;: '\" ,< .> /? `~".split(" ")) {
  written.set(pair[0]!, { show: pair[0]!, is: [pair[0]!, pair[1]!], again: true })
  written.set(pair[1]!, { show: pair[1]!, is: [pair[0]!, pair[1]!], up: true, again: true })
}
const write = (those: string): Key[] => those.split(" ").map((one) => written.get(one)!)
const named = (show: string, label: string, name: string, more?: Partial<Key>): Key => ({ show, label, name, ...more })
const hold = (show: string, label: string, hold: Held, wide?: number): Key => ({ show, label, hold, ...(wide && { wide }) })
const to = (show: string, label: string, to: Layer): Key => ({ show, label, to, wide: 1.5 })

const ESC = named("esc", "Escape", "escape"), TAB = named("tab", "Tab", "tab")
const CTRL = hold("⌃", "Control", "ctrl"), ALT = hold("⌥", "Option", "alt"), CMD = hold("⌘", "Command", "cmd"), SHIFT = hold("⇧", "Shift", "shift", 1.5)
const BACK = named("⌫", "Delete", "backspace", { wide: 1.5, again: true })
const ARROWS: Key[] = [named("←", "Left", "arrowleft", { again: true }), named("↓", "Down", "arrowdown", { again: true }), named("↑", "Up", "arrowup", { again: true }), named("→", "Right", "arrowright", { again: true })]
const MOVES: Key[] = [named("home", "Home", "home"), named("end", "End", "end"), named("pg↑", "Page up", "pageup"), named("pg↓", "Page down", "pagedown"), named("⌦", "Forward delete", "forwarddelete", { again: true })]
const F_KEYS: Key[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => named(`F${n}`, `F${n}`, `f${n}`))
const space = (wide: number): Key => ({ show: "space", label: "Space", is: [" ", " "], name: "space", wide, again: true })
const enter = (wide: number): Key => named("return", "Return", "return", { wide })

const BAR: Key[] = [ESC, TAB, CTRL, ALT, CMD, ...ARROWS, { show: "•••", label: "More keys", to: "more" }]
const last = (other: Key): Key[] => [other, ...write(","), space(5), ...write("."), enter(1.5)]
const [A, ...HOME] = write("a s d f g h j k l")
const SIGNS = [...write("? ! ' _ | ~ `"), BACK]
const THUMBS: Record<Layer, Key[][]> = {
  letters: [write("q w e r t y u i o p"), [{ ...A!, wide: 1.5, lean: "right" }, ...HOME.slice(0, -1), { ...HOME.at(-1)!, wide: 1.5, lean: "left" }], [SHIFT, ...write("z x c v b n m"), BACK], last(to("123", "Digits and signs", "digits"))],
  digits: [write("1 2 3 4 5 6 7 8 9 0"), write("- / : ; ( ) $ & @ \""), [to("#+=", "More signs", "signs"), ...SIGNS], last(to("ABC", "Letters", "letters"))],
  signs: [write("[ ] { } # % ^ * + ="), write("\\ < > - _ / | & $ @"), [to("123", "Digits and signs", "digits"), ...SIGNS], last(to("ABC", "Letters", "letters"))],
  more: [F_KEYS.slice(0, 6), F_KEYS.slice(6), MOVES, last(to("ABC", "Letters", "letters"))],
}
const DESK: Key[][] = [
  [ESC, ...F_KEYS, ...MOVES],
  [...write("` 1 2 3 4 5 6 7 8 9 0 - ="), BACK],
  [{ ...TAB, wide: 1.5 }, ...write("q w e r t y u i o p [ ] \\")],
  [{ ...CTRL, wide: 1.75 }, ...write("a s d f g h j k l ; '"), enter(1.75)],
  [{ ...SHIFT, wide: 2.25 }, ...write("z x c v b n m , . /"), { ...SHIFT, wide: 2.25 }],
  [{ ...ALT, wide: 1.75 }, { ...CMD, wide: 1.75 }, space(7), ...ARROWS],
]
const ROOM = 560 // px
const ORDER: Held[] = ["cmd", "ctrl", "alt", "shift"]

/** Letters and signs go as words, so that they come out right whatever keyboard the Mac has. */
function struck(key: Key, held: ReadonlySet<Held>): Struck {
  const chord = held.has("ctrl") || held.has("alt") || held.has("cmd")
  if (key.is && !chord) return { words: key.is[held.has("shift") ? 1 : 0] }
  const name = key.name ?? key.is![0]
  if (!held.size && name === "backspace") return { back: 1 }
  if (!held.size && name === "return") return { key: "Return" }
  return { key: [...ORDER.filter((one) => held.has(one)), name].join("+") }
}

/** `after`: told once more inside the click that ends a press. Only there does a phone's browser let a page write to the clipboard. */
export function FullKeyboard({ say, after, shortcuts }: { say: (keys: Struck) => void; after?: (keys: Struck) => void; shortcuts: ReactNode }) {
  const [held, setHeld] = useState<ReadonlyMap<Held, "once" | "locked">>(new Map())
  const [layer, setLayer] = useState<Layer>("letters")
  const [desk, setDesk] = useState(false)
  const [tab, setTab] = useState<"keys" | "shortcuts">("keys")
  const fit = useRef<HTMLDivElement>(null)
  const tapped = useRef<{ hold: Held; at: number }>(undefined)
  const pointed = useRef<Element>(undefined)
  const sent = useRef<Struck>(undefined)
  const going = useRef<ReturnType<typeof setTimeout>>(undefined)
  const stop = () => clearTimeout(going.current)
  useEffect(() => {
    addEventListener("blur", stop)
    return () => (removeEventListener("blur", stop), stop())
  }, [])
  useEffect(() => void fit.current!.scrollIntoView({ block: "nearest" }), [])
  useLayoutEffect(() => {
    const room = new ResizeObserver(() => setDesk(fit.current!.clientWidth >= ROOM))
    room.observe(fit.current!)
    setDesk(fit.current!.clientWidth >= ROOM)
    return () => room.disconnect()
  }, [])

  function press(key: Key, stays: boolean) {
    stop()
    if (key.to) return setLayer(layer === key.to ? "letters" : key.to)
    if (key.hold) {
      const twice = tapped.current?.hold === key.hold && Date.now() - tapped.current.at < TWICE
      tapped.current = { hold: key.hold, at: Date.now() }
      const next = new Map(held)
      if (twice && held.get(key.hold) === "once") next.set(key.hold, "locked")
      else if (!next.delete(key.hold)) next.set(key.hold, "once")
      return setHeld(next)
    }
    tapped.current = undefined
    const down = new Set(held.keys())
    if (key.up) down.add("shift")
    const keys = struck(key, down)
    sent.current = keys
    say(keys)
    const on = () => (going.current = setTimeout(() => (say(keys), on()), EVERY))
    if (stays && key.again && !(key.is && keys.key)) going.current = setTimeout(() => (say(keys), on()), PAUSE)
    if ([...held.values()].includes("once")) setHeld(new Map([...held].filter(([, how]) => how === "locked")))
  }
  function down(event: PointerEvent<HTMLButtonElement>, key: Key) {
    if (event.button) return
    const button = event.currentTarget
    if (button.hasPointerCapture(event.pointerId)) button.releasePointerCapture(event.pointerId)
    button.dataset.down = ""
    pointed.current = button
    press(key, true)
  }
  const lift = (event: PointerEvent<HTMLButtonElement>) => (delete event.currentTarget.dataset.down, stop())

  const shift = held.has("shift")
  const row = (keys: Key[], i: number, bar?: boolean) => (
    <div key={i} className="board-row" data-bar={bar || undefined}>
      {keys.map((key, at) => {
        const letter = key.is && !key.name
        const how = key.hold && held.get(key.hold)
        return (
          <button key={at} type="button" className="board-key" style={key.wide ? { flexGrow: key.wide } : undefined} data-letter={letter || undefined} data-lean={key.lean} data-locked={how === "locked" || undefined}
            aria-label={how === "locked" ? `${key.label}, locked` : key.label} aria-pressed={key.hold ? !!how : key.to === "more" ? layer === "more" : undefined}
            onPointerDown={(event) => down(event, key)} onPointerUp={lift} onPointerLeave={lift} onPointerCancel={lift}
            onClick={(event) => {
              // Pressed already as the finger came down, unless a screen reader or a keyboard did it with this click.
              const pressed = !!event.detail && pointed.current === event.currentTarget
              if (!pressed) press(key, false)
              if (!key.to && !key.hold && sent.current) after?.(sent.current)
            }}>
            <span className="board-cap">{letter ? (key.up ? key.show : key.is![shift ? 1 : 0]) : key.show}</span>
          </button>
        )
      })}
    </div>
  )
  return (
    <div ref={fit} className="board-fit">
      <TabList id="board-" label="Keyboard" at={tab} tabs={[["keys", "Keys"], ["shortcuts", "Shortcuts"]]} onPick={setTab} />
      <div className="board-tabs" role="tabpanel" id="board-panel" aria-labelledby={`board-${tab}`}>
        <div className="board gel" role="group" aria-label="Keys" data-desk={desk || undefined} data-off={tab !== "keys" || undefined} onContextMenu={(event) => event.preventDefault()}>
          {desk ? DESK.map((keys, i) => row(keys, i, !i)) : [row(BAR, -1, true), ...THUMBS[layer].map((keys, i) => row(keys, i))]}
        </div>
        <div className="board-shortcuts" data-off={tab !== "shortcuts" || undefined}>{shortcuts}</div>
      </div>
    </div>
  )
}
