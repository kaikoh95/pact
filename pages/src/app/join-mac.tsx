import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Button, Problem } from "../look/button.tsx"

/** A Mac on the same account that isn't one Pact with this one yet. A press, as it moves that Mac's limits to this one. */
export function JoinMac({ mac }: { mac: { name: string; meet?: string | undefined } }) {
  const macs = useView("macs"), listed = useView("account")?.macs?.some((one) => one.meet === mac.meet)
  const { busy, why, run } = useAction()
  if (!macs) return null
  if (macs.role === "other") return <p className="display-on note">Join it from your main Mac, and it shows here with its jobs.</p>
  if (!listed) return <p className="display-on note">Sign in to the same account on both Macs to use them as one Pact.</p>
  return (
    <>
      <div className="display-on">
        <span className="note">Use both as one Pact: all jobs in one place. {mac.name} then follows this Mac’s limits.</span>
        <Button look="go" busy={busy} aria-label={`Join ${mac.name}`} onClick={() => void run(() => send("bringMac", { meet: mac.meet! }))}>
          Join
        </Button>
      </div>
      <Problem why={why} />
    </>
  )
}
