import { useEffect, useState } from "react"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Button, Problem } from "../look/button.tsx"

/** A Mac that isn't one Pact with this one yet. On one account that comes by itself, unless its person took it off. */
export function JoinMac({ mac }: { mac: { name: string; meet?: string | undefined } }) {
  const macs = useView("macs"), listed = useView("account")?.macs?.find((one) => one.meet === mac.meet)
  const { busy, why, run } = useAction()
  const [updating, setUpdating] = useState(false)
  // That Mac doesn't say here when an update fails, so after a while it can be asked again.
  useEffect(() => {
    if (!updating) return
    const timer = setTimeout(() => setUpdating(false), 5 * 60_000)
    return () => clearTimeout(timer)
  }, [updating])
  if (!macs) return null
  if (!listed) return <p className="display-on note">Sign in to the same account on both Macs, and they work as one Pact.</p>
  if (listed.older && updating) return <p className="display-on note" role="status">Updating {mac.name}. Pact opens there again by itself, and then both work as one.</p>
  if (listed.older) {
    return (
      <>
        <div className="display-on">
          <span className="note">{mac.name} has an older Pact. Update it, and both work as one.</span>
          <Button look="go" busy={busy} aria-label={`Update ${mac.name}`} onClick={() => void run(async () => (await send("updateMac", { meet: mac.meet! }), setUpdating(true)))}>
            Update
          </Button>
        </div>
        <Problem why={why} />
      </>
    )
  }
  if (!listed.off) return <p className="display-on note" role="status">Joining. Both work as one Pact in a moment.</p>
  if (macs.role === "other") return <p className="display-on note">{mac.name} is used by itself. You can join it again from your main Mac.</p>
  return (
    <>
      <div className="display-on">
        <span className="note">{mac.name} is used by itself. Joined, it follows this Mac’s limits.</span>
        <Button busy={busy} aria-label={`Join ${mac.name} again`} onClick={() => void run(() => send("bringMac", { meet: mac.meet! }))}>
          Join again
        </Button>
      </div>
      <Problem why={why} />
    </>
  )
}
