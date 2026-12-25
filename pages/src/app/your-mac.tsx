// Their Mac's whole screen from a browser of their own, with no job running: to look, and to use it as at the Mac. The
// picture and what is under it are the live picture's own (live.tsx), asked for as the job YOUR_MAC. This is them at
// their Mac, not Pact: nothing of it is written down.
import { useState } from "react"
import { YOUR_MAC } from "../../../service/src/reach.ts"
import { useView } from "../line.ts"
import { Live } from "../live/live.tsx"
import { Card, Problem } from "../look/button.tsx"
import { Icon } from "../look/icon.tsx"
import { Block, Row, Skeleton } from "../look/skeleton.tsx"
import { away } from "../wire.ts"
import { Page, PageSkeleton } from "./page.tsx"
import { Link } from "./router.tsx"

/** On Now, in a browser away from the Mac. At the Mac its screen is the one they are looking at, so nothing is offered. */
export function YourMacRow() {
  const me = useView("me")
  if (!away() || (me && me.you !== "mine")) return null
  if (!me) {
    return (
      <Skeleton>
        <div className="card job-row your-mac">
          <Row />
        </div>
      </Skeleton>
    )
  }
  return (
    <Card className="job-row your-mac" role="group" aria-labelledby="your-mac">
      <span className="still">
        <Icon name="monitor" size={28} />
      </span>
      <div className="row-words">
        <h2 id="your-mac">Your Mac</h2>
        <p>See and use {me.mac.name}’s whole screen from here.</p>
      </div>
      <Link className="btn plain" to="/screen" aria-label="Open your Mac’s whole screen">
        Open
      </Link>
    </Card>
  )
}

const BACK = { to: "/", words: "Now" }
const picture = <Block shape="16 / 10" round={20} />

export function YourMac() {
  const me = useView("me")
  const [why, setWhy] = useState<string>()
  if (!away()) {
    return (
      <Page title="Your Mac" back={BACK}>
        <p className="note">You are at your Mac, so there is no picture of its screen here.</p>
      </Page>
    )
  }
  if (!me) {
    return (
      <PageSkeleton wide back sub>
        <div className="seen live">
          <div className="live-screen">{picture}</div>
        </div>
      </PageSkeleton>
    )
  }
  const name = me.mac.name
  return (
    <Page wide title="Your Mac" sub={`${name}’s whole screen. You use it yourself here, so Pact writes nothing down.`} back={BACK}>
      {!me.mac.hands ? (
        <p className="note">The Pact app on {name} isn’t connected. Open it there to see its screen.</p>
      ) : typeof VideoDecoder === "undefined" ? (
        <p className="note">This browser can’t show the live picture. Try a newer one.</p>
      ) : (
        <>
          {!me.mac.awake && (
            <p className="note" role="status">
              {name} is asleep or locked. To unlock it, press Private field and type your Mac’s password. Pact doesn’t see or keep it.
            </p>
          )}
          <Live mac job={YOUR_MAC} control="you" line="" still={why ? null : <Skeleton>{picture}</Skeleton>} no={setWhy} />
          <Problem why={why} />
        </>
      )}
    </Page>
  )
}
