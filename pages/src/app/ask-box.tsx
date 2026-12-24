import { useLayoutEffect, useRef, type FormEvent, type MutableRefObject } from "react"
import { typedCents } from "../../../engine/src/money.ts"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Button, Problem, Switch } from "../look/button.tsx"
import { Icon } from "../look/icon.tsx"
import { understood } from "../look/words.ts"
import { go } from "./router.tsx"
import { CallButton } from "./call.tsx"

/** A new job half written. It is kept above the box, which is drawn anew when the page around it changes. */
export type Wish = { words: string; options: boolean; most: string; record?: boolean }
export const NO_WISH: Wish = { words: "", options: false, most: "" }

const HOW_MUCH = "Write the most to spend as an amount, such as 30 or 12.50."

type Props = { wish: Wish; change: (part: Partial<Wish>) => void; held: MutableRefObject<string | undefined> } // held: the box the caret is in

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

export function AskBox({ wish, change, held }: Props) {
  const { busy, why, run, say } = useAction()
  const currency = useView("me")?.currency ?? ""
  const form = useRef<HTMLFormElement>(null)
  // The caret stays in its box when this one takes the place of the last.
  useLayoutEffect(() => {
    const here = form.current!
    if (held.current) here.querySelector<HTMLElement>(`[data-field="${held.current}"]`)?.focus({ preventScroll: true })
    return () => {
      const on = document.activeElement
      held.current = on instanceof HTMLElement && here.contains(on) ? on.dataset.field : undefined
    }
  }, [held])

  function ask(event: FormEvent) {
    event.preventDefault()
    const words = wish.words.trim()
    if (!words) return
    const mostCents = wish.most.trim() ? typedCents(wish.most, currency) : undefined
    if (wish.most.trim() && mostCents === undefined) return say(HOW_MUCH)
    void run(async () => {
      const { job } = await send("ask", { words, ...(mostCents === undefined ? {} : { mostCents }), ...(wish.record === undefined ? {} : { record: wish.record }) })
      change({ words: "" })
      go(`/job/${job}`)
    })
  }

  return (
    <form ref={form} className="ask-box" onSubmit={ask}>
      <div className="ask-bar gel">
        <input data-field="wish" aria-label="What would you like done?" placeholder="What would you like done?" value={wish.words} onChange={(event) => change({ words: event.target.value })} enterKeyHint="send" />
        <Button submit look="go" busy={busy} className="round" aria-label="Ask Pact to do it">
          <Icon name="arrow-up" />
        </Button>
        <CallButton />
      </div>
      <button type="button" className="link small" aria-expanded={wish.options} onClick={() => change({ options: !wish.options })}>
        Options
        <Icon name="chevron-down" size={14} />
      </button>
      {wish.options && <Options wish={wish} change={change} say={say} />}
      <Problem why={why} />
    </form>
  )
}
