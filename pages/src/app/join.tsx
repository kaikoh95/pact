// Coming into a circle and starting one: the forms, the three words, waiting for the other Mac, and an invitation to send.
import { useEffect, useRef, useState, type FormEvent } from "react"
import type { Circle, Joining } from "../../../service/src/contract.ts"
import type { Kind } from "../../../engine/src/types.ts"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Act, Button, Card, Loading, Problem } from "../look/button.tsx"
import { Face } from "../look/face.tsx"
import { cut, Words } from "../look/people.tsx"
import { day, time } from "../look/words.ts"
import { Dialog } from "./dialog.tsx"
import { Code, CopyLink } from "./pair.tsx"
import { introduced } from "./room-words.ts"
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

/** Somebody came with an invitation. The words on both screens have to be the same. */
export function Ask({ circle, ask }: { circle: Circle; ask: NonNullable<Circle["asks"]>[number] }) {
  const title = `${cut(ask.name)} would like to join ${cut(circle.name)}`
  const answer = (yes: boolean) => send("letIn", { circle: circle.id, id: ask.id, yes })
  return (
    <Card as="section" className="notice asks-in" role="group" aria-label={title}>
      <h2>{title}</h2>
      {ask.by && <p className="note">Brought by {cut(ask.by)}</p>}
      <p>Do they see these three words?</p>
      <Words words={ask.words} />
      <div className="buttons end">
        <Act onPress={() => answer(false)}>They’re not</Act>
        <Act look="go" onPress={() => answer(true)}>
          They’re the same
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
        <Ask key={ask.id} circle={circle} ask={ask} />
      ))}
      {!asks.length && made && !old && (
        <>
          <Code text={made.code} label="Code to scan" />
          <p className="note centre">
            Works once, until {day(made.until).toLowerCase()} {time(made.until)}.
          </p>
          <CopyLink key={made.code} link={made.code} />
          <ByPact link={made.code} />
          <p className="note">You’ll see three words here when they open it, to check that it’s them.</p>
        </>
      )}
      {old && <p role="status">That invitation is too old.</p>}
      {!made && !why && <Loading />}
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
