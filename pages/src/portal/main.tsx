import { createRoot } from "react-dom/client"
import "../look/look.css"
import "../app/app.css"
import { Caught } from "../app/caught.tsx"
import { ready } from "../look/logo.tsx"
import { chooseMac } from "./notices.ts"
import { invited, returned } from "./account.ts"
import { Invite, OldInvite } from "./invite.tsx"
import { Invitation, Portal } from "./shell.tsx"

/** A code comes after "#", which no server is sent, and leaves the address at once. */
function takeCode() {
  const found = /^#(pair|join|invite|second|circle|friend)=(.*)$/.exec(location.hash)
  if (found) history.replaceState(history.state, "", location.pathname + location.search)
  if (!found) return
  const [, kind, code] = found
  return (kind === "second" || kind === "circle" || kind === "friend" ? { old: true } : { [kind!]: code! }) as { pair?: string; join?: string; invite?: string; old?: true }
}

const asked = /^#mac=([\w-]{1,64})$/.exec(location.hash)
if (asked) {
  chooseMac(asked[1]!)
  history.replaceState(history.state, "", location.pathname + location.search)
}

const back = returned()
const root = createRoot(document.getElementById("root")!)
const logo = ready()
const show = (code: ReturnType<typeof takeCode>) =>
  void logo.then(() =>
    root.render(<Caught alone>{code?.old ? <OldInvite /> : code?.invite !== undefined ? <Invite key={code.invite} token={code.invite} back={back} /> : code?.join === undefined ? <Portal key={code?.pair} code={code?.pair} back={back} /> : <Invitation code={code.join} />}</Caught>),
  )
const first = takeCode(), waiting = first ? undefined : invited()
if (first) invited(first.invite ?? null)
const returning = back && !("mac" in back)
show(first ?? (waiting !== undefined && returning ? { invite: waiting } : undefined))
addEventListener("hashchange", () => {
  const code = takeCode()
  if (code !== undefined) show(code)
})
