// The one page that an invitation opens, whether it came as a mail, a link or a code that was scanned. Its person
// signs in, or makes an account, and is then shown a short card: who invites them, and to what. Every invitation
// adds them to the inviter's Circle. Some add them to a room or ask for a second yes as well. (In code a room is
// still a "circle", and someone in a Circle a "friend".) Nothing is theirs, and nothing is written down
// about them, before they press Confirm. Decline ends the invitation, and their account stays theirs.
//
// After Confirm this browser leaves its own public keys under their account, and so does any other browser they sign
// in on: the inviting Mac lets those keys in for what the invitation was for. A circle is Pacts working together, so
// for that their own Mac joins, with the circle's own invitation, its three words and its starter's yes.
import { limits, shown } from "../../../engine/src/limits.ts"
import { useEffect, useState } from "react"
import { written } from "../../../engine/src/money.ts"
import { circleStep, stepOf, TOKEN, type Card as Asked, type Seen } from "../../../sealed/src/invite.ts"
import { kept, keptAsFriend, signedIn } from "../../../sealed/src/keep.ts"
import { joinLater } from "../app/join.tsx"
import { useAction } from "../look/action.ts"
import { Button, Card, Problem } from "../look/button.tsx"
import { Face } from "../look/face.tsx"
import { circleDone, circleInvitation, config, confirmInvitation, declineInvitation, finish, invited, macs as findMacs, mails, seeInvitation, signOut, start, sync, type Returned } from "./account.ts"
import { Alone, takeBack } from "./shell.tsx"
import "./invite.css"

const HOME = import.meta.env.BASE_URL
const RELEASE = "https://github.com/kaikoh95/pact/releases/latest"
const ABOUT = "Pact is an app that does things on a Mac and asks before it pays."

/** A link of the three kinds of invitation that an older Pact mailed. They are no more. */
export function OldInvite() {
  return (
    <Alone title="This invitation has ended">
      <p>It came from an older Pact, and invitations work differently now. Ask whoever sent it to invite you again.</p>
    </Alone>
  )
}

function Waits() {
  return (
    <Alone title="Opening the invitation">
      <div className="card invite-skeleton skeleton-shapes" role="status" aria-label="Loading">
        <span className="sk-row">
          <span className="sk sk-round" style={{ width: 48, height: 48, flex: "none" }} />
          <span className="sk sk-line" style={{ width: "70%" }} />
        </span>
        <span className="sk sk-block" style={{ height: 64 }} />
        <span className="sk sk-block" style={{ height: 64 }} />
        <span className="sk sk-block" style={{ height: 44 }} />
      </div>
    </Alone>
  )
}

/** Who invites, and to what: one line for each thing the invitation asks. */
function Asks({ card }: { card: Asked }) {
  const { name } = card
  return (
    <>
      <div className="invite-who">
        {card.avatar ? <Face kind={card.avatar} mood="resting" size={48} /> : <span className="invite-initial" aria-hidden="true">{[...name][0]?.toLocaleUpperCase()}</span>}
        <h2>{name} adds you to their Circle</h2>
      </div>
      <ul className="invite-roles">
        <li>
          <strong>Their Circle</strong>
          <span>The people {name} has added in Pact. {name} can let you in to watch or help with a job. Nothing is shared until then.</span>
        </li>
        {card.circle !== undefined && (
          <li className="asked">
            <strong>and to the room {card.circle}</strong>
            <span>A room is a group that starts jobs together, each with Pact on their own Mac.</span>
          </li>
        )}
        {card.second && (
          <li className="asked">
            <strong>and asks you to be their second yes for purchases above {written(card.second, card.second.currency)}</strong>
            <span>Before {name}’s Mac pays more than that, you say yes as well.</span>
          </li>
        )}
      </ul>
    </>
  )
}

export function Invite({ token, back }: { token: string; back?: Returned }) {
  // undefined: not known yet. null: signed out.
  const [account, setAccount] = useState<{ name: string } | null>()
  const [can, setCan] = useState<boolean>()
  const [at, setAt] = useState("") // what the sign-in is called, if the portal says
  const [seen, setSeen] = useState<Seen | "over">()
  const [declined, setDeclined] = useState(false)
  const [linked, setLinked] = useState(false) // their Mac has let this browser's keys in
  const [macs, setMacs] = useState<number>() // the Macs of theirs that have Pact and that this browser reaches or finds
  const [offer, setOffer] = useState(false)
  const { busy, why, run, say } = useAction()
  const good = TOKEN.test(token)

  const see = async () => {
    const got = await seeInvitation(token)
    if (got === "signed out") return setAccount(null)
    setSeen(got)
  }

  useEffect(() => {
    if (!good) return
    let over = false
    void (async () => {
      const [there, project] = [await mails(), await config()]
      let who = await signedIn().catch(() => undefined)
      const came = takeBack(back)
      if (came && "code" in came) who = (await finish(came).catch((error: Error) => void say(error.message))) ?? who
      if (over) return
      setAt(project?.name ?? "")
      setCan(there)
      setAccount(who ?? null)
      // Signed in, they are shown the card. Nothing is confirmed by coming back from signing in.
      if (who && there) await see().catch((error: Error) => say(error.message))
    })()
    return () => void (over = true)
  }, [])

  const step = good ? stepOf({ can, account, seen, declined }) : "over"
  const card = seen !== undefined && seen !== "over" ? seen.card : undefined
  const tie = seen !== undefined && seen !== "over" ? seen.tie : undefined
  const circle = card?.circle

  // Confirmed: this browser's keys are with whoever invited, and their Mac lets them in when it next looks. Asked
  // often at first, then less. For a circle, the circle's own invitation comes the same way, to this browser alone.
  useEffect(() => {
    if (step !== "done" || tie === undefined) return
    let over = false, next: ReturnType<typeof setTimeout> | undefined, n = 0
    const look = async () => {
      await sync().catch(() => {})
      const friend = (await keptAsFriend().catch(() => [])).some((one) => one.tie === tie)
      if (over) return
      setLinked(friend)
      let handed = offer
      if (circle !== undefined && !handed) {
        const mine = (await kept().catch(() => [])).filter((mac) => !mac.as).length, here = await findMacs().catch(() => [])
        if (over) return
        if (here === undefined) return setAccount(null)
        setMacs(mine + here.length)
        // Without Pact on a Mac of theirs nothing is asked for: there is nobody to come into the circle yet.
        const got = mine + here.length ? await circleInvitation(tie).catch(() => undefined) : undefined
        if (over) return
        if (got === "signed out") return setAccount(null)
        if (got) {
          handed = true
          setOffer(true)
          invited(null)
          await circleDone(tie)
          joinLater(`${location.origin}${HOME}#join=${got.code}`)
          return location.assign(`${HOME}circles`) // in Pact on their own Mac, where "I have an invitation" opens with it
        }
      }
      if (!friend || (circle !== undefined && !handed)) next = setTimeout(look, n++ < 40 ? 3000 : 15_000)
    }
    void look()
    return () => {
      over = true
      clearTimeout(next)
    }
  }, [step, tie])

  const confirm = () =>
    void run(async () => {
      const got = await confirmInvitation(token)
      if (got === "signed out") return setAccount(null)
      if (got === "over") return setSeen("over")
      invited(null)
      await see()
    })
  const decline = () =>
    void run(async () => {
      const got = await declineInvitation(token)
      if (got === "signed out") return setAccount(null)
      if (got === "over") return setSeen("over")
      if (got === "other") return void (await see())
      invited(null)
      setDeclined(true)
    })
  const out = (
    <Button look="quiet" onClick={() => void run(async () => (await signOut(), setSeen(undefined), setDeclined(false), setAccount(null)))}>
      Sign out
    </Button>
  )
  const getPact = (
    <p>
      Want Pact for yourself? <a href={RELEASE}>Download Pact for Mac</a>
    </p>
  )

  if (!good) {
    return (
      <Alone title="That isn’t an invitation from Pact">
        <p>Open the link again, or ask whoever sent it to invite you again.</p>
      </Alone>
    )
  }
  if (step === "loading") return <Waits />
  if (step === "unavailable") {
    return (
      <Alone title="Invitations aren’t available here">
        <p>Ask whoever sent it to invite you again.</p>
      </Alone>
    )
  }
  if (step === "sign in") {
    return (
      <Alone title="You’re invited to Pact">
        <p>Someone who uses Pact invites you. {ABOUT}</p>
        <p>Sign in or create an account{at && ` on ${at}`} to see who invites you, and to what. Nothing happens until you confirm.</p>
        <Problem why={why} />
        <Button look="go" busy={busy} onClick={() => void run(start)}>
          {at ? `Continue with ${at}` : "Sign in"}
        </Button>
      </Alone>
    )
  }
  if (step === "over") {
    return (
      <Alone title="This invitation has ended">
        <p>It was used, taken back, or is more than {shown(limits.room.mailedDays)} days old. Ask whoever sent it to invite you again.</p>
        <Problem why={why} />
      </Alone>
    )
  }
  if (step === "self") {
    return (
      <Alone title="This is your own invitation">
        <p>It is for someone else. Send them the link, or show them the code.</p>
      </Alone>
    )
  }
  if (step === "other") {
    return (
      <Alone title="This invitation was sent to another address">
        <p>Sign in with that one. Only the address it was sent to can confirm.</p>
        <Problem why={why} />
        {out}
      </Alone>
    )
  }
  if (step === "declined") {
    return (
      <Alone title="You declined">
        <p>{card ? `${card.name} is told` : "They are told"}, and nothing was shared. Your account stays yours.</p>
        {getPact}
      </Alone>
    )
  }
  const mailed = seen !== "over" && seen !== undefined && !seen.link
  if (step === "card" && card) {
    return (
      <Alone title="You’re invited to Pact">
        <Card className="invite-card">
          <Asks card={card} />
          <p className="note">
            {account?.name ? `You’re signed in as ${account.name}. ` : ""}
            {mailed ? "Only the address it was sent to can confirm." : `${card.name} is asked before you are added.`} Nothing happens until you confirm.
          </p>
          <Problem why={why} />
          <div className="buttons">
            <Button busy={busy} onClick={decline}>
              Decline
            </Button>
            <Button look="go" busy={busy} onClick={confirm}>
              Confirm
            </Button>
          </div>
        </Card>
        <p className="note">{ABOUT}</p>
        {out}
      </Alone>
    )
  }
  if (!card) return <Waits />
  // Confirmed.
  const joining = circle === undefined ? undefined : circleStep({ macs, offer })
  return (
    <Alone title={linked ? `You’re in ${card.name}’s Circle` : "You confirmed"}>
      {!linked && (
        <p role="status">
          {mailed ? `${card.name}’s Mac lets this browser in when it is on and online. That can take a few minutes.` : `${card.name} is asked on their Mac whether to add you. Nothing more is needed from you.`}
        </p>
      )}
      {linked && <p>{card.name} can let you in to watch or help with a job. Nothing is shared until then. It shows in Pact in any browser where you are signed in.</p>}
      {card.second && <p>When {card.name} needs your yes for a purchase above {written(card.second, card.second.currency)}, it shows in Pact in any browser where you are signed in.</p>}
      {joining === "get pact" && (
        <>
          <p>To join the room “{circle}” you need Pact on your Mac, and Pact found no Mac of yours that is on.</p>
          <p>
            <a className="btn go" href={RELEASE}>
              Download Pact for Mac
            </a>
          </p>
          <p>Open it and sign in there with this account. Then open this invitation again. Your place is kept for {shown(limits.room.placeDays)} days.</p>
        </>
      )}
      {(joining === "waiting" || joining === "loading") && <p role="status">The room “{circle}”: {card.name}’s Mac hands its invitation to this browser when it is on. Keep this page open, or open the invitation again later.</p>}
      {joining === "ready" && <p role="status">Opening Pact on your Mac, to join “{circle}”.</p>}
      <Problem why={why} />
      <Button look={linked && joining !== "get pact" ? "go" : "plain"} onClick={() => location.assign(HOME)}>
        Open Pact
      </Button>
      {circle === undefined && getPact}
      {out}
    </Alone>
  )
}
