// Friends: whoever accepted an invitation that this person mailed. Inviting someone with nothing else in mind makes
// them a friend, and so does inviting them to say a second yes or into a circle. Being a friend opens nothing: it is
// the list a job's "Let someone in" picks from, where the owner still says what they may do, each time.
import { useState, type FormEvent } from "react"
import type { Known, Views } from "../../../service/src/contract.ts"
import { addresses, addressTrouble } from "../../../sealed/src/invited.ts"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Act, Button, Chip, Problem } from "../look/button.tsx"
import { Line, Skeleton } from "../look/skeleton.tsx"
import { Dialog } from "./dialog.tsx"
import { useWait } from "./join.tsx"

const day = (at: number) => new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })
const until = (at: number) => new Date(at).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })

/** Pact mails the invitation: to one address or several. Only each address can accept its own. */
function InviteSomeone({ known }: { known: NonNullable<Views["known"]> }) {
  const [to, setTo] = useState("")
  const [failed, setFailed] = useState<string[]>([])
  const { busy, why, run, say } = useAction()
  const wait = useWait(known.mailAfter)
  function send_(event: FormEvent) {
    event.preventDefault()
    const trouble = addressTrouble(addresses(to))
    if (trouble) return say(trouble)
    void run(async () => {
      const { sent } = await send("inviteFriend", { to })
      const not = sent.filter((one) => !one.ok).map((one) => one.to)
      setFailed(not)
      setTo(not.join(", ")) // what went is in the list below, and what didn't can be sent again
    })
  }
  return (
    <section aria-labelledby="invite-someone">
      <h2 id="invite-someone">Invite someone to Pact</h2>
      {known.byEmail ? (
        <form className="stack by-mail" onSubmit={send_}>
          <label className="labelled">
            Their email
            <input className="field" value={to} autoComplete="off" inputMode="email" placeholder="sam@example.com, alex@example.com" onChange={(event) => (say(undefined), setTo(event.target.value))} />
          </label>
          <p className="note">Pact sends each an email. Only that address can accept, and whoever does becomes your friend. For several, put commas between them.</p>
          <Problem why={why} />
          {failed.length > 0 && (
            <ul className="mailed" aria-label="Not sent">
              {failed.map((one) => (
                <li key={one} className="small">
                  <span className="address">{one}</span>
                  <br />
                  <Chip tone="bad">Couldn’t send. Check the address</Chip>
                </li>
              ))}
            </ul>
          )}
          <Button submit look="go" busy={busy} disabled={wait > 0}>
            Send
          </Button>
          {wait > 0 && (
            <p className="note" role="status">
              You can send again in {wait} {wait === 1 ? "second" : "seconds"}.
            </p>
          )}
        </form>
      ) : (
        <p className="note">Pact sends invitations by email once this Mac is signed in. Sign in under Settings.</p>
      )}
      {known.invited.length > 0 && (
        <ul className="mailed invited" aria-label="Invitations sent by email">
          {known.invited.map((one) => (
            <li key={one.id} className="row small">
              <span>
                <span className="address">{one.to}</span>
                <br />
                <span className="note">Sent. Works until {until(one.until)}</span>
              </span>
              <Act look="quiet" onPress={() => send("inviteFriend", { cancel: one.id })}>
                Take back
              </Act>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** Removing is asked first. What else they are is ended in its own place, and the words say so. */
function Remove({ one, onClose }: { one: Known; onClose: () => void }) {
  const { busy, why, run } = useAction()
  return (
    <Dialog title={`Remove ${one.name}?`} onClose={onClose}>
      <p>
        They come off your list of friends{one.job !== undefined ? ", and their visit ends now" : ""}. To let them in again, invite them again.
      </p>
      {one.second && <p>They still say your second yes. End that under Limits.</p>}
      {one.circles && <p>They stay in {one.circles.length === 1 ? `your circle ${one.circles[0]}` : "your circles"}. Remove them there.</p>}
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
  const [removing, setRemoving] = useState<string>()
  const one = list.find((friend) => friend.id === removing)
  return (
    <section aria-labelledby="friends">
      <h2 id="friends">Friends</h2>
      <p className="note">Being a friend opens nothing. You let a friend into a job when you choose, and say what they may do there.</p>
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
                {(friend.second || friend.circles || friend.job !== undefined) && (
                  <span className="labels">
                    {friend.job !== undefined && <Chip tone="good">In a job now</Chip>}
                    {friend.second && <Chip tone="warm">Second yes</Chip>}
                    {friend.circles?.map((circle) => <Chip key={circle}>{circle}</Chip>)}
                  </span>
                )}
              </span>
              <Button look="quiet" onClick={() => setRemoving(friend.id)}>
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
      {one && <Remove one={one} onClose={() => setRemoving(undefined)} />}
    </section>
  )
}

/** On Passport: inviting someone, and everyone who accepted. Nothing where Pact was given no portal. */
export function Friends() {
  const known = useView("known")
  if (known === null) return null
  if (!known) {
    return (
      <Skeleton>
        <section>
          <h2>
            <Line w="11em" />
          </h2>
          <Line />
          <Line w="70%" />
        </section>
        <section>
          <h2>
            <Line w="5em" />
          </h2>
          <Line w="55%" />
          <Line w="40%" />
        </section>
      </Skeleton>
    )
  }
  return (
    <>
      <InviteSomeone known={known} />
      <FriendsList list={known.list} />
    </>
  )
}
