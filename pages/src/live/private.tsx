// The phone's own field for what is private, with dots. No form around it, so that nothing offers to keep it. What is in
// it goes to the field the caret is in on the Mac, and then it is emptied.
import { useRef, useState, useSyncExternalStore } from "react"
import type { Private } from "../../../engine/src/types.ts"
import { send } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Button, Problem } from "../look/button.tsx"

// Which job's field was asked for, and for what. Kept only while the page is open.
let wanted: { job: string; what: Private } | undefined
const listeners = new Set<() => void>()
export function typeHere(job: string | undefined, what: Private = "password") {
  wanted = job === undefined ? undefined : { job, what }
  for (const listen of listeners) listen()
}
const listen = (changed: () => void) => (listeners.add(changed), () => void listeners.delete(changed))
export const useTypeHere = (job: string) => useSyncExternalStore(listen, () => (wanted?.job === job ? wanted.what : undefined))

export function PrivateField({ job, what }: { job: string; what: Private }) {
  const field = useRef<HTMLInputElement>(null)
  const [typed, setTyped] = useState(false)
  const { busy, why, run } = useAction()
  function give() {
    const input = field.current!
    const words = input.value
    input.value = ""
    if (words) void run(async () => (await send("enter", { job, what, words }), setTyped(true)))
  }
  return (
    <div className="live-private">
      <p className="note">Tap the field in the picture first. Pact doesn’t see or keep what you type here.</p>
      <input ref={field} className="field" type="password" autoComplete="off" autoCapitalize="off" spellCheck={false} aria-label="Private field" onChange={() => setTyped(false)} onKeyDown={(event) => event.key === "Enter" && give()} />
      <Button look="go" busy={busy} onClick={give}>
        Put it in
      </Button>
      {typed && <p className="note" role="status">It’s in the field. Hand back when you’re ready.</p>}
      <Problem why={why} />
    </div>
  )
}
