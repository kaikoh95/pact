// The pages that a mailed invitation opens. Only the address it was sent to can accept: the person signs in, or makes
// an account, with that address. For a second yes one press does the rest, and no words are compared. A plain one is
// accepted in the same way, and makes its person a friend of whoever sent it: nothing is opened by that. For a circle the
// press gets the circle's real invitation from the inviting Mac, sealed to this browser, and it is then opened in Pact
// on the person's own Mac as any invitation is: with the three words, and the other side's yes.
import { useEffect, useState } from "react"
import { readCode } from "../../../sealed/src/seal.ts"
import { idOf, kept, signedIn } from "../../../sealed/src/keep.ts"
import { openInvitation, stepOf, TOKEN } from "../../../sealed/src/invited.ts"
import { joinLater } from "../app/join.tsx"
import { useAction } from "../look/action.ts"
import { Button, Loading, Problem } from "../look/button.tsx"
import { acceptCircle, acceptSecond, befriendWith, config, finish, forgetSealedTo, invited, macs as findMacs, mails, sealedTo, signOut, start, takeCircle, type Returned } from "./account.ts"
import { Alone, choose, takeBack } from "./shell.tsx"

const HOME = import.meta.env.BASE_URL
const RELEASE = "https://github.com/kaikoh95/pact/releases"
const TITLE = "You’re asked for a second yes"
const ABOUT = "Someone who uses Pact wants you to say yes as well before their Mac pays more than an amount they chose. Pact is an app that does things on a Mac and asks before it pays."

export function SecondInvite({ code, back }: { code: string; back?: Returned }) {
  // undefined: not known yet. null: signed out.
  const [account, setAccount] = useState<{ name: string } | null>()
  const [can, setCan] = useState<boolean>()
  const [at, setAt] = useState("") // what the sign-in is called, if the portal says
  const [end, setEnd] = useState<"other" | "over" | "away">()
  const { busy, why, run, say } = useAction()

  const accept = () =>
    void run(async () => {
      // Accepted, and then the Mac wasn't there to pair with: that part is tried again later, with the same link.
      const got = await acceptSecond(code).catch((error: Error) =>
        /away|offline|dropped/i.test(error.message) ? ("away" as const) : Promise.reject(/said no|used or is too old/.test(error.message) ? new Error("Their Mac didn’t let this browser in. Ask them to invite you again.") : error),
      )
      if (got === "signed out") return setAccount(null)
      if (got === "other" || got === "over" || got === "away") return setEnd(got)
      invited(null)
      choose(got.meet)
      location.assign(HOME) // their own page, from here on
    })

  useEffect(() => {
    let over = false
    void (async () => {
      const [mailed, project] = [await mails(), await config()]
      let who = await signedIn().catch(() => undefined)
      const came = takeBack(back)
      let fresh = false
      if (came && "code" in came) {
        const now = await finish(came).catch((error: Error) => void say(error.message))
        fresh = !!now
        who = now ?? who
      }
      if (over) return
      setAt(project?.name ?? "")
      setCan(mailed)
      setAccount(who ?? null)
      if (fresh && mailed) accept() // they pressed "Continue" to accept: back from signing in, it goes on by itself
    })()
    return () => void (over = true)
  }, [])

  if (!readCode(code)) {
    return (
      <Alone title="That isn’t an invitation from Pact">
        <p>Open the link in the email again, or ask whoever sent it to invite you again.</p>
      </Alone>
    )
  }
  if (can === undefined || account === undefined) return <Loading />
  if (!can) {
    return (
      <Alone title="Invitations by email aren’t available here">
        <p>Ask whoever sent it to invite you again.</p>
      </Alone>
    )
  }
  if (end === "over") {
    return (
      <Alone title="This invitation has ended">
        <p>It was used, taken back, or is more than 7 days old. Ask whoever sent it to invite you again.</p>
      </Alone>
    )
  }
  if (end === "other") {
    return (
      <Alone title="This invitation was sent to another address">
        <p>Sign in with that one.</p>
        <Problem why={why} />
        <Button look="go" busy={busy} onClick={() => void run(async () => (await signOut(), setEnd(undefined), setAccount(null)))}>
          Sign out
        </Button>
      </Alone>
    )
  }
  if (end === "away") {
    return (
      <Alone title="You accepted. Their Mac is away">
        <p>Nothing else is needed from you now. When their Mac is on and online, press Try again, or open the link in the email again. It works for 7 days.</p>
        <Problem why={why} />
        <Button look="go" busy={busy} onClick={accept}>
          Try again
        </Button>
      </Alone>
    )
  }
  return (
    <Alone title={TITLE}>
      <p>{ABOUT}</p>
      <p>{account ? `You’re signed in${account.name && ` as ${account.name}`}. Only the address the invitation was sent to can accept.` : `Sign in or create an account${at && ` on ${at}`} with the email address the invitation was sent to. Only that address can accept.`}</p>
      <Problem why={why} />
      {account ? (
        <Button look="go" busy={busy} onClick={accept}>
          Accept
        </Button>
      ) : (
        <Button look="go" busy={busy} onClick={() => void run(start)}>
          {at ? `Continue with ${at}` : "Sign in"}
        </Button>
      )}
      {account && (
        <Button look="quiet" onClick={() => void run(async () => (await signOut(), setAccount(null)))}>
          Sign out
        </Button>
      )}
    </Alone>
  )
}

const FRIEND = "You’re invited to Pact"
const FRIEND_ABOUT = "Someone who uses Pact invites you to be their friend there. A friend can be let in to watch or help with a job. Pact is an app that does things on a Mac and asks before it pays."

/** A plain invitation. Accepting makes this browser known to the Mac that invited, as its person's friend's. It opens
 *  nothing there: that Mac turns this browser away until its person lets the friend into a job. */
export function FriendInvite({ code, back }: { code: string; back?: Returned }) {
  // undefined: not known yet. null: signed out.
  const [account, setAccount] = useState<{ name: string } | null>()
  const [can, setCan] = useState<boolean>()
  const [at, setAt] = useState("")
  const [end, setEnd] = useState<"other" | "over" | "away">()
  const [of, setOf] = useState<string>() // whose friend they are now
  const [meet, setMeet] = useState("") // that person's Mac, as this browser finds it
  const { busy, why, run, say } = useAction()

  const accept = () =>
    void run(async () => {
      // Accepted, and then the Mac wasn't there to show this browser to: that part is tried again later, with the same link.
      const got = await acceptSecond(code).catch((error: Error) =>
        /away|offline|dropped/i.test(error.message) ? ("away" as const) : Promise.reject(/said no|used or is too old/.test(error.message) ? new Error("Their Mac didn’t take this. Ask them to invite you again.") : error),
      )
      if (got === "signed out") return setAccount(null)
      if (got === "other" || got === "over" || got === "away") return setEnd(got)
      invited(null, "friend")
      setEnd(undefined)
      setMeet(idOf(got))
      setOf(got.of || "Their")
    })

  useEffect(() => {
    let over = false
    void (async () => {
      const [mailed, project] = [await mails(), await config()]
      let who = await signedIn().catch(() => undefined)
      const came = takeBack(back)
      let fresh = false
      if (came && "code" in came) {
        const now = await finish(came).catch((error: Error) => void say(error.message))
        fresh = !!now
        who = now ?? who
      }
      if (over) return
      setAt(project?.name ?? "")
      setCan(mailed)
      setAccount(who ?? null)
      if (fresh && mailed) accept() // they pressed "Continue" to accept: back from signing in, it goes on by itself
    })()
    return () => void (over = true)
  }, [])

  if (!readCode(code)) {
    return (
      <Alone title="That isn’t an invitation from Pact">
        <p>Open the link in the email again, or ask whoever sent it to invite you again.</p>
      </Alone>
    )
  }
  if (can === undefined || account === undefined) return <Loading />
  if (!can) {
    return (
      <Alone title="Invitations by email aren’t available here">
        <p>Ask whoever sent it to invite you again.</p>
      </Alone>
    )
  }
  if (of !== undefined) {
    const whose = of === "Their" ? "their" : `${of}’s`
    return (
      <Alone title={of === "Their" ? "You’re now their friend in Pact" : `You’re now ${of}’s friend in Pact`}>
        <p>They can let you in to watch or help with a job on their Mac. Nothing is shared until then.</p>
        <p>When they do, open Pact in this browser, signed in. It is where {whose} job shows.</p>
        <Button look="plain" onClick={() => (choose(meet), location.assign(HOME))}>
          Open Pact
        </Button>
        <p>
          Want Pact for yourself? <a href={RELEASE}>Download Pact for Mac</a>
        </p>
      </Alone>
    )
  }
  if (end === "over") {
    return (
      <Alone title="This invitation has ended">
        <p>It was used, taken back, or is more than 7 days old. Ask whoever sent it to invite you again.</p>
      </Alone>
    )
  }
  if (end === "other") {
    return (
      <Alone title="This invitation was sent to another address">
        <p>Sign in with that one.</p>
        <Problem why={why} />
        <Button look="go" busy={busy} onClick={() => void run(async () => (await signOut(), setEnd(undefined), setAccount(null)))}>
          Sign out
        </Button>
      </Alone>
    )
  }
  if (end === "away") {
    return (
      <Alone title="You accepted. Their Mac is away">
        <p>Nothing else is needed from you now. When their Mac is on and online, press Try again, or open the link in the email again. It works for 7 days.</p>
        <Problem why={why} />
        <Button look="go" busy={busy} onClick={accept}>
          Try again
        </Button>
      </Alone>
    )
  }
  return (
    <Alone title={FRIEND}>
      <p>{FRIEND_ABOUT}</p>
      <p>{account ? `You’re signed in${account.name && ` as ${account.name}`}. Only the address the invitation was sent to can accept. Accepting shares nothing.` : `Sign in or create an account${at && ` on ${at}`} with the email address the invitation was sent to. Only that address can accept.`}</p>
      <Problem why={why} />
      {account ? (
        <Button look="go" busy={busy} onClick={accept}>
          Accept
        </Button>
      ) : (
        <Button look="go" busy={busy} onClick={() => void run(start)}>
          {at ? `Continue with ${at}` : "Sign in"}
        </Button>
      )}
      {account && (
        <Button look="quiet" onClick={() => void run(async () => (await signOut(), setAccount(null)))}>
          Sign out
        </Button>
      )}
    </Alone>
  )
}

const CIRCLE = "You’re invited to a circle"
const CIRCLE_ABOUT = "A circle is a group whose Pacts work on things together, each on its own Mac, and every action is accountable. Pact is an app that does things on a Mac and asks before it pays."

export function CircleInvite({ code, back }: { code: string; back?: Returned }) {
  // undefined: not known yet. null: signed out.
  const [account, setAccount] = useState<{ name: string } | null>()
  const [can, setCan] = useState<boolean>()
  const [at, setAt] = useState("")
  const [macs, setMacs] = useState<number>() // the Macs of theirs that have Pact and that this browser reaches or finds
  const [end, setEnd] = useState<"other" | "over">()
  const [accepted, setAccepted] = useState(false)
  const [offer, setOffer] = useState(false)
  const { busy, why, run, say } = useAction()
  const good = TOKEN.test(code)

  /** The account's Macs: those this browser is paired with as its person's own, and those that are here now. */
  const look = async () => {
    const mine = (await kept().catch(() => [])).filter((mac) => !mac.as).length
    const here = await findMacs()
    if (here === undefined) return setAccount(null)
    setMacs(mine + here.length)
    return mine + here.length
  }

  const accept = () =>
    void run(async () => {
      const got = await acceptCircle(code, sealedTo(code).me.public)
      if (got === "signed out") return setAccount(null)
      if (got !== "ok") return setEnd(got)
      setAccepted(true)
    })

  useEffect(() => {
    if (!good) return
    let over = false
    void (async () => {
      const [mailed, project] = [await mails(), await config()]
      let who = await signedIn().catch(() => undefined)
      const came = takeBack(back)
      let fresh = false
      if (came && "code" in came) {
        const now = await finish(came).catch((error: Error) => void say(error.message))
        fresh = !!now
        who = now ?? who
      }
      if (over) return
      setAt(project?.name ?? "")
      setCan(mailed)
      setAccount(who ?? null)
      if (!who || !mailed) return
      const found = await look().catch((error: Error) => void say(error.message))
      // Back from signing in to join, or this tab accepted before: it goes on by itself.
      if (!over && found && (fresh || sealedTo(code).before)) accept()
    })()
    return () => void (over = true)
  }, [])

  // Accepted: the inviting Mac seals the invitation to this browser when it next looks. Asked often at first, then less.
  useEffect(() => {
    if (!accepted || offer || end) return
    let over = false, next: ReturnType<typeof setTimeout> | undefined, n = 0
    const ask = async () => {
      const got = await takeCircle(code).catch(() => undefined)
      if (over) return
      if (got === "signed out") return setAccount(null)
      if (got === "other" || got === "over") return setEnd(got)
      const { me } = sealedTo(code), opened = got && got.key === me.public ? openInvitation(me, code, got.offer) : undefined
      if (!opened) return void (next = setTimeout(ask, n++ < 40 ? 3000 : 15_000))
      setOffer(true)
      // Whoever accepts is the inviter's friend as well, whatever comes of joining: their Mac remembers this browser.
      if (opened.friend !== undefined) await befriendWith(opened.friend, me)
      if (over) return
      invited(null, "circle")
      forgetSealedTo()
      joinLater(`${location.origin}${HOME}#join=${opened.code}`)
      location.assign(`${HOME}circles`) // in Pact on their own Mac, where "I have an invitation" opens with it
    }
    void ask()
    return () => {
      over = true
      clearTimeout(next)
    }
  }, [accepted, offer, end])

  if (!good) {
    return (
      <Alone title="That isn’t an invitation from Pact">
        <p>Open the link in the email again, or ask whoever sent it to invite you again.</p>
      </Alone>
    )
  }
  const step = stepOf({ can, account, macs, end, accepted, offer })
  const out = (
    <Button look="quiet" onClick={() => void run(async () => (await signOut(), forgetSealedTo(), setEnd(undefined), setAccepted(false), setMacs(undefined), setAccount(null)))}>
      Sign out
    </Button>
  )
  if (step === "loading") return <Loading />
  if (step === "unavailable") {
    return (
      <Alone title="Invitations by email aren’t available here">
        <p>Ask whoever sent it to invite you again.</p>
      </Alone>
    )
  }
  if (step === "over") {
    return (
      <Alone title="This invitation has ended">
        <p>It was used, taken back, or is more than 7 days old. Ask whoever sent it to invite you again.</p>
      </Alone>
    )
  }
  if (step === "other") {
    return (
      <Alone title="This invitation was sent to another address">
        <p>Sign in with that one.</p>
        <Problem why={why} />
        {out}
      </Alone>
    )
  }
  if (step === "sign in") {
    return (
      <Alone title={CIRCLE}>
        <p>{CIRCLE_ABOUT}</p>
        <p>Sign in or create an account{at && ` on ${at}`} with the email address the invitation was sent to. Only that address can accept.</p>
        <Problem why={why} />
        <Button look="go" busy={busy} onClick={() => void run(start)}>
          {at ? `Continue with ${at}` : "Sign in"}
        </Button>
      </Alone>
    )
  }
  if (step === "get pact") {
    return (
      <Alone title="Get Pact first">
        <p>You join a circle with Pact on your Mac, and Pact found no Mac of yours that is on.</p>
        <p>
          <a className="btn go" href={RELEASE}>
            Download Pact for Mac
          </a>
        </p>
        <p>Open it and sign in there with this account. Then press the button in the email again. It works for 7 days.</p>
        <Problem why={why} />
        <Button look="plain" busy={busy} onClick={() => void run(look)}>
          Look again
        </Button>
        {out}
      </Alone>
    )
  }
  if (step === "waiting" || step === "ready") {
    return (
      <Alone title={step === "ready" ? "Opening Pact on your Mac" : "You accepted. Waiting for their Mac"}>
        {step === "waiting" && <p>Their Mac hands the invitation to this browser when it is on and online. That can take a minute or two. Keep this page open, or press the button in the email again later. It works for 7 days.</p>}
        <Loading />
      </Alone>
    )
  }
  return (
    <Alone title={CIRCLE}>
      <p>{CIRCLE_ABOUT}</p>
      <p>You’re signed in{account?.name && ` as ${account.name}`}. Only the address the invitation was sent to can accept. Pact on your Mac then asks your name in the circle, and whoever invited you lets you in.</p>
      <Problem why={why} />
      <Button look="go" busy={busy} onClick={accept}>
        Join
      </Button>
      {out}
    </Alone>
  )
}
