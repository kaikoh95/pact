// "Pact needs you": offered once, after a question that was missed, and in Settings. Only a browser that is away
// from the Mac has it, and permission is asked for only when it is pressed.
import { useEffect, useState, useSyncExternalStore } from "react"
import { useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Button, Card, Problem, Switch } from "../look/button.tsx"
import { notices } from "../wire.ts"
import { AddToHome } from "./home-screen.tsx"

const OFFERED = "pact.notices.offered"
const HOME = "An iPhone gives notices only to a page on its Home Screen."
const HOME_OFFERED = "pact.home.offered"
const PRIVACY = "If you turn notices on, your Mac asks your phone’s push service to show one. For “Pact needs you” it sends nothing. For a room it sends the room’s name and who wrote, sealed so that only this browser can read them, and never what was written. The push service still sees the Mac’s address, which phone is meant, and when."
const BLOCKED = "Off. Allow notices for Pact in this browser’s settings."

// Since when the page has been looked at. A question older than that was missed.
let since = Date.now()
if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && (since = Date.now()))

const nothing = () => () => {}

export function useNotices() {
  const here = notices()
  const key = useView("browsers")?.push
  const state = useSyncExternalStore(here?.watch ?? nothing, () => here?.state())
  const { busy, why, run } = useAction()
  useEffect(() => {
    if (here && key) void run(() => here.look(key))
  }, [key])
  if (!here || !state || (!key && state !== "home")) return
  return { state, busy, why, turnOn: () => run(() => here.on(key!)), turnOff: () => run(() => here.off()) }
}

export function NoticesSetting() {
  const mine = useNotices()
  if (!mine) return null
  const { state, why, turnOn, turnOff } = mine
  return (
    <section className="panel gel" aria-labelledby="notices">
      <h2 id="notices">Notices</h2>
      {state === "home" ? (
        <>
          <p className="note">{HOME}</p>
          <AddToHome />
        </>
      ) : (
        <ul className="lines">
          <li>
            <span>
              <span>Tell me when Pact or a room needs me</span>
              <span className="note">{state === "blocked" ? BLOCKED : "A notice says “Pact needs you”, or which room has something new and from whom"}</span>
              <span className="note">{PRIVACY}</span>
            </span>
            <Switch label="Tell me when Pact or a room needs me" on={state === "on"} onChange={() => void (state === "on" ? turnOff() : turnOn())} />
            <Problem why={why} />
          </li>
        </ul>
      )}
    </section>
  )
}

export function NoticesOffer() {
  const mine = useNotices()
  const asks = useView("now")?.asks
  const [offered, setOffered] = useState(() => !!localStorage.getItem(OFFERED))
  const [missed, setMissed] = useState(false)
  useEffect(() => {
    if (asks?.some((ask) => ask.at < since)) setMissed(true)
  }, [asks])
  const [home, setHome] = useState(() => !!localStorage.getItem(HOME_OFFERED))
  // On an iPhone it is offered once it is paired, not only after a question was missed.
  if (mine?.state === "home" && !home) {
    return (
      <Card className="notice">
        <p>Pact can tell you when it needs you. {HOME}</p>
        <div className="buttons">
          <AddToHome />
          <Button onClick={() => (localStorage.setItem(HOME_OFFERED, "1"), setHome(true))}>Not now</Button>
        </div>
      </Card>
    )
  }
  const open = mine?.state === "off"
  if (offered || !missed || !mine || !open) return null
  const done = () => {
    localStorage.setItem(OFFERED, "1")
    setOffered(true)
  }
  return (
    <Card className="notice">
      <p>Pact can tell you when it needs you.</p>
      <div className="buttons">
        <Button look="go" busy={mine.busy} onClick={() => void mine.turnOn().then(done)}>
          Turn on notices
        </Button>
        <Button onClick={done}>Not now</Button>
      </div>
      <Problem why={mine.why} />
    </Card>
  )
}
