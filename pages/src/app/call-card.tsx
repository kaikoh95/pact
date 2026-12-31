import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import type { Call, Job } from "../../../service/src/contract.ts"
import { send, useView } from "../line.ts"
import { madeUp } from "./practice-data.ts"
import { useAction } from "../look/action.ts"
import { Act, Button, Chip, Problem } from "../look/button.tsx"
import { Face } from "../look/face.tsx"
import { Icon } from "../look/icon.tsx"
import { Question } from "../look/question.tsx"
import { Rings } from "../look/rings.tsx"
import { Line } from "../look/skeleton.tsx"
import { Talking } from "../look/talking.tsx"
import { ended, STATES } from "../look/words.ts"
import { endCall, goOnCall, muteCall, readKeepOpen, startCall, useCalling } from "../sound/calling.ts"
import { away } from "../wire.ts"
import { TaskField, useTaskBox } from "./ask-box.tsx"
import { callHere, Clock } from "./call.tsx"
import { announced, HEARS_ITSELF, KEEP_OPEN, keyOf, lastSaid, movedWords, rings, stateWord, TOOK_MICROPHONE } from "./call-words.ts"
import { go, Link } from "./router.tsx"
import { promised, startTask } from "./start-task.ts"
import { sentence } from "./task-parts.ts"
import { Unlock, useThisMac } from "./your-mac.tsx"

const FACE = 58
const still = (settings: { stillness: boolean } | null | undefined) => !!settings?.stillness || matchMedia("(prefers-reduced-motion: reduce)").matches

type On = NonNullable<Call>

/** The call that shows at this address, from the press on Call until it has ended. */
export function useCallHere(path: string): { call: Call; asked?: string | undefined } | undefined {
  const call = useView("call")
  const { starting } = useCalling()
  if (call) return callHere(path, call) ? { call } : undefined
  if (!starting) return
  const at = starting.job !== undefined ? `/job/${starting.job}` : starting.room !== undefined ? `/room/${starting.room}` : "/"
  return path === at ? { call: null } : undefined
}

function Typed({ call, job }: { call: On; job: Job | null | undefined }) {
  const running = !!job && !ended(job.state)
  const task = useTaskBox(running)
  const box = task.state()
  const { busy, why, run } = useAction()
  const form = useRef<HTMLFormElement>(null)
  function say() {
    const what = box.words.trim()
    if (!what || busy) return
    void run(async () => {
      const { tags } = box, picks = task.picks()
      // What is said after a job has ended goes on from that job, unless it is to be done at its own times.
      const next = running || (call.job !== undefined && !promised({ what, tags }))
        ? await send("say", { job: call.job!, words: running ? what : sentence(what, tags) })
        : await startTask({ what, tags })
      const started = next?.job
      if (picks.length) void send("learn", { picks, ...(started !== undefined && { job: started }) }).catch(() => {})
      task.clear()
      if (started !== undefined) await send("call", { job: started })
    })
  }
  return (
    <form ref={form} onSubmit={(event) => (event.preventDefault(), say())}>
      <TaskField
        task={task}
        label={running ? "Tell Pact something" : "Type instead"}
        onEnter={() => form.current!.requestSubmit()}
        side={
          <Button submit look="go" className="round" busy={busy} aria-label="Send">
            <Icon name="arrow-up" />
          </Button>
        }
      />
      <Problem why={why} />
    </form>
  )
}

function Row({ icon, title, line, children }: { icon: "monitor" | "lock"; title: ReactNode; line: ReactNode; children?: ReactNode }) {
  return (
    <div className="call-row">
      <Icon name={icon} size={22} />
      <span className="call-row-words">
        <b>{title}</b>
        <span className="note">{line}</span>
      </span>
      {children}
    </div>
  )
}

/** One place for what the call is about. It is as tall with a job in it as with none, and grows only for a question. */
function About({ call, job }: { call: Call; job: Job | null | undefined }) {
  const mac = useThisMac()
  const [unlocking, setUnlocking] = useState(false)
  const question = job?.questions[0]
  const locked = !!mac?.locked && !job?.on
  if (call && question && !(locked && question.private === "password")) {
    if (call.heard?.question === question.id) {
      return (
        <div className="call-row">
          <b className="call-row-words">Yes, {question.parts?.sum ?? question.title}</b>
          <Act onPress={() => send("onCall", { notNow: true })}>Not now</Act>
        </div>
      )
    }
    return (
      <div className="call-asked">
        <Question key={question.id} question={question} inJob open={() => go(`/job/${question.job}`)} />
        {call.word?.question === question.id && <p className="note">Or say: yes, {call.word.word}</p>}
      </div>
    )
  }
  if (locked) {
    return (
      <Row icon="lock" title="Your Mac is locked" line="Jobs wait for it">
        {away() && (
          <Button look="go" onClick={() => setUnlocking(true)}>
            Unlock
          </Button>
        )}
        {unlocking && <Unlock name={mac.name} onClose={() => setUnlocking(false)} onOpen={() => setUnlocking(false)} />}
      </Row>
    )
  }
  if (!job) return <Row icon="monitor" title="No job yet" line="Ask for anything" />
  return (
    <Row icon="monitor" title={<Link to={`/job/${job.id}`}>{job.title || "Untitled"}</Link>} line={ended(job.state) ? (job.result ?? job.line) : job.line}>
      <Chip tone={job.state === "done" ? "good" : job.state === "working" || job.state === "asking" ? "warm" : "soft"}>{STATES[job.state]}</Chip>
    </Row>
  )
}

/** Between the box to ask in and a call the height changes smoothly, once. */
export function Grow({ by, children }: { by: string; children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null)
  const last = useRef<{ by: string; height: number }>(undefined)
  const settings = useView("settings")
  useLayoutEffect(() => {
    const here = root.current!, height = here.offsetHeight, was = last.current
    last.current = { by, height }
    if (was && was.by !== by && was.height !== height && !still(settings)) here.animate([{ height: `${was.height}px`, overflow: "clip" }, { height: `${height}px`, overflow: "clip" }], { duration: 220, easing: "ease-out" })
  })
  return (
    <div ref={root} className="grow">
      {children}
    </div>
  )
}

/** within: it is on the page of its job or its shared job, which shows that itself and has a box to type in. */
export function CallCard({ call, within }: { call: Call; within?: true }) {
  const me = useView("me")
  const settings = useView("settings")
  const voices = useView("voices")
  const calling = useCalling()
  const browser = useView("browsers")?.signer?.device
  const job = useView(call?.job !== undefined ? `job/${call.job}` : undefined)
  const [all, setAll] = useState(false)
  const held = useRef(false)
  const lines = useRef<HTMLOListElement>(null)
  const hold = call?.hold ?? voices?.hold ?? false, muted = call?.muted ?? false, on = !!call
  const press = (down: boolean) => {
    if (held.current === down) return
    held.current = down
    void send("onCall", { pressed: down }).catch(() => {})
  }

  useEffect(() => {
    if (!on) return
    const typing = (event: KeyboardEvent) => !!(event.target as Element).closest?.("input, textarea, select, [contenteditable]")
    const down = (event: KeyboardEvent) => {
      const does = keyOf(event.key, { typing: typing(event), hold, modified: event.altKey || event.ctrlKey || event.metaKey })
      if (!does || (event.repeat && does !== "hold") || document.querySelector("dialog[open]")) return
      if ((event.target as Element).closest?.("button, a")) return
      event.preventDefault()
      if (does === "mute") void muteCall(!muted).catch(() => {})
      else press(true)
    }
    const up = (event: KeyboardEvent) => {
      if (event.key === " " && held.current) press(false)
    }
    addEventListener("keydown", down)
    addEventListener("keyup", up)
    return () => (removeEventListener("keydown", down), removeEventListener("keyup", up))
  }, [on, hold, muted])
  const said = call ? lastSaid(call.captions) : undefined
  useLayoutEffect(() => {
    if (all && lines.current) lines.current.scrollTop = lines.current.scrollHeight
  }, [all, call?.captions.length])

  const quiet = still(settings), kind = me?.avatar ?? "fire", pact = me?.pact ?? "Pact"
  const who = said && (said.who === "you" ? "You" : said.who === "pact" ? pact : said.name)
  const elsewhere = on && !calling.here && !madeUp(call.id)
  return (
    <section className="call-card panel gel" aria-label="Your call">
      <div className="call-head">
        <Rings {...(call ? rings(call.state, calling.level(0), quiet) : { count: 0, scale: 1 })}>
          {call?.state === "speaking" && calling.here ? <Talking kind={kind} size={FACE} level={calling.level(0)} quiet={quiet} /> : <Face kind={kind} size={FACE} mood={call?.state === "away" ? "away" : "working"} />}
        </Rings>
        <span className="call-row-words">
          <b>{call ? stateWord(call) : "Calling"}</b>
          <span className="note">{call ? <Clock since={call.since} /> : "Connecting…"}</span>
        </span>
        {call?.recording && <Chip tone="warm">Recording</Chip>}
      </div>
      {call?.people && (
        <ul className="call-people" aria-label="On this call">
          {call.people.filter((person) => person.on).map((person) => (
            <li key={person.id} data-loud={calling.level(person.voice) > 0.02 || undefined}>
              {person.name}
              {calling.level(person.pact) > 0.02 && <span className="note"> · {person.name}’s Pact</span>}
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="call-said" aria-expanded={all} aria-label="What was said" disabled={!said} onClick={() => setAll(!all)}>
        {said ? (
          <>
            <span className="note">{who}</span>
            <span lang={call!.language}>{said.words}</span>
          </>
        ) : (
          <span className="skeleton-shapes" aria-hidden="true">
            <Line w="3em" />
            <Line w="14em" />
          </span>
        )}
      </button>
      <p className="hidden" role="status">
        {announced(said, calling.here)}
      </p>
      {!within && <About call={call} job={job} />}
      <div className="call-buttons">
        <span>
          <Button disabled={!on} aria-pressed={muted} aria-label={muted ? "Unmute" : "Mute"} onClick={() => void muteCall(!muted).catch(() => {})}>
            <Icon name={muted ? "mic-off" : "mic"} size={20} />
          </Button>
          <span aria-hidden="true">{muted ? "Unmute" : "Mute"}</span>
        </span>
        {hold && (
          <span>
            <Button className="call-hold" disabled={!on} aria-label="Hold to talk" aria-pressed={!!call?.talking && !call.room} onPointerDown={() => press(true)} onPointerUp={() => press(false)} onPointerCancel={() => press(false)} onPointerLeave={() => press(false)} onContextMenu={(event) => event.preventDefault()}>
              <Icon name="mic" size={20} />
            </Button>
            <span aria-hidden="true">Hold to talk</span>
          </span>
        )}
        {elsewhere && (
          <span>
            <Button look="go" aria-label="Go on here" onClick={() => void startCall({}, true).catch(() => {})}>
              <Icon name="phone" size={20} />
            </Button>
            <span aria-hidden="true">Go on here</span>
          </span>
        )}
        {!elsewhere && (
          <span>
            <Button look="end" aria-label="Hang up" onClick={() => void endCall().catch(() => {})}>
              <Icon name="phone-off" size={20} />
            </Button>
            <span aria-hidden="true">Hang up</span>
          </span>
        )}
      </div>
      {!within && (call ? <Typed call={call} job={job} /> : <div className="task-box gel" data-side aria-hidden="true"><span className="note">Type instead</span></div>)}
      {call?.room !== undefined && (
        <div className="buttons">
          <Act aria-pressed={call.talking} onPress={() => send("onCall", { talking: !call.talking })}>
            {call.talking ? "Talking to your Pact" : "Talk to your Pact"}
          </Act>
        </div>
      )}
      {elsewhere && <Problem why={calling.failed} />}
      {call && calling.taken && (
        <p className="call-taken" role="alert">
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
      {elsewhere && (
        <p className="note" role="status">
          {movedWords(call.on, away() ? browser : "mac")}
        </p>
      )}
      {call?.note && (
        <p className="note" role="status">
          {call.note}
        </p>
      )}
      {call?.note === HEARS_ITSELF && call.state === "speaking" && (
        <div className="buttons">
          <Act onPress={() => send("onCall", { interrupt: true })}>Interrupt</Act>
        </div>
      )}
      <Problem why={calling.trouble} />
      {all && call && (
        <ol ref={lines} className="chat call-captions" aria-label="What was said" tabIndex={0}>
          {call.captions.map((caption) => (
            <li key={caption.id} data-from={caption.who === "you" ? "you" : "pact"} data-draft={caption.draft || undefined}>
              <span className="note">{caption.who === "you" ? "You" : caption.who === "pact" ? pact : caption.name}</span>
              <p>{caption.words}</p>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
