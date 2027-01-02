import { useEffect, useState, useSyncExternalStore } from "react"
import { useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Button, Problem, Switch } from "../look/button.tsx"
import { notices } from "../wire.ts"
import { AddToHome } from "./home-screen.tsx"
import type { Note } from "./notes.tsx"
import { Link } from "./router.tsx"

const HOME = "An iPhone gives notices only to a page on its Home Screen."
const PRIVACY = "If you turn notices on, your Mac asks your phone’s push service to show one. For “Pact needs you” it sends nothing. For a room it sends the room’s name and who wrote, sealed so that only this browser can read them, and never what was written. The push service still sees the Mac’s address, which phone is meant, and when."
const BLOCKED = "Off. Allow notices for Pact in this browser’s settings."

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

/** `done`: it was turned on, so it needn't be offered again. */
export function useNoticesOffer(done: () => void): Note | undefined {
  const mine = useNotices()
  const asks = useView("allNow")?.asks
  const [missed, setMissed] = useState(false)
  useEffect(() => {
    if (asks?.some((ask) => ask.at < since)) setMissed(true)
  }, [asks])
  const offer = { words: "Get a notice when Pact needs you", to: "/settings/notices" }
  if (mine?.state === "home") return { ...offer, id: "home", more: "Needs Pact on your Home Screen", act: <Link className="btn go" to="/settings/notices">Set up</Link> }
  if (mine?.state !== "off" || !missed) return
  return { ...offer, id: "notices", ...(mine.why && { more: mine.why }), act: <Button look="go" busy={mine.busy} onClick={() => void mine.turnOn().then(done)}>Turn on</Button> }
}
