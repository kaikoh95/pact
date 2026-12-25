// The one window that adds a Pact to your Circle. Every invitation does that. It may also add them to a room, or ask
// them to say a second yes. (In code a room is still a "circle", and someone in your Circle a "friend".) It goes by
// email, or as a link to pass on or scan, and the list under it shows what came of each. Opened from a room it has a
// third way, the room's own code for someone who is there in person: that one needs no email and no sign-in.
import { limits, shown as figure } from "../../../engine/src/limits.ts"
import { useState, type FormEvent } from "react"
import { typedCents, written } from "../../../engine/src/money.ts"
import type { Circle, Invite, Views } from "../../../service/src/contract.ts"
import { addresses, addressTrouble } from "../../../sealed/src/invite.ts"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Act, Button, Chip, Problem } from "../look/button.tsx"
import { Line, Pill, Skeleton } from "../look/skeleton.tsx"
import { Icon } from "../look/icon.tsx"
import { cut } from "../look/people.tsx"
import { understood } from "../look/words.ts"
import { Dialog } from "./dialog.tsx"
import { RoomCode, useWait } from "./join.tsx"
import { Code, CodeSkeleton, CopyLink } from "./pair.tsx"

type Mine = NonNullable<Views["invites"]>
/** Where the window was opened: it ticks what that place is about. The other boxes can still be ticked. */
export type InviteFrom = "circle" | { circle: string } | { second: true }

const HOW = "Write an amount, such as 30 or 12.50."
const until = (at: number) => new Date(at).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })

/** Someone confirmed an invitation that was passed on as a link: the owner says whether it is who they meant. */
export function LetIn({ one }: { one: Invite }) {
  const name = one.name || one.address || "Someone"
  return (
    <div className="let-them" role="group" aria-label={`Add ${name} to your Circle?`}>
      <p>
        <b>{name} confirmed. Add them to your Circle?</b>
        {one.address && one.address !== name && (
          <>
            <br />
            <span className="address note">{one.address}</span>
          </>
        )}
      </p>
      <div className="buttons">
        <Act onPress={() => send("invitation", { id: one.id, let: false })}>Don’t</Act>
        <Act look="go" onPress={() => send("invitation", { id: one.id, let: true })}>
          Add them
        </Act>
      </div>
    </div>
  )
}

/** One invitation in the list: who, as what, and what came of it. */
function Row({ one, currency, shown, onShow }: { one: Invite; currency: string; shown: boolean; onShow: (id: string | undefined) => void }) {
  const who = one.to ?? "Link"
  return (
    <li>
      <span className="address">{one.to ? one.to : <b>Link</b>}</span>
      <span className="labels">
        <Chip>Circle</Chip>
        {one.circle !== undefined && <Chip>Room: {one.circle}</Chip>}
        {one.second !== undefined && <Chip tone="warm">Second yes: over {written({ cents: one.second, currency }, currency)}</Chip>}
      </span>
      {one.state === "asks" ? (
        <LetIn one={one} />
      ) : (
        <>
          {one.state === "sent" && <span className="note">Sent. Works until {until(one.until)}</span>}
          {one.state === "accepted" && (
            <span>
              <Chip tone="good">Confirmed</Chip>
              {one.name && <span className="note"> by {one.name}</span>}
            </span>
          )}
          {one.state === "declined" && (
            <span>
              <Chip>Declined</Chip>
            </span>
          )}
          <div className="buttons">
            {one.state === "sent" && one.link && (
              <Button look="quiet" aria-expanded={shown} aria-label={shown ? "Hide the link" : "Show the link again"} onClick={() => onShow(shown ? undefined : one.id)}>
                {shown ? "Hide link" : "Show link"}
              </Button>
            )}
            <Act look="quiet" aria-label={`${one.state === "sent" ? "Take back" : "Clear"} the invitation: ${who}`} onPress={() => send("invitation", { id: one.id, back: true })}>
              {one.state === "sent" ? "Take back" : "Clear"}
            </Act>
          </div>
        </>
      )}
    </li>
  )
}

function Form({ invites, from, shown, onShow }: { invites: Mine; from: InviteFrom; shown: string | undefined; onShow: (id: string | undefined) => void }) {
  const asked = typeof from === "object" ? from : undefined
  const [inCircle, setInCircle] = useState(!!asked && "circle" in asked && invites.circles.some((one) => one.id === asked.circle))
  const [circle, setCircle] = useState(asked && "circle" in asked ? asked.circle : "")
  const [second, setSecond] = useState(!!asked && "second" in asked)
  const [amount, setAmount] = useState("")
  const [to, setTo] = useState("")
  const [went, setWent] = useState<{ to: string; ok: boolean }[]>([])
  const [doing, setDoing] = useState<"send" | "link">()
  const { busy, why, run, say } = useAction()
  const wait = useWait(invites.mailAfter)
  const mine = useView("known")?.list ?? [] // who is in the Circle already: for a room or a second yes they are asked again
  const picked = invites.circles.find((one) => one.id === circle) ?? invites.circles[0]
  const link = invites.list.find((one) => one.id === shown)

  /** What is ticked, as the command takes it. Nothing: something is missing, and it was said. */
  function roles(): { circle?: string; second?: number } | undefined {
    const cents = second ? typedCents(amount, invites.currency) : undefined
    if (second && cents === undefined) return void say(`For a second yes, say above what amount. ${HOW}`)
    return { ...(inCircle && picked && { circle: picked.id }), ...(cents !== undefined && { second: cents }) }
  }
  function mail(event: FormEvent) {
    event.preventDefault()
    if (wait > 0) return
    const trouble = addressTrouble(addresses(to))
    if (trouble) return say(trouble)
    const as = roles()
    if (!as) return
    setDoing("send")
    void run(async () => {
      const { sent } = await send("invitePeople", { to, ...as })
      setWent(sent)
      setTo(sent.filter((one) => !one.ok).map((one) => one.to).join(", ")) // what didn't go can be sent again
    })
  }
  function make() {
    if (wait > 0) return
    const as = roles()
    if (!as) return
    setDoing("link")
    void run(async () => {
      const { id } = await send("invitePeople", as)
      onShow(id)
    })
  }
  function leave() {
    const read = understood(amount, invites.currency)
    if (read !== undefined) setAmount(read)
  }
  return (
    <form onSubmit={mail} noValidate>
      <fieldset className="invite-roles">
        <legend>What this does</legend>
        <label className="tick">
          <input type="checkbox" checked disabled readOnly /> Add to my Circle
        </label>
        <p className="note">Always. Being in your Circle opens nothing until you put them in a room or let them into a job.</p>
        <label className="tick">
          <input type="checkbox" checked={inCircle && !!picked} disabled={!picked} onChange={(event) => setInCircle(event.target.checked)} /> Also add to a room
        </label>
        {!picked && <p className="note">Start a room first, under Rooms.</p>}
        {inCircle && picked && (
          <label className="labelled">
            Which room
            <span className="select">
              <select className="field" value={picked.id} onChange={(event) => setCircle(event.target.value)}>
                {invites.circles.map((one) => (
                  <option key={one.id} value={one.id}>
                    {one.name}
                  </option>
                ))}
              </select>
              <Icon name="chevron-down" size={16} />
            </span>
          </label>
        )}
        <label className="tick">
          <input type="checkbox" checked={second} onChange={(event) => (say(undefined), setSecond(event.target.checked))} /> Second yes
        </label>
        {second && (
          <>
            <label className="labelled">
              Above this amount, in {invites.currency}
              <input className="field" inputMode="decimal" value={amount} placeholder="30" onChange={(event) => (say(undefined), setAmount(event.target.value))} onBlur={leave} />
            </label>
            <p className="note">
              Above it, they say yes too, after you. It is one person at a time: whoever confirms takes over{invites.second ? `, and replaces ${invites.second}` : ""}.
            </p>
          </>
        )}
      </fieldset>
      {mine.length > 0 && (inCircle || second) && (
        <label className="labelled">
          From your Circle
          <span className="select">
            <select
              className="field"
              value=""
              onChange={(event) => {
                const picked = event.target.value
                if (picked && !to.toLowerCase().includes(picked)) setTo(to.trim() ? `${to.trim().replace(/,$/, "")}, ${picked}` : picked)
              }}
            >
              <option value="">Pick someone</option>
              {mine.map((one) => (
                <option key={one.id} value={one.to}>
                  {one.name}
                </option>
              ))}
            </select>
            <Icon name="chevron-down" size={16} />
          </span>
        </label>
      )}
      <label className="labelled">
        Their email
        <input className="field" value={to} autoComplete="off" inputMode="email" placeholder="sam@example.com, alex@example.com" onChange={(event) => (say(undefined), setTo(event.target.value))} />
      </label>
      <p className="note">Pact sends each an email. Only that address can confirm. Someone already in your Circle confirms again for a room or a second yes. For several, put commas between them.</p>
      <Problem why={why} />
      {went.length > 0 && (
        <ul className="mailed" aria-label="What was sent">
          {went.map((one) => (
            <li key={one.to} className="small">
              <span className="address">{one.to}</span>
              <br />
              <Chip tone={one.ok ? "good" : "bad"}>{one.ok ? "Sent" : "Couldn’t send. Check the address"}</Chip>
            </li>
          ))}
        </ul>
      )}
      <div className="buttons">
        <Button submit look="go" busy={busy && doing === "send"} disabled={wait > 0}>
          Send
        </Button>
        <Button busy={busy && doing === "link"} disabled={wait > 0} onClick={make}>
          Make a link
        </Button>
      </div>
      {wait > 0 && (
        <p className="note" role="status">
          You can invite again in {wait} {wait === 1 ? "second" : "seconds"}.
        </p>
      )}
      {shown !== undefined && (!link || link.link) && (
        <div className="invite-link" role="group" aria-label="The link">
          {link?.link ? (
            <>
              <Code text={link.link} label="Code for them to scan" />
              <CopyLink key={link.link} link={link.link} />
              <p className="note">It works for {figure(limits.room.mailedDays)} days. Whoever opens it signs in and confirms, and you are asked before they are added.</p>
            </>
          ) : (
            <Skeleton>
              <CodeSkeleton />
            </Skeleton>
          )}
        </div>
      )}
    </form>
  )
}

/** The third way, only from a room: its own code. A code is made when it is asked for, or at once where it is the only way. */
function InPerson({ circle, only }: { circle: Circle; only: boolean }) {
  const [open, setOpen] = useState(only || !!circle.asks?.length)
  return (
    <section className="in-person" aria-labelledby="in-person">
      <h3 id="in-person">In person: a code</h3>
      {open || circle.asks?.length ? (
        <RoomCode circle={circle} />
      ) : (
        <>
          <p className="note">For someone who is with you, or has no email. They scan a code for {cut(circle.name)}, and you check three words.</p>
          <div className="buttons">
            <Button onClick={() => setOpen(true)}>Show a code</Button>
          </div>
        </>
      )}
    </section>
  )
}

/** from: the place it was opened from, which says what is ticked at first. */
export function InviteWindow({ from, onClose }: { from: InviteFrom; onClose: () => void }) {
  const invites = useView("invites")
  const circles = useView("circles")
  const room = typeof from === "object" && "circle" in from ? circles?.find((one) => one.id === from.circle) : undefined
  const [shown, setShown] = useState<string>() // the link invitation whose code is shown
  return (
    <Dialog title="Add a Pact" onClose={onClose}>
      {invites === undefined && (
        <Skeleton>
          <Line w="9em" />
          <Line w="5em" />
          <Line w="5em" />
          <Line w="7em" />
          <Pill />
          <Line w="80%" />
          <div className="buttons">
            <Pill w="5em" />
            <Pill w="8em" />
          </div>
        </Skeleton>
      )}
      {invites !== undefined && !invites?.can && (room ? <p>Email invitations aren’t set up here. A code still adds someone to this room.</p> : <p>Inviting needs this Mac to be signed in. Sign in under Settings.</p>)}
      {invites?.can && <Form invites={invites} from={from} shown={shown} onShow={setShown} />}
      {invites !== undefined && room && <InPerson circle={room} only={!invites?.can} />}
      {invites && invites.list.length > 0 && (
        <section aria-labelledby="invite-list">
          <h3 id="invite-list">Invitations</h3>
          <ul className="invite-list">
            {invites.list.map((one) => (
              <Row key={one.id} one={one} currency={invites.currency} shown={shown === one.id} onShow={setShown} />
            ))}
          </ul>
        </section>
      )}
      <div className="buttons end">
        <Button onClick={onClose}>Done</Button>
      </div>
    </Dialog>
  )
}
