import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { answerPicture, onPicture, send, useLine } from "../line.ts"
import { Act, Button, Problem } from "../look/button.tsx"
import { Face } from "../look/face.tsx"
import { OnPicture } from "../look/on-picture.tsx"
import { useCounted } from "../look/resumes.ts"
import { afar, useMeAt, useStage } from "../look/there.ts"
import { fingers, keyboard, type Mouse } from "./fingers.ts"
import { FullKeyboard, type Struck } from "./keys.tsx"
import { PrivateField, typeHere, useTypeHere } from "./private.tsx"
import { screen } from "./screen.ts"
import { steer } from "./steer.ts"
import type { Event } from "../../../engine/src/types.ts"
import type { Cursor } from "../../../service/src/hand.ts"
import type { Spot } from "../../../service/src/contract.ts"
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
  const stage = useStage(job)
  const me = useMeAt(job)
  const here = stage?.job === job ? stage : undefined
  const said = useCounted(here?.avatar.mood === "resting" ? here.line : here?.bar?.words ?? line, here?.resumes)
  return (
    <div className="live-bar">
      {me && <Face kind={me.avatar} mood={here?.avatar.mood ?? "working"} size={34} />}
      <p>{said}</p>
    </div>
  )
}

function Avatar({ job }: { job: string }) {
  const stage = useStage(job)
  const me = useMeAt(job)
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

type Keyboard = { lock(): Promise<void> }
const locks = (navigator as { keyboard?: Partial<Keyboard> }).keyboard
const canFill = () => !!locks?.lock && document.fullscreenEnabled && fine()
const filled = (changed: () => void) => {
  document.addEventListener("fullscreenchange", changed)
  return () => document.removeEventListener("fullscreenchange", changed)
}
const NO_KEYS = "This browser kept its own shortcuts. Allow Pact to use your keyboard, then open full screen again."

const ARROW = "M1 1v15.5l3.9-3.7 2.5 5.9 2.6-1.1-2.5-5.8h5.4z"
const PAD = "pact.touchpad"
const padWas = () => {
  try { return localStorage.getItem(PAD) === "on" } catch { return false }
}
const coarse = () => matchMedia("(pointer: coarse)").matches
const fine = () => matchMedia("(hover: hover) and (pointer: fine)").matches

type Drawn = Cursor & { src: string }
/** A blob, as the portal's rules for pictures refuse a data: address. */
const toDraw = (cursor: Cursor): Drawn =>
  ({ ...cursor, src: URL.createObjectURL(new Blob([Uint8Array.from(atob(cursor.png!), (c) => c.charCodeAt(0))], { type: "image/png" })) })

/** The Mac's own pointer, drawn by this browser at once, while the picture is still on its way. */
function look(box: HTMLElement, { src, spot: [x, y] }: Drawn) {
  const at = `${Math.round(x)} ${Math.round(y)}, default`, url = `url("${src}")`
  box.style.cursor = "default"
  for (const set of ["-webkit-image-set", "image-set"]) box.style.cursor = `${set}(${url} 2x) ${at}`
}

function Hands({ mac, job, box, canvas, shown, sign, old, bare }: { mac: boolean; bare: boolean; job: string; box: HTMLDivElement; canvas: HTMLCanvasElement; shown: () => number; sign?: Sign | undefined; old: boolean }) {
  const field = useRef<HTMLTextAreaElement>(null)
  const what = useTypeHere(job)
  const [why, setWhy] = useState<string>()
  const [done, setDone] = useState<string>()
  const tell = (sent: Promise<unknown>, said?: string) => void sent.then(() => (setWhy(undefined), setDone(said)), (error: Error) => (setWhy(error.message), setDone(undefined)))
  const copy = () => tell(toClipboard(send("copy", { job }).then(({ text }) => {
    if (!text) throw new Error(NOTHING_COPIED)
    return text
  })), "Copied from your Mac")
  const paste = (keys = false) => tell((async () => {
    const text = await (navigator.clipboard as Clipboard | undefined)?.readText?.().catch(() => undefined)
    if (text === undefined) throw new Error(NO_READ)
    // Nothing here in words, such as a picture: the Mac's own clipboard then, as with a paste by its keys.
    await (text || !keys ? send("paste", { job, text }) : send("keys", { job, key: "cmd+v" }))
  })(), "Pasted to your Mac")
  const waits = useRef(old)
  waits.current = old
  useEffect(() => { if (!old) setWhy((was) => (was === OLD_TAP ? undefined : was)) }, [old])

  const me = useMeAt(job), stage = useStage(job)
  const mouse = !!me?.mac.mouse && !sign && !bare
  const [pad, setPad] = useState(padWas)
  const padding = mouse && pad && coarse()
  // Only moving the mouse over the picture never stops Pact at its work. A press does.
  const hovers = useRef(true)
  hovers.current = !waits.current && stage?.control !== "pact"
  const spot = useRef<Spot>([0.5, 0.5])
  const [cursor, setCursor] = useState<Drawn>()
  useEffect(() => cursor && (() => URL.revokeObjectURL(cursor.src)), [cursor])
  const pointer = useRef<HTMLSpanElement>(null)
  const [typing, setTyping] = useState(false)
  const press = useRef(() => {})
  press.current = () => field.current?.focus({ preventScroll: true })
  useEffect(() => { if (mac && mouse && fine() && document.activeElement === document.body) press.current() }, [mac, mouse])

  useEffect(() => {
    const live: Mouse | undefined = mouse ? {
      pad: padding, hovers: () => hovers.current, pressed: () => press.current(),
      get at() { return spot.current },
      set at(at) { spot.current = at },
      drawn: (x, y) => { if (pointer.current) pointer.current.style.transform = `translate(${x}px,${y}px)` },
      steer: steer(async (finger) => {
        if (waits.current && "press" in finger) return setWhy(OLD_TAP)
        const sent = send("touch", { job, picture: shown(), finger })
        if ("press" in finger || "lift" in finger) tell(sent)
        return sent
      }, (now) => {
        const drawn = toDraw(now)
        look(box, drawn)
        setCursor(drawn)
      }),
    } : undefined
    const off = fingers(box, canvas, shown, (finger, picture) => waits.current ? setWhy(OLD_TAP) : tell(send("touch", { job, picture, finger, ...(!("scroll" in finger) && sign?.({ picture, finger })) })), live)
    return () => {
      off()
      box.style.cursor = ""
    }
  }, [box, canvas, job, mouse, padding])
  const type = (keys: Struck) => waits.current ? setWhy(OLD_TAP) : tell(send("keys", { job, ...keys, ...sign?.({ keys: { back: keys.back ?? 0, words: keys.words ?? "" } }) }))
  const said = useRef({ type, copy, paste })
  said.current = { type, copy, paste }
  useEffect(() => (field.current ? keyboard(field.current, (keys) => said.current.type(keys), sign ? undefined : { all: () => !!document.fullscreenElement?.contains(box), read: () => said.current.paste(true), copied: () => said.current.copy(), paste: (text) => tell(send("paste", { job, text }), "Pasted to your Mac") }) : undefined), [job])
  useEffect(() => () => typeHere(undefined), [job])
  const [full, setFull] = useState(false)
  const filling = useSyncExternalStore(filled, () => !!document.fullscreenElement?.contains(box))
  useEffect(() => () => { if (document.fullscreenElement?.contains(box)) void document.exitFullscreen().catch(() => {}) }, [box])
  // Only in full screen does a browser hand over the shortcuts it keeps, such as Cmd+W.
  const fill = () => {
    if (filling) return void document.exitFullscreen()
    tell(box.parentElement!.requestFullscreen().then(async () => {
      press.current()
      await locks!.lock!().catch(() => { throw new Error(NO_KEYS) })
      press.current()
    }))
  }
  useEffect(() => { if (what) setFull(false) }, [what])

  if (bare) return <Problem why={why} />
  return (
    <>
      <textarea ref={field} className="live-keys" aria-label="Keyboard for the Mac" aria-description="Every key goes to your Mac. Press Control, Option and Escape together to leave." onFocus={() => ((box.dataset.typing = ""), setTyping(true))} onBlur={() => (delete box.dataset.typing, setTyping(false))} autoCapitalize="off" autoCorrect="on" />
      <div className="buttons">
        {/* Focused straight from the tap, or iOS shows no keyboard. */}
        <Button icon="keyboard" aria-pressed={typing} onClick={() => field.current!.focus()}>
          Keyboard
        </Button>
        {!sign && (
          <Button icon="keyboard" aria-pressed={full} onClick={() => (full || typeHere(undefined), setFull(!full))}>
            Full keyboard
          </Button>
        )}
        {!sign && canFill() && (
          <Button icon="keyboard" aria-pressed={filling} onClick={fill}>
            {filling ? "Leave full screen" : "Full screen, all keys"}
          </Button>
        )}
        {mouse && coarse() && (
          <Button icon="hand" aria-pressed={pad} onClick={() => {
            setPad(!pad)
            try { localStorage.setItem(PAD, pad ? "off" : "on") } catch {}
          }}>
            Touchpad
          </Button>
        )}
        {!sign && (
          <Button icon="lock" aria-pressed={!!what} onClick={() => typeHere(what ? undefined : job)}>
            Private field
          </Button>
        )}
        {!sign && (
          <Button icon="copy" onClick={copy}>
            Copy from Mac
          </Button>
        )}
        {!sign && (
          <Button icon="clipboard" onClick={() => paste()}>
            Paste to Mac
          </Button>
        )}
      </div>
      {filling && <p className="note">Shortcuts go to the other Mac. Hold Escape to leave. Cmd+V pastes what you copied here. Your own Mac may keep Cmd+Tab and Cmd+Space: press those on Full keyboard.</p>}
      {padding && <p className="note">Slide to move the pointer, tap to click. Two fingers scroll, tap with two for the other button, and hold, then slide, to drag.</p>}
      {padding && createPortal(
        <span ref={pointer} className="live-pointer" aria-hidden="true">
          {cursor ? <img src={cursor.src} alt="" style={{ width: cursor.size[0], height: cursor.size[1], margin: `${-cursor.spot[1]}px 0 0 ${-cursor.spot[0]}px` }} />
            : <svg width="16" height="20" viewBox="0 0 16 20"><path d={ARROW} fill="#111" stroke="#fff" strokeWidth="1.2" strokeLinejoin="round" /></svg>}
        </span>, box)}
      {full && !what && <FullKeyboard say={type} after={(keys) => (keys.key === "cmd+c" || keys.key === "cmd+x") && copy()} />}
      {done && !why && <p className="note" role="status">{done}</p>}
      <Problem why={why} />
    </>
  )
}

/** bare: only the picture and taps on it, for where something else has the typing. */
export function Live({ job, line: words, still, control, sign, shown: toFriend = false, mac = false, bare = false, turn, no }: { job: string; line: string; still: ReactNode; control: "pact" | "you"; sign?: Sign; whole?: boolean | undefined; shown?: boolean | undefined; mac?: boolean; bare?: boolean; turn?: ReactNode; no?: (why: string | undefined) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const showing = useRef(0)
  const [offer, setOffer] = useState(false)
  const fingering = afar(job) && control === "you"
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
      <div ref={box} className="live-screen" data-drawn={drawn || undefined} data-fingers={(fingering && drawn) || undefined} onClick={afar(job) && control === "pact" && !sign ? () => setOffer(true) : undefined} onLoad={shape}>
        {!drawn && still}
        <canvas ref={canvas} aria-hidden="true" hidden={!drawn} />
        {drawn && !paused && !toFriend && !mac && <Avatar job={job} />}
        {drawn && (old || line !== "open") && !paused && <p className="live-old" role="status">Seeing what was there a moment ago</p>}
      </div>
      {offer && control === "pact" && (
        <div className="live-offer" role="status">
          <span>Take over to use your finger here.</span>
          {!turn && (
            <Act look="go" icon="hand" onPress={() => send("take", { job })}>
              Take over
            </Act>
          )}
        </div>
      )}
      {fingering && drawn && <Hands mac={mac} bare={bare} job={job} box={box.current!} canvas={canvas.current!} shown={() => showing.current} sign={sign} old={old || line !== "open"} />}
      {fingering && what && <PrivateField job={job} what={what} />}
      {drawn && !mac && <Bar job={job} line={words} />}
      {(turn || drawn) && !bare && (
        <div className="buttons">
          {turn}
          {drawn && (
            <Button aria-pressed={paused} onClick={() => setPaused(!paused)}>
              {paused ? "Go on with the picture" : "Pause picture"}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
