import { useState, type FormEvent } from "react"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Act, Button, Problem } from "../look/button.tsx"
import { apart } from "../look/macs.ts"
import { bothMain, missingMac } from "./room-words.ts"
import { useOtherMacs } from "./version.tsx"

/** What this Mac is among the person’s Macs. It stands in this Mac’s own card. */
export function AmongMacs() {
  const macs = useView("macs"), signedIn = useView("account")?.name !== undefined
  const name = useView("me")?.mac.name ?? "This Mac", others = useOtherMacs()
  const [code, setCode] = useState("")
  const { busy, why, run } = useAction()
  if (!macs) return null
  function join(event: FormEvent) {
    event.preventDefault()
    if (code.trim()) void run(async () => (await send("mac", { join: code.trim() }), setCode("")))
  }
  return (
    <section aria-label="Main and second Macs">
      {macs.role === "main" ? (
        <>
          {others.length > 0 && !others.some((mac) => !apart(mac)) && <p className="note">Each Mac keeps its own limits until they work as one. Then your main Mac keeps them for all: the first one on your account, unless you chose another.</p>}
          {macs.joining?.words ? (
            <p role="status">
              Check that your main Mac shows the same words: <b>{macs.joining.words.join(" · ")}</b>
            </p>
          ) : signedIn ? null : (
            <form className="inline second-mac" onSubmit={join}>
              <p className="note">Or make this Mac a second one: press “Add a device” on your main Mac, and scan its code here or paste its link.</p>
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
                <Act onPress={() => send("mac", { main: true })}>{name} is the main one</Act>
              </div>
            </>
          )}
        </>
      ) : (
        !macs.here && <p className="note">Pact can’t reach your main Mac, so it can’t tell this month’s total. It asks before every payment, and limits can’t be changed here now.</p>
      )}
      <Problem why={why} />
    </section>
  )
}
