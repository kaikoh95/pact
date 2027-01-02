import { useEffect, useRef, useState, type ReactNode } from "react"
import { written } from "../../../engine/src/money.ts"
import type { Job, JobLine } from "../../../service/src/contract.ts"
import { farOf } from "../../../service/src/mac-id.ts"
import { send, useView } from "../line.ts"
import { Button } from "../look/button.tsx"
import { Icon } from "../look/icon.tsx"
import { useNarrow } from "../look/narrow.ts"
import { useLanded } from "../look/landed.ts"
import { FIRST, Rows, useShown } from "../look/rows.tsx"
import { Line, Pill, Row, Skeleton } from "../look/skeleton.tsx"
import { day, STATES } from "../look/words.ts"
import { OnMac } from "./now.tsx"
import { CleanUp } from "./clean-up.tsx"
import { Dialog } from "./dialog.tsx"
import { ForgetDialog, ForgetJob, leftWords, type Forgotten, type Left } from "./forget.tsx"
import { FromRecipe } from "./from-recipe.tsx"
import { Page } from "./page.tsx"
import { SaveProof } from "./proof.tsx"
import { Making } from "./making.tsx"
import { fromWords, HOW, UNFINISHED } from "./recipe-words.ts"
import { go, Link } from "./router.tsx"
import { WhyList, WhySkeleton } from "./why.tsx"

const when = (job: JobLine, currency: string) => {
  if (/^(Stopped|It didn't work)\. /.test(job.line)) return `${day(job.ended ?? job.started)}. ${job.line}`
  const parts = [day(job.ended ?? job.started)]
  if (job.cents !== undefined && job.currency) parts.push(written({ cents: job.cents, currency: job.currency }, currency))
  if (job.state !== "done") parts.push(STATES[job.state])
  return parts.join(", ")
}

function PickedSkeleton() {
  return (
    <>
      <WhySkeleton />
      <div className="buttons">
        <Pill w="calc(50% - 5px)" />
        <Pill w="calc(50% - 5px)" />
      </div>
    </>
  )
}

function Picked({ id, job, alone }: { id: string; job: Job | null | undefined; alone: boolean }) {
  const far = farOf(id)
  const mac = useView(far ? "myMacs" : undefined)?.macs.find((one) => one.id === far!.mac)?.name
  return (
    <section className="history-why panel gel" aria-labelledby="why">
      <h2 id="why">
        {job === undefined && <Line w="9em" />}
        {job === null && (far ? "Out of reach" : "Gone")}
        {job && (
          <Link to={`/job/${job.id}`}>
            <span>{alone ? "See the whole job" : job.title || "Untitled"}</span>
            <Icon name="chevron-right" size={20} />
          </Link>
        )}
      </h2>
      {job === undefined && (
        <Skeleton now>
          <PickedSkeleton />
        </Skeleton>
      )}
      {job === null && <p>{far ? `Pact can’t reach ${mac ?? "that Mac"} right now.` : "That job isn’t here any more."}</p>}
      {job && (
        <>
          {job.from && <FromRecipe from={job.from} />}
          <WhyList job={job} />
          {job.making ? (
            <Making share={job.making.share} />
          ) : (
            <div className="buttons">
              <Link className="btn plain" to={`/job/${job.id}/replay`}>
                <Icon name="play" size={18} />
                Replay
              </Link>
              <SaveProof job={job.id} look="go" />
            </div>
          )}
          <ForgetJob job={job} onDone={() => go(HISTORY)} />
        </>
      )}
    </section>
  )
}

const Away = ({ macs }: { macs: string[] }) => (
  <p className="note" role="status">
    Pact can’t reach {macs.join(" or ")} right now, so {macs.length > 1 ? "their" : "its"} finished jobs are missing or old.
  </p>
)

const HISTORY = "/records/history"
const KINDS = [
  ["steps", "Steps only", "The AI follows these steps as its plan."],
  ["exact", "Exact", "Pact does the same clicks again, without an AI."],
] as const
type Made = { id: string; title: string; recipe?: string; unfinished?: true; why?: string }

function MakeRecipes({ jobs, onClose, onDone }: { jobs: Forgotten[]; onClose: () => void; onDone: () => void }) {
  const [kind, setKind] = useState<"steps" | "exact">("steps")
  const [busy, setBusy] = useState(false)
  const [made, setMade] = useState<Made[]>()
  async function make() {
    setBusy(true)
    const all: Made[] = []
    // one after the other: each is signed in the person's own record
    for (const { id, title } of jobs) {
      const name = (title.trim() || "Untitled").slice(0, 100)
      all.push(await send("saveRecipe", { job: id, kind, name }).then((got) => ({ id, title: name, ...got }), (why: Error) => ({ id, title: name, why: why.message })))
    }
    setMade(all)
    setBusy(false)
  }
  const many = jobs.length > 1
  if (made) {
    const count = made.filter((one) => one.recipe).length
    return (
      <Dialog title={count === 0 ? "No recipe was made" : count === 1 ? "1 recipe made" : `${count} recipes made`} onClose={onDone}>
        <ul className="lines made-recipes">
          {made.map((one) => (
            <li key={one.id}>
              <span>
                <b>{one.title}</b>
                <span className="note">{one.recipe ? `Made.${one.unfinished ? ` ${UNFINISHED}` : ""}` : `Not made. ${one.why}`}</span>
              </span>
              {one.recipe && (
                <Link className="link small" to={`/records/recipes/${one.recipe}`} aria-label={`See the recipe ${one.title}`}>
                  See it
                </Link>
              )}
            </li>
          ))}
        </ul>
        <div className="buttons end">
          <Button look="go" autoFocus onClick={onDone}>
            Close
          </Button>
        </div>
      </Dialog>
    )
  }
  return (
    <Dialog title={many ? `Make ${jobs.length} recipes?` : "Make a recipe?"} onClose={onClose}>
      <p>{many ? "Each job becomes its own recipe, named after the job." : `“${jobs[0]!.title || "Untitled"}” becomes a recipe, named after the job.`} You can rename it later.</p>
      <fieldset>
        <legend>Kind</legend>
        {KINDS.map(([value, title, about]) => (
          <label key={value} className="tick">
            <input type="radio" name="kind" checked={kind === value} onChange={() => setKind(value)} />
            <span>
              <b>{title}</b>: {about}
            </span>
          </label>
        ))}
      </fieldset>
      <p className="note">Passwords, cards and sign-ins are never kept in a recipe.</p>
      <div className="buttons end">
        <Button onClick={onClose}>Cancel</Button>
        <Button look="go" busy={busy} onClick={() => void make()}>
          {many ? "Make recipes" : "Make recipe"}
        </Button>
      </div>
    </Dialog>
  )
}

export function History({ picked, tabs }: { picked: string | undefined; tabs: ReactNode }) {
  const me = useView("me")
  const [search, setSearch] = useState("")
  const wanted = search.trim().toLocaleLowerCase()
  const [many, more] = useShown(wanted)
  const sent = useView(`allHistory/${many}${wanted && `/${encodeURIComponent(wanted)}`}`)
  const last = useRef(sent)
  if (sent) last.current = sent
  const history = sent ?? last.current
  const shown = picked ?? history?.jobs[0]?.id
  // Without the list beside it, one job is a page of its own.
  const narrow = useNarrow(), alone = narrow && !!picked
  const sentJob = useView(shown === undefined ? undefined : `job/${shown}`)
  const job = useLanded(shown, sentJob)
  const opening = useRef(true)
  if (history && (shown === undefined || job.at || job.slow)) opening.current = false
  const one = (alone ? sentJob : undefined) ?? history?.jobs.find((job) => job.id === picked)

  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<ReadonlyMap<string, string>>(new Map())
  const [asking, setAsking] = useState<Forgotten[]>()
  const [making, setMaking] = useState<Forgotten[]>()
  const [left, setLeft] = useState<string>()
  const select = useRef<HTMLButtonElement>(null)
  const jobs = history?.jobs ?? []
  const all = jobs.length > 0 && jobs.every((job) => selected.has(job.id))
  const none = new Map<string, string>()
  const leave = () => {
    setSelecting(false)
    setSelected(none)
    select.current?.focus({ preventScroll: true })
  }
  const tick = (job: JobLine, on: boolean) => {
    const next = new Map(selected)
    if (on) next.set(job.id, job.title)
    else next.delete(job.id)
    setSelected(next)
  }
  const forgotten = (were: Forgotten[], still: Left[]) => {
    setAsking(undefined)
    setLeft(still.length ? leftWords(were.length, still) : undefined)
    leave()
    if (picked && were.some((job) => job.id === picked)) go(HISTORY)
  }
  useEffect(() => {
    if (!selecting || asking || making) return
    const key = (event: KeyboardEvent) => event.key === "Escape" && leave()
    addEventListener("keydown", key)
    return () => removeEventListener("keydown", key)
  })

  return (
    <Page
      title={alone ? (one ? one.title || "Untitled" : "History") : "Records"}
      back={picked ? { to: HISTORY, words: "All history" } : undefined}
    >
      {!alone && (
        <div className="tabs-row">
          {tabs}
          <div className="history-tools">
            <label className="search gel">
              <Icon name="search" size={18} />
              <input type="search" aria-label="Search" placeholder="Search" value={search} onChange={(event) => (setSearch(event.target.value), setSelected(none))} />
            </label>
            <button ref={select} type="button" className="btn plain" aria-pressed={selecting} aria-disabled={!jobs.length || undefined} onClick={() => (selecting ? leave() : jobs.length && (setLeft(undefined), setSelecting(true)))}>
              Select
            </button>
          </div>
        </div>
      )}
      {opening.current && (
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
      {!opening.current && history?.total === 0 && !wanted && (
        <div className="empty">
          <Icon name="list" size={32} />
          {history.away ? <Away macs={history.away} /> : <p>Nothing has finished yet. What Pact does for you shows up here, with who did what.</p>}
        </div>
      )}
      {!opening.current && history && (history.total > 0 || wanted) && (
        <div className="history" data-picked={picked ? true : undefined}>
          {history.total === 0 ? (
            <p className="empty">Nothing with that name.</p>
          ) : (
            <div className="history-list">
              {history.away && <Away macs={history.away} />}
              {left && (
                <p className="problem" role="status">
                  <Icon name="triangle-alert" size={18} />
                  <span>{left}</span>
                </p>
              )}
              {selecting && (
                <div className="history-bar card" role="group" aria-label="Selected jobs">
                  <label className="tick">
                    <input type="checkbox" checked={all} onChange={(event) => setSelected(event.target.checked ? new Map(jobs.map((job) => [job.id, job.title])) : none)} />
                    <span>Select all shown</span>
                  </label>
                  <span className="note" role="status">
                    {selected.size} selected
                  </span>
                  <div className="buttons">
                    <Button icon="layers" aria-disabled={!selected.size || undefined} onClick={() => selected.size && setMaking([...selected].map(([id, title]) => ({ id, title })))}>
                      Make a recipe
                    </Button>
                    <Button look="danger" aria-disabled={!selected.size || undefined} onClick={() => selected.size && setAsking([...selected].map(([id, title]) => ({ id, title })))}>
                      Forget
                    </Button>
                    <Button onClick={leave}>Done</Button>
                  </div>
                </div>
              )}
              <Rows scroll items={history.jobs} total={history.total} more={more} label="Finished" className="history-rows" tall={74}>
                {(job) => {
                  const words = (
                    <>
                      <span className="outcome" data-state={job.state}>
                        <Icon name={job.state === "done" ? "check" : job.state === "failed" ? "triangle-alert" : "square"} />
                      </span>
                      <span className="row-words">
                        <b>{job.title || "Untitled"}</b>
                        <span>{when(job, me?.currency ?? "")}</span>
                        {job.promise && <span>For your promise: {job.promise.what}</span>}
                        {job.from && <span className="note">{`${fromWords(job.from)}. ${HOW[job.from.how]}.`}</span>}
                        {job.on && <OnMac on={job.on} />}
                      </span>
                    </>
                  )
                  return selecting ? (
                    <label className="card history-row tick">
                      <input type="checkbox" checked={selected.has(job.id)} onChange={(event) => tick(job, event.target.checked)} />
                      {words}
                    </label>
                  ) : (
                    <div className="history-with">
                      <Link className="card history-row" to={`${HISTORY}/${job.id}`} still={!narrow} aria-current={job.id === shown ? "true" : undefined}>
                        {words}
                      </Link>
                      <CleanUp job={job} />
                    </div>
                  )
                }}
              </Rows>
            </div>
          )}
          {shown && <Picked key={job.at?.id ?? shown} id={job.at?.id ?? shown} job={job.at?.value} alone={alone} />}
          {asking && <ForgetDialog jobs={asking} onClose={() => setAsking(undefined)} onDone={(still) => forgotten(asking, still)} />}
          {making && <MakeRecipes jobs={making} onClose={() => setMaking(undefined)} onDone={() => (setMaking(undefined), leave())} />}
        </div>
      )}
    </Page>
  )
}
