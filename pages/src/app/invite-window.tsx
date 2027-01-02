// In code a room is still a "circle", and someone in your Circle a "friend".
import { limits } from "../../../engine/src/limits.ts"
import { useEffect, useId, useState, type FormEvent } from "react"
import { typedCents, written } from "../../../engine/src/money.ts"
import type { Circle, Invite, Views } from "../../../service/src/contract.ts"
import { addresses, addressTrouble } from "../../../sealed/src/invite.ts"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Act, Button, Chip, Problem } from "../look/button.tsx"
import { Line, Pill, Skeleton } from "../look/skeleton.tsx"
import { Icon } from "../look/icon.tsx"
import { Rows } from "../look/rows.tsx"
import { cut } from "../look/people.tsx"
import { understood } from "../look/words.ts"
import { Dialog } from "./dialog.tsx"
import { RoomCode, useMine, useWait } from "./join.tsx"
import { Code, CopyLink } from "./pair.tsx"
import { Revoke } from "./revoke.tsx"
import { TabList } from "./tabs.tsx"

type Mine = NonNullable<Views["invites"]>
type InviteFrom = "circle" | { circle: string } | { second: true }

const seenWhole = (element: HTMLElement | null) => element?.scrollIntoView({ block: "center" })
const HOW = "Write an amount, such as 30 or 12.50."
const until = (at: number) => new Date(at).toLocaleString(undefined, { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" })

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

function Labels({ one, currency }: { one: Invite; currency: string }) {
  return (
    <span className="labels">
      <Chip>Circle</Chip>
      {one.circles?.map((name, i) => <Chip key={i}>Room: {name}</Chip>)}
      {one.second !== undefined && <Chip tone="warm">Second yes: over {written({ cents: one.second, currency }, currency)}</Chip>}
    </span>
  )
}

/** A link that still waits for somebody. Closed, it is one line. */
function LinkCard({ one, link, currency, open, onOpen }: { one: Invite; link: string; currency: string; open: boolean; onOpen: (open: boolean) => void }) {
  const id = useId()
  return (
    <div className="link-card">
      <button type="button" className="link-head" aria-expanded={open} aria-controls={id} onClick={() => onOpen(!open)}>
        <span className="link-words">
          <b>Link</b>
          <Labels one={one} currency={currency} />
          {!open && <span className="note">Works until {until(one.until)}</span>}
        </span>
        <Icon name="chevron-down" size={18} />
      </button>
      {open && (
        <div id={id} ref={seenWhole} className="link-body">
          <Code text={link} label="Code for them to scan" />
          <p className="note">Works until {until(one.until)}. Whoever opens it signs in and confirms, and you are asked before they are added.</p>
          <CopyLink link={link} beside={<Revoke link who="Link" press={() => send("invitation", { id: one.id, back: true })} />} />
        </div>
      )}
    </div>
  )
}

/** What is open now. One that runs out while this shows goes by itself. */
function useStillOpen(list: Invite[] | undefined): Invite[] {
  const [now, setNow] = useState(Date.now)
  const open = (list ?? []).filter((one) => one.state !== "sent" || one.until > now)
  const next = Math.min(...open.filter((one) => one.state === "sent").map((one) => one.until))
  useEffect(() => {
    if (!Number.isFinite(next)) return
    const wait = setTimeout(() => setNow(Date.now()), Math.min(Math.max(0, next - Date.now()) + 50, 2 ** 31 - 1))
    return () => clearTimeout(wait)
  }, [next, now])
  return open
}

function Row({ one, currency }: { one: Invite; currency: string }) {
  const who = one.to ?? "Link"
  return (
    <>
      <span className="address">{one.to ? one.to : <b>Link</b>}</span>
      <Labels one={one} currency={currency} />
      {one.state === "asks" ? (
        <LetIn one={one} />
      ) : (
        <>
          {one.state === "sent" && <span className="note">{one.to ? "Sent. Works" : "Works"} until {until(one.until)}</span>}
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
            {one.state === "sent" ? (
              <Revoke link={!one.to} who={who} press={() => send("invitation", { id: one.id, back: true })} />
            ) : (
              <Act look="quiet" aria-label={`Clear the invitation: ${who}`} onPress={() => send("invitation", { id: one.id, back: true })}>
                Clear
              </Act>
            )}
          </div>
        </>
      )}
    </>
  )
}

function Form({ invites, from, onLink }: { invites: Mine; from: InviteFrom; onLink: (id: string) => void }) {
  const asked = typeof from === "object" ? from : undefined
  const [inCircle, setInCircle] = useState(!!asked && "circle" in asked && invites.circles.some((one) => one.id === asked.circle))
  const [title, setTitle] = useState("")
  const mineIn = useMine()
  const [chosen, setChosen] = useState<string[]>(asked && "circle" in asked ? [asked.circle] : invites.circles.length === 1 ? [invites.circles[0]!.id] : [])
  const [fresh, setFresh] = useState(false)
  // With no room yet, the only one to add them to is a new one.
  const making = fresh || (!invites.circles.length && !chosen.length)
  const [second, setSecond] = useState(!!asked && "second" in asked)
  const [amount, setAmount] = useState("")
  const [to, setTo] = useState("")
  const [went, setWent] = useState<{ to: string; ok: boolean }[]>([])
  const [doing, setDoing] = useState<"send" | "link">()
  const { busy, why, run, say } = useAction()
  const wait = useWait(invites.mailAfter)
  const mine = useView("known")?.list ?? []

  function roles(): { circles?: string[]; second?: number } | undefined {
    if (inCircle && making && !title.trim()) return void say("Name your new room first.")
    if (inCircle && !making && !chosen.length) return void say("Tick a room first.")
    const cents = second ? typedCents(amount, invites.currency) : undefined
    if (second && cents === undefined) return void say(`For a second yes, say above what amount. ${HOW}`)
    return { ...(inCircle && chosen.length > 0 && { circles: chosen }), ...(cents !== undefined && { second: cents }) }
  }
  /** The room begins only as somebody is invited to it. */
  async function withRoom<A extends { circles?: string[] }>(as: A): Promise<A> {
    if (!inCircle || !making) return as
    const { circle } = await send("newCircle", { name: title.trim(), me: { name: mineIn.own?.trim() || "Me", avatar: mineIn.avatar } })
    const circles = [...(as.circles ?? []), circle]
    setChosen(circles)
    setFresh(false)
    setTitle("")
    return { ...as, circles }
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
      const { sent } = await send("invitePeople", { to, ...(await withRoom(as)) })
      setWent(sent)
      setTo(sent.filter((one) => !one.ok).map((one) => one.to).join(", "))
    })
  }
  function make() {
    if (wait > 0) return
    const as = roles()
    if (!as) return
    setDoing("link")
    void run(async () => {
      const { id } = await send("invitePeople", await withRoom(as))
      if (id !== undefined) onLink(id)
    })
  }
  function leave() {
    const read = understood(amount, invites.currency)
    if (read !== undefined) setAmount(read)
  }
  return (
    <form onSubmit={mail} noValidate>
      <fieldset className="invite-roles">
        <legend className="hidden">What the invite does</legend>
        <label className="tick">
          <input type="checkbox" checked disabled readOnly /> Add to my Circle
        </label>
        <p className="note">Always. Being in your Circle opens nothing until you put them in a room or let them into a job.</p>
        <label className="tick">
          <input type="checkbox" checked={inCircle} onChange={(event) => (say(undefined), setInCircle(event.target.checked))} /> Also add to a room
        </label>
        {inCircle && (
          <div className="which-room">
            {invites.circles.length > 0 && (
              <Rows box items={invites.circles} total={invites.circles.length} more={() => {}} label="Which rooms" className="lines" tall={44}>
                {(one) => (
                  <label className="tick">
                    <input type="checkbox" checked={chosen.includes(one.id)} onChange={(event) => (say(undefined), setChosen(event.target.checked ? [...chosen, one.id] : chosen.filter((id) => id !== one.id)))} /> <span>{one.name}</span>
                  </label>
                )}
              </Rows>
            )}
            {invites.circles.length > 0 && (
              <label className="tick">
                <input type="checkbox" checked={fresh} onChange={(event) => (say(undefined), setFresh(event.target.checked))} /> A new room
              </label>
            )}
            {making && (
              <label className="labelled">
                Name your new room
                <input className="field" value={title} maxLength={limits.room.nameLetters} placeholder="Family, Flatmates, Work…" onChange={(event) => (say(undefined), setTitle(event.target.value))} />
              </label>
            )}
          </div>
        )}
        <label className="tick">
          <input type="checkbox" checked={second} onChange={(event) => (say(undefined), setSecond(event.target.checked))} /> Ask them to be my second yes
        </label>
        <p className="note">For big purchases. Above an amount you choose, Pact pays only after you say yes and they do too.</p>
        {second && (
          <>
            <label className="labelled">
              Above this amount, in {invites.currency}
              <input className="field" inputMode="decimal" value={amount} placeholder="30" onChange={(event) => (say(undefined), setAmount(event.target.value))} onBlur={leave} />
            </label>
            <p className="note">It is one person at a time: whoever confirms takes over{invites.second ? `, and replaces ${invites.second}` : ""}.</p>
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
    </form>
  )
}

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

export function InviteWindow({ from, onClose }: { from: InviteFrom; onClose: () => void }) {
  const invites = useView("invites")
  const circles = useView("circles")
  const room = typeof from === "object" && "circle" in from ? circles?.find((one) => one.id === from.circle) : undefined
  const [shown, setShown] = useState<string>()
  const [at, setAt] = useState<"new" | "links" | "mailed">("new")
  const id = useId()
  const list = useStillOpen(invites?.list)
  const links = list.filter((one) => one.to === undefined), mailed = list.filter((one) => one.to !== undefined)
  const tabbed = !!invites && (invites.can || invites.list.length > 0)
  return (
    <Dialog steady={tabbed} title="Add a Pact" onClose={onClose}>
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
      {invites !== undefined && (
        <>
          {tabbed && <TabList id={id} label="Invite, or see what is open" at={at} onPick={setAt} tabs={[["new", "New Invite"], ["links", "Links", links.length], ["mailed", "Invitations", mailed.length]]} />}
          <div role={tabbed ? "tabpanel" : undefined} id={`${id}panel`} aria-labelledby={tabbed ? `${id}${at}` : undefined} className={tabbed ? "devices-panel steady-panel" : "devices-panel"}>
            <div hidden={at !== "new"}>
              {invites?.can && <Form invites={invites} from={from} onLink={(made) => (setShown(made), setAt("links"))} />}
              {room && <InPerson circle={room} only={!invites?.can} />}
            </div>
            {at !== "new" && invites && (at === "links" ? links : mailed).length === 0 && <p className="note">{at === "links" ? "No links yet. Make one under New Invite." : "No invitations yet. Send one under New Invite."}</p>}
            {at === "links" && invites && links.length > 0 && (
              <Rows items={links} total={links.length} more={() => {}} label="Links" className="link-list" tall={92}>
                {(one) =>
                  one.state === "sent" && one.link ? (
                    <LinkCard one={one} link={one.link} currency={invites.currency} open={(shown ?? (links.length === 1 ? one.id : "")) === one.id} onOpen={(open) => setShown(open ? one.id : "")} />
                  ) : (
                    <div className="link-card link-body">
                      <Row one={one} currency={invites.currency} />
                    </div>
                  )
                }
              </Rows>
            )}
            {at === "mailed" && invites && mailed.length > 0 && (
              <Rows box items={mailed} total={mailed.length} more={() => {}} label="Invitations" className="invite-list" tall={120}>
                {(one) => <Row one={one} currency={invites.currency} />}
              </Rows>
            )}
          </div>
        </>
      )}
      <div className="buttons end">
        <Button onClick={onClose}>Done</Button>
      </div>
    </Dialog>
  )
}
