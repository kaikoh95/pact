// What your own Pact offers you, under a chat: one small line, after a line of yours that reads as a task for it.
// Only your own windows show it. Nobody else in a room sees it, or that there was one. Yes starts it as anything else
// is started: an ordinary job, or a promise whose sentence you read first. Not now puts it away.
import { useEffect, useRef, useState } from "react"
import type { Circle, Offer } from "../../../service/src/contract.ts"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Button, Problem } from "../look/button.tsx"
import { Icon } from "../look/icon.tsx"
import { cut } from "../look/people.tsx"
import { OpenRoom } from "./room.tsx"
import { Link } from "./router.tsx"

type Place = { circle: string } | { job: string }
const PAUSE = 1500 // after their line, before Pact reads it: writing on within it means they aren't done

/** Tells the Mac that a line was just written here, once they have stopped writing. wrote: a line went out. writing: they
 *  write on, so nothing is read yet, and a reading under way is cut. */
export function useOffers(place: Place) {
  const key = "circle" in place ? `circle ${place.circle}` : `job ${place.job}`
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const reading = useRef(false)
  useEffect(() => () => clearTimeout(timer.current), [key])
  return {
    wrote() {
      clearTimeout(timer.current)
      timer.current = setTimeout(() => {
        reading.current = true
        void send("offer", place).catch(() => {}).finally(() => (reading.current = false))
      }, PAUSE)
    },
    writing() {
      clearTimeout(timer.current)
      if (!reading.current) return
      reading.current = false
      void send("offer", { ...place, stop: true }).catch(() => {})
    },
  }
}

const opens = (started: NonNullable<Offer["started"]>) => (started.promise !== undefined ? `/promises/${started.promise}` : started.room !== undefined ? `/room/${started.room}` : `/job/${started.job}`)

/** id: the room's or the job's. circle: the room, in a room's chat, where it can be for everyone there. */
export function OfferLine({ id, circle }: { id: string; circle?: Circle }) {
  const offer = useView(`offer/${id}`)
  const [promise, setPromise] = useState<{ offer: string; whose: "me" | "room"; sentence: string }>() // its sentence, before the yes
  const [together, setTogether] = useState(false) // the room's own form for a shared job
  const { busy, why, run } = useAction()
  if (!offer) return null
  const seen = promise?.offer === offer.id ? promise : undefined

  const yes = (whose: "me" | "room") =>
    run(async () => {
      if (offer.is === "promise") {
        if (!seen) {
          const got = await send("offer", { id: offer.id, yes: true, for: whose, see: true })
          return setPromise({ offer: offer.id, whose, sentence: (got && got.sentence) || "" })
        }
        return void (await send("offer", { id: offer.id, yes: true, for: seen.whose }))
      }
      if (whose === "room") return setTogether(true)
      await send("offer", { id: offer.id, yes: true, for: "me" })
    })
  const notNow = () => run(() => send("offer", { id: offer.id, no: true }))

  if (offer.state === "started" && offer.started) {
    return (
      <p className="offer" role="status" data-state="started">
        <Icon name="check" size={18} />
        <span className="offer-words">{offer.started.promise !== undefined ? "Promised." : offer.started.for === "room" ? "Started in this room." : "On it."}</span>
        <Link className="link" to={opens(offer.started)}>
          Open
        </Link>
        <Button look="quiet" busy={busy} onClick={() => void notNow()}>
          Hide
        </Button>
      </p>
    )
  }
  return (
    <>
      <div className="offer" role="group" aria-label="Your Pact offers">
        <span className="offer-words">
          <span>{seen ? seen.sentence : offer.ask}</span>
          {circle && <span className="note">{seen?.whose === "room" ? `For everyone in ${cut(circle.name)}. Only you see this until you say yes.` : "Only you see this."}</span>}
        </span>
        <span className="offer-buttons">
          {seen ? (
            <Button look="go" busy={busy} onClick={() => void yes(seen.whose)}>
              Yes, promise
            </Button>
          ) : offer.for === "either" ? (
            <>
              <Button look="go" busy={busy} onClick={() => void yes("me")}>
                For me
              </Button>
              <Button look="go" busy={busy} onClick={() => void yes("room")}>
                For this room
              </Button>
            </>
          ) : (
            <Button look="go" busy={busy} onClick={() => void yes(offer.for === "room" ? "room" : "me")}>
              {offer.for === "room" ? "Yes, for this room" : "Yes"}
            </Button>
          )}
          <Button look="quiet" busy={busy} onClick={() => void notNow()}>
            Not now
          </Button>
        </span>
      </div>
      <Problem why={why} />
      {together && circle && (
        <OpenRoom circle={circle} words={offer.words} onClose={() => setTogether(false)} onOpened={(room) => send("offer", { id: offer.id, opened: room, for: "room" }).catch(() => {})} />
      )}
    </>
  )
}
