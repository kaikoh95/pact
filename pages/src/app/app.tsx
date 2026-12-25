import { useEffect, type ReactNode } from "react"
import { hear, inApp, tell } from "../bridge.ts"
import { send, useLine, useView } from "../line.ts"
import { away } from "../wire.ts"
import { Icon, type IconName } from "../look/icon.tsx"
import { Logo } from "../look/logo.tsx"
import { useNarrow } from "../look/narrow.ts"
import { ThemeButton, useLook } from "../look/theme.tsx"
import { ended } from "../look/words.ts"
import { CallPage, CallStrip } from "./call.tsx"
import { ChatStrip, Unseen, unseenIn } from "./circle-chat.tsx"
import { CirclePage, Circles } from "./circles.tsx"
import { ClosingAsk } from "./closing.tsx"
import { FriendStrip } from "./friends.tsx"
import { History } from "./history.tsx"
import { Home } from "./home.tsx"
import { JobPage } from "./job.tsx"
import { Limits } from "./limits.tsx"
import { Mac } from "./mac.tsx"
import { Now } from "./now.tsx"
import { Page } from "./page.tsx"
import { Passport } from "./passport.tsx"
import { Promises } from "./promises.tsx"
import { Recipes } from "./recipes.tsx"
import { Replay } from "./replay.tsx"
import { RoomPage } from "./room.tsx"
import { go, Link, usePath } from "./router.tsx"
import { Settings } from "./settings.tsx"
import { YourMac } from "./your-mac.tsx"
import { SetUp } from "./setup.tsx"

const PLACES: [string, string, IconName][] = [
  ["/", "Now", "clock"],
  ["/history", "History", "list"],
  ["/recipes", "Recipes", "layers"],
  ["/circles", "Circle", "users"],
  ["/passport", "Passport", "id-card"],
  ["/limits", "Limits", "sliders-horizontal"],
  ["/settings", "Settings", "settings"],
]

/** The places. At a phone's bottom edge there are six, with Circles second and Limits as the first line of Settings. */
function usePlaces() {
  const phone = useNarrow()
  if (!phone) return PLACES
  const circles = PLACES.find(([to]) => to === "/circles")!
  const rest = PLACES.filter(([to]) => to !== "/circles" && to !== "/limits")
  return [rest[0]!, circles, ...rest.slice(1)]
}

/** Each circle, under Circles, where there is room for them. */
function Under({ path }: { path: string }) {
  const circles = useView("circles")
  if (!circles?.length) return null
  return (
    <ul className="rail-circles">
      {circles.map((circle) => (
        <li key={circle.id}>
          <Link to={`/circles/${circle.id}`} aria-current={path === `/circles/${circle.id}` ? "page" : undefined}>
            <span>{circle.name}</span>
            {circle.chat && <Unseen count={circle.chat.unseen} quiet={circle.chat.mute} />}
          </Link>
        </li>
      ))}
    </ul>
  )
}

function Rail({ path, extra }: { path: string; extra: ReactNode }) {
  const now = useView("now")
  const unseen = unseenIn(useView("circles")).lines // what came in the rooms' chats and isn't looked at
  const [, first, id] = path.split("/")
  // A job is found under Now while it goes on, and under History once it has ended.
  const over = first === "job" && now && !now.jobs.some((job) => job.id === id && !ended(job.state))
  const places = usePlaces()
  const section = over ? "/history" : first === "job" || first === "screen" ? "/" : first === "mac" ? "/settings" : first === "room" ? "/circles" : `/${first}`
  return (
    <header className="rail">
      <Link to="/" className="brand">
        <Logo />
      </Link>
      <nav aria-label="Pages">
        <ul>
          {places.map(([to, name, icon]) => (
            <li key={to} data-group={to === "/passport" || undefined}>
              <Link to={to} aria-current={section === to && !(to === "/circles" && id) ? "page" : undefined}>
                <Icon name={icon} />
                <span>{name}</span>
                {to === "/circles" && <Unseen count={unseen} />}
              </Link>
              {to === "/circles" && <Under path={path} />}
            </li>
          ))}
        </ul>
      </nav>
      <div className="rail-end">
        <ThemeButton />
        {extra}
      </div>
    </header>
  )
}

function Nowhere() {
  return (
    <Page title="There’s nothing here">
      <p>
        <Link className="btn go" to="/">
          Go to Now
        </Link>
      </p>
    </Page>
  )
}

/** The parts of an address as written, or nothing if it can't be read. */
function parts(path: string) {
  try {
    return path.split("/").map(decodeURIComponent)
  } catch {
    return undefined
  }
}

function route(path: string) {
  const read = parts(path)
  if (!read) return <Nowhere />
  const [, first = "", second, third] = read
  if (!first) return <Now />
  if (first === "job" && second) return third === "replay" ? <Replay key={second} id={second} /> : <JobPage key={second} id={second} />
  if (first === "circles") return second ? <CirclePage key={second} id={second} /> : <Circles />
  if (first === "room" && second) return <RoomPage key={second} id={second} />
  if (first === "history") return <History picked={second} />
  if (first === "promises") return <Promises picked={second} />
  if (first === "recipes") return <Recipes picked={second} />
  if (first === "passport") return <Passport />
  if (first === "limits") return <Limits />
  if (first === "settings") return <Settings />
  if (first === "mac") return <Mac />
  if (first === "screen") return <YourMac />
  if (first === "call") return <CallPage />
  return <Nowhere />
}

export function App({ extra }: { extra?: ReactNode }) {
  const line = useLine()
  if (line === "shut out") {
    return (
      <main className="alone">
        <Logo />
        <h1>Open Pact from your Mac to come in again</h1>
        <p>This window’s way in has ended. Nothing you asked for is affected.</p>
      </main>
    )
  }
  return <Inside lost={line === "coming back"} extra={extra} />
}

/** While an AI isn't ready, coming back to the window asks them all again: they may just have signed in. */
function useLookAgain() {
  const ais = useView("ais")
  const unready = !!ais && (ais.some((ai) => ai.state === "signed out" || ai.state === "at its limit") || !ais.some((ai) => ai.state === "in use" || ai.state === "ready"))
  useEffect(() => {
    if (!unready) return
    let looking = false
    const look = () => {
      if (looking || document.visibilityState !== "visible") return
      looking = true
      // Nobody asked for this, so a failure says nothing: "Look again" does.
      void send("look", {}).catch(() => {}).finally(() => (looking = false))
    }
    document.addEventListener("visibilitychange", look)
    addEventListener("focus", look)
    return () => (document.removeEventListener("visibilitychange", look), removeEventListener("focus", look))
  }, [unready])
}

function Inside({ lost, extra }: { lost: boolean; extra: ReactNode }) {
  const path = usePath()
  useLook()
  useLookAgain()
  const me = useView("me") // held for as long as the window is open
  const avatar = me?.avatar
  useEffect(() => {
    if (avatar) document.documentElement.dataset.kind = avatar
  }, [avatar])
  useEffect(() => {
    if (!inApp) return
    document.documentElement.toggleAttribute("data-app", true)
    // Pressed on an empty part of the top edge, the window moves.
    const drag = (event: PointerEvent) => {
      if (event.clientY < 28 && event.button === 0 && !(event.target as Element).closest("a, button, input, textarea, .home")) tell({ drag: true })
    }
    addEventListener("pointerdown", drag)
    const stop = hear((message) => "go" in message && go(message.go))
    return () => (removeEventListener("pointerdown", drag), stop())
  }, [])
  const gone = lost && (
    <p className="away gel" role="status">
      {away() ? "Your Mac can’t be reached. What you see is old." : "Pact can’t be reached. What you see is as it was."} Trying again.
    </p>
  )
  // Until set-up is done it is the only page, whatever the address says.
  if (me && me.setUp !== "done") {
    return (
      <>
        <SetUp me={me} />
        {gone}
      </>
    )
  }
  return (
    <>
      <Home />
      <Rail path={path} extra={extra} />
      <main>
        {/* On Limits the panel itself says it. */}
        {me?.lost && path !== "/limits" && (
          <p className="lost gel" role="status">
            {me.lost} no longer answers for you. <Link to="/limits">Change it in Limits</Link>.
          </p>
        )}
        <ClosingAsk />
        <CallStrip />
        <FriendStrip path={path} />
        <ChatStrip path={path} />
        {/* A page stands in its own shape from the start, while who they are is on its way. */}
        {route(path)}
      </main>
      {gone}
    </>
  )
}
