import { useLayoutEffect, useRef, useState } from "react"
import type { Job } from "../../../service/src/contract.ts"
import { useView } from "../line.ts"
import { Chip } from "../look/button.tsx"
import { OwnFace } from "../look/face.tsx"
import { Icon } from "../look/icon.tsx"
import { Line, Pill, Row } from "../look/skeleton.tsx"
import { time } from "../look/words.ts"
import { newestFirst } from "./newest.ts"

const sure = ({ allowed, happened }: Job["labels"]) => {
  if (happened === "disputed") return "A check found a problem."
  if (allowed === "not controlled") return "Some of this happened outside Pact’s hands."
  return happened === "witnessed" ? "Limits held, and someone else saw it." : "Limits held. Nobody else has checked it."
}

function Steps({ job }: { job: Job }) {
  const me = useView("me")
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null), had = useRef(0)
  const all = newestFirst(job.why)
  // A step that comes while they read further down mustn't push away what they read. Safari doesn't see to that itself.
  useLayoutEffect(() => {
    const here = box.current, rows = here?.querySelectorAll("li"), more = all.length - had.current
    if (here && here.scrollTop > 0 && more > 0) here.scrollTop += (rows?.[more]?.offsetTop ?? 0) - (rows?.[0]?.offsetTop ?? 0)
    had.current = all.length
  }, [all.length])
  const names: Record<string, string> = { you: "You", pact: me?.pact ?? "Pact", gate: "Your limits", ai: job.ai && job.ai !== "the recipe" ? `${me?.pact ?? "Pact"} via ${job.ai}` : (me?.pact ?? "Pact") }
  const list = (
    <ol className="why">
      {(open ? all : all.slice(0, 1)).map(({ why, n }) => {
        const who: string = why.who
        return (
          <li key={n} data-who={who}>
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
  )
  return (
    <>
      {all.length > 1 && (
        <button type="button" className="runs-line" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span>{open ? `All ${all.length}, newest first` : `Latest of ${all.length}`}</span>
          <Icon name={open ? "chevron-down" : "chevron-right"} size={16} />
        </button>
      )}
      {open ? (
        <div ref={box} className="why-box" role="region" aria-labelledby="why" tabIndex={0}>
          {list}
        </div>
      ) : (
        list
      )}
    </>
  )
}

export function WhyList({ job }: { job: Job }) {
  return (
    <>
      {job.why.length === 0 ? <p className="note">Nothing to explain yet.</p> : <Steps key={job.id} job={job} />}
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
        <li>
          <Row mark={40} />
        </li>
      </ol>
      <div className="labels">
        <Pill tall={30} w="6em" />
        <Pill tall={30} w="6em" />
      </div>
      <Line w="60%" />
    </>
  )
}
