// Friends: whoever confirmed an invitation made here, whatever else it asked of them. Being a friend opens nothing:
// it is the list a job's "Let someone in" picks from, where the owner still says what they may do, each time.
import { useState } from "react"
import type { Known } from "../../../service/src/contract.ts"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Button, Chip, Problem } from "../look/button.tsx"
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
        They come off your list of friends{one.job !== undefined ? ", and their visit ends now" : ""}. Their browsers can no longer be let in. To let them in again, invite them again.
      </p>
      {one.second && <p>They say your second yes. Remove that in Limits first.</p>}
      {one.circles && <p>{one.circles.length === 1 ? `Your circle ${one.circles[0]} is` : "Your circles are"} left as they are: they stay in until you remove them there.</p>}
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
  // Whoever confirmed a link waits for a yes: asked here too, so that it is seen without opening the window.
  const asks = (invites?.list ?? []).filter((invite) => invite.state === "asks")
  return (
    <section aria-labelledby="friends">
      <div className="row">
        <h2 id="friends">Friends</h2>
        <Button onClick={() => setInviting(true)}>Invite someone to Pact</Button>
      </div>
      <p className="note">Being a friend opens nothing. You let a friend into a job when you choose, and say what they may do there.</p>
      {!inviting && asks.map((ask) => <LetIn key={ask.id} one={ask} />)}
      {list.length === 0 ? (
        <p>Nobody yet. Whoever accepts an invitation of yours is listed here.</p>
      ) : (
        <ul className="mailed friends-list">
          {list.map((friend) => (
            <li key={friend.id} className="row small">
              <span>
                <b className="address">{friend.name}</b>
                {friend.name !== friend.to && (
                  <>
                    <br />
                    <span className="address note">{friend.to}</span>
                  </>
                )}
                <br />
                <span className="note">Accepted on {day(friend.at)}</span>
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
                    {friend.circles?.map((circle) => <Chip key={circle}>{circle}</Chip>)}
                  </span>
                )}
              </span>
              <Button look="quiet" aria-label={`Remove ${friend.name}`} onClick={() => setRemoving(friend.id)}>
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
      {inviting && <InviteWindow from="passport" onClose={() => setInviting(false)} />}
      {one && <Remove one={one} onClose={() => setRemoving(undefined)} />}
    </section>
  )
}

/** On Passport: everyone who accepted, and the way to invite someone. Nothing where Pact was given no portal. */
export function Friends() {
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
