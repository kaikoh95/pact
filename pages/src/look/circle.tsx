// The avatar's home: one small round window at the top centre, its short line and its list.
// The window says whether it is solid, see-through or behind the page. The layer over other apps uses the same piece.
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react"
import type { JobLine, RoomLine } from "../../../service/src/contract.ts"
import type { Kind } from "../../../engine/src/types.ts"
import { useView } from "../line.ts"
import { useAction } from "./action.ts"
import { Button, Problem } from "./button.tsx"
import { Face, type Mood } from "./face.tsx"
import { Icon } from "./icon.tsx"
import { ended, STATES } from "./words.ts"

export type Presence = "solid" | "see" | "behind"

type Props = {
  kind: Kind
  name: string
  line: string
  needs?: boolean
  mood: Mood
  small?: boolean // resting
  quiet?: boolean // nothing to say: the line shows only while its list is open
  size?: number // the circle's width in pixels, where it isn't the usual one: the app's own pages show it larger
  presence?: Presence
  open: boolean
  onOpen: (open: boolean) => void
  aside?: boolean // the page was scrolled under it: it is not shown, and takes no press
  /** Its line or circle pressed while it is behind the page. */
  onFront?: () => void
  children?: ReactNode // the list
}

export function Circle({ kind, name, line, needs, mood, small, quiet, size, presence = "solid", aside, open, onOpen, onFront, children }: Props) {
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
    <div className="home" ref={root} data-presence={presence} data-aside={aside || undefined} inert={aside || undefined} data-small={small || undefined} data-quiet={(quiet && !open) || undefined}>
      <button type="button" className="circle" data-kind={kind} data-out={mood === "away" || undefined} aria-label={`${name}, open the list`} aria-expanded={open} onClick={press} style={size ? { width: size, height: size } : undefined}>
        <Face kind={kind} mood={mood} size={size ? size - 6 : small ? 52 : 68} />
      </button>
      <button type="button" className="circle-line gel" data-needs={needs || undefined} aria-expanded={open} onClick={press}>
        <span>{line}</span>
        <Icon name="chevron-down" size={14} />
      </button>
      {/* Beside the button, not in it: a status inside would take the button's name away. */}
      <span className="hidden" role="status">
        {line}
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

/** Every task and its steps, and a box to ask for something new. */
export function TaskList({ jobs, rooms = [], onJob, onRoom, onAsk }: { jobs: JobLine[]; rooms?: RoomLine[]; onJob: (id: string) => void; onRoom?: (id: string) => void; onAsk: (words: string) => unknown }) {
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
      </form>
      <Problem why={why} />
      {running.length === 0 && rooms.length === 0 && <p className="list-none">Nothing going on.</p>}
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
              <span>{job.state === "asking" || job.state === "yours" ? STATES[job.state] : job.line}</span>
            </button>
            {i < 4 && <Steps id={job.id} />}
          </li>
        ))}
      </ul>
      {running.length > 20 && <p className="list-none">And {running.length - 20} more on Now.</p>}
    </>
  )
}
