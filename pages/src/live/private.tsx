// The phone's own field for what is private, with dots. No form around it, so that nothing offers to keep it. What is in
// it goes to the field the caret is in on the Mac, and then it is emptied.
import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react"
import type { Private } from "../../../engine/src/types.ts"
import { YOUR_MAC } from "../../../service/src/reach.ts"
import { send } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Button, Problem } from "../look/button.tsx"

// Which job's field was asked for, and for what. Kept only while the page is open.
// A question's card names its field, and the keyboard goes there once it is drawn.
let wanted: { job: string; what: Private; title?: string | undefined; go?: boolean } | undefined
const listeners = new Set<() => void>()
export function typeHere(job: string | undefined, what: Private = "password", title?: string) {
  wanted = job === undefined ? undefined : { job, what, title, go: title !== undefined }
  for (const listen of listeners) listen()
}
const listen = (changed: () => void) => (listeners.add(changed), () => void listeners.delete(changed))
export const useTypeHere = (job: string) => useSyncExternalStore(listen, () => (wanted?.job === job ? wanted.what : undefined))

export function PrivateField({ job, what }: { job: string; what: Private }) {
  const field = useRef<HTMLInputElement>(null)
  const [typed, setTyped] = useState(false)
  const { busy, why, run } = useAction()
  const group = useRef<HTMLDivElement>(null)
  // To the group, not into the field: a phone's keyboard would cover the picture they first have to tap.
  useLayoutEffect(() => {
    if (!wanted?.go) return
    wanted.go = false
    group.current!.focus({ preventScroll: true })
  })
  function give() {
    const input = field.current!
    const words = input.value
    input.value = ""
    if (words) void run(async () => (await send("enter", { job, what, words }), setTyped(true)))
  }
  return (
    <div ref={group} className="live-private" role="group" aria-label={wanted?.title ?? "Private field"} tabIndex={-1}>
      <p className="note">Tap the field in the picture first. Pact doesn’t see or keep what you type here.</p>
      <input ref={field} className="field" type="password" autoComplete="off" autoCapitalize="off" spellCheck={false} aria-label="Private field" onChange={() => setTyped(false)} onKeyDown={(event) => event.key === "Enter" && give()} />
      <Button look="go" busy={busy} onClick={give}>
        Put it in
      </Button>
      {typed && <p className="note" role="status">{job === YOUR_MAC ? "It’s in the field." : "It’s in the field. Hand back when you’re ready."}</p>}
      <Problem why={why} />
    </div>
  )
}
