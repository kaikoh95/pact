import type { CSSProperties, ReactNode } from "react"

export function Rings({ count, scale, children }: { count: 0 | 1 | 2; scale: number; children: ReactNode }) {
  return (
    <span className="rings" data-rings={count} style={{ "--ring": scale } as CSSProperties}>
      {count > 0 && <i aria-hidden="true" />}
      {count > 1 && <i aria-hidden="true" />}
      {children}
    </span>
  )
}
