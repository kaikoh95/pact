// The group's question: what was asked, who said what, and how it ended.
import type { GroupQuestion, Room } from "../../../service/src/contract.ts"
import { Icon } from "./icon.tsx"
import { cut } from "./people.tsx"
import { time } from "./words.ts"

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

export function Group({ step, room }: { step: GroupQuestion; room: Room }) {
  const name = (id: string) => {
    const person = room.people.find((one) => one.id === id)
    return person?.you ? "You" : cut(person?.name ?? "Someone")
  }
  const asks = room.people.filter((person) => !step.without.includes(person.id) && person.state !== "asked")
  const yes = Object.values(step.answers).filter(Boolean).length
  const leader = room.rule.by === "leader" ? room.rule.leader : undefined
  const checked = Object.entries(step.checked)
  const wrong = checked.filter(([, found]) => found === "wrong")
  return (
    <div className="ask group-ask" role="group" aria-label={step.title}>
      <h3 className="ask-title">{step.title}</h3>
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
              <span>{name(person.id)}</span>
              <span className="said">{said === undefined ? "No answer yet" : said ? "Yes" : "No"}</span>
            </li>
          )
        })}
      </ul>
      {step.without.length > 0 && <p className="note">{step.without.map(name).join(" and ")} {step.without.length === 1 ? "hasn’t joined, so isn’t asked." : "haven’t joined, so aren’t asked."}</p>}
      {step.gone && <p className="note">A lost device of {step.gone.join(" and ")} isn’t counted.</p>}
      {step.early && <p className="note">Asked before everyone had time to join.</p>}
      {step.late !== undefined && <p className="note">It reached your Mac {Math.round(step.late / 60_000)} minutes after the time it gives.</p>}
      {step.state === "waiting" ? <p className="note">Open until {time(step.until)}</p> : <p className="ends">{ENDS[step.state]}</p>}
      {checked.length > 0 && <p className="ends">{wrong.length ? `Disputed by ${wrong.map(([id]) => name(id)).join(" and ")}` : `Checked by ${checked.map(([id]) => name(id)).join(" and ")}`}</p>}
    </div>
  )
}
