import { useState } from "react"
import { useAction } from "../look/action.ts"
import { Button, Problem } from "../look/button.tsx"
import { Dialog } from "./dialog.tsx"

/** Ends an invitation that nobody has confirmed yet. What it ends can't be undone, so it asks first. */
export function Revoke({ link, who, press }: { link: boolean; who: string; press: () => Promise<unknown> }) {
  const [asking, setAsking] = useState(false)
  const { busy, why, run } = useAction()
  const what = link ? "link" : "invitation"
  return (
    <>
      <Button look="danger" aria-label={`Revoke the ${what}: ${who}`} onClick={() => setAsking(true)}>
        Revoke
      </Button>
      {asking && (
        <Dialog title={`Revoke this ${what}?`} onClose={() => setAsking(false)}>
          <p>{link ? "The link stops working at once. Whoever has it can’t join with it any more." : `${who} can’t join with it any more, even if they already have the email.`}</p>
          <p className="note">This can’t be undone. You can always invite them again.</p>
          <Problem why={why} />
          <div className="buttons end">
            <Button onClick={() => setAsking(false)}>Cancel</Button>
            <Button look="danger" busy={busy} onClick={() => void run(async () => (await press(), setAsking(false)))}>
              Revoke
            </Button>
          </div>
        </Dialog>
      )}
    </>
  )
}
