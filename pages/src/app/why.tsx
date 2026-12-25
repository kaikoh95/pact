// "Why?": who did what, and how sure anyone can be of it.
import type { Job } from "../../../service/src/contract.ts"
import { useView } from "../line.ts"
import { Chip } from "../look/button.tsx"
import { Face } from "../look/face.tsx"
import { Icon } from "../look/icon.tsx"
import { MORE, Rows, useShown } from "../look/rows.tsx"
import { time } from "../look/words.ts"

const sure = ({ allowed, happened }: Job["labels"]) => {
  if (happened === "disputed") return "A check found a problem."
  if (allowed === "not controlled") return "Some of this happened outside Pact’s hands."
  return happened === "witnessed" ? "Limits held, and someone else saw it." : "Limits held. Nobody else has checked it."
}

export function WhyList({ job }: { job: Job }) {
  const me = useView("me")
  const names: Record<string, string> = { you: "You", pact: me?.pact ?? "Pact", gate: "Your limits", ai: job.ai && job.ai !== "the recipe" ? `${me?.pact ?? "Pact"} via ${job.ai}` : (me?.pact ?? "Pact") }
  // every step Pact took is a line, so a long job shows the first of them, then more at each press
  const [many, more] = useShown(job.id, MORE)
  const lines = job.why.map((why, i) => ({ ...why, id: String(i) }))
  return (
    <>
      {job.why.length === 0 && <p className="note">Nothing to explain yet.</p>}
      <Rows items={lines.slice(0, many)} total={lines.length} more={more} label="Why" className="why" tall={72}>
        {(why) => {
          // "other" is another person, who is named in the words themselves.
          const who: string = why.who
          return (
            <>
              <span className="why-mark" data-who={who}>{who === "pact" && me ? <Face kind={me.avatar} size={36} /> : <Icon name={who === "you" || who === "other" ? "user" : who === "gate" ? "shield-check" : "sparkles"} size={18} />}</span>
              <div>
                <p className="why-words">{why.words}</p>
                <p className="note">
                  {who !== "other" && `${names[who]}, `}
                  {time(why.at)}
                </p>
                {why.note && <p className="note">{why.note}</p>}
              </div>
            </>
          )
        }}
      </Rows>
      <div className="labels">
        <Chip tone={job.labels.allowed === "enforced" ? "good" : "warm"}>{job.labels.allowed === "enforced" ? "Enforced" : "Not controlled"}</Chip>
        <Chip tone={job.labels.happened === "witnessed" ? "good" : job.labels.happened === "disputed" ? "bad" : "soft"}>{job.labels.happened === "witnessed" ? "Witnessed" : job.labels.happened === "disputed" ? "Disputed" : "Claimed"}</Chip>
        <span className="note">{sure(job.labels)}</span>
      </div>
      {job.proof.ok ? (
        <p className="note">{job.proof.entries} signed entries, all check out</p>
      ) : (
        <p className="problem">
          <Icon name="triangle-alert" size={18} />
          <span>{job.proof.problem ?? "The record doesn’t check out."}</span>
        </p>
      )}
    </>
  )
}
