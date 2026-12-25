import { createRoot } from "react-dom/client"
import "../look/look.css"
import "../app/app.css"
import { ready } from "../look/logo.tsx"
import { chooseMac } from "./notices.ts"
import { invited, returned } from "./account.ts"
import { Invite, OldInvite } from "./invite.tsx"
import { Invitation, Portal } from "./shell.tsx"

/** A code comes after "#", which no server is sent. It leaves the address at once, so it stays out of history.
 *  pair: a browser of one's own. join: somebody's invitation to a circle, as a link of that circle's own.
 *  invite: an invitation to Pact, whose token opens nothing but its card. second, circle, friend: what an older Pact
 *  mailed, which has ended. */
function takeCode() {
  const found = /^#(pair|join|invite|second|circle|friend)=(.*)$/.exec(location.hash)
  if (found) history.replaceState(history.state, "", location.pathname + location.search)
  if (!found) return
  const [, kind, code] = found
  return (kind === "second" || kind === "circle" || kind === "friend" ? { old: true } : { [kind!]: code! }) as { pair?: string; join?: string; invite?: string; old?: true }
}

// A notice that was tapped with no page open says which Mac asked.
const asked = /^#mac=([\w-]{1,64})$/.exec(location.hash)
if (asked) {
  chooseMac(asked[1]!)
  history.replaceState(history.state, "", location.pathname + location.search)
}

const back = returned() // from signing in, read once
const root = createRoot(document.getElementById("root")!)
const logo = ready() // every page has it, and none is drawn before it
const show = (code: ReturnType<typeof takeCode>) =>
  void logo.then(() =>
    root.render(code?.old ? <OldInvite /> : code?.invite !== undefined ? <Invite key={code.invite} token={code.invite} back={back} /> : code?.join === undefined ? <Portal key={code?.pair} code={code?.pair} back={back} /> : <Invitation code={code.join} />),
  )
// An invitation stays with its tab while its person signs in, and is taken up again when they are back.
const first = takeCode(), waiting = first ? undefined : invited()
if (first) invited(first.invite ?? null) // another link was opened in this tab: an invitation from before isn't what it is here for
const returning = back && !("mac" in back)
show(first ?? (waiting !== undefined && returning ? { invite: waiting } : undefined))
addEventListener("hashchange", () => {
  const code = takeCode()
  if (code !== undefined) show(code)
})
