import { useEffect, useRef, type CSSProperties, type ReactNode } from "react"
import type { Kind } from "../../../engine/src/types.ts"
import { OwnFace, type Mood } from "./face.tsx"
import { Icon } from "./icon.tsx"

export type Presence = "solid" | "see" | "behind"

/** Something Pact has to tell: a line of the circle's list that opens where it is about. */
export type Told = { id: string; title: string; note?: ReactNode; open: () => void; act?: { words: string; danger?: true; ends?: true; press: () => unknown } }

type Props = {
  kind: Kind
  name: string
  line: string
  more?: string | undefined
  needs?: boolean
  mood: Mood
  small?: boolean
  quiet?: boolean
  size?: number
  presence?: Presence
  open: boolean
  onOpen: (open: boolean) => void
  onFront?: () => void
  children?: ReactNode
}

export function Circle({ kind, name, line, more, needs, mood, small, quiet, size, presence = "solid", open, onOpen, onFront, children }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const press = () => {
    if (presence === "behind" && onFront) return onFront()
    onOpen(!open)
  }
  useEffect(() => {
    if (!open) return
    const elsewhere = (event: Event) => void (root.current!.contains(event.target as Node) || onOpen(false))
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      onOpen(false)
      root.current!.querySelector<HTMLElement>(".circle-line")!.focus()
    }
    document.addEventListener("pointerdown", elsewhere, true)
    document.addEventListener("keydown", escape)
    return () => {
      document.removeEventListener("pointerdown", elsewhere, true)
      document.removeEventListener("keydown", escape)
    }
  }, [open, onOpen])

  return (
    <div className="home" ref={root} data-presence={presence} data-small={small || undefined} data-quiet={(quiet && !open) || undefined} data-open={open || undefined} style={{ "--face": `${size ?? (small ? 56 : 72)}px` } as CSSProperties}>
      <button type="button" className="circle" data-kind={kind} data-out={mood === "away" || undefined} aria-label={`${name}, open the list`} aria-expanded={open} onClick={press} style={size ? { width: size, height: size } : undefined}>
        <OwnFace kind={kind} mood={mood} size={size ? size - 6 : small ? 52 : 68} />
      </button>
      {more && (
        <b className="circle-new" aria-hidden="true">
          {more}
        </b>
      )}
      <button type="button" className="circle-line gel" data-needs={needs || undefined} aria-expanded={open} onClick={press}>
        <span>{line}</span>
        <Icon name="chevron-down" size={14} />
      </button>
      {/* Beside the button, not in it: a status inside would take the button's name away. */}
      <span className="hidden" role="status">
        {more ? `${line}, ${more}` : line}
      </span>
      {open && (
        <div className="circle-list" role="dialog" aria-label="Tasks">
          {children}
        </div>
      )}
    </div>
  )
}
