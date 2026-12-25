// One person, several Macs. The main Mac keeps the limits and the month's total. Another Mac is added with a link
// from the main one and three words on both, as a phone is: the same code, pasted and not scanned.
import { useState, type FormEvent } from "react"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Act, Button, Problem } from "../look/button.tsx"
import { Pair } from "./pair.tsx"
import { bothMain, missingMac } from "./room-words.ts"

export function YourMacs() {
  const macs = useView("macs")
  const asks = useView("browsers")?.asks ?? []
  const [code, setCode] = useState("")
  const [adding, setAdding] = useState(false)
  const { busy, why, run } = useAction()
  if (!macs) return null
  function join(event: FormEvent) {
    event.preventDefault()
    if (code.trim()) void run(async () => (await send("mac", { join: code.trim() }), setCode("")))
  }
  return (
    <section className="panel gel" aria-labelledby="macs">
      <div className="row">
        <h2 id="macs">Your Macs</h2>
        {macs.role === "main" && <Button onClick={() => setAdding(true)}>Add another Mac</Button>}
      </div>
      {macs.role === "main" ? (
        <>
          <p className="note">This Mac keeps your limits and this month’s total for all your Macs.</p>
          {macs.joining?.words ? (
            <p role="status">
              Check that your main Mac shows the same words: <b>{macs.joining.words.join(" · ")}</b>
            </p>
          ) : (
            <form className="inline second-mac" onSubmit={join}>
              <p className="note">Or make this Mac a second one: on your main Mac press “Add another Mac”, copy the link, and paste it here.</p>
              <label className="labelled">
                Link from your main Mac
                <input className="field" value={code} onChange={(event) => setCode(event.target.value)} autoCapitalize="off" autoCorrect="off" spellCheck={false} />
              </label>
              <Button submit busy={busy}>
                Make this a second Mac
              </Button>
            </form>
          )}
          {macs.joining?.note && <p className="note" role="status">{macs.joining.note}</p>}
          {macs.missing && <p role="status">{missingMac(macs.missing)}</p>}
          {macs.both && (
            <>
              <p role="status">{bothMain(macs.both)}</p>
              <div className="buttons">
                <Act onPress={() => send("mac", { main: true })}>This Mac is the main one</Act>
              </div>
            </>
          )}
        </>
      ) : (
        <>
          <p className="note">
            {macs.here ? "Your main Mac is within reach. It keeps your limits and this month’s total." : "Pact can’t reach your main Mac, so it can’t tell this month’s total. It asks before every payment, and limits can’t be changed here now."}
          </p>
          <div className="buttons">
            <Act onPress={() => send("mac", { main: true })}>Make this the main Mac</Act>
            <Button look="danger" busy={busy} onClick={() => void run(() => send("mac", { leave: true }))}>
              Use this Mac by itself
            </Button>
          </div>
          <p className="note">As the main Mac it keeps your limits, and this month’s total starts from what this Mac has paid. Add your other Macs to it again with a code.</p>
        </>
      )}
      <Problem why={why} />
      {adding && <Pair mac asks={asks} onClose={() => setAdding(false)} />}
    </section>
  )
}
