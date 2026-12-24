// The window a job is working in, as it is now. The pictures come down the line the page is on. Until the first one is
// drawn, or where this browser can't show them, the last still picture stands there.
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react"
import { answerPicture, onPicture, send, useLine, useView } from "../line.ts"
import { Button } from "../look/button.tsx"
import { Face } from "../look/face.tsx"
import { screen } from "./screen.ts"

const BEAT = 500
const OLD = 2000 // without an answer for this long, what shows is not now

/** A picture's own width over its height, for the page to give it that shape. */
const shape = ({ target }: { target: EventTarget }) => {
  const image = target as HTMLImageElement
  if (image.naturalHeight) image.style.setProperty("--shape", String(image.naturalWidth / image.naturalHeight))
}

const visible = () => document.visibilityState === "visible"
const watch = (changed: () => void) => {
  document.addEventListener("visibilitychange", changed)
  return () => document.removeEventListener("visibilitychange", changed)
}
const number = (n: number) => {
  const bytes = new Uint8Array(4)
  new DataView(bytes.buffer).setUint32(0, n)
  return bytes
}

/** The avatar as it is on the Mac's screen, and the words under it, while this job's window is the one it is at. */
function Bar({ job, line }: { job: string; line: string }) {
  const stage = useView("stage")
  const me = useView("me")
  const here = stage?.job === job ? stage : undefined
  return (
    <div className="live-bar">
      {me && <Face kind={me.avatar} mood={here?.avatar.mood ?? "working"} size={34} />}
      <p>{here?.bar?.words ?? line}</p>
    </div>
  )
}

export function Live({ job, line: words, still, onPress }: { job: string; line: string; still: ReactNode; onPress?: (() => void) | undefined }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const line = useLine()
  const shown = useSyncExternalStore(watch, visible)
  const [paused, setPaused] = useState(false)
  const [drawn, setDrawn] = useState(false)
  const [old, setOld] = useState(false)
  const can = typeof VideoDecoder !== "undefined"
  const on = can && shown && !paused && line === "open"

  useEffect(() => {
    if (!on) return
    let heard = Date.now()
    const one = screen(canvas.current!, {
      arrived: (n, over) => answerPicture(number(n), over as "line" | "direct"),
      lost: () => answerPicture(new Uint8Array(1), "line"),
      drawn: () => setDrawn(true),
    })
    const off = onPicture((piece, over) => {
      heard = Date.now()
      setOld(false)
      one.piece(piece, over)
    })
    void send("live", { job, on: true }).catch(() => {}) // without it the still picture stays
    const beat = setInterval(() => {
      answerPicture(new Uint8Array(0), "line")
      setOld(Date.now() - heard > OLD)
    }, BEAT)
    return () => {
      clearInterval(beat)
      off()
      one.close()
      setOld(false)
      void send("live", { job, on: false }).catch(() => {})
    }
  }, [on, job])

  return (
    <div className="seen live">
      <div className="live-screen" data-press={onPress ? true : undefined} data-drawn={drawn || undefined} onClick={onPress} onLoad={shape}>
        {!drawn && still}
        {/* For eyes only: a screen reader has the steps, which say what happens. */}
        <canvas ref={canvas} aria-hidden="true" hidden={!drawn} />
        {drawn && (old || line !== "open") && !paused && <p className="live-old" role="status">Seeing what was there a moment ago</p>}
      </div>
      {drawn && (
        <>
          <Bar job={job} line={words} />
          <Button aria-pressed={paused} onClick={() => setPaused(!paused)}>
            {paused ? "Go on with the picture" : "Pause picture"}
          </Button>
        </>
      )}
    </div>
  )
}
