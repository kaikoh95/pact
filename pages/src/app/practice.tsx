import { useState, type MouseEvent, type ReactNode } from "react"
import { Button } from "../look/button.tsx"
import { CallCard } from "./call-card.tsx"
import { Dialog } from "./dialog.tsx"
import { NewCircle } from "./join.tsx"
import { Plan } from "./job.tsx"
import { ASKED, CALL, lineFor, madeUp, NO, PARTS, PLAN, PRACTICE, YES } from "./practice-data.ts"
import { go, within } from "./router.tsx"

const NOTHING_REAL = "Practice. Nothing here is real."
const LOOKS: Record<string, ReactNode> = { "Start a call": <CallCard call={CALL} within />, "Open Comparing three lamps": <Plan plan={PLAN} /> }

const staysIn = (path: string) => path === "/rooms" || (/^\/(circles|room)\//.test(path) && madeUp(path.split("/")[2]))

/** Around the pages of a room, it catches each press before the page's own code does. */
export function Pretend({ children }: { children: ReactNode }) {
  const [pressed, setPressed] = useState<string>()
  function press(event: MouseEvent) {
    const control = (event.target as Element).closest("button, a, input[type=checkbox], input[type=radio]")
    if (!control || control.getAttribute("aria-haspopup") === "menu" || (control instanceof HTMLAnchorElement && staysIn(within(control)))) return
    event.preventDefault()
    event.stopPropagation()
    const name = control.getAttribute("aria-label") ?? control.textContent.trim()
    if (name === "Start a job together") return go(`/room/${PARTS}`)
    if (control.closest(".group-ask")) return go(`/room/${name === "Yes" ? YES : NO}`)
    setPressed(name)
  }
  return (
    <>
      <div className="pretend" onClickCapture={press}>
        {children}
      </div>
      {pressed !== undefined && (
        <Dialog title={pressed} onClose={() => setPressed(undefined)}>
          <p>
            <b>{NOTHING_REAL}</b>
          </p>
          <p>{lineFor(pressed)}</p>
          {LOOKS[pressed] && <div inert>{LOOKS[pressed]}</div>}
          <div className="buttons end">
            <Button onClick={() => setPressed(undefined)}>Close</Button>
          </div>
        </Dialog>
      )}
    </>
  )
}

export function Practice({ at, children }: { at: string; children: ReactNode }) {
  const [making, setMaking] = useState(false)
  const over = at === YES || at === NO
  return (
    <>
      <Pretend>{children}</Pretend>
      <aside className="practice-bar" aria-label="Practice">
        <b>{NOTHING_REAL}</b>
        <div className="buttons">
          {at === PRACTICE && <Button look="go" onClick={() => go(`/room/${PARTS}`)}>Try the example</Button>}
          {at === PARTS && <Button look="go" onClick={() => go(`/room/${ASKED}`)}>Next</Button>}
          {at === ASKED && <span>Press Yes or Not now.</span>}
          {over && <Button onClick={() => go(`/room/${PARTS}`)}>Try it again</Button>}
          <Button look={over ? "go" : "plain"} onClick={() => setMaking(true)}>Make a real room</Button>
        </div>
      </aside>
      {making && <NewCircle onClose={() => setMaking(false)} />}
    </>
  )
}
