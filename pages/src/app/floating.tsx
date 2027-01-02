import { useEffect, useState } from "react"
import type { Settings } from "../../../service/src/contract.ts"
import { send } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Act, Button, Problem } from "../look/button.tsx"
import { SwitchRow } from "./settings.tsx"
import { heldOf, keysOf, shownKeys } from "./shortcut.ts"

/** card: a card of its own, as in the set-up. */
export function Shortcut({ keys, card }: { keys: string | undefined; card?: true }) {
  const Tag = card ? "div" : "li"
  const [waits, setWaits] = useState(false)
  const [held, setHeld] = useState("")
  const { busy, why, run } = useAction()
  useEffect(() => {
    if (!waits) return
    const stop = () => (setWaits(false), setHeld(""))
    const pressed = (event: KeyboardEvent) => {
      event.preventDefault()
      event.stopPropagation()
      if (event.code === "Escape") return stop()
      const next = keysOf(event)
      if (!next) return setHeld(heldOf(event))
      stop()
      void run(() => send("settings", { floatingKeys: next }))
    }
    const lifted = (event: KeyboardEvent) => setHeld(heldOf(event))
    addEventListener("keydown", pressed, true)
    addEventListener("keyup", lifted, true)
    addEventListener("blur", stop)
    return () => {
      removeEventListener("keydown", pressed, true)
      removeEventListener("keyup", lifted, true)
      removeEventListener("blur", stop)
    }
  }, [waits, run])
  const set = (
    <Button busy={busy} aria-pressed={waits} aria-label={keys && !waits ? `Change the shortcut, now ${shownKeys(keys)}` : undefined} onClick={() => setWaits(!waits)}>
      {waits ? held || "Press the keys" : keys ? shownKeys(keys) : "Set"}
    </Button>
  )
  return (
    <Tag className={card && "choice card"}>
      <span>
        {card ? <b>Shortcut</b> : <span>Shortcut</span>}
        <span className="note" role={waits ? "status" : undefined}>{waits ? "Use ⌘, ⌥ or ⌃ with a key. Esc cancels." : "Opens it from any app, ready to type"}</span>
      </span>
      {card || !keys || waits ? set : (
        <span className="buttons">
          <Act look="quiet" onPress={() => send("settings", { floatingKeys: null })}>Remove</Act>
          {set}
        </span>
      )}
      <Problem why={why} />
    </Tag>
  )
}

export function Floating({ settings, mac }: { settings: Settings; mac: string }) {
  const on = settings.floating !== false
  return (
    <section className="panel gel" aria-labelledby="floating">
      <h2 id="floating">Floating Pact</h2>
      <ul className="lines">
        <SwitchRow name="Show it over other apps" about={`On ${mac}. Drag it where you want it.`} on={on} onChange={() => send("settings", { floating: !on })} />
        <Shortcut keys={settings.floatingKeys} />
        {settings.floatingAt && (
          <li>
            <span>Moved from the top</span>
            <Act onPress={() => send("settings", { floatingAt: null })}>Put it back</Act>
          </li>
        )}
      </ul>
    </section>
  )
}
