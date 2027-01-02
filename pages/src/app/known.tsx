// In code these are still "known" and "friend".
import { useState } from "react"
import type { Known } from "../../../service/src/contract.ts"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Button, Chip, Problem } from "../look/button.tsx"
import { Rows, useShown } from "../look/rows.tsx"
import { CircleRow, CircleTab } from "./circle-tab.tsx"
import { Dialog } from "./dialog.tsx"
import { InviteWindow, LetIn } from "./invite-window.tsx"

const day = (at: number) => new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })

function Remove({ one, onClose }: { one: Known; onClose: () => void }) {
  const { busy, why, run } = useAction()
  return (
    <Dialog title={`Remove ${one.name}?`} onClose={onClose}>
      <p>
        They leave your Circle{one.job !== undefined ? ", and their visit ends now" : ""}. They can no longer be let into a job. To have them back, add them again.
      </p>
      {one.second && <p>They say your second yes. Remove that in Limits first.</p>}
      {one.circles && <p>{one.circles.length === 1 ? `Your room ${one.circles[0]} is` : "Your rooms are"} left as they are: they stay in until you remove them there.</p>}
      <Problem why={why} />
      <div className="buttons end">
        <Button autoFocus onClick={onClose}>
          Cancel
        </Button>
        <Button look="danger" busy={busy} onClick={() => void run(async () => (await send("friend", { id: one.id, remove: true }), onClose()))}>
          Remove
        </Button>
      </div>
    </Dialog>
  )
}

export function Pacts() {
  const known = useView("known")
  const invites = useView("invites")
  const [inviting, setInviting] = useState(false)
  const [removing, setRemoving] = useState<string>()
  const list = known?.list ?? []
  const one = list.find((friend) => friend.id === removing)
  const [many, more] = useShown()
  const asks = (invites?.list ?? []).filter((invite) => invite.state === "asks")
  if (known === null) return null
  return (
    <>
      <CircleTab
        title="Pacts"
        about="Everyone you have added, each with their Pact. Being in your Circle opens nothing: you pick who is in a room, and who is let into a job."
        action={<Button look="go" onClick={() => setInviting(true)}>Add a Pact</Button>}
        loading={!known}
        none={!list.length && "Nobody yet. Whoever confirms an invitation of yours is listed here."}
        notices={!inviting && asks.map((ask) => <LetIn key={ask.id} one={ask} />)}
      >
        {list.length > 0 && (
          <Rows scroll items={list.slice(0, many)} total={list.length} more={more} label="Pacts in your Circle" className="circle-rows" tall={96}>
            {(friend) => (
              <CircleRow
                name={friend.name}
                action={
                  <Button look="quiet" aria-label={`Remove ${friend.name}`} onClick={() => setRemoving(friend.id)}>
                    Remove
                  </Button>
                }
              >
                {friend.name !== friend.to && <span>{friend.to}</span>}
                <span className="note">In your Circle since {day(friend.at)}</span>
                {!friend.reach && <span className="note">They haven’t opened Pact’s portal signed in yet.</span>}
                {(friend.second || friend.circles || friend.job !== undefined) && (
                  <span className="labels">
                    {friend.job !== undefined && <Chip tone="good">In a job now</Chip>}
                    {friend.second && <Chip tone="warm">Second yes</Chip>}
                    {friend.circles?.map((circle) => <Chip key={circle}>Room: {circle}</Chip>)}
                  </span>
                )}
              </CircleRow>
            )}
          </Rows>
        )}
      </CircleTab>
      {inviting && <InviteWindow from="circle" onClose={() => setInviting(false)} />}
      {one && <Remove one={one} onClose={() => setRemoving(undefined)} />}
    </>
  )
}
