// People of a circle: their avatars, names and the three words that two screens compare. What another person typed is
// only ever shown as text.
import { useState, type ReactNode } from "react"
import type { Kind } from "../../../engine/src/types.ts"
import { Face, type Mood } from "./face.tsx"

/** A name in a sentence: cut after 24 signs, so that a very long one doesn't take the screen. */
export const cut = (name: string) => (Array.from(name).length > 24 ? `${Array.from(name).slice(0, 24).join("").trimEnd()}…` : name)

/** A name on one line with dots, whole when pressed. A screen reader has it whole either way. */
export function Name({ children }: { children: string }) {
  const [whole, setWhole] = useState(false)
  if (Array.from(children).length <= 10) return <b className="name">{children}</b>
  return (
    <button type="button" className="name" title={children} data-whole={whole || undefined} aria-expanded={whole} onClick={() => setWhole(!whole)}>
      {children}
    </button>
  )
}

/** Which mark an avatar wears on its edge: two of one kind differ by it, as well as by name and place. */
export function marks(people: { avatar: Kind }[]) {
  const seen = new Map<Kind, number>()
  return people.map(({ avatar }) => {
    const before = seen.get(avatar) ?? 0
    seen.set(avatar, before + 1)
    return before
  })
}

const KINDS: Record<Kind, string> = { fire: "fire", water: "water", grass: "grass" }

/** One person, large enough to know at a glance: their avatar, name and what they are doing. */
export function Someone({ name, avatar, mood = "resting", mark = 0, size = 72, doing, faded, children }: { name: string; avatar: Kind; mood?: Mood; mark?: number; size?: number; doing?: string | undefined; faded?: boolean; children?: ReactNode }) {
  return (
    <li className="someone" data-kind={avatar} data-faded={faded || undefined}>
      <span className="someone-face" style={{ width: size, height: size }}>
        <Face kind={avatar} mood={mood} size={size} label={`${KINDS[avatar]} avatar`} />
        {mark > 0 && (
          <span className="someone-mark" aria-hidden="true">
            {mark + 1}
          </span>
        )}
      </span>
      <Name>{name}</Name>
      {doing && <span className="doing">{doing}</span>}
      {children}
    </li>
  )
}

export function Words({ words }: { words: string[] }) {
  return (
    <p className="words" role="status">
      {words.map((word, i) => (
        <span key={i}>{word}</span>
      ))}
    </p>
  )
}
