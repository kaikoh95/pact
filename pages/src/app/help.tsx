// Helping with a friend's job: being asked, and this Mac's own part of it. What the friend wrote is only ever shown
// as text.
import { useState } from "react"
import type { Job, Room, Views, WorkList } from "../../../service/src/contract.ts"
import { send, useView } from "../line.ts"
import { Act, Button, Card } from "../look/button.tsx"
import { Icon } from "../look/icon.tsx"
import { cut } from "../look/people.tsx"
import { day } from "../look/words.ts"
import { offered } from "./here.tsx"
import { Markdown } from "./markdown.tsx"
import { signedIn } from "./phone-sign.ts"

type Part = NonNullable<Job["part"]>
type Mine = Views["helping"]["mine"]
const USUAL: Mine = { minutes: 60, keep: 20 }
const MONTH = 30 * 86_400_000

const long = (minutes: number | null) => (minutes === null ? "as long as it takes" : minutes < 60 ? `${minutes} minutes` : minutes === 60 ? "1 hour" : `${minutes / 60} hours`)

/** The list this Mac helps with for a part's job, and the part of it being worked on. */
export function usePart(part: Part | undefined) {
  const room = useView(part?.room && offered("room") ? `room/${part.room}` : undefined)
  const me = room?.people.find((person) => person.you)?.id
  const list = room?.lists.find((one) => one.you === "helping")
  return { list, line: list?.parts.find((one) => one.who === me && one.state === "working") }
}

export function ForWhom({ part }: { part: Part }) {
  const { line } = usePart(part)
  return (
    <span>
      For {cut(part.for)}
      {line?.of ? ` · ${line.found ?? 0} of ${line.of}` : ""}
    </span>
  )
}

/** How far the part is, and, on asking, exactly what goes back. */
export function YourPart({ job }: { job: Job }) {
  const part = job.part!
  const { line } = usePart(part)
  const [open, setOpen] = useState(false)
  return (
    <>
      {!!line?.of && (
        <div className="found" role="progressbar" aria-label={`${line.found ?? 0} of ${line.of} found`} aria-valuemin={0} aria-valuemax={line.of} aria-valuenow={line.found ?? 0}>
          <i style={{ width: `${(100 * (line.found ?? 0)) / line.of}%` }} />
        </div>
      )}
      {part.sent && (
        <section className="goes" aria-label={`What goes to ${cut(part.for)}`}>
          <Button look="quiet" aria-expanded={open} onClick={() => setOpen(!open)}>
            What goes to {cut(part.for)}
          </Button>
          {open && (
            <Card className="result">
              <Markdown text={part.sent} theirs />
            </Card>
          )}
        </section>
      )}
    </>
  )
}

/** In the room: the offer while they are asked, and the way out while they help. */
export function Helping({ list, room }: { list: WorkList; room: Room }) {
  const asker = cut(room.people.find((person) => person.id === list.asker)?.name ?? "Someone")
  const signer = useView("browsers")?.signer
  if (list.state !== "going") return null
  if (list.you === "asked") return <Offer list={list} room={room} asker={asker} />
  if (list.you !== "helping") return null
  return (
    <Card className="notice">
      <p>
        You’re helping {asker} with {list.title}.
      </p>
      <Act onPress={() => send("help", { room: room.id, list: list.id, yes: false, ...signedIn(room, list, signer, { kind: "help.ended", list: list.id }) })}>Stop helping</Act>
    </Card>
  )
}

function Offer({ list, room, asker }: { list: WorkList; room: Room; asker: string }) {
  const usual = useView("helping")?.mine ?? USUAL
  const [own, setOwn] = useState<Partial<Mine>>({})
  const [change, setChange] = useState(false)
  const [next, setNext] = useState(false)
  const [until] = useState(() => Date.now() + MONTH)
  const { minutes, keep } = { ...usual, ...own }
  const title = `Help ${asker}?`
  const signer = useView("browsers")?.signer
  // a yes is written in the room's record as theirs; a "Not now" before any yes writes nothing there
  const answer = (yes: boolean) => send("help", { room: room.id, list: list.id, yes, ...(yes && { minutes, keep, ...(next && { always: until }), ...signedIn(room, list, signer, { kind: "help.offered", list: list.id }) }) })
  return (
    <Card as="section" className="notice invited" role="group" aria-label={title}>
      <h2>{title}</h2>
      <p>
        <b>{list.title}</b> · {list.parts.length === 1 ? "1 part" : `${list.parts.length} parts`}
      </p>
      <p>Your Pact opens web pages in a clean window. It can’t see your things.</p>
      <p className="note">Your AI is used, and its maker’s terms may not foresee this. Sites in {asker}’s parts see your internet address.</p>
      <p className="limits-own">
        Up to {long(minutes)} of your AI’s work, keeping {keep}% of its plan.
        {!change && (
          <button type="button" className="link" onClick={() => setChange(true)}>
            Change
          </button>
        )}
      </p>
      {change && (
        <div className="limit-picks">
          <label className="labelled">
            At most
            <span className="select">
              <select className="field" value={String(minutes)} onChange={(event) => setOwn({ ...own, minutes: event.target.value === "null" ? null : Number(event.target.value) })}>
              {[30, 60, 120, 240, null].map((one) => (
                <option key={String(one)} value={String(one)}>
                  {long(one)}
                </option>
              ))}
            </select>
            <Icon name="chevron-down" size={16} />
            </span>
          </label>
          <label className="labelled">
            Keep of your plan
            <span className="select">
              <select className="field" value={keep} onChange={(event) => setOwn({ ...own, keep: Number(event.target.value) })}>
              {[10, 20, 50, 80].map((one) => (
                <option key={one} value={one}>
                  {one}%
                </option>
              ))}
            </select>
            <Icon name="chevron-down" size={16} />
            </span>
          </label>
        </div>
      )}
      <label className="tick">
        <input type="checkbox" checked={next} onChange={(event) => setNext(event.target.checked)} />
        <span>
          Also next time, until {day(until)}
        </span>
      </label>
      <div className="buttons">
        <Act onPress={() => answer(false)}>Not now</Act>
        <Act look="go" onPress={() => answer(true)}>
          Help
        </Act>
      </div>
    </Card>
  )
}
