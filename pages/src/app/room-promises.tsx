// A room's promises: what somebody in the room gave their word on there. One's own opens its page. Everyone else's is
// only to read: what it is about, by when, the last look, the next one, and whether it was kept or broken, as that
// person's own Mac last said it. Their Mac does the looking, so a card stands still while that Mac is off.
import { clock, dated, when } from "../../../engine/src/promise.ts"
import type { Circle, RoomPromise } from "../../../service/src/contract.ts"
import { useView } from "../line.ts"
import { Chip } from "../look/button.tsx"
import { cut } from "../look/people.tsx"
import { day } from "../look/words.ts"
import { Link } from "./router.tsx"

const ENDED = { kept: "Kept", broken: "Broken", released: "Released" } as const
const upper = (words: string) => words.charAt(0).toUpperCase() + words.slice(1)
const was = (at: number) => `${day(at)} ${clock(at)}`

function State({ p }: { p: RoomPromise }) {
  if (p.state === "kept") return <Chip tone="good">Kept</Chip>
  if (p.state === "broken") return <Chip tone="bad">Broken</Chip>
  if (p.state === "released") return <Chip>Released</Chip>
  if (p.state === "looking") return <Chip tone="good">Looking now</Chip>
  if (p.state === "paused") return <Chip>Paused</Chip>
  return null
}

function Facts({ p, whose }: { p: RoomPromise; whose: string }) {
  const now = Date.now()
  const over = p.state === "kept" || p.state === "broken" || p.state === "released"
  return (
    <>
      <span className="promise-head">
        <b>{upper(p.what)}</b>
        <State p={p} />
      </span>
      <span className="promise-due">
        {whose}
        {p.by !== undefined ? ` · By ${dated(p.by, now)}` : p.rhythm ? ` · ${upper(p.rhythm)}` : ""}
      </span>
      <span className="promise-facts">
        <span>
          <i>Last look</i>
          <span>{p.last ? `${was(p.last.at)}: ${p.last.found}` : "Not yet"}</span>
        </span>
        <span>
          <i>{over ? "Ended" : "Next look"}</i>
          <span>{over ? `${ENDED[p.state as keyof typeof ENDED]}${p.ended !== undefined ? ` ${was(p.ended)}` : ""}` : p.state === "paused" ? "Paused" : p.state === "looking" ? "Looking now" : p.next !== undefined ? upper(when(p.next, now)) : "None"}</span>
        </span>
      </span>
    </>
  )
}

export function RoomPromises({ circle }: { circle: Circle }) {
  const all = useView(`roomPromises/${circle.id}`)
  if (!all || (all.mine.length === 0 && all.theirs.length === 0)) return null
  const name = (member: string) => { const person = circle.people.find((one) => one.id === member); return person?.you ? "Yours, from another Mac" : `${cut(person?.name ?? "Someone")}’s` }
  return (
    <section aria-labelledby="room-promises">
      <h2 id="room-promises">Promises</h2>
      <ul className="history-list room-promises">
        {all.mine.map((p) => (
          <li key={p.id}>
            <Link className="card promise-row" to={`/promises/${p.id}`}>
              <Facts p={p} whose="Yours" />
            </Link>
          </li>
        ))}
        {all.theirs.flatMap(({ member, list }) =>
          list.map((p) => (
            <li key={`${member} ${p.id}`}>
              <div className="card promise-row">
                <Facts p={p} whose={name(member)} />
              </div>
            </li>
          )),
        )}
      </ul>
      {all.theirs.length > 0 && <p className="note">Each promise is kept by its own person’s Mac. You can read how it stands here.</p>}
    </section>
  )
}
