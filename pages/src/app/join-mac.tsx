import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Button, Problem } from "../look/button.tsx"

/** A Mac that isn't one Pact with this one yet. On one account that comes by itself, unless its person took it off. */
export function JoinMac({ mac }: { mac: { name: string; meet?: string | undefined } }) {
  const macs = useView("macs"), listed = useView("account")?.macs?.find((one) => one.meet === mac.meet)
  const { busy, why, run } = useAction()
  if (!macs) return null
  if (!listed) return <p className="display-on note">Sign in to the same account on both Macs, and they work as one Pact.</p>
  if (listed.older) return <p className="display-on note">Update Pact on {mac.name}, and both work as one by themselves.</p>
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
