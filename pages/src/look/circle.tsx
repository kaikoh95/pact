import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react"
import type { JobLine, RoomLine } from "../../../service/src/contract.ts"
import type { Kind } from "../../../engine/src/types.ts"
import { useView } from "../line.ts"
import { useAction } from "./action.ts"
import { Act, Button, Problem } from "./button.tsx"
import { OwnFace, type Mood } from "./face.tsx"
import { Icon } from "./icon.tsx"
import { onMac } from "./macs.ts"
import { ended, lineOf, STATES } from "./words.ts"

export type Presence = "solid" | "see" | "behind"

/** Something Pact has to tell: a line of the circle's list that opens where it is about. */
export type Told = { id: string; title: string; note?: ReactNode; open: () => void; act?: { words: string; danger?: true; ends?: true; press: () => unknown } }

type Props = {
  kind: Kind
  name: string
  line: string
  more?: string | undefined
  needs?: boolean
  mood: Mood
  small?: boolean
  quiet?: boolean
  size?: number
  presence?: Presence
  open: boolean
  onOpen: (open: boolean) => void
  onFront?: () => void
  children?: ReactNode
}

export function Circle({ kind, name, line, more, needs, mood, small, quiet, size, presence = "solid", open, onOpen, onFront, children }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const press = () => {
    if (presence === "behind" && onFront) return onFront()
    onOpen(!open)
  }
  useEffect(() => {
    if (!open) return
    const elsewhere = (event: Event) => void (root.current!.contains(event.target as Node) || onOpen(false))
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      onOpen(false)
      root.current!.querySelector<HTMLElement>(".circle-line")!.focus()
    }
    document.addEventListener("pointerdown", elsewhere, true)
    document.addEventListener("keydown", escape)
    return () => {
      document.removeEventListener("pointerdown", elsewhere, true)
      document.removeEventListener("keydown", escape)
    }
  }, [open, onOpen])

  return (
    <div className="home" ref={root} data-presence={presence} data-small={small || undefined} data-quiet={(quiet && !open) || undefined} style={{ "--face": `${size ?? (small ? 56 : 72)}px` } as CSSProperties}>
      <button type="button" className="circle" data-kind={kind} data-out={mood === "away" || undefined} aria-label={`${name}, open the list`} aria-expanded={open} onClick={press} style={size ? { width: size, height: size } : undefined}>
        <OwnFace kind={kind} mood={mood} size={size ? size - 6 : small ? 52 : 68} />
      </button>
      {more && (
        <b className="circle-new" aria-hidden="true">
          {more}
        </b>
      )}
      <button type="button" className="circle-line gel" data-needs={needs || undefined} aria-expanded={open} onClick={press}>
        <span>{line}</span>
        <Icon name="chevron-down" size={14} />
      </button>
      {/* Beside the button, not in it: a status inside would take the button's name away. */}
      <span className="hidden" role="status">
        {more ? `${line}, ${more}` : line}
      </span>
      {open && (
        <div className="circle-list" role="dialog" aria-label="Tasks">
          {children}
        </div>
      )}
    </div>
  )
}

function Steps({ id }: { id: string }) {
  const job = useView(`job/${id}`)
  if (!job?.plan.length) return null
  return (
    <ol className="list-steps">
      {job.plan.map((step, i) => (
        <li key={i} data-state={step.state}>
          <span>{step.words}</span>
          <span className="hidden">{step.state === "done" ? ", done" : step.state === "doing" ? ", now" : ", next"}</span>
        </li>
      ))}
    </ol>
  )
}

export function TaskList({ jobs, rooms = [], news = [], notes = [], onDismiss, onLeave, onJob, onRoom, onAsk, call }: { jobs: JobLine[]; rooms?: RoomLine[]; news?: Told[]; notes?: { id: string; words: string; more?: string; act?: ReactNode }[]; onDismiss?: (id: string) => void; onLeave?: () => void; onJob: (id: string) => void; onRoom?: (id: string) => void; onAsk: (words: string) => unknown; call?: ReactNode }) {
  const [words, setWords] = useState("")
  const { busy, why, run } = useAction()
  const running = jobs.filter((job) => !ended(job.state))
  function ask(event: FormEvent) {
    event.preventDefault()
    if (words.trim()) void run(async () => (await onAsk(words.trim()), setWords("")))
  }
  return (
    <>
      <form className="list-ask" onSubmit={ask}>
        <input className="field" aria-label="Ask Pact" placeholder="Ask Pact" value={words} onChange={(event) => setWords(event.target.value)} />
        <Button submit look="go" busy={busy} className="round" aria-label="Ask">
          <Icon name="arrow-up" size={18} />
        </Button>
        {call}
      </form>
      <Problem why={why} />
      {running.length === 0 && rooms.length === 0 && news.length === 0 && notes.length === 0 && <p className="list-none">Nothing going on.</p>}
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
      {rooms.length > 0 && (
        <ul>
          {rooms.map((room) => (
            <li key={room.id}>
              <button type="button" className="list-job" onClick={() => onRoom!(room.id)}>
                <b>{room.title}</b>
                <span>{room.state === "asked" ? "You’re asked" : "Shared job open"}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <ul>
        {running.slice(0, 20).map((job, i) => (
          <li key={job.id}>
            <button type="button" className="list-job" onClick={() => onJob(job.id)}>
              <b>{job.title || "Untitled"}</b>
              <span>{job.state === "asking" || job.state === "yours" ? STATES[job.state] : lineOf(job)}</span>
              {job.on && (
                <span className="on-mac" data-away={job.on.away || undefined}>
                  <Icon name="laptop" size={14} />
                  {onMac(job.on)}
                </span>
              )}
            </button>
            {i < 4 && !job.on && <Steps id={job.id} />}
          </li>
        ))}
      </ul>
      {running.length > 20 && <p className="list-none">And {running.length - 20} more on Now.</p>}
    </>
  )
}
