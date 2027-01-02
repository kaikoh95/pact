import { useEffect, useRef, useState, type ReactNode } from "react"
import { hear, inApp, tell } from "../bridge.ts"
import { send, useLine, useNoMac, useView } from "../line.ts"
import { away } from "../wire.ts"
import { Icon, type IconName } from "../look/icon.tsx"
import { Logo } from "../look/logo.tsx"
import { useNarrow } from "../look/narrow.ts"
import { ThemeButton, useLook } from "../look/theme.tsx"
import { day, ended, time } from "../look/words.ts"
import { CallKeeper } from "./call.tsx"
import { Caught } from "./caught.tsx"
import { Unseen, unseenIn } from "./circle-chat.tsx"
import { CirclePage, Circles } from "./circles.tsx"
import { ClosingAsk, UPDATING, useUpdating } from "./closing.tsx"
import { Home, useScrolledDown } from "./home.tsx"
import { JobPage } from "./job.tsx"
import { LEARNINGS } from "./learnings.tsx"
import { Limits } from "./limits.tsx"
import { Pairings } from "./mac.tsx"
import { Now } from "./now.tsx"
import { Page } from "./page.tsx"
import { Devices } from "./devices.tsx"
import { Passport, PASSPORT } from "./passport.tsx"
import { Promises } from "./promises.tsx"
import { Records } from "./records.tsx"
import { Practice } from "./practice.tsx"
import { madeUp } from "./practice-data.ts"
import { Replay } from "./replay.tsx"
import { RoomPage } from "./room.tsx"
import { go, Link, usePath } from "./router.tsx"
import { isSection, Settings } from "./settings.tsx"
import { RailVersion } from "./version.tsx"
import { YourMac } from "./your-mac.tsx"
import { SetUp } from "./setup.tsx"

const PLACES: [string, string, IconName][] = [
  ["/", "Now", "clock"],
  ["/promises", "Promises", "shield-check"],
  ["/circles", "Circles", "users"],
  ["/records", "Records", "book-open"],
  ["/settings", "Settings", "settings"],
]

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

function Drawer({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const drawer = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    drawer.current!.showModal()
    drawer.current!.focus({ preventScroll: true })
    return () => opener?.focus({ preventScroll: true })
  }, [])
  return (
    <dialog
      ref={drawer}
      id="menu"
      className="drawer"
      aria-label="Menu"
      tabIndex={-1}
      onClose={onClose}
      onClick={(event) => (event.target === event.currentTarget || (event.target as Element).closest("a")) && onClose()}
    >
      {children}
    </dialog>
  )
}

function Rail({ path }: { path: string }) {
  const now = useView("allNow")
  const unseen = unseenIn(useView("circles")).lines
  const news = useView("promises")?.news ?? 0
  const [devices, setDevices] = useState(false)
  const [openAt, setOpenAt] = useState<string>()
  const away = useScrolledDown()
  const narrow = useNarrow()
  const [, first, id] = path.split("/")
  const over = first === "job" && now && !now.jobs.some((job) => job.id === id && !ended(job.state))
  const section = over ? "/records" : first === "job" || first === "screen" ? "/" : first === "room" || first === "rooms" || first === "invitations" ? "/circles" : `/${first}`
  const open = openAt === path
  const close = () => setOpenAt(undefined)
  const rail = (
    <div className="rail">
      <div className="rail-top">
        <Link to="/" className="brand">
          <Logo />
        </Link>
        <button type="button" className="menu-button passport-door" aria-label="Add a device" title="Add a device" aria-haspopup="dialog" data-here={path === PASSPORT || undefined} onClick={() => (close(), setDevices(true))}>
          <Icon name="qr-code" size={19} />
        </button>
      </div>
      <nav aria-label="Pages">
        <ul>
          {PLACES.map(([to, name, icon]) => (
            <li key={to}>
              <Link to={to} aria-current={section === to && !(to === "/circles" && id && !madeUp(id)) ? "page" : undefined}>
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
      </div>
    </div>
  )
  return (
    <>
      <header className={narrow ? "top-bar" : undefined} data-away={away || undefined}>
        {narrow ? (
          <button type="button" className="menu-button" aria-label="Menu" title="Menu" aria-haspopup="dialog" aria-expanded={open} aria-controls="menu" onClick={() => setOpenAt(path)}>
            <Icon name="menu" size={20} />
            <Unseen count={unseen + news} label="new" />
          </button>
        ) : (
          rail
        )}
      </header>
      {narrow && open && <Drawer onClose={close}>{rail}</Drawer>}
      {devices && <Devices onClose={() => setDevices(false)} />}
    </>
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

function parts(path: string) {
  try {
    return path.split("/").map(decodeURIComponent)
  } catch {
    return undefined
  }
}

function Moved({ to }: { to: string }) {
  useEffect(() => go(to + location.search, true), [to])
  return null
}

const RECORDS = ["history", "recipes", "learnings"] as const
const MOVED: Record<string, string> = { history: "/records/history", recipes: "/records/recipes", passport: PASSPORT, limits: "/settings/limits", mac: "/settings/mac", call: "/" }
const PICKS = ["history", "recipes"]

/** What is picked in a list stands beside it, so the list stays as it is: only that part changes. */
function pageOf(path: string) {
  const [, first, second = "history"] = path.split("/")
  return first === "records" ? `records/${second}` : path
}

function route(path: string) {
  const read = parts(path)
  if (!read) return <Nowhere />
  const [, first = "", second, third] = read
  if (!first) return <Now />
  if (first === "job" && second) return third === "replay" ? <Replay key={second} id={second} /> : <JobPage key={second} id={second} />
  if (first === "promises") return <Promises picked={second} />
  if (second && madeUp(second) && (first === "circles" || first === "room")) return <Practice key={second} at={second}>{first === "circles" ? <CirclePage id={second} /> : <RoomPage id={second} />}</Practice>
  if (first === "circles") return second ? <CirclePage key={second} id={second} /> : <Circles tab="pacts" />
  if (first === "rooms") return <Circles tab="rooms" />
  if (first === "invitations") return <Circles tab="invitations" />
  if (first === "room" && second) return <RoomPage key={second} id={second} />
  if (first === "records") {
    const tab = RECORDS.find((one) => one === (second ?? "history"))
    return tab ? <Records tab={tab} picked={third} /> : <Nowhere />
  }
  if (Object.hasOwn(MOVED, first)) return <Moved to={MOVED[first]! + (second && PICKS.includes(first) ? `/${encodeURIComponent(second)}` : "")} />
  if (first === "settings") {
    if (second === "passport") return <Passport />
    if (second === "limits") return <Limits />
    if (second === "mac") return <Pairings tab={third === "browsers" ? "browsers" : "machines"} />
    if (second === "update") return <Settings update={third ?? true} />
    if (second === "remembers" || second === "learnings") return <Moved to={LEARNINGS} />
    return isSection(second) ? <Settings section={second} /> : <Nowhere />
  }
  if (first === "screen") return <YourMac key={second} mac={second} />
  return <Nowhere />
}

export function App() {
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
  return <Inside lost={line === "coming back"} />
}

function useLookAgain() {
  const ais = useView("ais")
  const unready = !!ais && (ais.some((ai) => ai.state === "signed out" || ai.state === "at its limit") || !ais.some((ai) => ai.state === "in use" || ai.state === "ready"))
  useEffect(() => {
    if (!unready) return
    let looking = false
    const look = () => {
      if (looking || document.visibilityState !== "visible") return
      looking = true
      void send("look", {}).catch(() => {}).finally(() => (looking = false))
    }
    document.addEventListener("visibilitychange", look)
    addEventListener("focus", look)
    return () => (document.removeEventListener("visibilitychange", look), removeEventListener("focus", look))
  }, [unready])
}

function Inside({ lost }: { lost: boolean }) {
  const path = usePath()
  useLook()
  useLookAgain()
  const me = useView("me")
  const avatar = me?.avatar
  useEffect(() => {
    if (avatar) document.documentElement.dataset.kind = avatar
  }, [avatar])
  useEffect(() => {
    if (!inApp) return
    document.documentElement.toggleAttribute("data-app", true)
    const drag = (event: PointerEvent) => {
      if (event.clientY < 28 && event.button === 0 && !(event.target as Element).closest("a, button, input, textarea, .home")) tell({ drag: true })
    }
    addEventListener("pointerdown", drag)
    const stop = hear((message) => "go" in message && go(message.go))
    return () => (removeEventListener("pointerdown", drag), stop())
  }, [])
  useEffect(() => tell({ at: path }), [path])
  const updating = useUpdating()
  const none = useNoMac()
  const gone = (lost || none) && (
    <p className="away gel" role="status">
      {none ? `Offline${none.at ? ` · ${day(none.at)}, ${time(none.at)}` : ""}` : updating ? `${UPDATING} This page comes back by itself.` : `${away() ? "Your Mac can’t be reached. What you see is old." : "Pact can’t be reached. What you see is as it was."} Trying again.`}
    </p>
  )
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
      <Rail path={path} />
      <main>
        {!none && !(lost && updating) && <ClosingAsk />}
        <CallKeeper />
        <Caught key={pageOf(path)} at={path}>{route(path)}</Caught>
      </main>
      {gone}
    </>
  )
}
