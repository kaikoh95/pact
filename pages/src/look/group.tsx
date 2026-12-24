// The group's question, the same in the room, on Now and on the layer: what was asked, who said what, and how it ended.
import { useState } from "react"
import type { RoomBody } from "../../../engine/src/types.ts"
import type { GroupQuestion, Room } from "../../../service/src/contract.ts"
import { send, useView } from "../line.ts"
import { away, phones } from "../wire.ts"
import { useAction } from "./action.ts"
import { Button, Problem } from "./button.tsx"
import { Icon } from "./icon.tsx"
import { cut } from "./people.tsx"
import { checks, votes, type Parts } from "./vote.ts"
import { money, time } from "./words.ts"

/** A late entry with both times, as the plan words it: "14:05, reached your Mac at 15:30". */
export const reachedLate = (at: number, late: number) => `${time(at)}, reached your Mac at ${time(at + late)}`

const ENDS: Record<Exclude<GroupQuestion["state"], "waiting">, string> = {
  yes: "The room said yes",
  no: "The room said no",
  late: "No answer in time",
  ended: "Ended without an answer",
  begun: "Being done",
  done: "Done",
  failed: "Didn’t work",
  unknown: "It isn’t known whether it happened",
}
const HAPPENED: GroupQuestion["state"][] = ["done", "failed", "unknown"]

/** Whether this question still waits for their own yes or no. */
export const wantsAnswer = (step: GroupQuestion, room: Room) => {
  const me = room.people.find((person) => person.you)
  return step.state === "waiting" && !!step.you && !!me && step.answers[me.id] === undefined
}

/** Away from the Mac an answer is signed here, with this browser's own key for the circle. The Mac hears of that key
 *  before the first answer. Nothing: at the Mac, where the service signs, or where this can't be signed yet. */
async function signed<B extends RoomBody>(circle: string, device: string | undefined, parts: Parts<B> | undefined) {
  const phone = phones()
  if (!phone || !device || !parts) return undefined
  const mine = await phone(circle)
  if (!mine.told) {
    await send("circle", { id: circle, phone: { id: device, key: mine.key } })
    await mine.heard()
  }
  return mine.write(parts.log, parts.by, parts.body, parts.seen)
}

export function Group({ step, room, open, level = 3 }: { step: GroupQuestion; room: Room; open?: () => void; level?: 2 | 3 }) {
  const me = room.people.find((person) => person.you)!
  const device = useView(away() ? "browsers" : undefined)?.signer?.device
  const vote = async (yes: boolean) => {
    const event = await signed(step.sign.circle, device, device ? votes(step.sign, step.step, device, yes) : undefined)
    return send("vote", { room: room.id, step: step.step, yes, ...(event && { signed: event }) })
  }
  const check = async (right: boolean) => {
    const event = await signed(step.sign.circle, device, device ? checks(step.sign, step.step, device, right) : undefined)
    return send("check", { room: room.id, step: step.step, right, ...(event && { signed: event }) })
  }
  const name = (id: string) => {
    const person = room.people.find((one) => one.id === id)
    return person?.you ? "You" : cut(person?.name ?? "Someone")
  }
  const by = (ids: string[]) => ids.map((id) => (id === me.id ? "you" : name(id))).join(" and ")
  const asks = room.people.filter((person) => !step.without.includes(person.id) && person.state !== "asked")
  const yes = Object.values(step.answers).filter(Boolean).length
  const leader = room.rule.by === "leader" ? room.rule.leader : undefined
  const checked = Object.entries(step.checked)
  const wrong = checked.filter(([, found]) => found === "wrong")
  const mine = step.answers[me.id]
  const toCheck = HAPPENED.includes(step.state) && step.by !== me.id && me.state !== "left" && step.checked[me.id] === undefined
  // Their own share, while it is theirs to say yes to.
  const share = step.state === "waiting" ? room.shares.find((one) => one.step === step.step && one.from === me.id) : undefined
  const title = share ? `Pay ${money(share.cents, share.currency)} to ${name(share.to)}?` : step.title
  const Title = `h${level}` as const
  return (
    <div className="ask group-ask" role="group" aria-label={title}>
      {open && (
        <button type="button" className="ask-job link" onClick={open}>
          {room.title}
        </button>
      )}
      <Title className="ask-title">{title}</Title>
      {share && <p className="ask-line">{step.title}</p>}
      {step.lines.map((line, i) => (
        <p key={i} className="ask-line">
          {line}
        </p>
      ))}
      <p className="ask-line">
        {name(step.by) === "You" ? "You ask" : `${name(step.by)} asks`} · {leader ? `${name(leader)} decides` : `${yes} of ${step.of} said yes`}
      </p>
      <ul className="answers">
        {asks.map((person) => {
          const said = step.answers[person.id]
          return (
            <li key={person.id} data-said={said === undefined ? "no answer" : said ? "yes" : "no"}>
              <span className="mark" aria-hidden="true">
                {said === undefined ? "…" : <Icon name={said ? "check" : "x"} size={14} />}
              </span>
              {name(person.id)}
              <span className="hidden">, {said === undefined ? "no answer yet" : said ? "yes" : "no"}</span>
            </li>
          )
        })}
      </ul>
      {step.without.length > 0 && <p className="note">{step.without.map(name).join(" and ")} {step.without.length === 1 ? "hasn’t joined, so isn’t asked." : "haven’t joined, so aren’t asked."}</p>}
      {step.gone && <p className="note">A lost device of {step.gone.join(" and ")} isn’t counted.</p>}
      {step.early && <p className="note">Asked before everyone had time to join.</p>}
      {step.late !== undefined && (
        <p className="note">
          {step.lateAt !== undefined ? `${reachedLate(step.lateAt, step.late)}.` : `It reached your Mac ${Math.round(step.late / 60_000)} minutes after the time it gives.`}
        </p>
      )}
      {step.state === "waiting" ? <p className="note">Open until {time(step.until)}</p> : <p className="ends">{ENDS[step.state]}</p>}
      {step.state === "waiting" && mine !== undefined && <p className="ends">You said {mine ? "yes" : "no"}</p>}
      {checked.length > 0 && <p className="ends">{wrong.length ? `Disputed by ${by(wrong.map(([id]) => id))}` : `Checked by ${by(checked.map(([id]) => id))}`}</p>}
      {wantsAnswer(step, room) && <Two no="Not now" yes="Yes" press={vote} />}
      {toCheck && <Two no="Something’s wrong" yes="It’s right" press={check} />}
    </div>
  )
}

/** The two ways to answer. After one, neither can be pressed again while the view catches up. */
function Two({ no, yes, press }: { no: string; yes: string; press: (yes: boolean) => Promise<unknown> }) {
  const { busy, why, run } = useAction()
  const [done, setDone] = useState(false)
  const answer = (said: boolean) => void run(async () => (await press(said), setDone(true)))
  return (
    <>
      <div className="ask-buttons">
        <Button busy={busy || done} onClick={() => answer(false)}>
          {no}
        </Button>
        <Button look="go" busy={busy || done} onClick={() => answer(true)}>
          {yes}
        </Button>
      </div>
      <Problem why={why} />
    </>
  )
}
