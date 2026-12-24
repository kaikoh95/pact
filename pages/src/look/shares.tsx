// Who pays for what is bought together. The shares are whole cents and add up to the price exactly; until they do,
// the card can't ask.
import { useEffect, useState } from "react"
import { typedCents } from "../../../engine/src/money.ts"
import type { Money } from "../../../engine/src/types.ts"
import { useView } from "../line.ts"
import { Icon } from "./icon.tsx"
import { cut } from "./people.tsx"
import { money } from "./words.ts"

export type Shares = { pays: string; cents: Record<string, number> }
type How = "me" | "equal" | "choose"

/** onShares: nothing to share is null, and what doesn't add up yet is undefined. */
export function WhoPays({ job, price, onShares }: { job: string; price: Money; onShares: (shares: Shares | null | undefined) => void }) {
  const id = useView(`job/${job}`)?.room
  const room = useView(id ? `room/${id}` : undefined)
  const [how, setHow] = useState<How>("me")
  const [typed, setTyped] = useState<Record<string, string>>({})
  const inIt = room?.people.filter((person) => person.state === "in") ?? []
  const people = [...inIt.filter((person) => person.you), ...inIt.filter((person) => !person.you)]
  const name = (person: (typeof people)[number]) => (person.you ? "You" : cut(person.name))

  // Equal shares are whole cents, and what is left over goes to the first ones, a cent each.
  const equal = people.map((person, i) => [person.id, Math.floor(price.cents / people.length) + (i < price.cents % people.length ? 1 : 0)] as const)
  const chosen = people.map((person) => [person.id, typed[person.id]?.trim() ? typedCents(typed[person.id]!, price.currency) : 0] as const)
  const unread = chosen.some(([, cents]) => cents === undefined)
  const left = price.cents - chosen.reduce((sum, [, cents]) => sum + (cents ?? 0), 0)
  const cents = (how === "equal" ? equal : chosen).filter(([, share]) => share)
  const fits = how === "equal" ? equal.every(([, share]) => share! > 0) : !unread && left === 0
  const shares = how === "me" ? null : fits && cents.length > 1 ? { pays: people[0]!.id, cents: Object.fromEntries(cents) as Record<string, number> } : undefined

  const said = JSON.stringify(shares)
  useEffect(() => onShares(shares), [said])

  if (people.length < 2) return null
  return (
    <div className="who-pays">
      <label className="labelled">
        Who pays
        <span className="select">
          <select className="field" value={how} onChange={(event) => setHow(event.target.value as How)}>
            <option value="me">I pay</option>
            <option value="equal">Split equally</option>
            <option value="choose">Choose</option>
          </select>
          <Icon name="chevron-down" size={16} />
        </span>
      </label>
      {how === "equal" && <p className="ask-line">{people.map((person, i) => `${name(person)} ${money(equal[i]![1], price.currency)}`).join(" · ")}</p>}
      {how === "choose" && (
        <>
          {people.map((person) => (
            <label key={person.id} className="labelled share">
              {name(person)}, in {price.currency}
              <input className="field" inputMode="decimal" value={typed[person.id] ?? ""} onChange={(event) => setTyped({ ...typed, [person.id]: event.target.value })} />
            </label>
          ))}
          <p className="note" aria-live="polite">
            {unread ? "That isn’t an amount." : left > 0 ? `${money(left, price.currency)} still to share out` : left < 0 ? `${money(-left, price.currency)} too much` : cents.length < 2 ? "At least two people share it." : "It adds up."}
          </p>
        </>
      )}
    </div>
  )
}
