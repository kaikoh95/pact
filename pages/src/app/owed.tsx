// Who owes what after something was bought together. Pact moves no money between friends: paying back is an ordinary
// job, and only whoever paid says that it came.
import type { Room, Share } from "../../../service/src/contract.ts"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Act, Button, Card, Problem } from "../look/button.tsx"
import { cut } from "../look/people.tsx"
import { money } from "../look/words.ts"
import { offered } from "./here.tsx"
import { signedRoom } from "./phone-sign.ts"
import { go } from "./router.tsx"

export function Owed({ room }: { room: Room }) {
  const me = room.people.find((person) => person.you)?.id
  // Nothing is owed before it has been bought, or while it isn't known whether it was.
  const owed = room.shares.filter((share) => ["done", "unknown"].includes(room.steps.find((step) => step.step === share.step)?.state ?? ""))
  if (!owed.length) return null
  return (
    <section aria-labelledby="owed">
      <h2 id="owed">Paying back</h2>
      <Card className="owed">
        <ul>
          {owed.map((share) => (
            <Owes key={`${share.step} ${share.from}`} share={share} room={room} me={me} />
          ))}
        </ul>
      </Card>
    </section>
  )
}

function Owes({ share, room, me }: { share: Share; room: Room; me: string | undefined }) {
  const name = (id: string) => cut(room.people.find((person) => person.id === id)?.name ?? "Someone")
  const step = room.steps.find((one) => one.step === share.step)!
  const amount = money(share.cents, share.currency)
  const from = share.from === me ? "You" : name(share.from)
  const to = share.to === me ? "you" : name(share.to)
  const { busy, why, run } = useAction()
  const signer = useView("browsers")?.signer
  const back = () =>
    void run(async () => {
      const started = await send("ask", { words: `Pay ${name(share.to)} back ${amount}. It was for: ${step.title.replace(/\?$/, "")}`, room: room.id })
      if (started) go(`/job/${started.job}`)
    })
  return (
    <li>
      <p>
        {share.paid ? `${from} paid ${to} back ${amount}` : `${from} ${share.from === me ? "owe" : "owes"} ${to} ${amount}`}
        <span className="note">{step.title.replace(/\?$/, "")}</span>
      </p>
      {!share.paid && share.from === me && (
        <Button look="go" busy={busy} onClick={back}>
          Pay {name(share.to)} back
        </Button>
      )}
      {!share.paid && share.to === me && offered("paid") && <Act onPress={() => send("paid", { room: room.id, step: share.step, member: share.from, ...signedRoom(room, signer, { kind: "share.paid", step: share.step, member: share.from }) })}>I got it</Act>}
      <Problem why={why} />
    </li>
  )
}
