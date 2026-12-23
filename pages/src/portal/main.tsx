import { createRoot } from "react-dom/client"
import "../look/look.css"
import "../app/app.css"
import { Portal } from "./shell.tsx"

/** A code comes after "#", which no server is sent. It leaves the address at once, so it stays out of history. */
function takeCode() {
  const found = /^#pair=(.*)$/.exec(location.hash)
  if (found) history.replaceState(history.state, "", location.pathname + location.search)
  return found?.[1]
}

const root = createRoot(document.getElementById("root")!)
const show = (code: string | undefined) => root.render(<Portal key={code} code={code} />)
show(takeCode())
addEventListener("hashchange", () => {
  const code = takeCode()
  if (code !== undefined) show(code)
})
