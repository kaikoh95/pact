// What is around Pact's pages in the portal: getting paired, which Mac, and what to say when it can't be shown.
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react"
import { pair, type Paired } from "../../../sealed/src/browser.ts"
import { readCode } from "../../../sealed/src/seal.ts"
import { forget, keep, kept } from "../../../sealed/src/keep.ts"
import { words as list } from "../../../sealed/src/words.ts"
import { App } from "../app/app.tsx"
import { CopyLink } from "../app/pair.tsx"
import { useSlow, useView } from "../line.ts"
import { Loading } from "../look/button.tsx"
import { Icon } from "../look/icon.tsx"
import { Logo } from "../look/logo.tsx"
import { Menu } from "../look/menu.tsx"
import { nameOfThis } from "./name.ts"
import { Second } from "./second.tsx"
import { Friend } from "./friend.tsx"
import { enter } from "./way.ts"

const CHOSEN = "pact.mac"
const NAMES = "pact.names"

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

function Alone({ title, children }: { title: string; children?: ReactNode }) {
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
    <Alone title="You’re invited to a circle">
      <p>Pact is an app that does things on your Mac for you, and asks before it pays or sends.</p>
      <p>Open it in Pact on a Mac: Circles, then “I have an invitation”, and paste the link there.</p>
      <CopyLink link={`${location.origin}/#join=${code}`} />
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
          <a className="btn plain" href="/">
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
    if (me && meet) store(NAMES, JSON.stringify({ ...names(), [meet]: me.mac.name }))
  }, [me?.mac.name])
  return slow ? (
    <p className="away gel" role="status">
      Your Mac hasn’t answered yet.
    </p>
  ) : null
}

function WhichMac({ macs, chosen }: { macs: Paired[]; chosen: Paired }) {
  const me = useView("me")
  const known = { ...Object.fromEntries(macs.flatMap((mac) => (mac.as ? [[mac.meet, `${mac.of}’s Mac`]] : []))), ...names(), ...(me && { [chosen.meet]: me.mac.name }) }
  const items = macs.map((mac, i) => ({ id: mac.meet, label: known[mac.meet] ?? `Mac ${i + 1}`, checked: mac.meet === chosen.meet }))
  return (
    <Menu
      className="which-mac"
      label={`Which Mac: ${items.find((item) => item.checked)!.label}`}
      button={<Icon name="laptop" size={19} />}
      items={items}
      onPick={(meet) => {
        store(CHOSEN, meet)
        location.assign("/")
      }}
    />
  )
}

let session: ReturnType<typeof enter> | undefined

function Through({ mac, macs, removed }: { mac: Paired; macs: Paired[]; removed: () => void }) {
  session ??= enter(mac)
  const there = useSyncExternalStore(session.watch, session.there)
  const seen = useRef(false)
  seen.current ||= there === "here"
  useEffect(() => {
    if (there === "removed") void forget(mac.meet).then(removed)
  }, [there])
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
  return (
    <>
      {mac.as === "friend" ? <Friend of={mac.of} extra={macs.length > 1 && <WhichMac macs={macs} chosen={mac} />} /> : mac.as === "second" ? <Second extra={macs.length > 1 && <WhichMac macs={macs} chosen={mac} />} of={mac.of} /> : <App extra={macs.length > 1 && <WhichMac macs={macs} chosen={mac} />} />}
      <Notes />
    </>
  )
}

export function Portal({ code }: { code: string | undefined }) {
  const [macs, setMacs] = useState<Paired[]>()
  const [pairing, setPairing] = useState(code !== undefined)
  const [gone, setGone] = useState<false | "mine" | "visit">(false)
  useEffect(() => {
    if (!pairing) void kept().then(setMacs, () => setMacs([]))
  }, [pairing])
  if (pairing) {
    return (
      <Pairing
        code={code!}
        done={(mac) => {
          store(CHOSEN, mac.meet)
          // A page that already has a line starts over, on the new one.
          if (session) location.assign("/")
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
        <p>To use it again, pair it from your Mac.</p>
        <p>
          <a className="btn plain" href="/">
            Carry on
          </a>
        </p>
      </Alone>
    )
  }
  if (!macs) return <Loading />
  if (!macs.length) {
    return (
      <Alone title="No Mac is paired with this browser">
        <p>Pact works on your Mac. To use it here, press “Pair a phone” on your Mac and scan the code.</p>
        <p>
          <a className="btn go" href="https://pact-landing.kaikoh.io/">
            What Pact is
          </a>
        </p>
      </Alone>
    )
  }
  const mac = macs.find((one) => one.meet === stored(CHOSEN)) ?? macs[0]!
  return <Through mac={mac} macs={macs} removed={() => setGone(mac.as === "friend" ? "visit" : "mine")} />
}
