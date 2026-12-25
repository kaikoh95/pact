// An iPhone gives notices only to a page on its Home Screen, and that copy may not share what Safari stored.
import { limits, shown } from "../../../engine/src/limits.ts"
import { useEffect, useState } from "react"
import { send } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Button, Problem } from "../look/button.tsx"

export function AddToHome() {
  const [until, setUntil] = useState<number>()
  const { busy, why, run } = useAction()
  useEffect(() => {
    if (until === undefined) return
    const over = setTimeout(() => {
      history.replaceState(history.state, "", location.pathname + location.search)
      setUntil(undefined)
    }, Math.max(0, until - Date.now()))
    return () => clearTimeout(over)
  }, [until])
  const start = () =>
    void run(async () => {
      const got = await send("code", { what: "mine", home: true })
      // The copy opens with the address this page has when it is added, unless a manifest names another.
      document.querySelector('link[rel="manifest"]')?.remove()
      history.replaceState(history.state, "", `${import.meta.env.BASE_URL}${new URL(got.code).hash}`)
      setUntil(got.until)
    })
  return (
    <>
      {until === undefined ? (
        <Button look="go" busy={busy} onClick={start}>
          Add to Home Screen
        </Button>
      ) : (
        <p role="status">Now press Share, then “Add to Home Screen”, and open Pact from there within {shown(limits.portal.homeCodeMinutes)} minutes. It comes in paired. If it asks you to pair, scan a new code from your Mac.</p>
      )}
      <Problem why={why} />
    </>
  )
}
