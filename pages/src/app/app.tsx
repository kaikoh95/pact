import { useEffect, useState, type ReactNode } from "react"
import { hear, inApp, tell } from "../bridge.ts"
import { send, useLine, useView } from "../line.ts"
import { away } from "../wire.ts"
import { Icon, type IconName } from "../look/icon.tsx"
import { Logo } from "../look/logo.tsx"
import { ThemeButton, useLook } from "../look/theme.tsx"
import { ended } from "../look/words.ts"
import { CallPage, CallStrip } from "./call.tsx"
import { ChatStrip, Unseen, unseenIn } from "./circle-chat.tsx"
import { CirclePage, Circles } from "./circles.tsx"
import { ClosingAsk, UPDATING, useUpdating } from "./closing.tsx"
import { FriendStrip } from "./friends.tsx"
import { Home } from "./home.tsx"
import { JobPage } from "./job.tsx"
import { LEARNINGS } from "./learnings.tsx"
import { Limits } from "./limits.tsx"
import { Mac } from "./mac.tsx"
import { Now } from "./now.tsx"
import { Page } from "./page.tsx"
import { Passport, PASSPORT, PassportDialog } from "./passport.tsx"
import { Promises } from "./promises.tsx"
import { Records } from "./records.tsx"
import { Replay } from "./replay.tsx"
import { RoomPage } from "./room.tsx"
import { go, Link, usePath } from "./router.tsx"
import { isSection, Settings } from "./settings.tsx"
import { RailVersion } from "./version.tsx"
import { YourMac } from "./your-mac.tsx"
import { SetUp } from "./setup.tsx"

/** The five places, the same at the side of a wide window and at a phone's bottom edge. */
const PLACES: [string, string, IconName][] = [
  ["/", "Now", "clock"],
  ["/promises", "Promises", "shield-check"],
  ["/circles", "Circles", "users"],
  ["/records", "Records", "book-open"],
  ["/settings", "Settings", "settings"],
]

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
  const news = useView("promises")?.news ?? 0 // promises that told something nobody has read yet
  const [passport, setPassport] = useState(false)
  const [, first, id] = path.split("/")
  // A job is found under Now while it goes on, and under Records once it has ended.
  const over = first === "job" && now && !now.jobs.some((job) => job.id === id && !ended(job.state))
  const section = over ? "/records" : first === "job" || first === "screen" ? "/" : first === "room" || first === "rooms" ? "/circles" : `/${first}`
  return (
    <header className="rail">
      <div className="rail-top">
        <Link to="/" className="brand">
          <Logo />
        </Link>
        {/* The passport itself is one press away on every page, and its own page, where it is paused, one more. */}
        <button type="button" className="menu-button passport-door" aria-label="Passport" title="Passport" aria-haspopup="dialog" data-here={path === PASSPORT || undefined} onClick={() => setPassport(true)}>
          <Icon name="id-card" size={19} />
        </button>
        {passport && <PassportDialog onClose={() => setPassport(false)} />}
      </div>
      <nav aria-label="Pages">
        <ul>
          {PLACES.map(([to, name, icon]) => (
            <li key={to}>
              <Link to={to} aria-current={section === to && !(to === "/circles" && id) ? "page" : undefined}>
                <Icon name={icon} />
                <span>{name}</span>
                {to === "/circles" && <Unseen count={unseen} />}
                {to === "/promises" && <Unseen count={news} label="with news" />}
              </Link>
              {to === "/circles" && <Under path={path} />}
            </li>
          ))}
        </ul>
      </nav>
      <div className="rail-end">
        <ThemeButton />
        <RailVersion />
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

/** An address from before the pages were put together: it goes on to where the page is now, and Back skips it. */
function Moved({ to }: { to: string }) {
  useEffect(() => go(to + location.search, true), [to])
  return null
}

const RECORDS = ["history", "recipes", "learnings"] as const
/** Where a page that used to have a place of its own is now. */
const MOVED: Record<string, string> = { history: "/records/history", recipes: "/records/recipes", passport: PASSPORT, limits: "/settings/limits", mac: "/settings/mac" }
const PICKS = ["history", "recipes"] // with the job or recipe that was picked

function route(path: string) {
  const read = parts(path)
  if (!read) return <Nowhere />
  const [, first = "", second, third] = read
  if (!first) return <Now />
  if (first === "job" && second) return third === "replay" ? <Replay key={second} id={second} /> : <JobPage key={second} id={second} />
  if (first === "promises") return <Promises picked={second} />
  if (first === "circles") return second ? <CirclePage key={second} id={second} /> : <Circles tab="pacts" />
  if (first === "rooms") return <Circles tab="rooms" />
  if (first === "room" && second) return <RoomPage key={second} id={second} />
  if (first === "records") {
    const tab = RECORDS.find((one) => one === (second ?? "history"))
    return tab ? <Records tab={tab} picked={third} /> : <Nowhere />
  }
  if (Object.hasOwn(MOVED, first)) return <Moved to={MOVED[first]! + (second && PICKS.includes(first) ? `/${encodeURIComponent(second)}` : "")} />
  if (first === "settings") {
    if (second === "passport") return <Passport />
    if (second === "limits") return <Limits />
    if (second === "mac") return <Mac />
    if (second === "update") return <Settings update /> // the card that asks whether to update this Mac, over Settings
    if (second === "remembers" || second === "learnings") return <Moved to={LEARNINGS} /> // both are Records' Learnings now
    return isSection(second) ? <Settings section={second} /> : <Nowhere />
  }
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
  // The app's notices of its own are left out while its window is in front on the page that shows the news.
  useEffect(() => tell({ at: path }), [path])
  const updating = useUpdating()
  const gone = lost && (
    <p className="away gel" role="status">
      {updating ? `${UPDATING} This page comes back by itself.` : `${away() ? "Your Mac can’t be reached. What you see is old." : "Pact can’t be reached. What you see is as it was."} Trying again.`}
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
        {me?.lost && path !== "/settings/limits" && (
          <p className="lost gel" role="status">
            {me.lost} no longer answers for you. <Link to="/settings/limits">Change it in Limits</Link>.
          </p>
        )}
        {!(lost && updating) && <ClosingAsk />}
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
