// A call with one's own Pact: the button that starts it, the strip that stays while the person is on other pages, the
// call's own page, its settings, and its sound in Replay. Everything said is also on the screen, and everything that
// can be said can be pressed or typed.
import { useEffect, useRef, useState, type FormEvent } from "react"
import { typedCents } from "../../../engine/src/money.ts"
import type { Call, Job, Voices } from "../../../service/src/contract.ts"
import { hear } from "../bridge.ts"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Act, Button, Chip, Loading, Problem, Switch } from "../look/button.tsx"
import { Face } from "../look/face.tsx"
import { Icon } from "../look/icon.tsx"
import { Rings } from "../look/rings.tsx"
import { Talking } from "../look/talking.tsx"
import { endCall, goOnCall, heardTone, muteCall, readKeepOpen, startCall, stopSound, useCalling } from "../sound/calling.ts"
import { away, useFile } from "../wire.ts"
import { announced, callSecond, clock, filmSecond, hearing, KEEP_OPEN, keyOf, languageOf, lastSaid, NEEDS_26, movedWords, rings, SPOKEN_NOTE, stateWord, TOOK_MICROPHONE } from "./call-words.ts"
import { useSpokenYes } from "./call-yes.ts"
import { Dialog } from "./dialog.tsx"
import { Page } from "./page.tsx"
import { go, Link, usePath } from "./router.tsx"

const HEARS_ITSELF = "Pact hears itself. Headphones help."
const pageLanguage = () => languageOf(document.documentElement.lang || navigator.language || "en")

function Clock({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(tick)
  }, [])
  return <time>{clock(since, now)}</time>
}

/** The round button beside the box, on Home, on a job and in a room. On a job the call joins it. */
export function CallButton({ job, room, words }: { job?: string; room?: string; words?: string }) {
  const voices = useView("voices")
  const call = useView("call")
  const { busy, why, run } = useAction()
  const [asking, setAsking] = useState(false)
  const language = pageLanguage()
  const hears = hearing(voices, language)
  // On a call already: the button leads to it.
  if (call) {
    return (
      <Link className={words ? "btn plain" : "btn plain round"} to="/call" aria-label={words ? undefined : "Go to your call"}>
        <Icon name="phone" size={18} />
        {words && "Go to your call"}
      </Link>
    )
  }
  const begin = () =>
    void run(async () => {
      setAsking(false)
      const known = voices?.hears.some((one) => one.language === language && one.state === "ready")
      await startCall({ ...(job !== undefined && { job }), ...(room !== undefined && { room }), ...(voices?.hold && { hold: true }), ...(known && { language }) })
      go("/call")
    })
  return (
    <>
      <Button className={words ? "" : "round"} busy={busy} aria-label={words ? undefined : "Call Pact"} onClick={() => ("ok" in hears ? begin() : setAsking(true))}>
        <Icon name="phone" size={18} />
        {words}
      </Button>
      <Problem why={why} />
      {asking && !("ok" in hears) && (
        <Dialog title="Before you call" onClose={() => setAsking(false)}>
          <p>{"download" in hears ? hears.download : hears.cannot}</p>
          {"download" in hears && hears.done !== undefined && <p role="status">Downloading, {Math.round(hears.done * 100)}%</p>}
          <div className="buttons end">
            <Button onClick={() => setAsking(false)}>Not now</Button>
            {"download" in hears && hears.done === undefined && (
              <Act look="go" icon="download" onPress={() => send("hearIn", { language })}>
                Download
              </Act>
            )}
            {"cannot" in hears && (
              <Button look="go" onClick={begin}>
                Call and type
              </Button>
            )}
          </div>
        </Dialog>
      )}
    </>
  )
}

/** What has to happen for a call wherever the person is in the app: its sound ends with it, and the tone says "heard". */
function useCallKeeper(call: Call | undefined) {
  const calling = useCalling()
  const state = call?.state
  useSpokenYes(call, calling.here)
  useEffect(() => {
    if (call === null && calling.here) stopSound()
  }, [call, calling.here])
  useEffect(() => {
    if (state === "heard") heardTone()
  }, [state])
  // The Mac's menu bar has Mute and End. It asks the page, because the call is this window's.
  const muted = call?.muted ?? false, on = !!call
  useEffect(() => {
    if (!on) return
    return hear((message) => {
      if (!("call" in message)) return
      void (message.call === "end" ? endCall() : muteCall(!muted)).catch(() => {})
    })
  }, [on, muted])
  return calling
}

/** Outside the call's own page it is a strip at the top, with the avatar, the time and End. */
export function CallStrip() {
  const call = useView("call")
  const me = useView("me")
  const path = usePath()
  const calling = useCallKeeper(call)
  if (!call || path === "/call") return null
  return (
    <aside className="call-strip gel" aria-label="Your call">
      <Link to="/call" className="call-strip-to">
        <Face kind={me?.avatar ?? "fire"} size={28} />
        <span>
          On a call, <Clock since={call.since} />
        </span>
        <span className="note">{calling.taken ? TOOK_MICROPHONE : calling.here ? stateWord(call) : "On another device"}</span>
      </Link>
      {calling.here ? (
        <Act look="danger" icon="phone-off" onPress={endCall}>
          End
        </Act>
      ) : (
        <Act icon="phone" onPress={() => startCall({})}>
          Go on here
        </Act>
      )}
    </aside>
  )
}

function still(settings: { stillness: boolean } | null | undefined) {
  return !!settings?.stillness || (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches)
}

/** Typing during a call: Pact answers out loud and on the screen. The microphone can stay off for the whole call. */
function Typed({ call }: { call: NonNullable<Call> }) {
  const [words, setWords] = useState("")
  const { busy, why, run } = useAction()
  function say(event: FormEvent) {
    event.preventDefault()
    const said = words.trim()
    if (!said) return
    void run(async () => {
      const started = call.job !== undefined ? await send("say", { job: call.job, words: said }) : await send("ask", { words: said })
      setWords("")
      // what they typed became a job: the call is about it from now on
      if (started) await send("call", { job: started.job })
    })
  }
  return (
    <>
      <form className="say gel" onSubmit={say}>
        <input aria-label="Type to Pact" placeholder="Type instead" value={words} onChange={(event) => setWords(event.target.value)} />
        <Button submit look="go" className="round" busy={busy} aria-label="Send">
          <Icon name="arrow-up" />
        </Button>
      </form>
      <Problem why={why} />
    </>
  )
}

function Asked({ call, job }: { call: NonNullable<Call>; job: Job | null | undefined }) {
  const question = job?.questions[0]
  if (!question) return null
  const heard = call.heard?.question === question.id
  return (
    <div className="call-asked card" role="group" aria-label="Pact is asking">
      <p>
        <b>{heard ? `Yes, ${question.parts?.sum ?? question.title}` : question.title}</b>
      </p>
      {heard ? (
        <Act onPress={() => send("onCall", { notNow: true })}>Not now</Act>
      ) : (
        <>
          {call.word?.question === question.id && <p className="note">Or say: yes, {call.word.word}</p>}
          <Link className="btn go" to={`/job/${question.job}`}>
            Answer on the job’s page
          </Link>
        </>
      )}
    </div>
  )
}

export function CallPage() {
  const call = useView("call")
  const me = useView("me")
  const settings = useView("settings")
  const calling = useCallKeeper(call)
  const browser = useView("browsers")?.signer?.device
  const job = useView(call?.job !== undefined ? `job/${call.job}` : undefined)
  const held = useRef(false)
  const hold = call?.hold ?? false, muted = call?.muted ?? false
  const press = (down: boolean) => {
    if (held.current === down) return
    held.current = down
    void send("onCall", { pressed: down }).catch(() => {})
  }

  useEffect(() => {
    if (!call) return
    const typing = (event: KeyboardEvent) => !!(event.target as Element).closest?.("input, textarea, select, [contenteditable]")
    const down = (event: KeyboardEvent) => {
      const does = keyOf(event.key, { typing: typing(event), hold, modified: event.altKey || event.ctrlKey || event.metaKey })
      if (!does || (event.repeat && does !== "hold")) return
      if (does !== "close" && (event.target as Element).closest?.("button, a")) return
      event.preventDefault()
      if (does === "close") go("/") // the page closes. The call goes on, in the strip
      else if (does === "mute") void muteCall(!muted).catch(() => {})
      else press(true)
    }
    const up = (event: KeyboardEvent) => {
      if (event.key === " " && held.current) press(false)
    }
    addEventListener("keydown", down)
    addEventListener("keyup", up)
    return () => (removeEventListener("keydown", down), removeEventListener("keyup", up))
  }, [!call, hold, muted])

  if (call === undefined) return <Loading />
  if (call === null) {
    return (
      <Page title="Call your Pact" back={{ to: "/", words: "Now" }}>
        <p>It hears you, answers out loud, and keeps you up to date until you hang up. What it is doing goes on either way.</p>
        <p>
          <CallButton words="Call" />
        </p>
      </Page>
    )
  }
  const said = lastSaid(call.captions)
  const quiet = still(settings)
  const ring = rings(call.state, calling.level(0), quiet)
  return (
    <Page title="On a call" sub={<Clock since={call.since} />} back={{ to: call.job !== undefined ? `/job/${call.job}` : "/", words: call.job !== undefined ? "The job" : "Now" }}>
      <div className="call">
        <Rings {...ring}>
          {call.state === "speaking" && calling.here ? (
            <Talking kind={me?.avatar ?? "fire"} size={168} level={calling.level(0)} quiet={quiet} />
          ) : (
            <Face kind={me?.avatar ?? "fire"} size={168} mood={call.state === "away" ? "away" : call.state === "thinking" ? "working" : "resting"} />
          )}
        </Rings>
        <p className="call-state">
          {stateWord(call)}
          {call.recording && <Chip tone="warm">Recording</Chip>}
        </p>
        {calling.taken && (
          <p className="call-taken card" role="alert">
            <b>{TOOK_MICROPHONE}</b>
            <Act look="go" onPress={goOnCall}>
              Go on
            </Act>
          </p>
        )}
        {calling.keepOpen && (
          <p className="note" role="status">
            {KEEP_OPEN} For long calls, use Safari.{" "}
            <button type="button" className="link" onClick={readKeepOpen}>
              OK
            </button>
          </p>
        )}
        {!calling.here && (
          <p className="note" role="status">
            {movedWords(call.on, away() ? browser : "mac")}{" "}
            <button type="button" className="link" onClick={() => void startCall({}).catch(() => {})}>
              Go on here
            </button>
          </p>
        )}
        {/* Pact's own sentences are not announced while it speaks them: two voices would talk at once. */}
        <p className="call-said" lang={call.language} aria-hidden="true">
          {said ? said.words : "\u00a0"}
        </p>
        {said && <p className="note">{said.who === "you" ? "You" : said.who === "pact" ? (me?.pact ?? "Pact") : said.name}</p>}
        <p className="hidden" role="status">
          {announced(said, calling.here)}
        </p>
        {call.note && <p className="note" role="status">{call.note}</p>}
        <Problem why={calling.trouble} />
        {job && (
          <p className="call-job">
            <Link to={`/job/${job.id}`}>{job.title || "Untitled"}</Link>
            <span className="note">{job.line}</span>
          </p>
        )}
        <Asked call={call} job={job} />
        {call.people && (
          <ul className="call-people" aria-label="On this call">
            {call.people.filter((person) => person.on).map((person) => (
              <li key={person.id} data-loud={calling.level(person.voice) > 0.02 || undefined}>
                {person.name}
                {calling.level(person.pact) > 0.02 && <span className="note"> · {person.name}’s Pact</span>}
              </li>
            ))}
          </ul>
        )}
        <div className="buttons call-buttons">
          <Act icon={muted ? "mic-off" : "mic"} aria-pressed={muted} onPress={() => muteCall(!muted)}>
            {muted ? "Unmute" : "Mute"}
          </Act>
          {hold && (
            <Button aria-pressed={call.talking && !call.room} onPointerDown={() => press(true)} onPointerUp={() => press(false)} onPointerLeave={() => press(false)}>
              Hold to talk
            </Button>
          )}
          {call.room !== undefined && (
            <Act aria-pressed={call.talking} onPress={() => send("onCall", { talking: !call.talking })}>
              {call.talking ? "Talking to your Pact" : "Talk to your Pact"}
            </Act>
          )}
          {call.note === HEARS_ITSELF && call.state === "speaking" && <Act onPress={() => send("onCall", { interrupt: true })}>Interrupt</Act>}
          {job && (
            <Link className="btn plain" to={`/job/${job.id}`}>
              <Icon name="monitor" size={18} />
              Show screen
            </Link>
          )}
          {calling.here ? (
            <Act look="danger" icon="phone-off" onPress={async () => (await endCall(), go(call.job !== undefined ? `/job/${call.job}` : "/"))}>
              End
            </Act>
          ) : (
            <Button look="go" onClick={() => void startCall({}).catch(() => {})}>
              Go on here
            </Button>
          )}
        </div>
        <Typed call={call} />
        <ol className="chat call-captions" aria-label="What was said">
          {call.captions.map((caption) => (
            <li key={caption.id} data-from={caption.who === "you" ? "you" : "pact"} data-draft={caption.draft || undefined}>
              <span className="note">{caption.who === "you" ? "You" : caption.who === "pact" ? (me?.pact ?? "Pact") : caption.name}</span>
              <p>{caption.words}</p>
            </li>
          ))}
        </ol>
      </div>
    </Page>
  )
}

// ---------- Settings ----------

const SPEEDS: Voices["speed"][] = [0.8, 1, 1.25, 1.5]
const KINDS: [NonNullable<Voices["spoken"]>["also"][number], string][] = [["book", "Booking"], ["send", "Sending"], ["delete", "Deleting"], ["share", "Sharing"], ["sign_in", "Signing in"]]
const named = (language: string) => {
  try { return new Intl.DisplayNames(undefined, { type: "language" }).of(language) ?? language } catch { return language }
}

/** Turning a yes out loud on asks up to how much, with an empty box, and offers a tick for each other kind, none ticked. */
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

/** Settings, "Voice": what the Mac can hear and speak, download, speed, Hold to talk, and Say yes out loud. */
export function VoiceSettings() {
  const voices = useView("voices")
  const { why, run } = useAction()
  if (!voices) return null
  return (
    <section className="panel gel" aria-labelledby="voice">
      <h2 id="voice">Voice</h2>
      <ul className="lines">
        {voices.hears.length === 0 && (
          <li>
            <span>
              <span>This Mac can’t hear{voices.old ? "" : " yet"}</span>
              <span className="note">{voices.old ? NEEDS_26 : "On a call you can type, and Pact answers on the screen."}</span>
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
                  {one.state === "ready" ? "Your Mac understands it" : one.state === "downloading" ? `Downloading, ${Math.round((one.done ?? 0) * 100)}%` : "Your Mac has to download it first. Apple doesn’t say how big it is. English takes about 140 MB."}
                  {speaks?.voice ? ` Spoken by ${speaks.voice}.${speaks.better ? "" : " You can get a better voice in the Mac’s settings, under Accessibility, Spoken Content."}` : one.state === "ready" ? " No voice on this Mac speaks it." : ""}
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

// ---------- Replay ----------

/** One call's sound. In the portal it comes down the line first, as a picture does. */
function CallAudio({ url, controls, player, onSecond }: { url: string; controls: boolean; player: (audio: HTMLAudioElement | null) => void; onSecond?: ((second: number) => void) | undefined }) {
  const src = useFile(url)
  return src ? <audio ref={player} src={src} controls={controls} preload="metadata" onTimeUpdate={onSecond && ((event) => onSecond(event.currentTarget.currentTime))} /> : null
}

/** The calls a job was part of, played with its films: `at` is the films' second. Without a film it plays by itself. onGo: goes to a second of the films. */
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
  // What was said on a call lights up as it is played, with a film or without. Pressing a sentence goes there.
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
      {/* Without a film there is the avatar and the sound. */}
      {alone && me && <Face kind={me.avatar} size={64} />}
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

// ---------- In a room ----------

/** Anyone in a room can start a call. The others see who started it, and Join. Nobody's microphone is on before they join. */
export function RoomCallBar({ room }: { room: string }) {
  const call = useView(`roomCall/${room}`)
  const mine = useView("call")
  if (!call) return null
  const on = call.people.filter((person) => person.on)
  if (mine?.room === room) {
    return (
      <p className="room-call gel" role="status">
        <span>You are on this job’s call{call.recording ? ". Recording" : ""}.</span>
        <Link className="btn plain" to="/call">
          Go to the call
        </Link>
      </p>
    )
  }
  return (
    <p className="room-call gel" role="status">
      <span>{on.length ? `${on[0]!.name} started a call${on.length > 1 ? `, ${on.length} are on it` : ""}${call.recording ? ". Recording" : ""}.` : "Talk to each other, and to your own Pact."}</span>
      {mine ? <span className="note">End your other call first.</span> : <CallButton room={room} words={on.length ? "Join" : "Start a call"} />}
    </p>
  )
}
