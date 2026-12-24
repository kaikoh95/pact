import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from "react"
import { useAction } from "./action.ts"
import { useKeepPlace } from "./keep.ts"
import { Icon, type IconName } from "./icon.tsx"

export type ButtonLook = "plain" | "go" | "quiet" | "danger"

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type"> & { look?: ButtonLook; icon?: IconName; busy?: boolean; submit?: boolean }

/** A busy button stays where the keyboard is, and takes no second press. */
export function Button({ look = "plain", icon, busy, submit, className = "", onClick, children, ...rest }: Props) {
  return (
    <button {...rest} type={submit ? "submit" : "button"} className={`btn ${look} ${className}`} aria-busy={busy || undefined} aria-disabled={busy || rest["aria-disabled"]} onClick={(event) => (busy ? event.preventDefault() : onClick?.(event))}>
      {icon && <Icon name={icon} size={18} />}
      {children}
    </button>
  )
}

export function Problem({ why }: { why: string | undefined }) {
  return why ? (
    <p className="problem" role="alert">
      <Icon name="triangle-alert" size={18} />
      <span>{why}</span>
    </p>
  ) : null
}

/** A button that asks the service for one thing, with what went wrong under it. next: where the keyboard goes if this goes. */
export function Act({ onPress, next, children, ...rest }: Omit<Props, "onClick" | "busy"> & { onPress: () => unknown; next?: string }) {
  const { busy, why, run } = useAction()
  const place = useKeepPlace<HTMLSpanElement>(next)
  return (
    <span ref={place} className="act">
      <Button {...rest} busy={busy} onClick={() => void run(onPress)}>
        {children}
      </Button>
      <Problem why={why} />
    </span>
  )
}

export function Card({ as: As = "div", className = "", ...rest }: HTMLAttributes<HTMLElement> & { as?: "div" | "section" | "article" | "li" }) {
  return <As {...rest} className={`card ${className}`} />
}

export function Switch({ on, label, onChange, busy, hidden }: { on: boolean; label: string; onChange: (on: boolean) => void; busy?: boolean; hidden?: boolean }) {
  return (
    <button type="button" role="switch" className="switch" aria-checked={on} aria-label={label} aria-busy={busy || undefined} hidden={hidden} onClick={() => !busy && onChange(!on)}>
      <span />
    </button>
  )
}

export function Chip({ tone = "soft", children }: { tone?: "soft" | "warm" | "good" | "bad"; children: ReactNode }) {
  return <span className={`chip ${tone}`}>{children}</span>
}

/** For a view that has not arrived. It shows itself only if that takes a moment. */
export function Loading() {
  return (
    <div className="loading" role="status">
      <span className="hidden">Loading</span>
      <i />
      <i />
      <i />
    </div>
  )
}
