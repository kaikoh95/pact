// The page of a friend the owner let into one job for a while. It shows the window that job is working in and who
// has it, and nothing else of the owner's. With control, what the friend does is signed here, with this browser's key.
import { useEffect, useState, type ReactNode } from "react"
import type { Body } from "../../../engine/src/types.ts"
import { touchPrint } from "../../../service/src/touched.ts"
import { send, useLine, useView } from "../line.ts"
import { Live, type Sign } from "../live/live.tsx"
import { Act, Card, Loading } from "../look/button.tsx"
import { Face } from "../look/face.tsx"
import { Logo } from "../look/logo.tsx"
import { ThemeButton, useLook } from "../look/theme.tsx"
import { time } from "../look/words.ts"
import { signs } from "../wire.ts"

export function Friend({ of = "Someone", extra }: { of: string | undefined; extra?: ReactNode }) {
  const visit = useView("visit")
  const line = useLine()
  useLook()
  const name = visit?.owner.name ?? of
  useEffect(() => {
    document.title = `${name}’s Pact`
  }, [name])
  // The time left is read off the clock each half minute: nothing is asked of the Mac for it.
  const [, setNow] = useState(0)
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(tick)
  }, [])

  const signed = (body: Body) => signs()!(visit!.job, { as: "guest", id: visit!.id }, body)
  const sign: Sign = (what) => ({ signed: signed({ kind: "touch.made", touch: crypto.randomUUID(), what: touchPrint(what) }) })
  const mine = visit?.control === "you"
  return (
    <div className="second-page">
      <header className="second-head">
        <Logo />
        <span className="head-end">
          <ThemeButton />
          {extra}
        </span>
      </header>
      <main className="second friend">
        {!visit ? (
          <Loading />
        ) : (
          <>
            <h1>
              <Face kind={visit.owner.avatar} mood="working" size={34} /> {name}’s Pact
            </h1>
            <p className="note">
              {name} let you {visit.may === "control" ? "watch and take control" : "watch"} until {time(visit.until)}.
            </p>
            {visit.asks && <p role="status">Waiting for {name}</p>}
            {visit.whole && visit.shows === "picture" && (
              <p role="status">
                You are seeing {name}’s whole screen. {visit.may === "control" ? `Only ${name} can use it.` : ""}
              </p>
            )}
            {visit.shows === "picture" ? (
              <Live job={visit.job} shown={visit.whole} control={mine && !visit.whole ? "you" : "pact"} line={mine ? "You are in control" : visit.control === "other" ? `${visit.who ?? "Someone else"} is in control` : visit.control === "owner" ? `${name} is in control` : `${name}’s Pact is working`} still={<p className="note">The picture is on its way.</p>} sign={sign} />
            ) : (
              <Card className="notice">
                <p role="status">
                  {visit.shows === "private" ? `${name} is typing something private.` : visit.shows === "owner" ? `${name} is in control. The picture comes back when they hand over.` : "No window is open just now."}
                </p>
              </Card>
            )}
            {visit.may === "control" && (
              <div className="buttons">
                {mine ? (
                  <Act key="back" icon="hand" onPress={() => send("back", { job: visit.job, signed: signed({ kind: "control.returned" }) })}>
                    Give control back
                  </Act>
                ) : visit.wait ? (
                  <p role="status">{name} took over. You get control again only if they give it to you.</p>
                ) : visit.whole ? null : visit.control === "pact" ? (
                  <Act key="take" look="go" icon="hand" onPress={() => send("take", { job: visit.job, signed: signed({ kind: "control.taken", why: "chose" }) })}>
                    Take control
                  </Act>
                ) : visit.control === "other" ? (
                  <p role="status">{visit.who ?? "Someone else"} is in control.</p>
                ) : null}
              </div>
            )}
            <p>
              <Act look="quiet" onPress={() => send("browser", { id: visit.id, end: true })}>
                Leave
              </Act>
            </p>
          </>
        )}
      </main>
      {line === "coming back" && (
        <p className="away gel" role="status">
          {name}’s Mac can’t be reached. What you see is old. Trying again.
        </p>
      )}
    </div>
  )
}
