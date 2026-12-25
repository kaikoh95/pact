import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react"
import { answerPicture, onPicture, send, useLine, useView } from "../line.ts"
import { Act, Button, Problem } from "../look/button.tsx"
import { Face } from "../look/face.tsx"
import { OnPicture } from "../look/on-picture.tsx"
import { away } from "../wire.ts"
import { fingers, keyboard } from "./fingers.ts"
import { FullKeyboard, type Struck } from "./keys.tsx"
import { PrivateField, typeHere, useTypeHere } from "./private.tsx"
import { screen } from "./screen.ts"
import type { Event } from "../../../engine/src/types.ts"
import type { Touched } from "../../../service/src/touched.ts"

export type Sign = (what: Touched) => { signed: Event }

const BEAT = 500
const OLD = 2000

const shape = ({ target, currentTarget }: { target: EventTarget; currentTarget: HTMLElement }) => {
  const image = target as HTMLImageElement
  if (!image.naturalHeight) return
  image.style.aspectRatio = `${image.naturalWidth} / ${image.naturalHeight}`
  currentTarget.style.setProperty("--shape", String(image.naturalWidth / image.naturalHeight))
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

function Avatar({ job }: { job: string }) {
  const stage = useView("stage")
  const me = useView("me")
  if (!me) return null
  const here = stage?.job === job ? stage : undefined
  const out = here?.control === "pact" && here.avatar.at === "out"
  return <OnPicture kind={me.avatar} mood={here?.control === "you" ? "eyes shut" : here?.avatar.mood ?? "working"} spot={out ? here.avatar.spot : undefined} used={here?.avatar.used} />
}

const OLD_TAP = "The picture is old, so nothing was pressed. Try again when it moves."
const NOTHING_COPIED = "Nothing is copied on your Mac yet. Copy something there first."
const NO_WRITE = "This browser didn’t let Pact put it on your clipboard. Press Copy from Mac."
const NO_READ = "This browser didn’t let Pact read your clipboard. Allow pasting and try again."

/** Begun inside the press, with the text still on its way: Safari on an iPhone lets a page write to the clipboard only like that. */
async function toClipboard(text: Promise<string>) {
  const clipboard = navigator.clipboard as Clipboard | undefined
  try {
    if (clipboard?.write && typeof ClipboardItem !== "undefined") await clipboard.write([new ClipboardItem({ "text/plain": text.then((words) => new Blob([words], { type: "text/plain" })) })])
    else if (clipboard?.writeText) await clipboard.writeText(await text)
    else throw new Error(NO_WRITE)
  } catch {
    await text
    throw new Error(NO_WRITE)
  }
}

function Hands({ job, box, canvas, shown, sign, old, whole, toFriend, mac }: { job: string; box: HTMLDivElement; canvas: HTMLCanvasElement; shown: () => number; sign?: Sign | undefined; old: boolean; whole: boolean; toFriend: boolean; mac: boolean }) {
  const field = useRef<HTMLTextAreaElement>(null)
  const what = useTypeHere(job)
  const [why, setWhy] = useState<string>()
  const [done, setDone] = useState<string>()
  const tell = (sent: Promise<unknown>, said?: string) => void sent.then(() => (setWhy(undefined), setDone(said)), (error: Error) => (setWhy(error.message), setDone(undefined)))
  const copy = () => tell(toClipboard(send("copy", { job }).then(({ text }) => {
    if (!text) throw new Error(NOTHING_COPIED)
    return text
  })), "Copied from your Mac")
  const paste = () => tell((async () => {
    const text = await (navigator.clipboard as Clipboard | undefined)?.readText?.().catch(() => undefined)
    if (text === undefined) throw new Error(NO_READ)
    await send("paste", { job, text })
  })(), "Pasted to your Mac")
  const waits = useRef(old)
  waits.current = old
  useEffect(() => { if (!old) setWhy((was) => (was === OLD_TAP ? undefined : was)) }, [old])

  useEffect(() => fingers(box, canvas, shown, (finger, picture) => waits.current ? setWhy(OLD_TAP) : tell(send("touch", { job, picture, finger, ...(!("scroll" in finger) && sign?.({ picture, finger })) }))), [box, canvas, job])
  const type = (keys: Struck) => waits.current ? setWhy(OLD_TAP) : tell(send("keys", { job, ...keys, ...sign?.({ keys: { back: keys.back ?? 0, words: keys.words ?? "" } }) }))
  useEffect(() => keyboard(field.current!, type), [job])
  useEffect(() => () => typeHere(undefined), [job])
  const [full, setFull] = useState(false)
  useEffect(() => { if (what) setFull(false) }, [what])

  return (
    <>
      <textarea ref={field} className="live-keys" aria-label="Keyboard for the Mac" autoCapitalize="off" autoCorrect="on" />
      <div className="buttons">
        {/* Focused straight from the tap, or iOS shows no keyboard. */}
        <Button icon="keyboard" onClick={() => field.current!.focus()}>
          Keyboard
        </Button>
        {!sign && (
          <Button icon="keyboard" aria-pressed={full} onClick={() => (full || typeHere(undefined), setFull(!full))}>
            Full keyboard
          </Button>
        )}
        {!sign && (
          <Button icon="lock" aria-pressed={!!what} onClick={() => typeHere(what ? undefined : job)}>
            Private field
          </Button>
        )}
        {!sign && !toFriend && !mac && (
          <Button icon="monitor" aria-pressed={whole} onClick={() => tell(send("screen", { job, on: !whole }))}>
            Whole screen
          </Button>
        )}
        {!sign && (
          <Button icon="copy" onClick={copy}>
            Copy from Mac
          </Button>
        )}
        {!sign && (
          <Button icon="clipboard" onClick={paste}>
            Paste to Mac
          </Button>
        )}
      </div>
      {full && !what && <FullKeyboard say={type} after={(keys) => (keys.key === "cmd+c" || keys.key === "cmd+x") && copy()} />}
      {done && !why && <p className="note" role="status">{done}</p>}
      <Problem why={why} />
    </>
  )
}

export function Live({ job, line: words, still, onPress, control, sign, whole = false, shown: toFriend = false, mac = false, no }: { job: string; line: string; still: ReactNode; onPress?: (() => void) | undefined; control: "pact" | "you"; sign?: Sign; whole?: boolean | undefined; shown?: boolean | undefined; mac?: boolean; no?: (why: string | undefined) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const showing = useRef(0)
  const [offer, setOffer] = useState(false)
  const fingering = away() && control === "you"
  const what = useTypeHere(job)
  useEffect(() => (fingering ? () => typeHere(undefined) : undefined), [fingering])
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
      drawn: (n) => ((showing.current = n), setDrawn(true)),
    })
    const off = onPicture((piece, over) => {
      heard = Date.now()
      setOld(false)
      one.piece(piece, over)
    })
    void send("live", { job, on: true }).then(() => no?.(undefined), (error: Error) => no?.(error.message))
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
      <div ref={box} className="live-screen" data-press={onPress ? true : undefined} data-drawn={drawn || undefined} data-fingers={(fingering && drawn) || undefined} onClick={onPress ?? (away() && control === "pact" && !sign ? () => setOffer(true) : undefined)} onLoad={shape}>
        {!drawn && still}
        <canvas ref={canvas} aria-hidden="true" hidden={!drawn} />
        {drawn && !paused && !toFriend && !mac && <Avatar job={job} />}
        {drawn && (old || line !== "open") && !paused && <p className="live-old" role="status">Seeing what was there a moment ago</p>}
      </div>
      {offer && control === "pact" && (
        <div className="live-offer" role="status">
          <span>Take over to use your finger here.</span>
          <Act look="go" icon="hand" onPress={() => send("take", { job })}>
            Take over
          </Act>
        </div>
      )}
      {fingering && drawn && <Hands job={job} box={box.current!} canvas={canvas.current!} shown={() => showing.current} sign={sign} old={old || line !== "open"} whole={whole} toFriend={toFriend} mac={mac} />}
      {fingering && what && <PrivateField job={job} what={what} />}
      {toFriend && !sign && <p className="note" role="status">This is your whole screen, as whoever you let in sees it.</p>}
      {drawn && (
        <>
          {!mac && <Bar job={job} line={words} />}
          <Button aria-pressed={paused} onClick={() => setPaused(!paused)}>
            {paused ? "Go on with the picture" : "Pause picture"}
          </Button>
        </>
      )}
    </div>
  )
}
