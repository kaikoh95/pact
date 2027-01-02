import { useNoMac } from "../line.ts"
import type { ReactNode } from "react"

/** now: it takes the place of something, so it doesn't wait to be seen. */
export function Skeleton({ now, children }: { now?: boolean; children: ReactNode }) {
  if (useNoMac()) return <p className="note">This shows when a Mac of yours is online.</p>
  return (
    <div className="skeleton" role="status">
      <span className="hidden">Loading</span>
      <div className="skeleton-shapes" data-now={now || undefined} aria-hidden="true">
        {children}
      </div>
    </div>
  )
}

export function Line({ w = "100%" }: { w?: string }) {
  return <i className="sk sk-line" style={{ width: w }} />
}

export function Round({ size }: { size: number }) {
  return <i className="sk sk-round" style={{ width: size, height: size }} />
}

export function Block({ tall, w, round, shape, className = "" }: { tall?: number; w?: string; round?: number; shape?: string; className?: string }) {
  return <i className={`sk sk-block ${className}`} style={{ height: tall, width: w, borderRadius: round, aspectRatio: shape }} />
}

export function Pill({ w, tall = 44, className }: { w?: string; tall?: number; className?: string }) {
  return <Block tall={tall} w={w} round={999} className={className} />
}

export function Row({ mark, w = "55%" }: { mark?: number; w?: string }) {
  return (
    <span className="sk-row">
      {mark && <Round size={mark} />}
      <span>
        <Line w={w} />
        <Line w="35%" />
      </span>
    </span>
  )
}
