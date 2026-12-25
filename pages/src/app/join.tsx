// Coming into a circle and starting one: the forms, the three words, waiting for the other Mac, and an invitation to send.
import { useEffect, useRef, useState, type FormEvent } from "react"
import type { Circle, Joining } from "../../../service/src/contract.ts"
import type { Kind } from "../../../engine/src/types.ts"
import { addresses, addressTrouble } from "../../../sealed/src/invited.ts"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Act, Button, Card, Chip, Problem } from "../look/button.tsx"
import { Line, Pill, Skeleton } from "../look/skeleton.tsx"
import { Face } from "../look/face.tsx"
import { Icon } from "../look/icon.tsx"
import { cut, Words } from "../look/people.tsx"
import { day, time } from "../look/words.ts"
import { Dialog } from "./dialog.tsx"
import { Code, CodeSkeleton, CopyLink } from "./pair.tsx"
import { askedFirst, bringFrom, bringing, introduced, starterAsked, wouldBring } from "./room-words.ts"
import { go } from "./router.tsx"
import { AVATARS } from "./settings.tsx"

export function AvatarPick({ picked, onPick }: { picked: Kind; onPick: (kind: Kind) => void }) {
  return (
    <fieldset className="avatars">
      <legend>Your avatar in it</legend>
      {AVATARS.map(([kind, name]) => (
        <label key={kind} data-kind={kind}>
          <input type="radio" name="avatar" value={kind} checked={picked === kind} onChange={() => onPick(kind)} />
          <span className="avatar-face">
            <Face kind={kind} size={56} />
          </span>
          <span>{name}</span>
        </label>
      ))}
    </fieldset>
  )
}

/** Nothing is filled in: the name is one press away, and the avatar offered is one they don't use elsewhere yet. */
function useMine() {
  const me = useView("me")
  const circles = useView("circles")
  const [name, setName] = useState("")
  const [picked, setPicked] = useState<Kind>()
  const used = new Set(circles?.map((circle) => circle.people.find((one) => one.you)?.avatar))
  const avatar = picked ?? AVATARS.map(([kind]) => kind).find((kind) => !used.has(kind)) ?? me?.avatar ?? "fire"
  return { name, setName, avatar, setPicked, own: me?.name }
}

function Mine({ mine }: { mine: ReturnType<typeof useMine> }) {
  return (
    <>
      <label className="labelled">
        Your name in it
        <input className="field" value={mine.name} maxLength={60} onChange={(event) => mine.setName(event.target.value)} />
      </label>
      {mine.own && mine.name !== mine.own && (
        <button type="button" className="link small" onClick={() => mine.setName(mine.own!)}>
          Use “{cut(mine.own)}”
        </button>
      )}
      <AvatarPick picked={mine.avatar} onPick={mine.setPicked} />
    </>
  )
}

function Buttons({ go: label, busy, onClose }: { go: string; busy: boolean; onClose: () => void }) {
  return (
    <div className="buttons end">
      <Button onClick={onClose}>Cancel</Button>
      <Button submit look="go" busy={busy}>
        {label}
      </Button>
    </div>
  )
}

export function NewCircle({ onClose }: { onClose: () => void }) {
  const [title, setTitle] = useState("")
  const mine = useMine()
  const { busy, why, run, say } = useAction()
  function start(event: FormEvent) {
    event.preventDefault()
    if (!title.trim() || !mine.name.trim()) return say("Type a name first.")
    void run(async () => {
      const { circle } = await send("newCircle", { name: title.trim(), me: { name: mine.name.trim(), avatar: mine.avatar } })
      onClose()
      go(`/circles/${circle}`)
    })
  }
  return (
    <Dialog title="New circle" onClose={onClose}>
      <form onSubmit={start}>
        <label className="labelled">
          Its name
          <input className="field" value={title} maxLength={60} placeholder="Family, Friends, Work…" onChange={(event) => setTitle(event.target.value)} />
        </label>
        <Mine mine={mine} />
        <Problem why={why} />
        <Buttons go="Start it" busy={busy} onClose={onClose} />
      </form>
    </Dialog>
  )
}

/** A new circle with the people of this one, for when its starter's only Mac is lost and its list can't change any more.
 *  Each of them is brought in over the line they already share, so no words are compared. */
export function NewWithThese({ circle, onClose }: { circle: Circle; onClose: () => void }) {
  const [title, setTitle] = useState("")
  const mine = useMine()
  const { busy, why, run, say } = useAction()
  const others = circle.people.filter((person) => !person.you)
  // Pressed again after something went wrong, it goes on where it was: one circle, and nobody is invited twice.
  const made = useRef<string>(undefined)
  const sent = useRef(new Set<string>())
  function start(event: FormEvent) {
    event.preventDefault()
    if (!title.trim() || !mine.name.trim()) return say("Type a name first.")
    void run(async () => {
      made.current ??= (await send("newCircle", { name: title.trim(), me: { name: mine.name.trim(), avatar: mine.avatar } })).circle
      for (const person of others) {
        if (sent.current.has(person.id)) continue
        await send("invite", { circle: made.current, person: person.id, from: circle.id })
        sent.current.add(person.id)
      }
      onClose()
      go(`/circles/${made.current}`)
    })
  }
  return (
    <Dialog title="New circle with these people" onClose={onClose}>
      <form onSubmit={start}>
        <label className="labelled">
          Its name
          <input className="field" value={title} maxLength={60} onChange={(event) => setTitle(event.target.value)} />
        </label>
        <Mine mine={mine} />
        <p className="note">{introduced(others.map((person) => cut(person.name)))}</p>
        <Problem why={why} />
        <Buttons go="Start it and invite them" busy={busy} onClose={onClose} />
      </form>
    </Dialog>
  )
}

/** On the starter's Mac, beside the people who would like to join. */
export function Wishes({ circle }: { circle: Circle }) {
  const answer = (id: string, yes: boolean) => send("circle", { id: circle.id, wish: { id, yes } })
  return circle.wishes?.map((wish) => {
    const title = wouldBring(cut(circle.people.find((person) => person.id === wish.by)?.name ?? "Someone"))
    return (
      <Card key={wish.id} as="section" className="notice asks-in" role="group" aria-label={title}>
        <h2>{title}</h2>
        <p className="note">Into {cut(circle.name)}</p>
        <div className="buttons end">
          <Act onPress={() => answer(wish.id, false)}>Not now</Act>
          <Act look="go" onPress={() => answer(wish.id, true)}>
            Let them
          </Act>
        </div>
      </Card>
    )
  })
}

/** Bringing one person in from another circle: the invitation goes over the line they already share, so no words are
 *  compared. Only whoever brings them knows that it is the same person in both. */
export function Bring({ circle, onClose }: { circle: Circle; onClose: () => void }) {
  const from = bringFrom(useView("circles") ?? [], circle.id)
  const [picked, setPicked] = useState<string>()
  const [who, setWho] = useState<string>()
  const [asked, setAsked] = useState<string>() // what to say once the starter was asked instead
  const { busy, why, run, say } = useAction()
  const other = from.find((one) => one.id === picked) ?? from[0]
  const people = other?.people.filter((person) => !person.you && !person.practice) ?? []
  const person = people.find((one) => one.id === who) ?? people[0]
  const me = circle.people.find((one) => one.you)
  const starter = circle.people.find((one) => one.id === circle.starter)
  function bring(event: FormEvent) {
    event.preventDefault()
    if (!other || !person) return say("Pick who to bring first.")
    void run(async () => {
      const got = await send("invite", { circle: circle.id, person: person.id, from: other.id })
      if (got.asked && starter) setAsked(starterAsked(cut(starter.name), cut(person.name)))
      else onClose()
    })
  }
  if (asked) {
    return (
      <Dialog title={`Bring someone into ${cut(circle.name)}`} onClose={onClose}>
        <p role="status">{asked}</p>
        <div className="buttons end">
          <Button look="go" autoFocus onClick={onClose}>
            OK
          </Button>
        </div>
      </Dialog>
    )
  }
  return (
    <Dialog title={`Bring someone into ${cut(circle.name)}`} onClose={onClose}>
      <form onSubmit={bring}>
        <label className="labelled">
          From
          <span className="select">
            <select className="field" value={other?.id ?? ""} onChange={(event) => (setPicked(event.target.value), setWho(undefined))}>
            {from.map((one) => (
              <option key={one.id} value={one.id}>
                {one.name}
              </option>
            ))}
            </select>
            <Icon name="chevron-down" size={16} />
          </span>
        </label>
        <label className="labelled">
          Who
          <span className="select">
            <select className="field" value={person?.id ?? ""} onChange={(event) => setWho(event.target.value)}>
            {people.map((one) => (
              <option key={one.id} value={one.id}>
                {one.name}
                {one.beside ? `, ${one.beside}` : ""}
              </option>
            ))}
            </select>
            <Icon name="chevron-down" size={16} />
          </span>
        </label>
        {person && <p className="note">{bringing(cut(person.name))}</p>}
        {me && starter && !starter.you && <p className="note">{askedFirst(cut(starter.name), cut(me.name))}</p>}
        <Problem why={why} />
        <Buttons go={person ? `Bring ${cut(person.name)}` : "Bring them"} busy={busy} onClose={onClose} />
      </form>
    </Dialog>
  )
}

export function Join({ code = "", onClose }: { code?: string; onClose: () => void }) {
  const [link, setLink] = useState(code)
  const mine = useMine()
  const { busy, why, run, say } = useAction()
  function join(event: FormEvent) {
    event.preventDefault()
    if (!link.trim() || !mine.name.trim()) return say(link.trim() ? "Type a name first." : "Paste the invitation first.")
    void run(async () => {
      await send("joinCircle", { code: link.trim(), me: { name: mine.name.trim(), avatar: mine.avatar } })
      onClose()
      go("/circles") // the words, and what comes of it, are there
    })
  }
  return (
    <Dialog title="I have an invitation" onClose={onClose}>
      <form onSubmit={join}>
        <label className="labelled">
          The invitation
          <input className="field" value={link} placeholder="Paste the link" autoComplete="off" onChange={(event) => setLink(event.target.value)} />
        </label>
        <Mine mine={mine} />
        <Problem why={why} />
        <Buttons go="Join" busy={busy} onClose={onClose} />
      </form>
    </Dialog>
  )
}

/** The invitations opened here that aren't through yet. */
export function Waiting() {
  const joining = useView("joining")
  return joining?.map((one) => <One key={one.id} one={one} />)
}

function One({ one }: { one: Joining }) {
  const stop = () => send("stopJoining", { id: one.id })
  return (
    <Card as="section" className="notice joining" aria-label={one.words ? "Compare the three words" : "An invitation"} role="group">
      {one.words ? (
        <>
          <h2>Compare the three words</h2>
          <Words words={one.words} />
          <p>Whoever invited you sees three words too. Compare them, then they let you in.</p>
        </>
      ) : (
        <p>{one.note ?? one.waiting ?? "Reaching the other Mac…"}</p>
      )}
      <Act onPress={stop}>{one.note ? "Close" : "Stop"}</Act>
    </Card>
  )
}

/** Somebody came with an invitation. The words on both screens have to be the same. comparing: in the dialog that
 *  made the invitation, where the buttons speak of the words. Elsewhere they say what pressing does. */
export function Ask({ circle, ask, comparing }: { circle: Circle; ask: NonNullable<Circle["asks"]>[number]; comparing?: boolean }) {
  const title = `${cut(ask.name)} would like to join ${cut(circle.name)}`
  const answer = (yes: boolean) => send("letIn", { circle: circle.id, id: ask.id, yes })
  return (
    <Card as="section" className="notice asks-in" role="group" aria-label={title}>
      <h2>{title}</h2>
      {ask.by && <p className="note">Brought by {cut(ask.by)}</p>}
      {ask.mail && (
        <p className="note">
          They accepted the email you sent to <span className="address">{ask.mail}</span>.
        </p>
      )}
      <p>Do they see these three words?</p>
      <Words words={ask.words} />
      <div className="buttons end">
        <Act onPress={() => answer(false)}>{comparing ? "They’re not" : "Not now"}</Act>
        <Act look="go" onPress={() => answer(true)}>
          {comparing ? "They’re the same" : "Let in"}
        </Act>
      </div>
    </Card>
  )
}

function ByPact({ link }: { link: string }) {
  const [shown, setShown] = useState(false)
  const [to, setTo] = useState("")
  const [on, setOn] = useState("")
  const { busy, why, run, say } = useAction()
  function send_(event: FormEvent) {
    event.preventDefault()
    if (!to.trim() || !on.trim()) return say("Say who it goes to, and on what.")
    void run(async () => {
      const { job } = await send("ask", { words: `Send this invitation to ${to.trim()} on ${on.trim()}: ${link}` })
      go(`/job/${job}`)
    })
  }
  if (!shown) return <Button onClick={() => setShown(true)}>Let my Pact send it</Button>
  return (
    <form onSubmit={send_}>
      <label className="labelled">
        To
        <input className="field" value={to} autoFocus onChange={(event) => setTo(event.target.value)} />
      </label>
      <label className="labelled">
        On
        <input className="field" value={on} placeholder="WhatsApp, LinkedIn, Mail…" onChange={(event) => setOn(event.target.value)} />
      </label>
      <p className="note">It asks you before it sends.</p>
      <Problem why={why} />
      <Button submit look="go" busy={busy}>
        Send it
      </Button>
    </form>
  )
}

const JOIN = "pact.join" // only for this tab: an invitation that was accepted by email, on its way to "I have an invitation"
/** An invitation to open in "I have an invitation" as soon as the circles are shown. */
export function joinLater(link: string) {
  try {
    sessionStorage.setItem(JOIN, link)
  } catch { /* they paste it themselves */ }
}
/** Read once. */
export function takeJoin(): string | undefined {
  try {
    const link = sessionStorage.getItem(JOIN) ?? undefined
    sessionStorage.removeItem(JOIN)
    return link
  } catch {
    return undefined
  }
}

/** Seconds until a mail can go again, counted down while it shows. */
export function useWait(after: number | undefined) {
  const [, tick] = useState(0)
  const left = after === undefined ? 0 : Math.max(0, Math.ceil((after - Date.now()) / 1000))
  useEffect(() => {
    if (left <= 0) return
    const next = setTimeout(() => tick((n) => n + 1), 1000)
    return () => clearTimeout(next)
  }, [after, left])
  return left
}

/** Pact mails the invitation itself: to one address or several. Only each address can accept its own, and whoever
 *  does still shows three words here before they are let in. */
function ByMail({ circle }: { circle: Circle }) {
  const [shown, setShown] = useState(!!circle.mailed?.length)
  const [to, setTo] = useState("")
  const [failed, setFailed] = useState<string[]>([])
  const { busy, why, run, say } = useAction()
  const wait = useWait(circle.mailAfter)
  function send_(event: FormEvent) {
    event.preventDefault()
    const trouble = addressTrouble(addresses(to))
    if (trouble) return say(trouble)
    void run(async () => {
      const { sent } = await send("inviteByMail", { circle: circle.id, to })
      const not = sent.filter((one) => !one.ok).map((one) => one.to)
      setFailed(not)
      setTo(not.join(", ")) // what went is in the list below, and what didn't can be sent again
    })
  }
  if (!shown) return <Button onClick={() => setShown(true)}>Let my Pact send it</Button>
  return (
    <form className="stack by-mail" onSubmit={send_}>
      <label className="labelled">
        Their email
        <input className="field" value={to} autoFocus autoComplete="off" inputMode="email" placeholder="sam@example.com, alex@example.com" onChange={(event) => (say(undefined), setTo(event.target.value))} />
      </label>
      <p className="note">Pact sends each an email. Only that address can accept. For several, put commas between them.</p>
      <Problem why={why} />
      {failed.length > 0 && (
        <ul className="mailed" aria-label="Not sent">
          {failed.map((one) => (
            <li key={one} className="small">
              <span className="address">{one}</span>
              <br />
              <Chip tone="bad">Couldn’t send. Check the address</Chip>
            </li>
          ))}
        </ul>
      )}
      <Button submit look="go" busy={busy} disabled={wait > 0}>
        Send
      </Button>
      {wait > 0 && (
        <p className="note" role="status">
          You can send again in {wait} {wait === 1 ? "second" : "seconds"}.
        </p>
      )}
      {circle.mailed && circle.mailed.length > 0 && (
        <ul className="mailed" aria-label="Invitations sent by email">
          {circle.mailed.map((one) => (
            <li key={one.id} className="row small">
              <span>
                <span className="address">{one.to}</span>
                <br />
                <span className="note">{one.accepted ? "Accepted. You’ll see three words when their Pact comes" : `Sent. Works until ${new Date(one.until).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}`}</span>
              </span>
              <Act look="quiet" onPress={() => send("circle", { id: circle.id, unmail: one.id })}>
                Take back
              </Act>
            </li>
          ))}
        </ul>
      )}
    </form>
  )
}

export function Invite({ circle, onClose }: { circle: Circle; onClose: () => void }) {
  const [made, setMade] = useState<{ code: string; until: number }>()
  const { busy, why, run } = useAction()
  const fresh = () => void run(async () => setMade(await send("invite", { circle: circle.id })))
  useEffect(fresh, [])
  const asks = circle.asks ?? []
  const old = made && Date.now() >= made.until
  return (
    <Dialog title={`Invite someone to ${cut(circle.name)}`} onClose={onClose}>
      {asks.map((ask) => (
        <Ask key={ask.id} circle={circle} ask={ask} comparing />
      ))}
      {!asks.length && made && !old && (
        <>
          <Code text={made.code} label="Code to scan" />
          <p className="note centre">
            Works once, until {day(made.until).toLowerCase()} {time(made.until)}.
          </p>
          <CopyLink key={made.code} link={made.code} />
          {!circle.byEmail && <ByPact link={made.code} />}
          <p className="note">You’ll see three words here when they open it, to check that it’s them.</p>
        </>
      )}
      {!asks.length && circle.byEmail && <ByMail circle={circle} />}
      {old && <p role="status">That invitation is too old.</p>}
      {!made && !why && (
        <Skeleton>
          <CodeSkeleton />
          <Pill w="100%" />
          <Line />
        </Skeleton>
      )}
      <Problem why={why} />
      <div className="buttons end">
        {(old || why) && (
          <Button busy={busy} onClick={fresh}>
            Make a new one
          </Button>
        )}
        <Button onClick={onClose}>Done</Button>
      </div>
    </Dialog>
  )
}
