import type { CSSProperties, ReactNode } from "react"

/** The rings around the avatar on a call. count and scale come from call-words.ts: with reduced motion they stand still. */
export function Rings({ count, scale, children }: { count: 0 | 1 | 2; scale: number; children: ReactNode }) {
  return (
    <span className="rings" data-rings={count} style={{ "--ring": scale } as CSSProperties}>
      {count > 0 && <i aria-hidden="true" />}
      {count > 1 && <i aria-hidden="true" />}
      {children}
    </span>
  )
}
