import { useEffect, useRef, useState, type FormEvent } from "react"
import { typedCents } from "../../../engine/src/money.ts"
import type { Call, Job, Voices } from "../../../service/src/contract.ts"
import { hear } from "../bridge.ts"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Act, Button, Problem, Switch } from "../look/button.tsx"
import type { Told } from "../look/circle.tsx"
import { OwnFace } from "../look/face.tsx"
import { Icon } from "../look/icon.tsx"
import { endCall, heardTone, muteCall, startCall, stopSound, useCalling } from "../sound/calling.ts"
import { useFile } from "../wire.ts"
import { callSecond, clock, filmSecond, hearing, needs26, SPOKEN_NOTE, stateWord, TOOK_MICROPHONE, pageLanguage } from "./call-words.ts"
import { useSpokenYes } from "./call-yes.ts"
import { useViewOf } from "../look/there.ts"
import { callMac } from "../look/macs.ts"
import { farOf } from "../../../service/src/mac-id.ts"
import { sendTo } from "./on-mac.ts"
import { Dialog } from "./dialog.tsx"
import { atHome, Link } from "./router.tsx"


export function Clock({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(tick)
  }, [])
  return <time>{clock(since, now)}</time>
}

/** Where a call shows: on the page of what it is about, and on Now. */
export const callHere = (path: string, call: Pick<NonNullable<Call>, "job" | "room">) =>
  path === "/" || (call.job !== undefined && path === `/job/${call.job}`) || (call.room !== undefined && path === `/room/${call.room}`)

function startOf(voices: Voices | null | undefined, mac: string | undefined) {
  const language = pageLanguage(), ready = voices?.hears.some((one) => one.language === language && one.state === "ready")
  return { ...(voices?.hold && { hold: true as const }), ...(ready && { language }), ...(mac !== undefined && { mac }) }
}

/** named: the Mac that was chosen for what is asked next. Without one Pact picks. A call about a job is taken by the Mac that has it. */
export function CallButton({ job, room, words, named, instead, onStarted }: { job?: string; room?: string; words?: string; named?: string | undefined; instead?: true; onStarted?: () => void }) {
  const view = useView("myMacs")
  const far = farOf(job)?.mac
  const nameOf = (mac: string | undefined) => view?.macs.find((one) => one.id === (mac ?? view.self))?.name
  const taker = job === undefined && room === undefined ? callMac(view, named) : undefined
  const picked = taker && "mac" in taker ? taker : undefined
  const other = picked && picked.mac !== view?.self ? picked.mac : far
  const voices = useViewOf(other, "voices")
  const name = nameOf(other) ?? "Your Mac"
  const call = useView("call")
  const { failed, missed, starting } = useCalling()
  const { busy, why, run, say } = useAction()
  const [asking, setAsking] = useState(false)
  const [no, setNo] = useState<string>()
  const off = no ?? (job === undefined && room === undefined ? missed : undefined)
  const language = pageLanguage()
  const hears = hearing(voices, language, name)
  if (call) {
    if (callHere(atHome() ? "/" : job !== undefined ? `/job/${job}` : "", call)) return null
    return (
      <Link className={words ? "btn plain" : "btn plain round"} to="/" aria-label={words ? undefined : "Go to your call"}>
        <Icon name="phone" size={18} />
        {words && "Go to your call"}
      </Link>
    )
  }
  const mac = picked?.mac
  const begin = () =>
    void run(async () => {
      setAsking(false)
      setNo(undefined)
      const going = startCall({ ...(job !== undefined && { job }), ...(room !== undefined && { room }), ...startOf(voices, mac) }, false, room === undefined ? nameOf(mac ?? far) ?? "your Mac" : undefined)
      onStarted?.()
      await going
    })
  const press = () => {
    if (taker && "no" in taker) {
      setNo(named)
      return say(taker.no)
    }
    if ("ok" in hears) begin()
    else setAsking(true)
  }
  const others = (view?.macs ?? []).filter((mac) => mac.id !== off && mac.reach === "here")
  return (
    <>
      <Button className={words ? "" : "round"} busy={busy || !!starting} aria-label={words ? undefined : "Call Pact"} title={words ? undefined : "Call Pact"} onClick={press}>
        <Icon name="phone" size={18} />
        {words}
      </Button>
      {(why ?? (instead ? undefined : failed)) !== undefined && (
        <div className="call-missed">
          <Problem why={why ?? failed} />
          {off !== undefined && !instead && !starting && others.length > 0 && (
            <span className="task-macs" role="group" aria-label="Call another Mac">
              {others.map((mac) => (
                <CallButton key={mac.id} named={mac.id} words={`Call ${mac.name}`} instead />
              ))}
            </span>
          )}
        </div>
      )}
      {asking && !("ok" in hears) && (
        <Dialog title="Before you call" onClose={() => setAsking(false)}>
          <p>{"download" in hears ? hears.download : hears.cannot}</p>
          {"download" in hears && hears.done !== undefined && <p role="status">Downloading, {Math.round(hears.done * 100)}%</p>}
          <div className="buttons end">
            <Button onClick={() => setAsking(false)}>Not now</Button>
            {"download" in hears && hears.done === undefined && (
              <Act look="go" icon="download" onPress={() => sendTo(other, "hearIn", { language })}>
                Download
              </Act>
            )}
            {"cannot" in hears && (
              <Button look="go" onClick={() => begin()}>
                Call and type
              </Button>
            )}
          </div>
        </Dialog>
      )}
    </>
  )
}

export function CallKeeper() {
  const call = useView("call")
  const calling = useCalling()
  const state = call?.state
  useSpokenYes(call, calling.here)
  // Only a call that was on can end. One that is starting is not known to the Mac yet, and its sound is on already.
  const was = useRef(false)
  useEffect(() => {
    if (call === null && was.current) stopSound()
    if (call !== undefined) was.current = !!call
  }, [call])
  useEffect(() => {
    if (state === "heard") heardTone()
  }, [state])
  const muted = call?.muted ?? false, on = !!call
  const view = useView("myMacs"), taker = callMac(view)
  const mac = taker && "mac" in taker ? taker.mac : undefined
  const voices = useViewOf(mac !== view?.self ? mac : undefined, "voices")
  const own = useView("voices")
  const begin = useRef((_job?: string) => {})
  begin.current = (job) => void startCall(job === undefined ? startOf(voices, mac) : { job, ...startOf(own, undefined) }, false, view?.macs.find((one) => one.id === (mac ?? view.self))?.name ?? "your Mac").catch(() => {})
  useEffect(() => {
    return hear((message) => {
      if (!("call" in message)) return
      if (message.call === "start") return void (on || begin.current(message.job))
      if (on) void (message.call === "end" ? endCall() : muteCall(!muted)).catch(() => {})
    })
  }, [on, muted])
  return null
}

export function useCallNews(path: string, open: (path: string) => void): Told | undefined {
  const call = useView("call")
  const calling = useCalling()
  if (!call || callHere(path, call)) return
  return {
    id: "call",
    title: "On a call",
    note: (
      <>
        {calling.taken ? TOOK_MICROPHONE : calling.here ? stateWord(call) : "On another device"}, <Clock since={call.since} />
      </>
    ),
    open: () => open("/"),
    act: calling.here ? { words: "Hang up", ends: true, press: endCall } : { words: "Go on here", press: () => startCall({ hold: call.hold }, true) },
  }
}

const SPEEDS: Voices["speed"][] = [0.8, 1, 1.25, 1.5]
const KINDS: [NonNullable<Voices["spoken"]>["also"][number], string][] = [["book", "Booking"], ["send", "Sending"], ["delete", "Deleting"], ["share", "Sharing"], ["sign_in", "Signing in"]]
const named = (language: string) => {
  try { return new Intl.DisplayNames(undefined, { type: "language" }).of(language) ?? language } catch { return language }
}

function SpokenYes({ voices }: { voices: Voices }) {
  const currency = useView("me")?.currency ?? ""
  const [asking, setAsking] = useState(false)
  const [most, setMost] = useState("")
  const [also, setAlso] = useState<NonNullable<Voices["spoken"]>["also"]>([])
  const { busy, why, run, say } = useAction()
  const on = !!voices.spoken
  function save(event: FormEvent) {
    event.preventDefault()
    const cents = typedCents(most, currency)
    if (cents === undefined) return say("Write the most a spoken yes may pay as an amount, such as 20 or 12.50.")
    void run(async () => (await send("voice", { spoken: { cents, also } }), setAsking(false)))
  }
  return (
    <>
      <li>
        <span>
          <span>Say yes out loud</span>
          <span className="note">{on ? `Up to ${(voices.spoken!.cents / 100).toLocaleString(undefined, { style: "currency", currency: currency || "USD" })}${voices.spoken!.also.length ? `, and ${voices.spoken!.also.map((kind) => KINDS.find(([one]) => one === kind)![1].toLowerCase()).join(", ")}` : ""}. ` : ""}{SPOKEN_NOTE}</span>
        </span>
        <Switch label="Say yes out loud" on={on} busy={busy} onChange={(next) => (next ? (setMost(""), setAlso([]), setAsking(true)) : void run(() => send("voice", { spoken: null })))} />
        <Problem why={asking ? undefined : why} />
      </li>
      {asking && (
        <Dialog title="Say yes out loud" onClose={() => setAsking(false)}>
          <form onSubmit={save}>
            <p>{SPOKEN_NOTE}</p>
            <label>
              <span>Up to how much?</span>
              <input className="field" inputMode="decimal" value={most} onChange={(event) => setMost(event.target.value)} />
            </label>
            <fieldset className="ticks">
              <legend>And a spoken yes may also answer</legend>
              {KINDS.map(([kind, name]) => (
                <label key={kind}>
                  <input type="checkbox" checked={also.includes(kind)} onChange={(event) => setAlso((was) => (event.target.checked ? [...was, kind] : was.filter((one) => one !== kind)))} />
                  <span>{name}</span>
                </label>
              ))}
            </fieldset>
            <p className="note">A price over your limit, an unclear price, a second yes and a shared job’s yes always need a press.</p>
            <Problem why={why} />
            <div className="buttons end">
              <Button onClick={() => setAsking(false)}>Not now</Button>
              <Button submit look="go" busy={busy}>
                Turn on
              </Button>
            </div>
          </form>
        </Dialog>
      )}
    </>
  )
}

export function VoiceSettings() {
  const voices = useView("voices")
  const mac = useView("me")?.mac.name
  const { why, run } = useAction()
  if (!voices || !mac) return null
  return (
    <section className="panel gel" aria-labelledby="voice">
      <h2 id="voice">Voice</h2>
      <ul className="lines">
        {voices.hears.length === 0 && (
          <li>
            <span>
              <span>{mac} can’t hear{voices.old ? "" : " yet"}</span>
              <span className="note">{voices.old ? needs26(mac) : "On a call you can type, and Pact answers on the screen."}</span>
            </span>
          </li>
        )}
        {voices.hears.filter((one) => one.state !== "none" && (one.state !== "download" || one.language === pageLanguage())).map((one) => {
          const speaks = voices.speaks.find((voice) => voice.language === one.language)
          return (
            <li key={one.language}>
              <span>
                <span>{named(one.language)}</span>
                <span className="note">
                  {one.state === "ready" ? `${mac} understands it` : one.state === "downloading" ? `Downloading, ${Math.round((one.done ?? 0) * 100)}%` : `${mac} has to download it first. Apple doesn’t say how big it is. English takes about 140 MB.`}
                  {speaks?.voice ? ` Spoken by ${speaks.voice}.${speaks.better ? "" : " You can get a better voice in the settings of ${mac}, under Accessibility, Spoken Content."}` : one.state === "ready" ? ` No voice on ${mac} speaks it.` : ""}
                </span>
              </span>
              {one.state === "download" && (
                <Act icon="download" onPress={() => send("hearIn", { language: one.language })}>
                  Download
                </Act>
              )}
            </li>
          )
        })}
        <li>
          <span>
            <span>How fast Pact speaks</span>
          </span>
          <fieldset className="segment gel speeds">
            <legend className="hidden">How fast Pact speaks</legend>
            {SPEEDS.map((speed) => (
              <label key={speed}>
                <input type="radio" name="speed" checked={voices.speed === speed} onChange={() => void run(() => send("voice", { speed }))} />
                <span>{speed}×</span>
              </label>
            ))}
          </fieldset>
        </li>
        <li>
          <span>
            <span>Hold to talk</span>
            <span className="note">For a noisy place. The microphone listens only while you hold the button or the space bar.</span>
          </span>
          <Switch label="Hold to talk" on={voices.hold} onChange={(hold) => void run(() => send("voice", { hold }))} />
        </li>
        <SpokenYes voices={voices} />
      </ul>
      <Problem why={why} />
    </section>
  )
}

function CallAudio({ url, controls, player, onSecond }: { url: string; controls: boolean; player: (audio: HTMLAudioElement | null) => void; onSecond?: ((second: number) => void) | undefined }) {
  const src = useFile(url)
  return src ? <audio ref={player} src={src} controls={controls} preload="metadata" onTimeUpdate={onSecond && ((event) => onSecond(event.currentTarget.currentTime))} /> : null
}

export function CallSound({ job, at, playing, onGo }: { job: Job; at?: number; playing?: boolean; onGo?: (second: number) => void }) {
  const calls = useView(`calls/${job.id}`)
  const me = useView("me")
  const players = useRef(new Map<string, HTMLAudioElement>())
  const [heard, setHeard] = useState<{ url: string; second: number }>()
  const alone = at === undefined
  useEffect(() => {
    if (alone || !calls) return
    for (const call of calls) {
      const audio = players.current.get(call.url)
      if (!audio) continue
      const now = callSecond(call, at)
      if (now === undefined || !playing) { audio.pause(); continue }
      if (Math.abs(audio.currentTime - now) > 0.3) audio.currentTime = now
      void audio.play().catch(() => {})
    }
  }, [alone, at, playing, calls])
  // A phone plays sound only after a tap on that very player. The first tap on the page is taken for all of them,
  // silently, so that the call's sound comes when the film reaches it.
  useEffect(() => {
    if (alone) return
    const unlock = () => {
      for (const audio of players.current.values()) {
        if (!audio.paused) continue
        audio.muted = true
        void audio.play().then(() => { audio.pause(); audio.muted = false }, () => { audio.muted = false })
      }
    }
    addEventListener("pointerdown", unlock, { capture: true, once: true })
    addEventListener("keydown", unlock, { capture: true, once: true })
    return () => (removeEventListener("pointerdown", unlock, { capture: true }), removeEventListener("keydown", unlock, { capture: true }))
  }, [alone, calls?.length])
  if (!calls?.length) return null
  const spoken = job.chat.flatMap((message) => {
    const call = message.spoken ? calls.find((one) => message.at >= one.started && message.at <= one.started + one.seconds * 1000) : undefined
    return call ? [{ message, call, second: (message.at - call.started) / 1000 }] : []
  })
  const lit = heard && spoken.findLast((one) => one.call.url === heard.url && one.second <= heard.second + 0.5)
  const goTo = (one: (typeof spoken)[number]) => {
    const from = Math.max(0, one.second - 1), film = alone ? undefined : filmSecond(one.call, from)
    if (film !== undefined && onGo) return onGo(film)
    const audio = players.current.get(one.call.url)
    if (!audio) return
    audio.currentTime = from
    void audio.play().catch(() => {})
  }
  return (
    <section className="call-sound card" aria-label="Calls">
      <p>
        <b>{calls.length === 1 ? "A call was part of this job" : `${calls.length} calls were part of this job`}</b>
      </p>
      <p className="note">Recorded on this Mac only.</p>
      {alone && me && <OwnFace kind={me.avatar} size={64} />}
      {calls.map((call) => (
        <CallAudio
          key={call.url}
          url={call.url}
          controls={alone}
          player={(audio) => void (audio ? players.current.set(call.url, audio) : players.current.delete(call.url))}
          onSecond={(second) => setHeard({ url: call.url, second })}
        />
      ))}
      {spoken.length > 0 && (
        <ol className="chat">
          {spoken.map((one) => (
            <li key={one.message.id} data-from={one.message.from}>
              <button type="button" className="link" aria-current={one === lit ? "true" : undefined} onClick={() => goTo(one)}>
                {one.message.words}
              </button>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

export function RoomCallBar({ room }: { room: string }) {
  const call = useView(`roomCall/${room}`)
  const mine = useView("call")
  if (!call) return null
  const on = call.people.filter((person) => person.on)
  if (mine?.room === room) return null
  return (
    <p className="room-call gel" role="status">
      <span>{on.length ? `${on[0]!.name} started a call${on.length > 1 ? `, ${on.length} are on it` : ""}${call.recording ? ". Recording" : ""}.` : "Talk to each other, and to your own Pact."}</span>
      {mine ? <span className="note">End your other call first.</span> : <CallButton room={room} words={on.length ? "Join" : "Start a call"} />}
    </p>
  )
}
