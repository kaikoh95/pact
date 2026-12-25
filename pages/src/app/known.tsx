// Your Circle: the Pacts of everyone who confirmed an invitation made here, whatever else it asked of them. Being in
// it opens nothing: it is the list a room's people are picked from, and the one a job's "Let someone in" picks from,
// where the owner still says what they may do, each time. (In code these are still "known" and "friend".)
import { useState } from "react"
import type { Known } from "../../../service/src/contract.ts"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Button, Chip, Problem } from "../look/button.tsx"
import { Rows, useShown } from "../look/rows.tsx"
import { Line, Pill, Skeleton } from "../look/skeleton.tsx"
import { Dialog } from "./dialog.tsx"
import { InviteWindow, LetIn } from "./invite-window.tsx"

const day = (at: number) => new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })

/** Removing is asked first. A second yes is ended in Limits before it, and a circle is left as it is: the words say so. */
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

function FriendsList({ list }: { list: Known[] }) {
  const invites = useView("invites")
  const [inviting, setInviting] = useState(false)
  const [removing, setRemoving] = useState<string>()
  const one = list.find((friend) => friend.id === removing)
  const [many, more] = useShown()
  // Whoever confirmed a link waits for a yes: asked here too, so that it is seen without opening the window.
  const asks = (invites?.list ?? []).filter((invite) => invite.state === "asks")
  return (
    <section aria-labelledby="friends">
      <div className="row">
        <h2 id="friends">Pacts</h2>
        <Button look="go" onClick={() => setInviting(true)}>
          Add a Pact
        </Button>
      </div>
      <p className="note">Everyone you have added, each with their Pact. Being in your Circle opens nothing: you pick who is in a room, and who is let into a job.</p>
      {!inviting && asks.map((ask) => <LetIn key={ask.id} one={ask} />)}
      {list.length === 0 ? (
        <p>Nobody yet. Whoever confirms an invitation of yours is listed here.</p>
      ) : (
        <Rows scroll items={list.slice(0, many)} total={list.length} more={more} label="Pacts in your Circle" className="mailed friends-list" tall={96}>
          {(friend) => (
            <div className="row small">
              <span className="pact-initial" aria-hidden="true">
                {[...friend.name][0]?.toLocaleUpperCase()}
              </span>
              <span className="pact-who">
                <b className="address">{friend.name}</b>
                {friend.name !== friend.to && (
                  <>
                    <br />
                    <span className="address note">{friend.to}</span>
                  </>
                )}
                <br />
                <span className="note">In your Circle since {day(friend.at)}</span>
                {!friend.reach && (
                  <>
                    <br />
                    <span className="note">They haven’t opened Pact’s portal signed in yet.</span>
                  </>
                )}
                {(friend.second || friend.circles || friend.job !== undefined) && (
                  <span className="labels">
                    {friend.job !== undefined && <Chip tone="good">In a job now</Chip>}
                    {friend.second && <Chip tone="warm">Second yes</Chip>}
                    {friend.circles?.map((circle) => <Chip key={circle}>Room: {circle}</Chip>)}
                  </span>
                )}
              </span>
              <Button look="quiet" aria-label={`Remove ${friend.name}`} onClick={() => setRemoving(friend.id)}>
                Remove
              </Button>
            </div>
          )}
        </Rows>
      )}
      {inviting && <InviteWindow from="circle" onClose={() => setInviting(false)} />}
      {one && <Remove one={one} onClose={() => setRemoving(undefined)} />}
    </section>
  )
}

/** On the Circles page, under Pacts: everyone who confirmed, and the way to add someone. Nothing where Pact was given no portal. */
export function Pacts() {
  const known = useView("known")
  if (known === null) return null
  if (!known) {
    return (
      <Skeleton>
        <section>
          <div className="row">
            <h2>
              <Line w="5em" />
            </h2>
            <Pill w="13em" />
          </div>
          <Line />
          <Line w="55%" />
          <Line w="40%" />
        </section>
      </Skeleton>
    )
  }
  return <FriendsList list={known.list} />
}
