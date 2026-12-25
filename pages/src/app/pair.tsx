// Pairing a phone, a browser or another Mac, on the Mac: the code to scan or the link to copy, then the three words
// that both screens have to show.
import { useEffect, useState } from "react"
import { encode } from "uqr"
import { send } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Button, Problem } from "../look/button.tsx"
import { Block, Line, Pill, Skeleton } from "../look/skeleton.tsx"
import { Dialog } from "./dialog.tsx"

export type Asking = { id: string; name: string; words: string[] }

/** A browser that waits for a yes. answered: told what was chosen. */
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

/** The code as a picture for a camera: dark on white in both themes, so that it can be read. */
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

/** A code that is being made: the square, how long it works, and the link under it. */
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

/** For a computer, which has no camera to point at the code. The link is the code: once, briefly, and the three words. */
export function CopyLink({ link, about }: { link: string; about?: string }) {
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
      <p className="note" role="status">{copied ? "Copied" : ""}</p>
      <Problem why={why} />
    </div>
  )
}

const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`

/** second: who is asked to say yes as well, and above which amount. mac: for another Mac of the person's own, which
 *  takes the same code as a phone, as a link to paste. */
export function Pair({ asks, second, mac, onClose }: { asks: Asking[]; second?: { name: string; cents: number }; mac?: true; onClose: () => void }) {
  const [code, setCode] = useState<{ code: string; until: number }>()
  const [time, setTime] = useState(Date.now)
  const [outcome, setOutcome] = useState<string>()
  const { busy, why, run } = useAction()
  const fresh = () =>
    void run(async () => {
      setOutcome(undefined)
      setCode(await send("code", second ? { what: "second", ...second } : { what: "mine" }))
      setTime(Date.now())
    })
  useEffect(fresh, [])
  useEffect(() => {
    const tick = setInterval(() => setTime(Date.now()), 1000)
    return () => clearInterval(tick)
  }, [])
  const left = code ? Math.max(0, code.until - time) : 0
  const ask = asks[0]
  return (
    <Dialog title={second ? `Invite ${second.name}` : mac ? "Add another Mac" : "Pair a phone or browser"} onClose={onClose}>
      {outcome ? (
        <p role="status">{outcome}</p>
      ) : ask ? (
        <Ask ask={ask} answered={(yes) => setOutcome(yes ? `${ask.name} is paired.` : "Nothing was let in.")} />
      ) : code && left && mac ? (
        <>
          <CopyLink key={code.code} link={code.code} about="Copy this link. In Pact on the other Mac, open Settings, then that Mac’s name, and paste it under “Your Macs”." />
          <p className="note centre">Works once, for {clock(left)} more.</p>
        </>
      ) : code && left ? (
        <>
          <p>{second ? `${second.name} points their phone’s camera at this code.` : "Point your phone’s camera at this code."} It opens {new URL(code.code).host}.</p>
          <Code text={code.code} />
          <p className="note centre">Works once, for {clock(left)} more.</p>
          {second && <p className="note">Or send {second.name} the link. They then read you the three words.</p>}
          <CopyLink key={code.code} link={code.code} about="Pairing a browser on a computer? Copy the link and open it there." />
        </>
      ) : code ? (
        <p role="status">That code has run out.</p>
      ) : (
        !why && (
          <Skeleton>
            <CodeSkeleton words />
          </Skeleton>
        )
      )}
      <Problem why={why} />
      <div className="buttons end">
        {(outcome !== undefined || why || (code && !left && !ask)) && (
          <Button busy={busy} onClick={fresh}>
            Show a new code
          </Button>
        )}
        <Button onClick={onClose}>{outcome === undefined ? "Cancel" : "Done"}</Button>
      </div>
    </Dialog>
  )
}
