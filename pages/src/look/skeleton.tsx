// What stands in for a view that has not arrived: plain shapes where its words and pictures will be. Each page lays
// them out in its own containers, so that nothing moves when the view comes.
import type { ReactNode } from "react"

/** "Loading" is said once, for all the shapes in it. They show themselves only if the view takes a moment. */
export function Skeleton({ children }: { children: ReactNode }) {
  return (
    <div className="skeleton" role="status">
      <span className="hidden">Loading</span>
      <div className="skeleton-shapes" aria-hidden="true">
        {children}
      </div>
    </div>
  )
}

/** A line of words, as high as the line it stands in. */
export function Line({ w = "100%" }: { w?: string }) {
  return <i className="sk sk-line" style={{ width: w }} />
}

/** A face, a mark or a round button. */
export function Round({ size }: { size: number }) {
  return <i className="sk sk-round" style={{ width: size, height: size }} />
}

/** A picture, a button or a chip. Without a width it fills its place. */
export function Block({ tall, w, round, shape, className = "" }: { tall?: number; w?: string; round?: number; shape?: string; className?: string }) {
  return <i className={`sk sk-block ${className}`} style={{ height: tall, width: w, borderRadius: round, aspectRatio: shape }} />
}

/** A button or a chip, by its height. */
export function Pill({ w, tall = 44, className }: { w?: string; tall?: number; className?: string }) {
  return <Block tall={tall} w={w} round={999} className={className} />
}

/** Two lines of words, behind a round mark if there is one. */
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
