// The window a job is working in, as it is now. The pictures come down the line the page is on. Until the first one is
// drawn, or where this browser can't show them, the last still picture stands there.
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

/** A friend signs what they do: this gives the signed touch that goes with it. */
export type Sign = (what: Touched) => { signed: Event }

const BEAT = 500
const OLD = 2000 // without an answer for this long, what shows is not now

/** A picture's own width over its height, for the page to give it that shape. */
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

/** The avatar on the live picture: out beside what Pact is at in this job's window, and otherwise at home. */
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

/** Onto this device's clipboard, begun inside the press, with the text still on its way: Safari on an iPhone lets a page
 *  write only like that. Nothing of the text is kept or shown here. */
async function toClipboard(text: Promise<string>) {
  const clipboard = navigator.clipboard as Clipboard | undefined
  try {
    if (clipboard?.write && typeof ClipboardItem !== "undefined") await clipboard.write([new ClipboardItem({ "text/plain": text.then((words) => new Blob([words], { type: "text/plain" })) })])
    else if (clipboard?.writeText) await clipboard.writeText(await text)
    else throw new Error(NO_WRITE)
  } catch {
    await text // why there was nothing to write, if that is it
    throw new Error(NO_WRITE)
  }
}

/** Fingers, the keyboard and the private field: for a phone, while they have the window. */
function Hands({ job, box, canvas, shown, sign, old, whole, toFriend, mac }: { job: string; box: HTMLDivElement; canvas: HTMLCanvasElement; shown: () => number; sign?: Sign | undefined; old: boolean; whole: boolean; toFriend: boolean; mac: boolean }) {
  const field = useRef<HTMLTextAreaElement>(null)
  const what = useTypeHere(job)
  const [why, setWhy] = useState<string>()
  const [done, setDone] = useState<string>()
  // Each goes as it comes, without waiting for the one before: the Mac does them in the order they were sent.
  const tell = (sent: Promise<unknown>, said?: string) => void sent.then(() => (setWhy(undefined), setDone(said)), (error: Error) => (setWhy(error.message), setDone(undefined)))
  // What was copied on the Mac, to this device. The Mac answers after the ⌘C that was sent before this.
  const copy = () => tell(toClipboard(send("copy", { job }).then(({ text }) => {
    if (!text) throw new Error(NOTHING_COPIED)
    return text
  })), "Copied from your Mac")
  // This device's clipboard to the Mac's, and ⌘V there. The browser asks first.
  const paste = () => tell((async () => {
    const text = await (navigator.clipboard as Clipboard | undefined)?.readText?.().catch(() => undefined)
    if (text === undefined) throw new Error(NO_READ)
    await send("paste", { job, text })
  })(), "Pasted to your Mac")
  // A finger on a picture that is old presses nothing: what is there now may be something else. It waits for a live one.
  const waits = useRef(old)
  waits.current = old
  useEffect(() => { if (!old) setWhy((was) => (was === OLD_TAP ? undefined : was)) }, [old])

  useEffect(() => fingers(box, canvas, shown, (finger, picture) => waits.current ? setWhy(OLD_TAP) : tell(send("touch", { job, picture, finger, ...(!("scroll" in finger) && sign?.({ picture, finger })) }))), [box, canvas, job])
  // The phone's keyboard and Pact's own go the same way.
  const type = (keys: Struck) => waits.current ? setWhy(OLD_TAP) : tell(send("keys", { job, ...keys, ...sign?.({ keys: { back: keys.back ?? 0, words: keys.words ?? "" } }) }))
  useEffect(() => keyboard(field.current!, type), [job])
  // Once they hand back, the private field goes.
  useEffect(() => () => typeHere(undefined), [job])
  // Pact's own keyboard, and never beside the private field: what is private is typed there alone.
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
        {/* Its keys are the owner's: a friend may only write, never press Return or a shortcut. */}
        {!sign && (
          <Button icon="keyboard" aria-pressed={full} onClick={() => (full || typeHere(undefined), setFull(!full))}>
            Full keyboard
          </Button>
        )}
        {/* what is private is the owner's alone to type */}
        {!sign && (
          <Button icon="lock" aria-pressed={!!what} onClick={() => typeHere(what ? undefined : job)}>
            Private field
          </Button>
        )}
        {/* The whole screen and the clipboard are the owner's alone. */}
        {/* While they show it to a friend, the picture is the whole screen already. And so it is with no job. */}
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

/** `shown`: the picture is the whole screen, because its person shows that to a friend.
 *  `mac`: it is their Mac's whole screen with no job (YOUR_MAC): Pact is nowhere on it, and has nothing to say under it.
 *  `no`: why the Mac sends no picture, where the page has no still one to leave standing. */
export function Live({ job, line: words, still, onPress, control, sign, whole = false, shown: toFriend = false, mac = false, no }: { job: string; line: string; still: ReactNode; onPress?: (() => void) | undefined; control: "pact" | "you"; sign?: Sign; whole?: boolean | undefined; shown?: boolean | undefined; mac?: boolean; no?: (why: string | undefined) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const showing = useRef(0)
  const [offer, setOffer] = useState(false)
  const fingering = away() && control === "you"
  // The private field needs no picture: a question opens it too.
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
    void send("live", { job, on: true }).then(() => no?.(undefined), (error: Error) => no?.(error.message)) // without it the still picture stays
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
        {/* For eyes only: a screen reader has the steps, which say what happens. */}
        <canvas ref={canvas} aria-hidden="true" hidden={!drawn} />
        {/* Only on a picture that is going: on one that stands still it would be beside what is no longer there. */}
        {/* And only on the job's own window: its place there is no place on the whole screen. */}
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
