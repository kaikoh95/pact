import type { Job } from "../../../service/src/contract.ts"
import { useView } from "../line.ts"
import { Chip } from "../look/button.tsx"
import { OwnFace } from "../look/face.tsx"
import { Icon } from "../look/icon.tsx"
import { Line, Pill, Row } from "../look/skeleton.tsx"
import { time } from "../look/words.ts"

const sure = ({ allowed, happened }: Job["labels"]) => {
  if (happened === "disputed") return "A check found a problem."
  if (allowed === "not controlled") return "Some of this happened outside Pact’s hands."
  return happened === "witnessed" ? "Limits held, and someone else saw it." : "Limits held. Nobody else has checked it."
}

export function WhyList({ job }: { job: Job }) {
  const me = useView("me")
  const names: Record<string, string> = { you: "You", pact: me?.pact ?? "Pact", gate: "Your limits", ai: job.ai && job.ai !== "the recipe" ? `${me?.pact ?? "Pact"} via ${job.ai}` : (me?.pact ?? "Pact") }
  return (
    <>
      {job.why.length === 0 && <p className="note">Nothing to explain yet.</p>}
      {job.why.length > 0 && (
        <div className="why-box" role="region" aria-labelledby="why" tabIndex={0}>
          <ol className="why">
            {job.why.map((why, i) => {
              const who: string = why.who
              return (
                <li key={i} data-who={who}>
                  <span className="why-mark">{who === "pact" && me ? <OwnFace kind={me.avatar} size={36} /> : <Icon name={who === "you" || who === "other" ? "user" : who === "gate" ? "shield-check" : "sparkles"} size={18} />}</span>
                  <div>
                    <p className="why-words">{why.words}</p>
                    <p className="note">
                      {who !== "other" && `${names[who]}, `}
                      {time(why.at)}
                    </p>
                    {why.note && <p className="note">{why.note}</p>}
                  </div>
                </li>
              )
            })}
          </ol>
        </div>
      )}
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

export function WhySkeleton() {
  return (
    <>
      <ol className="why">
        {[0, 1, 2].map((i) => (
          <li key={i}>
            <Row mark={40} />
          </li>
        ))}
      </ol>
      <div className="labels">
        <Pill tall={30} w="6em" />
        <Pill tall={30} w="6em" />
      </div>
      <Line w="60%" />
    </>
  )
}
