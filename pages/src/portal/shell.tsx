import { limits, shown } from "../../../engine/src/limits.ts"
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react"
import { listed, pair, type Paired } from "../../../sealed/src/browser.ts"
import { readCode } from "../../../sealed/src/seal.ts"
import { forget, idOf, keep, kept, keptAsFriend, signedIn } from "../../../sealed/src/keep.ts"
import { words as list } from "../../../sealed/src/words.ts"
import { App } from "../app/app.tsx"
import { tellTheirs, type Theirs } from "../app/circle-news.tsx"
import { useTitle } from "../app/page.tsx"
import { openPair, Scan } from "../app/devices.tsx"
import { CopyLink } from "../app/pair.tsx"
import { RELEASE, VersionLine } from "../app/version.tsx"
import { useSlow, useView, noMac, useNoMac } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Button, Loading, Problem } from "../look/button.tsx"
import { Logo } from "../look/logo.tsx"
import { usePhone } from "../look/narrow.ts"
import { addMac, adding, addingDone, config, enterMac, finish, link, macs as findMacs, signOut, start, sync, type Returned } from "./account.ts"
import { nameOfThis } from "./name.ts"
import { Second } from "./second.tsx"
import { Friend } from "./friend.tsx"
import { named, own, tellOwn } from "./own.ts"
import { firstViews, forgetLast, keepLast, last } from "./last.ts"
import { enter } from "./way.ts"
import { nextOwn } from "./which.ts"

const CHOSEN = "pact.mac"
const HOME = import.meta.env.BASE_URL

let onAccount: ReadonlySet<string> = new Set()
let bringing: Promise<Paired[] | undefined> | undefined
// One at a time: two at once would each pair this browser with the same new Mac.
const bring = () => (bringing ??= bringAll().finally(() => (bringing = undefined)))
async function bringAll(): Promise<Paired[] | undefined> {
  const here = await findMacs()
  onAccount = new Set(here?.map((mac) => mac.meet))
  if (!here) return
  for (const mac of here) await named(mac.meet, mac.name)
  const have = new Set((await kept()).map((mac) => mac.meet))
  const let_ = await Promise.all(here.filter((mac) => !have.has(mac.meet)).map((mac) => enterMac(mac).catch(() => undefined)))
  return let_.filter((mac) => mac !== undefined)
}

/** Where in Pact this page is, without the portal's own path. */
const inside = () => `/${location.pathname.slice(HOME.length)}`
export const choose = (meet: string) => store(CHOSEN, meet)
const all = async (): Promise<Paired[]> => [...(await kept()), ...(await keptAsFriend().catch(() => []))]

const stored = (key: string) => {
  try {
    return localStorage.getItem(key) ?? undefined
  } catch {
    return undefined
  }
}
const store = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value)
  } catch {
  }
}
// Another Mac this browser is at only for its screen or its lock. The Mac it chose stays chosen.
const VISIT = "pact.visit"
const visit = (): { meet: string; from: string } | undefined => {
  try {
    return (JSON.parse(sessionStorage.getItem(VISIT) ?? "null") as { meet: string; from: string } | null) ?? undefined
  } catch {
    return undefined
  }
}
const setVisit = (to: { meet: string; from: string } | undefined) => {
  try {
    if (to) sessionStorage.setItem(VISIT, JSON.stringify(to))
    else sessionStorage.removeItem(VISIT)
  } catch {
  }
}
const TRIED = "pact.tried"
const tried = (): string[] => {
  try {
    return JSON.parse(sessionStorage.getItem(TRIED) ?? "[]") as string[]
  } catch {
    return []
  }
}
const setTried = (meets: string[]) => {
  try {
    if (meets.length) sessionStorage.setItem(TRIED, JSON.stringify(meets))
    else sessionStorage.removeItem(TRIED)
  } catch {
  }
}
// The page's own buttons outlive the first render they were made in, so they call what is current here.
const account: { out?: (() => void) | undefined; macs: Paired[] } = { macs: [] }

export function Alone({ title, children }: { title: string; children?: ReactNode }) {
  useTitle(title)
  return (
    <main className="alone">
      <Logo />
      <h1>{title}</h1>
      {children}
    </main>
  )
}

export function Invitation({ code }: { code: string }) {
  if (!readCode(code)) {
    return (
      <Alone title="That isn’t an invitation from Pact">
        <p>Ask whoever sent it for the whole link.</p>
      </Alone>
    )
  }
  return (
    <Alone title="You’re invited to a room">
      <p>Pact is an app that does things on your Mac for you, and asks before it pays or sends.</p>
      <p>Open it in Pact on a Mac: Circles, Invitations, then “I have a link”, and paste it there.</p>
      <CopyLink link={`${location.origin}${HOME}#join=${code}`} />
      <p>It works once.</p>
      <p>Get Pact</p>
    </Alone>
  )
}

function Pairing({ code, done }: { code: string; done: (mac: Paired) => void }) {
  const [words, setWords] = useState<string[]>()
  const [why, setWhy] = useState<string>()
  const begun = useRef(false)
  useEffect(() => {
    if (begun.current) return
    begun.current = true
    pair(location.origin, code, { name: nameOfThis() }, { words: (three) => setWords(three.map((i) => list[i]!)) })
      .then(async (mac) => {
        await keep(mac)
        done(mac)
      })
      .catch((error: Error) => setWhy(error.message))
  }, [])
  if (why) {
    return (
      <Alone title="This didn’t pair">
        <p role="alert">{why}</p>
        <p>
          <a className="btn plain" href={HOME}>
            Carry on
          </a>
        </p>
      </Alone>
    )
  }
  return (
    <Alone title={words ? "Check the three words" : "Reaching your Mac"}>
      {words ? (
        <>
          <p className="words" role="status">
            {words.map((word, i) => (
              <span key={i}>{word}</span>
            ))}
          </p>
          <p>Your Mac shows three words too. If they are the same, press “They match” there.</p>
        </>
      ) : (
        <Loading />
      )}
    </Alone>
  )
}

function Notes() {
  const slow = useSlow()
  return slow ? (
    <p className="away gel" role="status">
      Your Mac hasn’t answered yet.
    </p>
  ) : null
}

const open = (mac: Paired) => () => (choose(idOf(mac)), location.assign(HOME))

/** Other people's Macs this browser can open are told through the avatar circle's list: a job a friend let it into, and a Mac it says a second yes for. */
function TheirMacs({ friends, seconds, circle }: { friends: Paired[]; seconds: Paired[]; circle: boolean }) {
  const [letIn, setLetIn] = useState<Paired[]>([])
  useEffect(() => {
    if (!friends.length) return
    let over = false, last = 0
    const look = () => {
      if (document.visibilityState === "hidden" || Date.now() - last < 30_000) return
      last = Date.now()
      void Promise.all(friends.map((mac) => listed(mac).then((yes) => (yes ? mac : undefined)))).then((found) => { if (!over) setLetIn(found.filter((mac) => mac !== undefined)) })
    }
    look()
    document.addEventListener("visibilitychange", look)
    return () => {
      over = true
      document.removeEventListener("visibilitychange", look)
    }
  }, [])
  useEffect(() => {
    if (!circle) return
    tellTheirs([
      ...letIn.map((mac): Theirs => ({ id: idOf(mac), name: mac.of || "Someone", open: open(mac) })),
      ...seconds.map((mac): Theirs => ({ id: idOf(mac), name: mac.of || "Someone", second: true, open: open(mac) })),
    ])
    return () => tellTheirs([])
  }, [circle, letIn])
  const first = letIn[0]
  if (!first || circle) return null
  return (
    <p className="away gel let-in" role="status">
      {first.of || "Someone"} let you into a job.{" "}
      <button type="button" className="link" onClick={open(first)}>
        Open it
      </button>
    </p>
  )
}

let session: ReturnType<typeof enter> | undefined
let answered = false
export function takeBack<T>(back: T | undefined): T | undefined {
  const came = answered ? undefined : back
  answered = true
  return came
}
const added = adding("linked")

const isOwn = (mac: Paired) => !mac.as && !mac.known

/** Keeps what the Mac calls itself, for when this browser talks to another one. */
function Name({ meet }: { meet: string }) {
  const name = useView("me")?.mac.name
  useEffect(() => {
    if (name) void named(meet, name).catch(() => {})
  }, [name])
  return null
}

function Through({ mac, macs, more, removed, out, add }: { mac: Paired; macs: Paired[]; more: () => Promise<void>; removed: () => void; out?: (() => void) | undefined; add?: (() => void) | undefined }) {
  account.out = out
  account.macs = macs
  session ??= enter(mac, {
    own,
    direct: (meet) => (account.macs.some((one) => isOwn(one) && one.meet === meet && one.meet !== mac.meet) ? (path) => (setVisit({ meet, from: location.pathname }), location.assign(HOME.replace(/\/$/, "") + path)) : undefined),
    back: () => {
      const from = visit()?.from
      return from === undefined ? undefined : () => (setVisit(undefined), location.assign(from))
    },
    ...(out ? { signOut: () => account.out?.() } : { signIn: start }),
  })
  const there = useSyncExternalStore(session.watch, session.there)
  const offline = useNoMac()
  const seen = useRef(false)
  seen.current ||= there === "here"
  // Without a choice kept, a Mac that joins later could be the first of the list at the next visit.
  useEffect(() => {
    if (stored(CHOSEN) === undefined && isOwn(mac)) choose(mac.meet)
  }, [])
  useEffect(() => {
    if (isOwn(mac)) void tellOwn(macs.filter((one) => isOwn(one) && one.meet !== mac.meet), onAccount)
  }, [macs])
  useEffect(() => {
    if (!isOwn(mac)) return
    let last = Date.now()
    const look = () => {
      if (document.visibilityState === "hidden" || Date.now() - last < 10_000) return
      last = Date.now()
      void more().catch(() => {})
    }
    document.addEventListener("visibilitychange", look)
    return () => document.removeEventListener("visibilitychange", look)
  }, [])
  // A Mac that is off is no reason to wait: the person's next Mac that is on takes its place by itself, and with none on
  // the page opens all the same, with what this browser saw last.
  useEffect(() => {
    if (!isOwn(mac)) return
    if (there === "here") {
      setTried([])
      noMac(false)
      return keepLast(mac.meet)
    }
    if (there !== "away" && there !== "gone") return
    let over = false, timer: ReturnType<typeof setTimeout> | undefined
    const look = async (): Promise<void> => {
      const others = macs.filter((one) => isOwn(one) && one.meet !== mac.meet)
      if (there === "away") {
        await more().catch(() => {})
        await tellOwn(others, onAccount).catch(() => {})
      }
      if (over) return
      const on = there === "away" ? own.list().filter((one) => one.reach === "here").map((one) => one.meet) : []
      const next = nextOwn(on, mac.meet, tried())
      const hop = () => {
        if (document.activeElement?.matches("input, textarea")) return void (timer = setTimeout(hop, 5000))
        setTried([...tried(), mac.meet])
        setVisit(undefined)
        choose(next!)
        location.assign(HOME.replace(/\/$/, "") + inside())
      }
      if (next) return seen.current ? void (timer = setTimeout(hop, 5000)) : hop()
      const saw = last(), known = saw && macs.some((one) => one.meet === saw.meet)
      const names = [mac, ...others].map((one) => ({ meet: one.meet, name: one.name ?? "Your Mac" }))
      noMac(true, known ? saw : { at: 0, views: firstViews(names) })
      // Each was tried by now. One that is back on is gone to at once.
      setTried([])
      timer = setTimeout(() => void look(), 5000)
    }
    void look()
    return () => {
      over = true
      clearTimeout(timer)
    }
  }, [there])
  useEffect(() => {
    if (there === "removed" && !mac.known) void forget(mac.meet).then(() => (forgetLast(), removed()))
  }, [there])
  if (there === "removed" && mac.known) {
    const mine = macs.find((one) => !one.as) ?? macs.find((one) => !one.known)
    return (
      <Alone title={seen.current ? "Your visit is over" : mac.of ? `${mac.of} hasn’t let you in right now` : "Nobody has let you in right now"}>
        <p>You are in {mac.of ? `${mac.of}’s` : "their"} Circle. When they let you into a job, look again here. Nothing is shared until then.</p>
        <Button look="go" onClick={() => location.assign(HOME)}>
          Look again
        </Button>
        {mine && (
          <Button look="plain" onClick={() => (store(CHOSEN, mine.meet), location.assign(HOME))}>
            {mine.as ? "Back to your second yes" : "Go to your Mac"}
          </Button>
        )}
        {!mine && add && (
          <Button look="plain" onClick={add}>
            Add a Mac
          </Button>
        )}
        {!mine && (
          <p>
            Want Pact for yourself? <a href={RELEASE}>Download Pact for Mac</a>
          </p>
        )}
        {out && (
          <Button look="quiet" onClick={out}>
            Sign out
          </Button>
        )}
      </Alone>
    )
  }
  if (there === "removed") return null
  const theirs = mac.as ? `${mac.of}’s Mac` : "Your Mac"
  if (!seen.current && !offline) {
    if (there === "away" && !isOwn(mac)) {
      return (
        <Alone title={mac.as ? `${mac.of}’s Mac is away` : "Your Mac is away"}>
          <p>Check that it is on and online. This page carries on by itself.</p>
        </Alone>
      )
    }
    return (
      <Alone title={there === "gone" ? `${theirs} can’t be reached` : `Looking for ${theirs.replace("Your", "your")}`}>
        {there === "gone" ? <p>Check that you are online. Pact is trying again.</p> : <Loading />}
      </Alone>
    )
  }
  const mine = macs.find((one) => !one.as && !one.known)
  const corner = mac.as && (
    <>
      {mine && (
        <Button look="quiet" onClick={open(mine)}>
          Back to your Pact
        </Button>
      )}
      {!mine && add && (
        <Button look="quiet" onClick={add}>
          Add a Mac
        </Button>
      )}
      {out && (
        <Button look="quiet" onClick={out}>
          Sign out
        </Button>
      )}
    </>
  )
  return (
    <>
      {mac.as === "friend" ? <Friend of={mac.of} extra={corner} /> : mac.as === "second" ? <Second extra={corner} of={mac.of} /> : <App />}
      <Notes />
      {isOwn(mac) && <Name meet={mac.meet} />}
      {!mac.known && <TheirMacs friends={macs.filter((one) => one.known)} seconds={mac.as ? [] : macs.filter((one) => one.as === "second" && !one.known)} circle={!mac.as} />}
    </>
  )
}

function LinkMac({ mac }: { mac: { meet: string; state: string; code: string } }) {
  const [done, setDone] = useState<boolean>()
  const [at, setAt] = useState("")
  const { busy, why, run } = useAction()
  useEffect(() => void config().then((project) => setAt(project?.name ?? "")), [])
  if (done) {
    return (
      <Alone title="This Mac is signed in">
        <p>Pact on your Mac now shows your account. You can close this page.</p>
        <p>
          <a className="btn plain" href={HOME}>
            Carry on
          </a>
        </p>
      </Alone>
    )
  }
  return (
    <Alone title={done === false ? "Your Mac isn’t reachable right now" : "Link this Mac?"}>
      <p>{done === false ? "Open Pact on it and press Sign in again." : `You signed in${at && ` on ${at}`}. Pact on your Mac is waiting to be signed in to the same account.`}</p>
      <Problem why={why} />
      {done === undefined && (
        <Button
          look="go"
          busy={busy}
          onClick={() =>
            void run(async () => {
              const handed = await link(mac)
              if (handed && adding(mac.meet)) {
                addingDone()
                store(CHOSEN, mac.meet)
                return location.assign(HOME)
              }
              setDone(handed)
            })
          }
        >
          Link this Mac
        </Button>
      )}
    </Alone>
  )
}

function SignIn({ why: first, gone, other }: { why?: string; gone?: boolean; other?: boolean | undefined }) {
  const [can, setCan] = useState<boolean>()
  const [at, setAt] = useState("")
  const [code, setCode] = useState(false)
  const { busy, why, run } = useAction()
  useEffect(() => void config().then((project) => (setAt(project?.name ?? ""), setCan(!!project))), [])
  if (can === undefined) return <Loading />
  const toOther = other && (
    <p>
      <a className="btn plain" href={HOME}>
        Go to your other Mac
      </a>
    </p>
  )
  const pairing = (
    <div className="scan-alone">
      <p>In Pact on your Mac, press “Add a device”. It shows a QR code.</p>
      <Scan use={openPair} />
    </div>
  )
  if (!can) {
    return (
      <Alone title={gone ? "This browser was removed" : "No Mac is paired with this browser"}>
        {toOther}
        {pairing}
        <p>
          <a className="btn go" href="/">
            What Pact is
          </a>
        </p>
        <p>
          Don’t have Pact on a Mac yet?{" "}
          <a href={RELEASE}>Download Pact for Mac</a>
        </p>
        <VersionLine />
      </Alone>
    )
  }
  return (
    <Alone title={gone ? "This browser was removed" : "Sign in to Pact"}>
      {toOther}
      <p>Sign in or create an account{at && ` on ${at}`}. You’ll return to Pact.</p>
      <Problem why={why ?? first} />
      <Button look="go" busy={busy} onClick={() => void run(start)}>
        {at ? `Continue with ${at}` : "Sign in"}
      </Button>
      {code ? (
        pairing
      ) : (
        <Button look="quiet" onClick={() => setCode(true)}>
          Pair with a code instead
        </Button>
      )}
      <p>
        Don’t have Pact on a Mac yet?{" "}
        <a href={RELEASE}>Download Pact for Mac</a>
      </p>
      <VersionLine />
    </Alone>
  )
}

function AddMac({ back }: { back: () => void }) {
  const [code, setCode] = useState<string | null>()
  const [turn, setTurn] = useState(0)
  const phone = usePhone()
  useEffect(() => {
    setCode(undefined)
    return addMac((shown) => setCode(shown ?? null))
  }, [turn])
  return (
    <Alone title="Add a Mac">
      {code ? (
        <>
          <p>Open Pact on your Mac and type this code.</p>
          <p className="words add-code" role="status">
            {code}
          </p>
          <p>It works once, for {shown(limits.relay.signInMinutes)} minutes. Keep this page open: it carries on by itself.</p>
        </>
      ) : code === null ? (
        <>
          <p role="alert">That code has ended, or Pact couldn’t get one. Check that you are online.</p>
          <Button look="go" onClick={() => setTurn(turn + 1)}>
            Get a new code
          </Button>
        </>
      ) : (
        <Loading />
      )}
      {phone ? (
        <p>Get Pact on your Mac: open this page there.</p>
      ) : (
        <p>
          No Pact on that Mac yet? <a className="link" href={RELEASE}>Download Pact for Mac</a>
        </p>
      )}
      <Button look="quiet" onClick={back}>
        Back
      </Button>
      <VersionLine />
    </Alone>
  )
}

function NoMac({ why, look, add, out }: { why?: string; look: () => void; add: () => void; out: () => void }) {
  return (
    <Alone title="Your Mac isn’t reachable right now">
      <p>Add a Mac to your account here. If you already added one, open Pact on it and look again.</p>
      <Problem why={why} />
      <Button look="go" onClick={add}>
        Add a Mac
      </Button>
      <Button look="plain" onClick={look}>
        Look again
      </Button>
      <p>
        No Mac yet? <a className="link" href={RELEASE}>Get Pact for your Mac</a>, then add it here.
      </p>
      <Button look="quiet" onClick={out}>
        Sign out
      </Button>
    </Alone>
  )
}

export function Portal({ code, back }: { code: string | undefined; back?: Returned }) {
  const [macs, setMacs] = useState<Paired[]>()
  const [pairing, setPairing] = useState(code !== undefined)
  const [gone, setGone] = useState<false | "mine" | "visit">(false)
  const [account, setAccount] = useState<{ name: string } | null>()
  const [looked, setLooked] = useState(false)
  const [why, setWhy] = useState<string>()
  const [add, setAdd] = useState(false)
  const at = useRef<string>(undefined)
  const linking = back && "mac" in back ? back.mac : undefined
  useEffect(() => {
    if (pairing || linking) return
    let over = false
    void (async () => {
      const mine = await all().catch(() => [] as Paired[])
      let who = await signedIn().catch(() => undefined)
      const came = takeBack(back)
      if (came && "code" in came) who = await finish(came).catch((error: Error) => (setWhy(error.message), who))
      else if (came && !who) setWhy("Signing in didn’t finish. Try again.")
      if (over) return
      setMacs(mine)
      setAccount(who ?? null)
    })()
    return () => void (over = true)
  }, [pairing])
  const look = (times = 1) => {
    setLooked(false)
    setWhy(undefined)
    void (async () => {
      await sync().catch(() => {})
      setMacs(await all())
      for (let n = 0; n < times; n++) {
        if (n) await new Promise((wait) => setTimeout(wait, 2000))
        const here = await bring()
        if (here === undefined) return setAccount(null)
        setMacs(await all())
        if (here.length) return
      }
      if (times > 1) setWhy("That Mac didn’t link. Pact on it says why. Then add it again.")
    })()
      .catch((error: Error) => setWhy(error.message))
      .finally(() => setLooked(true))
  }
  useEffect(() => {
    if (account) look(added ? 10 : 1)
  }, [account])
  if (linking) return <LinkMac mac={linking} />
  if (pairing) {
    return (
      <Pairing
        code={code!}
        done={(mac) => {
          store(CHOSEN, mac.meet)
          if (session) location.assign(HOME)
          else setPairing(false)
        }}
      />
    )
  }
  if (gone === "visit") {
    return (
      <Alone title="Your visit is over">
        <p>To come back, ask for a new code.</p>
      </Alone>
    )
  }
  if (gone) return <SignIn gone other={macs?.some((one) => idOf(one) !== at.current && !one.as && !one.known)} />
  if (!macs || account === undefined) return <Loading />
  const out = () => void signOut().finally(() => (forgetLast(), location.assign(HOME)))
  if (account && add) return <AddMac back={() => setAdd(false)} />
  if (account && !looked && (added || !macs.length)) {
    return (
      <Alone title="Looking for your Mac">
        <Loading />
      </Alone>
    )
  }
  if (!macs.length) {
    if (!account) return <SignIn why={why} />
    return <NoMac why={why} look={() => look()} add={() => setAdd(true)} out={out} />
  }
  // Kept while the page is open: a Mac that joins the list must not take the place of the one it talks to.
  const mac = macs.find((one) => idOf(one) === (at.current ?? visit()?.meet ?? stored(CHOSEN))) ?? macs.find((one) => !one.known) ?? macs[0]!
  at.current = idOf(mac)
  // A browser that came in by signing in and was removed at the Mac is signed out here too, so that it doesn't walk back in by itself.
  const removed = () => void (mac.account ? signOut().catch(() => {}) : Promise.resolve()).then(() => setGone(mac.as === "friend" ? "visit" : "mine"))
  return <Through mac={mac} macs={macs} more={async () => (await bring(), setMacs(await all()))} removed={removed} out={account ? out : undefined} add={account ? () => setAdd(true) : undefined} />
}
