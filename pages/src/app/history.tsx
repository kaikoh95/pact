import { useState } from "react"
import { written } from "../../../engine/src/money.ts"
import type { JobLine } from "../../../service/src/contract.ts"
import { useView } from "../line.ts"
import { Loading } from "../look/button.tsx"
import { Icon } from "../look/icon.tsx"
import { day, STATES } from "../look/words.ts"
import { Page } from "./page.tsx"
import { SaveProof } from "./proof.tsx"
import { Link } from "./router.tsx"
import { WhyList } from "./why.tsx"

const when = (job: JobLine, currency: string) => {
  // a job that didn't finish, but paid or sent something all the same, says so here, money and all
  if (/^(Stopped|It didn't work)\. /.test(job.line)) return `${day(job.ended ?? job.started)}. ${job.line}`
  const parts = [day(job.ended ?? job.started)]
  if (job.cents !== undefined && job.currency) parts.push(written({ cents: job.cents, currency: job.currency }, currency))
  if (job.state !== "done") parts.push(STATES[job.state])
  return parts.join(", ")
}

function Picked({ id }: { id: string }) {
  const job = useView(`job/${id}`)
  return (
    <section className="history-why panel gel" aria-labelledby="why">
      <h2 id="why">Why?</h2>
      {job === undefined && <Loading />}
      {job === null && <p>That job isn’t here any more.</p>}
      {job && (
        <>
          <Link className="link" to={`/job/${job.id}`}>
            {job.title || "Untitled"}
          </Link>
          <WhyList job={job} />
          <div className="buttons">
            <Link className="btn plain" to={`/job/${job.id}/replay`}>
              <Icon name="play" size={18} />
              Replay
            </Link>
            <SaveProof job={job.id} look="go" />
          </div>
        </>
      )}
    </section>
  )
}

export function History({ picked }: { picked: string | undefined }) {
  const history = useView("history")
  const me = useView("me")
  const [search, setSearch] = useState("")
  const wanted = search.trim().toLocaleLowerCase()
  const found = history?.filter((job) => job.title.toLocaleLowerCase().includes(wanted))
  const shown = picked ?? found?.[0]?.id

  return (
    <Page
      wide
      title="History"
      back={picked ? { to: "/history", words: "All history" } : undefined}
      side={
        <label className="search gel">
          <Icon name="search" size={18} />
          <input type="search" aria-label="Search" placeholder="Search" value={search} onChange={(event) => setSearch(event.target.value)} />
        </label>
      }
    >
      {!history && <Loading />}
      {history?.length === 0 && (
        <div className="empty">
          <Icon name="list" size={32} />
          <p>Nothing has finished yet. What Pact does for you shows up here, with who did what.</p>
        </div>
      )}
      {history && history.length > 0 && (
        <div className="history" data-picked={picked ? true : undefined}>
          {found!.length === 0 ? (
            <p className="empty">Nothing with that name.</p>
          ) : (
            <ul className="history-list" aria-label="Finished">
              {found!.map((job) => (
                <li key={job.id}>
                  <Link className="card history-row" to={`/history/${job.id}`} aria-current={job.id === shown ? "true" : undefined}>
                    <span className="outcome" data-state={job.state}>
                      <Icon name={job.state === "done" ? "check" : job.state === "failed" ? "triangle-alert" : "square"} />
                    </span>
                    <span className="row-words">
                      <b>{job.title || "Untitled"}</b>
                      <span>{when(job, me?.currency ?? "")}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {shown && <Picked key={shown} id={shown} />}
        </div>
      )}
    </Page>
  )
}
