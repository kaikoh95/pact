import { useState, type ReactNode } from "react"
import { encode } from "uqr"
import { send } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Button, Problem } from "../look/button.tsx"
import { Block, Line, Pill } from "../look/skeleton.tsx"

export type Asking = { id: string; name: string; words: string[] }

export function Ask({ ask, answered }: { ask: Asking; answered?: (yes: boolean) => void }) {
  const { busy, why, run } = useAction()
  const answer = (yes: boolean) =>
    void run(async () => {
      await send("pair", { id: ask.id, yes })
      answered?.(yes)
    })
  return (
    <div className="pair-ask" role="group" aria-label={`Pair ${ask.name}?`}>
      <p>
        <b>{ask.name}</b> wants to pair. Does it show these three words?
      </p>
      <p className="words" role="status">
        {ask.words.map((word, i) => (
          <span key={i}>{word}</span>
        ))}
      </p>
      <Problem why={why} />
      <div className="buttons end">
        <Button busy={busy} onClick={() => answer(false)}>
          They don’t
        </Button>
        <Button look="go" busy={busy} onClick={() => answer(true)}>
          They match
        </Button>
      </div>
    </div>
  )
}

/** Dark on white in both themes, so that a camera can read it. */
export function Code({ text, label = "Code to scan with your phone’s camera" }: { text: string; label?: string }) {
  const { data, size } = encode(text, { border: 2 })
  const squares = data.flatMap((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : ""))).join("")
  return (
    <svg className="qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect width={size} height={size} fill="#fff" />
      <path d={squares} fill="#000" />
    </svg>
  )
}

export function CodeSkeleton({ words }: { words?: boolean }) {
  return (
    <>
      {words && (
        <p>
          <Line />
          <Line w="40%" />
        </p>
      )}
      <Block className="qr" shape="1" />
      <p className="note centre">
        <Line w="60%" />
      </p>
      <div className="copy-link">
        <Pill w="9em" />
      </div>
    </>
  )
}

export function CopyLink({ link, about, beside }: { link: string; about?: string; beside?: ReactNode }) {
  const [copied, setCopied] = useState(false)
  const { why, run } = useAction()
  return (
    <div className="copy-link">
      {about && <p>{about}</p>}
      <Button
        onClick={() =>
          void run(async () => {
            await navigator.clipboard.writeText(link).catch(() => Promise.reject(new Error("The link couldn’t be copied. Try again.")))
            setCopied(true)
          })
        }
      >
        Copy link
      </Button>
      {beside}
      <p className="note" role="status">{copied ? "Copied" : ""}</p>
      <Problem why={why} />
    </div>
  )
}

export const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`
