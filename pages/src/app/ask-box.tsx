import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type FormEvent, type KeyboardEvent, type MutableRefObject } from "react"
import { typedCents } from "../../../engine/src/money.ts"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Button, Problem, Switch } from "../look/button.tsx"
import { Icon } from "../look/icon.tsx"
import { understood } from "../look/words.ts"
import { go } from "./router.tsx"
import { CallButton } from "./call.tsx"
import { promised, startTask, type Promised } from "./start-task.ts"
import { current, ghost, LABELS, openTaskBox, type TaskBox } from "./task-parts.ts"

/** A new job's own options, half filled in. They are kept above the box, which is drawn anew when the page around it changes. */
export type Wish = { options: boolean; most: string; record?: boolean }
export const NO_WISH: Wish = { options: false, most: "" }

const HOW_MUCH = "Write the most to spend as an amount, such as 30 or 12.50."

/** The task being written, kept for as long as the page that asks for it. Its AI is asked by the Mac, from any window. */
export function useTaskBox(): TaskBox {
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
    })
    return Object.assign(task, { listen: (listen: () => void) => (listeners.add(listen), () => void listeners.delete(listen)) })
  })
  useSyncExternalStore(task.listen, task.state)
  useEffect(() => task.close, [task])
  // each part of the answer as it is whole, ahead of the answer itself
  const landed = useView("suggestion")
  useEffect(() => {
    if (landed) task.landed(landed.id, landed.parts)
  }, [task, landed])
  return task
}

/** The promise in Pact's own words, as the Mac would give it, before the yes. Asking makes nothing. What was said last
 *  stays while the next is asked, so the line doesn't blink under the typing. */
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

type Props = { task: TaskBox; wish: Wish; change: (part: Partial<Wish>) => void; held: MutableRefObject<string | undefined> } // held: the box the caret is in

/** One job can have its own limit and go unrecorded. Both are left alone unless opened. */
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

/** A press that leaves the caret in the box, so the keyboard on a phone stays up. */
const keepCaret = (event: { preventDefault(): void }) => event.preventDefault()

export function AskBox({ task, wish, change, held }: Props) {
  const { busy, why, run, say } = useAction()
  const currency = useView("me")?.currency ?? ""
  const form = useRef<HTMLFormElement>(null)
  const box = task.state()
  const ask = current(box)
  const after = ghost(box)
  const most = wish.most.trim() ? typedCents(wish.most, currency) : undefined
  const promise = promised({ what: box.words, tags: box.tags, ...(most !== undefined && { mostCents: most }) })
  const words = usePromiseWords(box.words.trim() ? promise : undefined)
  // The caret stays in its box when this one takes the place of the last.
  useLayoutEffect(() => {
    const here = form.current!
    if (held.current) here.querySelector<HTMLElement>(`[data-field="${held.current}"]`)?.focus({ preventScroll: true })
    return () => {
      const on = document.activeElement
      held.current = on instanceof HTMLElement && here.contains(on) ? on.dataset.field : undefined
    }
  }, [held])
  // Its AI's small helper is got ready while this page is open, so the first suggestion comes sooner.
  useEffect(() => void send("suggest", { warm: true }).catch(() => {}), [])
  // A row that appears under the box is brought into sight, above a phone's keyboard.
  const looking = box.editing === undefined ? box.asking : null // the row of placeholders stands where its chips will
  const part = looking ?? ask?.part
  useEffect(() => {
    if (part && form.current!.contains(document.activeElement)) form.current!.querySelector(".task-ask")?.scrollIntoView({ block: "nearest" })
  }, [part])

  function start(event: FormEvent) {
    event.preventDefault()
    const what = box.words.trim()
    if (!what) return
    const mostCents = wish.most.trim() ? typedCents(wish.most, currency) : undefined
    if (wish.most.trim() && mostCents === undefined) return say(HOW_MUCH)
    void run(async () => {
      const picks = task.picks()
      const { job, promise: made } = await startTask({ what, tags: box.tags, ...(mostCents === undefined ? {} : { mostCents }), ...(wish.record === undefined ? {} : { record: wish.record }) })
      if (picks.length) void send("learn", { picks, ...(job !== undefined && { job }) }).catch(() => {})
      task.clear()
      // one that looks at once is at work in its job. One that waits has its own page, with when it looks first
      if (job !== undefined) go(made && made.first > Date.now() + 5000 ? `/promises/${job}` : `/job/${job}`)
    })
  }

  function key(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing) return
    // Tab takes the suggestion only while one shows: otherwise it goes on to the next thing, as everywhere
    if (event.key === "Tab" && !event.shiftKey && !event.altKey && !event.metaKey && !event.ctrlKey && after !== undefined) {
      event.preventDefault()
      task.take(0)
    } else if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault()
      form.current!.requestSubmit()
    } else if (event.key === "Backspace" && !box.words && box.tags.length) {
      event.preventDefault()
      task.remove(box.tags.at(-1)!.part)
    }
  }

  return (
    <form ref={form} className="ask-box task" onSubmit={start}>
      <div className="task-box gel">
        <div className="task-words">
          {/* The same words under the box's own, so that the suggestion stands right after them */}
          <div className="task-mirror" aria-hidden="true">
            <span>{box.words}</span>
            {box.tags.length === 0 && after !== undefined && <span className="task-ghost"> {after}</span>}
            {"\u200b"}
          </div>
          <textarea data-field="wish" rows={1} aria-label="What task?" aria-describedby={after === undefined ? undefined : "task-hint"} placeholder="What task?" value={box.words} onChange={(event) => task.type(event.target.value)} onKeyDown={key} enterKeyHint="send" />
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
      </div>
      {looking && (
        <div className="task-ask" data-part={looking} role="status">
          <span className="hidden">Looking for suggestions</span>
          <div className="task-lab">
            <span aria-hidden="true">{LABELS[looking]}</span>
          </div>
          <div className="task-chips skeleton-shapes" aria-hidden="true">
            <i className="sk task-sk" style={{ width: "8.5rem" }} />
            <i className="sk task-sk" style={{ width: "6.5rem" }} />
            <i className="sk task-sk" style={{ width: "7.5rem" }} />
          </div>
        </div>
      )}
      {ask && !looking && (
        <div className="task-ask" data-part={ask.part} aria-busy={box.waiting || undefined}>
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
        </div>
      )}
      {promise && words && (
        <p className="task-promise" role="status">
          {words.sentence !== undefined ? `That’s a promise: ${words.sentence}` : words.why}
        </p>
      )}
      <div className="task-row">
        <button type="button" className="link small" aria-expanded={wish.options} onClick={() => change({ options: !wish.options })}>
          Options
          <Icon name="chevron-down" size={14} />
        </button>
        <CallButton />
        <Button submit look="go" busy={busy} className="task-go">
          {promise ? "Promise" : "Start"}
        </Button>
      </div>
      {wish.options && <Options wish={wish} change={change} say={say} />}
      <Problem why={why} />
    </form>
  )
}
