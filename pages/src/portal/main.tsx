import { createRoot } from "react-dom/client"
import "../look/look.css"
import "../app/app.css"
import { ready } from "../look/logo.tsx"
import { chooseMac } from "./notices.ts"
import { invited, returned } from "./account.ts"
import { CircleInvite, FriendInvite, SecondInvite } from "./invite.tsx"
import { Invitation, Portal } from "./shell.tsx"

/** A code comes after "#", which no server is sent. It leaves the address at once, so it stays out of history.
 *  pair: a browser of one's own. join: somebody's invitation to a circle. second: a mailed invitation to say a second yes.
 *  circle: a mailed invitation to a circle, whose token opens nothing by itself. friend: a mailed invitation to Pact. */
function takeCode() {
  const found = /^#(pair|join|second|circle|friend)=(.*)$/.exec(location.hash)
  if (found) history.replaceState(history.state, "", location.pathname + location.search)
  return found ? { [found[1]!]: found[2]! } as { pair?: string; join?: string; second?: string; circle?: string; friend?: string } : undefined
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
    root.render(code?.second !== undefined ? <SecondInvite key={code.second} code={code.second} back={back} /> : code?.circle !== undefined ? <CircleInvite key={code.circle} code={code.circle} back={back} /> : code?.friend !== undefined ? <FriendInvite key={code.friend} code={code.friend} back={back} /> : code?.join === undefined ? <Portal key={code?.pair} code={code?.pair} back={back} /> : <Invitation code={code.join} />),
  )
// A mailed invitation stays with its tab while its person signs in, and is taken up again when they are back.
const first = takeCode(), waiting = first ? undefined : invited(), toCircle = first ? undefined : invited(undefined, "circle"), toPact = first ? undefined : invited(undefined, "friend")
if (first) {
  // another link was opened in this tab: an invitation from before isn't what it is here for
  invited(first.second ?? null)
  invited(first.circle ?? null, "circle")
  invited(first.friend ?? null, "friend")
}
const returning = back && !("mac" in back)
show(first ?? (waiting !== undefined && returning ? { second: waiting } : toCircle !== undefined && returning ? { circle: toCircle } : toPact !== undefined && returning ? { friend: toPact } : undefined))
addEventListener("hashchange", () => {
  const code = takeCode()
  if (code !== undefined) show(code)
})
