import { useState } from "react"
import { YOUR_MAC } from "../../../service/src/reach.ts"
import { send, useView } from "../line.ts"
import { Live } from "../live/live.tsx"
import { useAction } from "../look/action.ts"
import { Act, Card, Problem, Switch } from "../look/button.tsx"
import { Icon } from "../look/icon.tsx"
import { useCounted } from "../look/resumes.ts"
import { Block, Row, Skeleton } from "../look/skeleton.tsx"
import { away } from "../wire.ts"
import { Page, PageSkeleton } from "./page.tsx"
import { go, Link } from "./router.tsx"

export function YourMacRow() {
  const me = useView("me")
  const settings = useView("settings")
  const { run } = useAction()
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
      {settings && (
        <span className="display-on">
          <span className="note">Keep the display on</span>
          <Switch label="Keep the display on" on={settings.displayOn === true} onChange={() => void run(() => send("settings", { displayOn: !settings.displayOn }))} />
        </span>
      )}
    </Card>
  )
}

const BACK = { to: "/", words: "Now" }

function JobNow() {
  const stage = useView("stage")
  const said = useCounted(stage?.line ?? "", stage?.resumes)
  if (!stage) return null
  return (
    <p className="note your-mac-job" role="status">
      {stage.control === "you" && stage.resumes === undefined ? "Pact’s job is paused while you use your Mac" : `Pact’s job: ${said}`}
    </p>
  )
}

// The picture itself stops as the page is left. A Mac with an older Pact knows no End, and goes on by itself after the quiet.
const end = () => send("back", { job: YOUR_MAC }).catch(() => {}).then(() => go("/"))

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
      <PageSkeleton back sub>
        <div className="seen live">
          <div className="live-screen">{picture}</div>
        </div>
      </PageSkeleton>
    )
  }
  const name = me.mac.name
  return (
    <Page title="Your Mac" sub={`${name}’s whole screen. You use it yourself here, so Pact writes nothing down.`} back={BACK} side={<Act look="danger" className="your-mac-end" icon="x" onPress={end}>End</Act>}>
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
          <JobNow />
          <Live mac job={YOUR_MAC} control="you" line="" still={why ? null : <Skeleton>{picture}</Skeleton>} no={setWhy} />
          <Problem why={why} />
        </>
      )}
    </Page>
  )
}
