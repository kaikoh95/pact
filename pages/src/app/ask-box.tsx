import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type MouseEvent, type MutableRefObject, type ReactNode } from "react"
import { typedCents } from "../../../engine/src/money.ts"
import { send, useNoMac, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Button, Problem, Switch } from "../look/button.tsx"
import { Icon } from "../look/icon.tsx"
import { Drop } from "../look/menu.tsx"
import { macChips } from "../look/macs.ts"
import { understood } from "../look/words.ts"
import { go } from "./router.tsx"
import { CallButton } from "./call.tsx"
import { promised, startTask, type Promised } from "./start-task.ts"
import { current, ghost, LABELS, openTaskBox, type TaskBox } from "./task-parts.ts"

export type Wish = { options: boolean; most: string; record?: boolean }
export const NO_WISH: Wish = { options: false, most: "" }

const HOW_MUCH = "Write the most to spend as an amount, such as 30 or 12.50."

export function useTaskBox(plain = false): TaskBox {
  const quiet = useRef(plain)
  quiet.current = plain
  const [task] = useState(() => {
    const listeners = new Set<() => void>()
    const task = openTaskBox({
      name: Math.random().toString(36).slice(2), // told from another window's, and no secret
      ask: (details) => send("suggest", details),
      stop: () => void send("suggest", { stop: true }).catch(() => {}),
      later: (ms, done) => {
        const timer = setTimeout(done, ms)
        return () => clearTimeout(timer)
      },
      changed: () => listeners.forEach((listen) => listen()),
      plain: () => quiet.current,
    })
    return Object.assign(task, { listen: (listen: () => void) => (listeners.add(listen), () => void listeners.delete(listen)) })
  })
  useSyncExternalStore(task.listen, task.state)
  useEffect(() => task.close, [task])
  const landed = useView("suggestion")
  useEffect(() => {
    if (landed) task.landed(landed.id, landed.parts)
  }, [task, landed])
  return task
}

function usePromiseWords(promise: Promised | undefined): { sentence?: string; why?: string } | undefined {
  const give = promise ? JSON.stringify(promise.give) : ""
  const [seen, setSeen] = useState<{ sentence?: string; why?: string }>()
  useEffect(() => {
    if (!give) return setSeen(undefined)
    let mine = true
    const timer = setTimeout(() => {
      send("promise", { ...(JSON.parse(give) as Promised["give"]), see: true }).then(
        (got) => mine && setSeen({ sentence: got.sentence }),
        (error: unknown) => mine && setSeen({ why: error instanceof Error ? error.message : "Pact couldn’t say that as a promise." }),
      )
    }, 200)
    return () => {
      mine = false
      clearTimeout(timer)
    }
  }, [give])
  return promise && seen
}

type Props = { task: TaskBox; wish: Wish; change: (part: Partial<Wish>) => void; held: MutableRefObject<string | undefined> }

function Options({ wish, change, say }: Pick<Props, "wish" | "change"> & { say: (why: string | undefined) => void }) {
  const settings = useView("settings")
  const currency = useView("me")?.currency ?? ""
  function leave() {
    const most = understood(wish.most, currency)
    if (most !== undefined) change({ most })
    else if (wish.most.trim()) say(HOW_MUCH)
  }
  return (
    <div className="ask-options">
      <label>
        <span>Spend at most</span>
        <input className="field" data-field="most" inputMode="decimal" placeholder="Your usual limit" value={wish.most} onChange={(event) => (say(undefined), change({ most: event.target.value }))} onBlur={leave} />
      </label>
      <div className="row">
        <span aria-hidden="true">Record this one</span>
        <Switch label="Record this one" on={wish.record ?? settings?.record ?? true} onChange={(record) => change({ record })} />
      </div>
    </div>
  )
}

/** It may grow and never shrinks while `on`, so that what is under it stays where it is. */
function useKeptHeight<T extends HTMLElement>(on: boolean) {
  const box = useRef<T>(null), kept = useRef({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const here = box.current
    if (!here) return
    const width = here.offsetWidth
    if (!on || width !== kept.current.width) {
      here.style.minHeight = ""
      kept.current = { width, height: 0 }
    }
    if (!on || here.offsetHeight <= kept.current.height) return
    kept.current.height = here.offsetHeight
    here.style.minHeight = `${here.offsetHeight}px`
  })
  return box
}

const keepCaret = (event: { preventDefault(): void }) => event.preventDefault()

/** The box a task is written in, with what is suggested for it. Now and a call have the same one. */
export function TaskField({ task, label, side, onEnter }: { task: TaskBox; label: string; side?: ReactNode; onEnter: () => void }) {
  const root = useRef<HTMLDivElement>(null), words = useRef<HTMLTextAreaElement>(null)
  const box = task.state()
  const ask = current(box)
  const after = ghost(box)
  const looking = box.editing === undefined ? box.asking : null
  const loading = looking !== null || (box.waiting && !ask)
  const written = useKeptHeight<HTMLDivElement>(box.place), place = useKeptHeight<HTMLDivElement>(box.place)
  useEffect(() => {
    if (box.place && root.current!.contains(document.activeElement)) place.current?.scrollIntoView({ block: "nearest" })
  }, [box.place])

  // The box is larger than its field. A press that keeps the field's focus, then a click that gives it: a phone shows its keyboard only on a click.
  const beside = (event: MouseEvent) => !(event.target as Element).closest("textarea, button, a, input, select")
  const keepField = (event: MouseEvent) => beside(event) && event.preventDefault()
  function toField(event: MouseEvent) {
    const field = words.current!
    if (!beside(event) || document.activeElement === field) return
    field.focus()
    field.setSelectionRange(field.value.length, field.value.length)
  }

  function key(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing) return
    if (event.key === "Tab" && !event.shiftKey && !event.altKey && !event.metaKey && !event.ctrlKey && after !== undefined) {
      event.preventDefault()
      task.take(0)
    } else if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault()
      onEnter()
    } else if (event.key === "Backspace" && !box.words && box.tags.length) {
      event.preventDefault()
      task.remove(box.tags.at(-1)!.part)
    }
  }

  return (
    <div ref={root} className="task">
      <div ref={written} className="task-box gel" data-side={side ? true : undefined} onMouseDown={keepField} onClick={toField}>
        <div className="task-words">
          <div className="task-mirror" aria-hidden="true">
            <span>{box.words}</span>
            {box.tags.length === 0 && after !== undefined && <span className="task-ghost"> {after}</span>}
            {"\u200b"}
          </div>
          <textarea ref={words} data-field="wish" rows={1} aria-label={label} aria-describedby={after === undefined ? undefined : "task-hint"} placeholder={label} value={box.words} onChange={(event) => task.type(event.target.value)} onKeyDown={key} enterKeyHint="send" />
        </div>
        {box.tags.length > 0 && (
          <div className="task-tags">
            {box.tags.map((tag) => (
              <span key={tag.part} className="task-tag" data-part={tag.part}>
                <button type="button" aria-expanded={box.editing === tag.part} aria-label={`${tag.label}: ${tag.say}. Change`} onPointerDown={keepCaret} onClick={() => task.reopen(tag.part)}>
                  {tag.say}
                </button>
                <button type="button" className="task-x" aria-label={`Remove ${tag.say}`} onPointerDown={keepCaret} onClick={() => task.remove(tag.part)}>
                  ×
                </button>
              </span>
            ))}
            {after !== undefined && (
              <span className="task-ghost" aria-hidden="true">
                {after}
              </span>
            )}
          </div>
        )}
        {side}
      </div>
      {(box.place || ask) && (
        <div ref={place} className="task-ask" data-part={looking ?? ask?.part} aria-busy={(!loading && box.waiting) || undefined}>
          {loading ? (
            <>
              <span className="hidden" role="status">
                Looking for suggestions
              </span>
              <div className="task-lab">
                <span aria-hidden="true">{looking ? LABELS[looking] : "Suggestions"}</span>
              </div>
              <div className="task-chips skeleton-shapes" aria-hidden="true">
                <i className="sk task-sk" style={{ width: "8.5rem" }} />
                <i className="sk task-sk" style={{ width: "6.5rem" }} />
                <i className="sk task-sk" style={{ width: "7.5rem" }} />
              </div>
            </>
          ) : ask ? (
            <>
              <div className="task-lab">
                <span id="task-part">{ask.label}</span>
                {box.waiting ? (
                  <span className="task-dots" role="status" aria-label="Looking for suggestions">
                    <i />
                    <i />
                    <i />
                  </span>
                ) : (
                  after !== undefined && (
                    <span id="task-hint" className="task-hint">
                      Tab takes the first
                    </span>
                  )
                )}
              </div>
              <div className="task-chips" role="group" aria-labelledby="task-part">
                {ask.options.map((option, i) => (
                  <button key={option.say} type="button" className="task-chip" data-first={i === 0 || undefined} disabled={box.waiting} onPointerDown={keepCaret} onClick={() => task.take(i)}>
                    {option.say}
                  </button>
                ))}
                <button type="button" className="task-skip" disabled={box.waiting} aria-label={`Skip ${ask.label}`} onPointerDown={keepCaret} onClick={() => task.skip()}>
                  skip
                </button>
              </div>
            </>
          ) : (
            <p className="task-none" role="status">
              {box.tags.length ? "No more suggestions" : "No suggestions"}
            </p>
          )}
        </div>
      )}
    </div>
  )
}

type Form = {
  task: TaskBox
  label: string
  busy: boolean
  why: string | undefined
  /** What the last button says. Without it, it is the arrow. */
  go?: string
  off?: boolean
  call?: ReactNode
  left?: ReactNode
  under?: ReactNode
  children?: ReactNode
  onSend: () => void
  onType?: (() => void) | undefined
}

/** A box and its one row, the same wherever Pact is asked or told something. */
export function TaskForm({ task, label, busy, why, go, off, call, left, under, children, onSend, onType }: Form) {
  const form = useRef<HTMLFormElement>(null)
  return (
    <form ref={form} className="ask-box" onInput={onType} onSubmit={(event) => (event.preventDefault(), onSend())}>
      <TaskField task={task} label={label} onEnter={() => form.current!.requestSubmit()} />
      {under}
      <div className="task-row">
        <div className="task-left">{left}</div>
        {call}
        {go ? (
          <Button submit look="go" busy={busy} aria-disabled={off} className="task-go">
            {go}
          </Button>
        ) : (
          <Button submit look="go" busy={busy} aria-disabled={off} className="round" aria-label="Send" title="Send">
            <Icon name="arrow-up" />
          </Button>
        )}
      </div>
      {children}
      <Problem why={why} />
    </form>
  )
}

export type NewTask = Props

/** What is being written as something new. It outlives the box it is written in. */
export function useNewTask(): NewTask {
  const [wish, setWish] = useState(NO_WISH)
  const held = useRef<string>(undefined)
  return { task: useTaskBox(), wish, change: (part) => setWish((was) => ({ ...was, ...part })), held }
}

export function AskBox({ task, wish, change, held, call, onStarted }: Props & { call?: ReactNode; onStarted?: (job?: string) => void }) {
  const { busy, why, run, say } = useAction()
  const none = useNoMac()
  const currency = useView("me")?.currency ?? ""
  const root = useRef<HTMLDivElement>(null)
  const chips = macChips(useView("myMacs")?.macs)
  // For this one ask only: it is never kept.
  const [named, setNamed] = useState<string>()
  const mac = chips.find((chip) => chip.id === named && !chip.off)?.id
  const box = task.state()
  const most = wish.most.trim() ? typedCents(wish.most, currency) : undefined
  const promise = promised({ what: box.words, tags: box.tags, ...(most !== undefined && { mostCents: most }) })
  const words = usePromiseWords(box.words.trim() ? promise : undefined)
  useLayoutEffect(() => {
    const here = root.current!
    if (held.current) here.querySelector<HTMLElement>(`[data-field="${held.current}"]`)?.focus({ preventScroll: true })
    return () => {
      const on = document.activeElement
      held.current = on instanceof HTMLElement && here.contains(on) ? on.dataset.field : undefined
    }
  }, [held])
  useEffect(() => void send("suggest", { warm: true }).catch(() => {}), [])
  function start() {
    const what = box.words.trim()
    if (!what) return
    const mostCents = wish.most.trim() ? typedCents(wish.most, currency) : undefined
    if (wish.most.trim() && mostCents === undefined) return say(HOW_MUCH)
    void run(async () => {
      const picks = task.picks()
      const { job, promise: made } = await startTask({ what, tags: box.tags, ...(mostCents === undefined ? {} : { mostCents }), ...(wish.record === undefined ? {} : { record: wish.record }), ...(mac !== undefined && { mac }) })
      setNamed(undefined)
      if (picks.length) void send("learn", { picks, ...(job !== undefined && { job }) }).catch(() => {})
      task.clear()
      const later = !!made && made.first > Date.now() + 5000 && mac === undefined
      if (onStarted) onStarted(later ? undefined : job)
      else if (job !== undefined) go(later ? `/promises/${job}` : `/job/${job}`)
    })
  }

  return (
    <div ref={root}>
      <TaskForm
        task={task}
        label="What task?"
        busy={busy}
        why={why}
        go={promise ? "Promise" : "Start"}
        off={!!none}
        onSend={start}
        call={call ?? <CallButton named={named} />}
        left={
          <Drop label="Options" open={wish.options} onOpen={(options) => change({ options })}>
            <Options wish={wish} change={change} say={say} />
          </Drop>
        }
        under={
          promise && words && (
            <p className="task-promise" role="status">
              {words.sentence !== undefined ? `That’s a promise: ${words.sentence}` : words.why}
            </p>
          )
        }
      >
        {none && <p className="note" role="status">No Mac of yours is online, so nothing can start. Turn one on and open Pact there.</p>}
        {chips.length > 0 && !none && (
          <div className="task-macs" role="radiogroup" aria-label="Which Mac does this">
            <button type="button" role="radio" className="task-chip" aria-checked={mac === undefined} onClick={() => setNamed(undefined)}>
              Pact picks
            </button>
            {chips.map((chip) => (
              <button key={chip.id} type="button" role="radio" className="task-chip" aria-checked={mac === chip.id} disabled={!!chip.off} onClick={() => setNamed(chip.id)}>
                {chip.name}
                {chip.off && <span className="task-mac-off">{chip.off}</span>}
              </button>
            ))}
          </div>
        )}
      </TaskForm>
    </div>
  )
}
