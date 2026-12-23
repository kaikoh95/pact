import { useState, type FormEvent } from "react"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Button, Problem, Switch } from "../look/button.tsx"
import { Icon } from "../look/icon.tsx"
import { cents } from "../look/words.ts"
import { go } from "./router.tsx"

/** One job can have its own limit and go unrecorded. Both are left alone unless opened. */
function Options({ most, setMost, record, setRecord }: { most: string; setMost: (most: string) => void; record: boolean | undefined; setRecord: (record: boolean) => void }) {
  const settings = useView("settings")
  return (
    <div className="ask-options">
      <label>
        <span>Spend at most</span>
        <input className="field" inputMode="decimal" placeholder="Your usual limit" value={most} onChange={(event) => setMost(event.target.value)} />
      </label>
      <div className="row">
        <span aria-hidden="true">Record this one</span>
        <Switch label="Record this one" on={record ?? settings?.record ?? true} onChange={setRecord} />
      </div>
    </div>
  )
}

export function AskBox({ words, setWords }: { words: string; setWords: (words: string) => void }) {
  const { busy, why, run, say } = useAction()
  const [options, setOptions] = useState(false)
  const [most, setMost] = useState("")
  const [record, setRecord] = useState<boolean>()

  function ask(event: FormEvent) {
    event.preventDefault()
    const wish = words.trim()
    if (!wish) return
    const mostCents = most.trim() ? cents(most) : undefined
    if (most.trim() && mostCents === undefined) return say("Write the most to spend as an amount, such as 30 or 12.50.")
    void run(async () => {
      const { job } = await send("ask", { words: wish, ...(mostCents === undefined ? {} : { mostCents }), ...(record === undefined ? {} : { record }) })
      setWords("")
      go(`/job/${job}`)
    })
  }

  return (
    <form className="ask-box" onSubmit={ask}>
      <div className="ask-bar gel">
        <input aria-label="What would you like done?" placeholder="What would you like done?" value={words} onChange={(event) => setWords(event.target.value)} enterKeyHint="send" />
        <Button submit look="go" busy={busy} className="round" aria-label="Ask Pact to do it">
          <Icon name="arrow-up" />
        </Button>
      </div>
      <button type="button" className="link small" aria-expanded={options} onClick={() => setOptions(!options)}>
        Options
        <Icon name="chevron-down" size={14} />
      </button>
      {options && <Options most={most} setMost={setMost} record={record} setRecord={setRecord} />}
      <Problem why={why} />
    </form>
  )
}
