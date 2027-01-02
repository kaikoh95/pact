import { useId, useState, type MouseEvent, type ReactNode } from "react"
import type { JobLine, Question, RoomLine } from "../../../service/src/contract.ts"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Act, Button, Problem } from "../look/button.tsx"
import type { Told } from "../look/circle.tsx"
import { OwnFace } from "../look/face.tsx"
import { Icon } from "../look/icon.tsx"
import { onMac } from "../look/macs.ts"
import { ended, lineOf, STATES } from "../look/words.ts"
import { AskBox, type NewTask } from "./ask-box.tsx"
import { cardsOf, lastSaid, NEW, opensOn } from "./cards.ts"
import { JobBox } from "./job-box.tsx"

type Notes = { id: string; words: string; more?: string; act?: ReactNode }[]

type Props = {
  jobs: JobLine[]
  asks: Pick<Question, "job">[]
  /** The job that has the screen, or whose page is open. */
  here?: string | undefined
  /** Why the job that is here doesn't go on. */
  trouble?: string | undefined
  rooms?: RoomLine[]
  news?: Told[]
  notes?: Notes
  fresh: NewTask
  call: (job?: string) => ReactNode
  go: (path: string) => void
  onSent?: () => void
  onDismiss?: (id: string) => void
  onLeave?: () => void
}

function Fold({ open, onOpen, head, children }: { open: boolean; onOpen: () => void; head: ReactNode; children: ReactNode }) {
  const id = useId()
  return (
    <li className="link-card">
      <button type="button" className="link-head" aria-expanded={open} aria-controls={id} onClick={onOpen}>
        {head}
        <Icon name="chevron-down" size={16} />
      </button>
      <div id={id} className="link-body" hidden={!open}>
        {open && children}
      </div>
    </li>
  )
}

function Stopping({ job, onClose }: { job: string; onClose: () => void }) {
  const pact = useView("me")?.pact ?? "Pact"
  const { busy, why, run } = useAction()
  return (
    <div className="list-stop" role="group" aria-label="Stop this job?">
      <p>
        <b>Stop this job?</b> <span className="note">The windows {pact} opened for it will close.</span>
      </p>
      <Problem why={why} />
      <div className="buttons end">
        <Button onClick={onClose}>Cancel</Button>
        <Button look="danger" busy={busy} onClick={() => void run(async () => (await send("stop", { job }), onClose()))}>
          Stop
        </Button>
      </div>
    </div>
  )
}

// A press beside the box would put the keyboard away, and what was folded for it would come back under the finger.
const keepKeyboard = (event: MouseEvent) => document.activeElement?.matches(".list-open textarea") && (event.target as Element).closest("button") && event.preventDefault()

function Open({ id, trouble, call, go, onSaid }: { id: string; trouble?: string | undefined; call: ReactNode; go: Props["go"]; onSaid: (started?: string) => void }) {
  const me = useView("me"), job = useView(`job/${id}`)
  const [stopping, setStopping] = useState(false)
  if (job === undefined) return <p className="list-none" role="status">Opening</p>
  if (job === null) return <p className="list-none">Pact can’t reach this job right now.</p>
  const said = lastSaid(job)
  return (
    <div className="list-open" onMouseDown={keepKeyboard}>
      {job.plan.length > 0 ? (
        <ol className="list-steps">
          {job.plan.map((step, i) => (
            <li key={i} data-state={step.state}>
              <span>{step.words}</span>
              <span className="hidden">{step.state === "done" ? ", done" : step.state === "doing" ? ", now" : ", next"}</span>
            </li>
          ))}
        </ol>
      ) : (
        !ended(job.state) && <p className="note">{lineOf(job)}</p>
      )}
      {trouble && <p className="note">{trouble}</p>}
      <button type="button" className="list-said" aria-label={said ? `${said}. Open the chat` : undefined} onClick={() => go(`/job/${id}`)}>
        {said && me && <OwnFace kind={me.avatar} size={26} />}
        <span>{said ?? "Open this job"}</span>
        <Icon name="chevron-right" size={16} />
      </button>
      {stopping && !ended(job.state) ? <Stopping job={id} onClose={() => setStopping(false)} /> : <JobBox job={job} call={call} onStop={() => setStopping(true)} onSaid={onSaid} />}
    </div>
  )
}

/** What opens from the circle, the same in the app, the portal and over other apps: a card for each job, one of them open. */
export function TaskList({ jobs, asks, here, trouble, rooms = [], news = [], notes = [], fresh, call, go, onSent, onDismiss, onLeave }: Props) {
  const { cards, asleep, needs } = cardsOf(jobs, asks)
  const [open, setOpen] = useState<string | undefined>(() => opensOn({ cards, needs }, here))
  const shown = cards.slice(0, 20), listed = open === undefined || open === NEW || shown.some((job) => job.id === open)
  // A job that ends while its card is open stays, with its result, until the card is closed.
  const left = useView(listed ? undefined : `job/${open}`)
  const all: JobLine[] = left ? [left, ...shown] : shown
  const turn = (id: string) => setOpen(open === id ? undefined : id)
  return (
    <>
      <ul className="link-list">
        <Fold open={open === NEW} onOpen={() => turn(NEW)} head={<span className="list-head"><b><Icon name="plus" size={18} /> New job</b></span>}>
          <AskBox {...fresh} call={call()} onStarted={(job) => (onSent?.(), job !== undefined && setOpen(job))} />
        </Fold>
        {all.map((job) => (
          <Fold
            key={job.id}
            open={open === job.id}
            onOpen={() => turn(job.id)}
            head={
              <span className="list-head">
                <b>{job.title || "Untitled"}</b>
                {job.on && (
                  <span className="on-mac" data-away={job.on.away || undefined}>
                    <Icon name="laptop" size={14} />
                    {onMac(job.on)}
                  </span>
                )}
                {(open !== job.id || needs.has(job.id) || ended(job.state)) && <span className="list-state" data-needs={needs.has(job.id) || undefined}>{needs.has(job.id) ? "Needs you" : ended(job.state) ? STATES[job.state] : lineOf(job)}</span>}
              </span>
            }
          >
            <Open id={job.id} trouble={job.id === here ? trouble : undefined} call={call(job.id)} go={go} onSaid={(started) => (onSent?.(), started !== undefined && setOpen(started))} />
          </Fold>
        ))}
      </ul>
      {cards.length > 20 && <p className="list-none">And {cards.length - 20} more on Now.</p>}
      {notes.length > 0 && (
        <ul className="list-notes" onClick={(event) => (event.target as Element).closest("a") && onLeave?.()}>
          {notes.map((note) => (
            <li key={note.id}>
              <span>
                {note.words}
                {note.more && <span className="note">{note.more}</span>}
              </span>
              {note.act}
              <button type="button" className="note-away" aria-label={`Dismiss: ${note.words}`} onClick={() => onDismiss?.(note.id)}>
                <Icon name="x" size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {news.length > 0 && (
        <ul>
          {news.map((one) => (
            <li key={one.id} className="list-told">
              <button type="button" className="list-job" onClick={one.open}>
                <b>{one.title}</b>
                {one.note && <span>{one.note}</span>}
              </button>
              {one.act && (
                <Act look={one.act.ends ? "end" : one.act.danger ? "danger" : "plain"} onPress={one.act.press}>
                  {one.act.words}
                </Act>
              )}
            </li>
          ))}
        </ul>
      )}
      {rooms.length + asleep.length > 0 && (
        <ul>
          {rooms.map((room) => (
            <li key={room.id}>
              <button type="button" className="list-job" onClick={() => go(`/room/${room.id}`)}>
                <b>{room.title}</b>
                <span>{room.state === "asked" ? "You’re asked" : "Shared job open"}</span>
              </button>
            </li>
          ))}
          {asleep.slice(0, 20).map((job) => (
            <li key={job.id}>
              <button type="button" className="list-job" onClick={() => go(`/promises/${job.id}`)}>
                <b>{job.title || "Untitled"}</b>
                <span>{lineOf(job)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
