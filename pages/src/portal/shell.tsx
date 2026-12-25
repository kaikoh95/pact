// What is around Pact's pages in the portal: getting paired, which Mac, and what to say when it can't be shown.
import { limits, shown } from "../../../engine/src/limits.ts"
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react"
import { listed, pair, type Paired } from "../../../sealed/src/browser.ts"
import { readCode } from "../../../sealed/src/seal.ts"
import { forget, idOf, keep, kept, keptAsFriend, signedIn } from "../../../sealed/src/keep.ts"
import { words as list } from "../../../sealed/src/words.ts"
import { App } from "../app/app.tsx"
import { CopyLink } from "../app/pair.tsx"
import { RELEASE, VersionLine } from "../app/version.tsx"
import { send, useSlow, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Button, Loading, Problem } from "../look/button.tsx"
import { Icon } from "../look/icon.tsx"
import { Logo } from "../look/logo.tsx"
import { Menu, type MenuItem } from "../look/menu.tsx"
import { usePhone } from "../look/narrow.ts"
import { addMac, adding, addingDone, config, enterMac, finish, link, macs as findMacs, signOut, start, sync, type Returned } from "./account.ts"
import { nameOfThis } from "./name.ts"
import { Second } from "./second.tsx"
import { Friend } from "./friend.tsx"
import { enter } from "./way.ts"

const CHOSEN = "pact.mac"
const HOME = import.meta.env.BASE_URL // "/portal/": "/" is the landing page
const OUT = "sign out", ADD = "add a mac" // in the menu of Macs, which no meeting point is called

/** Lets this signed-in browser in to each of its account's Macs that is here now and that it doesn't reach yet. Nothing: it isn't signed in any more. */
async function bring(): Promise<Paired[] | undefined> {
  const here = await findMacs()
  if (!here) return
  const have = new Set((await kept()).map((mac) => mac.meet))
  const let_ = await Promise.all(here.filter((mac) => !have.has(mac.meet)).map((mac) => enterMac(mac).catch(() => undefined)))
  // Each Mac said what it is called, which is what a choice between several is made by.
  store(NAMES, JSON.stringify({ ...Object.fromEntries(here.map((mac) => [mac.meet, mac.name])), ...names() }))
  return let_.filter((mac) => mac !== undefined)
}
const NAMES = "pact.names"

/** The Mac this browser shows from now on: by its meeting point, or as a friend's pairing is named. */
export const choose = (meet: string) => store(CHOSEN, meet)
/** Every pairing this browser keeps: the Macs it is paired with, then those it is only a friend at. */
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
    // Without storage the first Mac is shown each time.
  }
}
const names = (): Record<string, string> => JSON.parse(stored(NAMES) ?? "{}")

export function Alone({ title, children }: { title: string; children?: ReactNode }) {
  useEffect(() => {
    document.title = `${title} · Pact`
  }, [title])
  return (
    <main className="alone">
      <Logo />
      <h1>{title}</h1>
      {children}
    </main>
  )
}

/** What an invitation's link shows in a browser. It opens no line and keeps nothing: the code is only here, to be copied. */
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
      <p>Open it in Pact on a Mac: Circle, then “I have an invitation”, and paste the link there.</p>
      <CopyLink link={`${location.origin}${HOME}#join=${code}`} />
      <p>It works once.</p>
      <p>Get Pact</p>
    </Alone>
  )
}

/** Both screens show the same three words, and the person says on the Mac whether they are. */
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

/** Over every page: what is true of the Mac just now. */
function Notes() {
  const me = useView("me")
  const slow = useSlow()
  // The Mac's name is known only once it has been reached. It is what a choice between several is made by.
  useEffect(() => {
    const meet = stored(CHOSEN)
    if (me?.mac && meet) store(NAMES, JSON.stringify({ ...names(), [meet]: me.mac.name })) // a friend is told no Mac's name
  }, [me?.mac?.name])
  return slow ? (
    <p className="away gel" role="status">
      Your Mac hasn’t answered yet.
    </p>
  ) : null
}

function WhichMac({ macs, chosen, out, add }: { macs: Paired[]; chosen: Paired; out?: (() => void) | undefined; add?: (() => void) | undefined }) {
  const me = useView("me")
  // One Mac can be there twice: to say a second yes for its person, and as their friend, who is let into a job.
  const known = { ...names(), ...(me?.mac && { [idOf(chosen)]: me.mac.name }), ...Object.fromEntries(macs.flatMap((mac) => (mac.as ? [[idOf(mac), mac.known ? `${mac.of || "Someone"}’s job` : `${mac.of}’s Mac`]] : []))) }
  const items: MenuItem[] = [...macs.map((mac, i) => ({ id: idOf(mac), label: known[idOf(mac)] ?? `Mac ${i + 1}`, checked: idOf(mac) === idOf(chosen) })), ...(add ? [{ id: ADD, label: "Add a Mac" }] : []), ...(out ? [{ id: OUT, label: "Sign out of this browser" }] : [])]
  return (
    <Menu
      className="which-mac"
      label={`Which Mac: ${items.find((item) => item.checked)!.label}`}
      button={<Icon name="laptop" size={19} />}
      items={items}
      onPick={(meet) => {
        if (meet === OUT) return out!()
        if (meet === ADD) return add!()
        store(CHOSEN, meet)
        location.assign(HOME)
      }}
    />
  )
}

/** Over their own pages: a friend has let them into a job. Each friend's Mac is asked once when the page opens, and
 *  again when it is looked at after a while. Only its meeting point hears of it. */
function LetIn({ friends }: { friends: Paired[] }) {
  const [open, setOpen] = useState<Paired>()
  useEffect(() => {
    if (!friends.length) return
    let over = false, last = 0
    const look = () => {
      if (document.visibilityState === "hidden" || Date.now() - last < 30_000) return
      last = Date.now()
      void Promise.all(friends.map((mac) => listed(mac).then((yes) => (yes ? mac : undefined)))).then((found) => { if (!over) setOpen(found.find((mac) => mac !== undefined)) })
    }
    look()
    document.addEventListener("visibilitychange", look)
    return () => {
      over = true
      document.removeEventListener("visibilitychange", look)
    }
  }, [])
  if (!open) return null
  return (
    <p className="away gel let-in" role="status">
      {open.of || "Someone"} let you into a job.{" "}
      <button type="button" className="link" onClick={() => (choose(idOf(open)), location.assign(HOME))}>
        Open it
      </button>
    </p>
  )
}

let session: ReturnType<typeof enter> | undefined
let answered = false // what came back from signing in has been used
/** What came back from signing in, for whichever page takes it first. It counts once. */
export function takeBack<T>(back: T | undefined): T | undefined {
  const came = answered ? undefined : back
  answered = true
  return came
}
const added = adding("linked") // this tab has just handed a Mac its sign-in, so that Mac is about to be here

function Through({ mac, macs, removed, out, add }: { mac: Paired; macs: Paired[]; removed: () => void; out?: (() => void) | undefined; add?: (() => void) | undefined }) {
  session ??= enter(mac)
  const there = useSyncExternalStore(session.watch, session.there)
  const seen = useRef(false)
  seen.current ||= there === "here"
  useEffect(() => {
    // A friend who accepted an invitation keeps their keys: that Mac turns them away between visits, and that is no removal.
    if (there === "removed" && !mac.known) void forget(mac.meet).then(removed)
  }, [there])
  if (there === "removed" && mac.known) {
    const mine = macs.find((one) => !one.as) ?? macs.find((one) => !one.known) // their own Mac, or the one they say a second yes for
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
  // With no page from before there is nothing to keep, so it says where things are.
  if (!seen.current) {
    if (there === "away") {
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
  // Signed in, the menu is always there: it is where this browser signs out.
  const which = (macs.length > 1 || out) && <WhichMac macs={macs} chosen={mac} out={out} add={add} />
  return (
    <>
      {mac.as === "friend" ? <Friend of={mac.of} extra={which} /> : mac.as === "second" ? <Second extra={which} of={mac.of} /> : <App extra={which} />}
      <Notes />
      {!mac.known && <LetIn friends={macs.filter((one) => one.known)} />}
    </>
  )
}

/** A Mac asked to sign in, and the person did, here. One press hands the answer to that Mac, which alone can use it. */
function LinkMac({ mac }: { mac: { meet: string; state: string; code: string } }) {
  const [done, setDone] = useState<boolean>()
  const [at, setAt] = useState("") // what the sign-in is called, if the portal says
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
              // Begun here with "Add a Mac": straight on to that Mac, which is found as soon as it has signed in.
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

/** The first thing a browser with no Mac sees: sign in, or pair with a code instead. */
function SignIn({ why: first }: { why?: string }) {
  const [can, setCan] = useState<boolean>()
  const [at, setAt] = useState("")
  const [code, setCode] = useState(false)
  const { busy, why, run } = useAction()
  useEffect(() => void config().then((project) => (setAt(project?.name ?? ""), setCan(!!project))), [])
  if (can === undefined) return <Loading />
  const pairing = <p>On your Mac, open Pact and press “Pair a phone or browser”. Scan the code with this phone, or copy its link and open it here.</p>
  if (!can) {
    return (
      <Alone title="No Mac is paired with this browser">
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
    <Alone title="Sign in to Pact">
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

/** Linking a Mac, begun here: a code to type in Pact on that Mac. The rest happens in this tab. */
function AddMac({ back }: { back: () => void }) {
  const [code, setCode] = useState<string | null>() // null: it has ended, or none came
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
      {/* A phone can't put Pact on a Mac: there the download is said, not offered. */}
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

/** Signed in, and none of the account's Macs is here now. The portal keeps no list, so it can't tell a Mac that is off from none at all. */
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
  // Signing in: whether this browser is, and whether its account's Macs have been looked for.
  const [account, setAccount] = useState<{ name: string } | null>()
  const [looked, setLooked] = useState(false)
  const [why, setWhy] = useState<string>()
  const [add, setAdd] = useState(false) // "Add a Mac" is open
  const linking = back && "mac" in back ? back.mac : undefined
  useEffect(() => {
    if (pairing || linking) return
    let over = false
    void (async () => {
      const mine = await all().catch(() => [] as Paired[])
      let who = await signedIn().catch(() => undefined)
      // What came back from signing in counts once.
      const came = takeBack(back)
      if (came && "code" in came) who = await finish(came).catch((error: Error) => (setWhy(error.message), who))
      else if (came && !who) setWhy("Signing in didn’t finish. Try again.")
      if (over) return
      setMacs(mine)
      setAccount(who ?? null)
    })()
    return () => void (over = true)
  }, [pairing])
  // Signed in: each of the account's Macs that is here now and that this browser doesn't reach yet lets it in.
  // times: a Mac that was just handed its sign-in takes a moment to be here, so it is looked for more than once.
  const look = (times = 1) => {
    setLooked(false)
    setWhy(undefined)
    void (async () => {
      // Whoever invited this account: this browser leaves its keys for their Macs, and keeps the way to those that let it in.
      await sync().catch(() => {})
      setMacs(await all())
      for (let n = 0; n < times; n++) {
        if (n) await new Promise((wait) => setTimeout(wait, 2000))
        const here = await bring()
        if (here === undefined) return setAccount(null)
        if (here.length) return setMacs(await all())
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
          // A page that already has a line starts over, on the new one.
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
  if (gone) {
    return (
      <Alone title="This Mac removed this browser">
        <p>To use it again, sign in or pair it from your Mac.</p>
        <p>
          <a className="btn plain" href={HOME}>
            Carry on
          </a>
        </p>
      </Alone>
    )
  }
  if (!macs || account === undefined) return <Loading />
  const out = () => void signOut().finally(() => location.assign(HOME))
  if (account && add) return <AddMac back={() => setAdd(false)} />
  // Also with another Mac already here: the one just added is waited for, so that the page opens on it.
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
  // Their own Mac first: a Mac they are only a friend at shows nothing between visits.
  const mac = macs.find((one) => idOf(one) === stored(CHOSEN)) ?? macs.find((one) => !one.known) ?? macs[0]!
  // A browser that came in by signing in and was removed at the Mac is signed out here too, so that it doesn't walk back in by itself.
  const removed = () => void (mac.account ? signOut().catch(() => {}) : Promise.resolve()).then(() => setGone(mac.as === "friend" ? "visit" : "mine"))
  return <Through mac={mac} macs={macs} removed={removed} out={account ? out : undefined} add={account ? () => setAdd(true) : undefined} />
}
