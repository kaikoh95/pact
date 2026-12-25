import { useRef, useState } from "react"
import { written } from "../../../engine/src/money.ts"
import type { JobLine } from "../../../service/src/contract.ts"
import { useView } from "../line.ts"
import { Icon } from "../look/icon.tsx"
import { FIRST, Rows, useShown } from "../look/rows.tsx"
import { Line, Pill, Row, Skeleton } from "../look/skeleton.tsx"
import { day, STATES } from "../look/words.ts"
import { Page } from "./page.tsx"
import { SaveProof } from "./proof.tsx"
import { Link } from "./router.tsx"
import { WhyList, WhySkeleton } from "./why.tsx"

const when = (job: JobLine, currency: string) => {
  // a job that didn't finish, but paid or sent something all the same, says so here, money and all
  if (/^(Stopped|It didn't work)\. /.test(job.line)) return `${day(job.ended ?? job.started)}. ${job.line}`
  const parts = [day(job.ended ?? job.started)]
  if (job.cents !== undefined && job.currency) parts.push(written({ cents: job.cents, currency: job.currency }, currency))
  if (job.state !== "done") parts.push(STATES[job.state])
  return parts.join(", ")
}

/** What stands under "Why?" until the job is there. */
function PickedSkeleton() {
  return (
    <>
      <Line w="50%" />
      <WhySkeleton />
      <div className="buttons">
        <Pill w="calc(50% - 5px)" />
        <Pill w="calc(50% - 5px)" />
      </div>
    </>
  )
}

function Picked({ id }: { id: string }) {
  const job = useView(`job/${id}`)
  return (
    <section className="history-why panel gel" aria-labelledby="why">
      <h2 id="why">Why?</h2>
      {job === undefined && (
        <Skeleton>
          <PickedSkeleton />
        </Skeleton>
      )}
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
  const me = useView("me")
  const [search, setSearch] = useState("")
  const wanted = search.trim().toLocaleLowerCase()
  // Only what is shown is sent for. The search is done where all of them are, on the Mac.
  const [many, more] = useShown(wanted)
  const sent = useView(`history/${many}${wanted && `/${encodeURIComponent(wanted)}`}`)
  // Until more of them or another search has arrived, the list stays as it was.
  const last = useRef(sent)
  if (sent) last.current = sent
  const history = sent ?? last.current
  const shown = picked ?? history?.jobs[0]?.id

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
      {!history && (
        <Skeleton>
          <div className="history" data-picked={picked ? true : undefined}>
            <div className="history-list">
              {Array.from({ length: FIRST }, (_, i) => (
                <div key={i} className="card history-row">
                  <Row mark={38} />
                </div>
              ))}
            </div>
            <section className="history-why panel gel">
              <h2>
                <Line w="3em" />
              </h2>
              <PickedSkeleton />
            </section>
          </div>
        </Skeleton>
      )}
      {history?.total === 0 && !wanted && (
        <div className="empty">
          <Icon name="list" size={32} />
          <p>Nothing has finished yet. What Pact does for you shows up here, with who did what.</p>
        </div>
      )}
      {history && (history.total > 0 || wanted) && (
        <div className="history" data-picked={picked ? true : undefined}>
          {history.total === 0 ? (
            <p className="empty">Nothing with that name.</p>
          ) : (
            <div className="history-list">
              <Rows items={history.jobs} total={history.total} more={more} label="Finished" className="history-rows" tall={74}>
                {(job) => (
                  <Link className="card history-row" to={`/history/${job.id}`} aria-current={job.id === shown ? "true" : undefined}>
                    <span className="outcome" data-state={job.state}>
                      <Icon name={job.state === "done" ? "check" : job.state === "failed" ? "triangle-alert" : "square"} />
                    </span>
                    <span className="row-words">
                      <b>{job.title || "Untitled"}</b>
                      <span>{when(job, me?.currency ?? "")}</span>
                    </span>
                  </Link>
                )}
              </Rows>
            </div>
          )}
          {shown && <Picked key={shown} id={shown} />}
        </div>
      )}
    </Page>
  )
}
