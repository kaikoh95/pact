import { createRoot } from "react-dom/client"
import "../look/look.css"
import "../app/app.css"
import { ready } from "../look/logo.tsx"
import { chooseMac } from "./notices.ts"
import { returned } from "./account.ts"
import { Invitation, Portal } from "./shell.tsx"

/** A code comes after "#", which no server is sent. It leaves the address at once, so it stays out of history.
 *  pair: a browser of one's own. join: somebody's invitation to a circle. */
function takeCode() {
  const found = /^#(pair|join)=(.*)$/.exec(location.hash)
  if (found) history.replaceState(history.state, "", location.pathname + location.search)
  return found ? { [found[1]!]: found[2]! } as { pair?: string; join?: string } : undefined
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
  void logo.then(() => root.render(code?.join === undefined ? <Portal key={code?.pair} code={code?.pair} back={back} /> : <Invitation code={code.join} />))
show(takeCode())
addEventListener("hashchange", () => {
  const code = takeCode()
  if (code !== undefined) show(code)
})
