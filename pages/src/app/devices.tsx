import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react"
import { send, useView } from "../line.ts"
import { away } from "../wire.ts"
import { useAction } from "../look/action.ts"
import { Button, Problem } from "../look/button.tsx"
import { openReader } from "../look/reader.ts"
import { Skeleton } from "../look/skeleton.tsx"
import { Dialog } from "./dialog.tsx"
import { Ask, clock, Code, CodeSkeleton, CopyLink } from "./pair.tsx"
import { PassportTab } from "./passport.tsx"

const LOOKS = 200 // ms
const CAMERA = {
  none: "There is no camera here. Paste the link instead.",
  refused: "Pact can’t use the camera. Allow it in your settings, or paste the link instead.",
}

/** The pairing code in a link, or the code itself. */
export const codeIn = (text: string): string | undefined => /^(?:https?:\/\/\S*#pair=)?([\w-]{16,})$/.exec(text.trim())?.[1]

function Camera({ found }: { found: (text: string) => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [why, setWhy] = useState<string>()
  const told = useRef(found)
  told.current = found
  useEffect(() => {
    let over = false, stream: MediaStream | undefined, timer: ReturnType<typeof setTimeout> | undefined
    const begin = async () => {
      if (!navigator.mediaDevices) return setWhy(CAMERA.none)
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 } } })
      } catch (error) {
        return over ? undefined : setWhy(["NotFoundError", "OverconstrainedError"].includes((error as Error).name) ? CAMERA.none : CAMERA.refused)
      }
      const shown = video.current
      if (over || !shown) return stream.getTracks().forEach((track) => track.stop())
      shown.srcObject = stream
      await shown.play().catch(() => {})
      const read = await openReader()
      const look = async () => {
        if (over) return
        const text = shown.videoWidth ? await read(shown).catch(() => undefined) : undefined
        if (over) return
        if (text) told.current(text)
        timer = setTimeout(() => void look(), LOOKS)
      }
      await look()
    }
    void begin()
    return () => {
      over = true
      clearTimeout(timer)
      stream?.getTracks().forEach((track) => track.stop())
    }
  }, [])
  return why ? <p className="note" role="status">{why}</p> : <video ref={video} className="camera" muted playsInline aria-label="What the camera sees" />
}

/** Reads a code another device shows. use: what this device does with it. */
export function Scan({ use }: { use: (code: string) => Promise<unknown> }) {
  const [text, setText] = useState("")
  const [not, setNot] = useState(false)
  const last = useRef("")
  const { busy, why, run } = useAction()
  const take = (given: string) => {
    const code = codeIn(given)
    setNot(!code)
    if (!code || busy || last.current === code) return
    last.current = code
    void run(() => use(code))
  }
  const paste = (event: FormEvent) => {
    event.preventDefault()
    last.current = ""
    if (text.trim()) take(text)
  }
  return (
    <>
      <p>Point the camera at the QR code another device shows.</p>
      <Camera found={take} />
      <form className="inline" onSubmit={paste}>
        <label className="labelled">
          Or paste its link
          <input className="field" value={text} onChange={(event) => setText(event.target.value)} autoCapitalize="off" autoCorrect="off" spellCheck={false} />
        </label>
        <Button submit busy={busy}>
          Add
        </Button>
      </form>
      {not && <p className="note" role="status">That isn’t a code from Pact.</p>}
      <Problem why={why} />
    </>
  )
}

// What scans is what is paired: a browser opens the link, and a Mac joins the one that shows it.
const pairThis = (code: string) => (away() ? openPair(code) : send("mac", { join: code }))
export async function openPair(code: string) {
  location.assign(`${location.origin}${import.meta.env.BASE_URL}#pair=${code}`)
  location.reload()
}

function ScanTab() {
  const macs = useView("macs"), joining = macs?.joining
  const [matching, setMatching] = useState(false)
  const words = !!joining?.words
  useEffect(() => { if (words) setMatching(true) }, [words])
  if (!away() && joining?.words) {
    return (
      <>
        <p>Does the other Mac show the same three words? If so, press “They match” there.</p>
        <p className="words" role="status">
          {joining.words.map((word, i) => (
            <span key={i}>{word}</span>
          ))}
        </p>
      </>
    )
  }
  // The camera may still see the code that was just used: reading it again would only say that it is spent.
  if (!away() && matching && !joining?.note) return <p role="status">{macs?.role === "other" ? "This Mac is paired." : "Pairing…"}</p>
  return (
    <>
      <Scan use={pairThis} />
      {joining?.note && <p className="note" role="status">{joining.note}</p>}
    </>
  )
}

function CodeTab() {
  const asks = useView("browsers")?.asks ?? []
  const [code, setCode] = useState<{ code: string; until: number }>()
  const [time, setTime] = useState(Date.now)
  const [outcome, setOutcome] = useState<string>()
  const { busy, why, run } = useAction()
  const fresh = () =>
    void run(async () => {
      setOutcome(undefined)
      setCode(await send("code", { what: "mine" }))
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
    <>
      {outcome ? (
        <p role="status">{outcome}</p>
      ) : ask ? (
        <Ask ask={ask} answered={(yes) => setOutcome(yes ? `${ask.name} is paired.` : "Nothing was let in.")} />
      ) : code && left ? (
        <>
          <p>Scan this with your phone’s camera, or with Scan in Pact on another Mac.</p>
          <Code text={code.code} />
          <p className="note centre">Works once, for {clock(left)} more.</p>
          <CopyLink key={code.code} link={code.code} />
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
      {(outcome !== undefined || why || (code && !left && !ask)) && (
        <div className="buttons end">
          <Button busy={busy} onClick={fresh}>
            Show a new code
          </Button>
        </div>
      )}
    </>
  )
}

const TABS = [["code", "QR code"], ["scan", "Scan"], ["passport", "Passport"]] as const
type Tab = (typeof TABS)[number][0]

export function Devices({ onClose }: { onClose: () => void }) {
  const [at, setAt] = useState<Tab>("code")
  const id = useId(), list = useRef<HTMLDivElement>(null)
  const step = (event: KeyboardEvent) => {
    const by = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0
    if (!by) return
    event.preventDefault()
    const next = (TABS.findIndex(([tab]) => tab === at) + by + TABS.length) % TABS.length
    setAt(TABS[next]![0])
    list.current?.querySelectorAll("button")[next]?.focus()
  }
  return (
    <Dialog title={at === "passport" ? "Passport" : "Add a device"} onClose={onClose}>
      <div ref={list} className="tabs devices-tabs" role="tablist" aria-label="Add a device, or see your passport" onKeyDown={step}>
        {TABS.map(([tab, name]) => (
          <button key={tab} type="button" role="tab" id={`${id}${tab}`} aria-selected={tab === at} aria-controls={`${id}panel`} tabIndex={tab === at ? 0 : -1} onClick={() => setAt(tab)}>
            {name}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${id}panel`} aria-labelledby={`${id}${at}`} className="devices-panel">
        {at === "code" ? <CodeTab /> : at === "scan" ? <ScanTab /> : <PassportTab onClose={onClose} />}
      </div>
      <div className="buttons end">
        <Button onClick={onClose}>Close</Button>
      </div>
    </Dialog>
  )
}
