import { CallButton, CallSound } from "./call.tsx"
import { ForWhom, usePart, YourPart } from "./help.tsx"
import { GetHelp, YourList } from "./list.tsx"
import { useLayoutEffect, useRef, useState, type FormEvent } from "react"
import { written } from "../../../engine/src/money.ts"
import type { Draft, Job, Message, PlanStep } from "../../../service/src/contract.ts"
import { Live } from "../live/live.tsx"
import { send, useView } from "../line.ts"
import { away } from "../wire.ts"
import { offered } from "./here.tsx"
import { Picture } from "./picture.tsx"
import { useAction } from "../look/action.ts"
import { Act, Button, Card, Chip, Problem } from "../look/button.tsx"
import { Block, Line, Pill, Skeleton } from "../look/skeleton.tsx"
import { Icon } from "../look/icon.tsx"
import { Question } from "../look/question.tsx"
import { about, day, ended, size, STATES, time } from "../look/words.ts"
import { Dialog } from "./dialog.tsx"
import { RecipeSteps, told } from "./recipes.tsx"
import { Markdown } from "./markdown.tsx"
import { Page, PageSkeleton } from "./page.tsx"
import { SaveProof } from "./proof.tsx"
import { go, Link } from "./router.tsx"
import { WhyList, WhySkeleton } from "./why.tsx"
import { Friends } from "./friends.tsx"

function Controls({ job }: { job: Job }) {
  return (
    <div className="buttons">
      {job.control === "you" ? (
        <Act key="back" data-turn="back" next="[data-turn]" look="go" icon="hand" onPress={() => send("back", { job: job.id })}>
          Hand back
        </Act>
      ) : (
        <Act key="take" data-turn="take" next="[data-turn]" icon="hand" onPress={() => send("take", { job: job.id })}>
          Take over
        </Act>
      )}
      {job.carry && (
        <Act look="go" icon="play" onPress={() => send("carryOn", { job: job.id })}>
          Carry on
        </Act>
      )}
      {job.look && (
        <Act onPress={() => send("look", {})}>Look again</Act>
      )}
      {job.app && offered("show") && (
        <Act icon="app-window" onPress={() => send("show", { job: job.id, what: "window" })}>
          Show window
        </Act>
      )}
      <StopJob job={job} />
    </div>
  )
}

function StopJob({ job }: { job: Job }) {
  const part = usePart(job.part)
  return (
    <Act look="danger" icon="square" onPress={() => (part.list ? send("help", { room: job.part!.room!, list: part.list.id, yes: false }) : send("stop", { job: job.id }))}>
      {part.list ? "Stop helping" : "Stop"}
    </Act>
  )
}

const WHEN: Record<PlanStep["state"], string> = { done: "done", doing: "now", next: "next" }

function Plan({ plan }: { plan: PlanStep[] }) {
  const me = useView("me")
  return (
    <section className="panel gel" aria-labelledby="plan">
      <h2 id="plan">Plan</h2>
      {plan.length === 0 && <p className="note">The steps show up here as Pact works them out.</p>}
      <ol className="plan">
        {plan.map((step, i) => (
          <li key={i} data-state={step.state} data-who={step.who} aria-current={step.state === "doing" ? "step" : undefined}>
            <span className="plan-mark">{step.state === "done" && <Icon name="check" size={14} />}</span>
            <span className="plan-words">
              {step.words}
              <span className="hidden">, {WHEN[step.state]}</span>
            </span>
            <span className="who" data-who={step.who}>
              {step.who === "you" ? "You" : (me?.pact ?? "Pact")}
            </span>
          </li>
        ))}
      </ol>
    </section>
  )
}

function Said({ job }: { job: Job }) {
  const me = useView("me")
  const [words, setWords] = useState("")
  const { busy, why, run } = useAction()
  const open = !ended(job.state)
  function say(event: FormEvent) {
    event.preventDefault()
    const said = words.trim()
    if (said)
      void run(async () => {
        // told to a job that has ended, it starts a new one
        const started = await send("say", { job: job.id, words: said })
        setWords("")
        if (started) go(`/job/${started.job}`)
      })
  }
  const box = open ? "Tell Pact something" : "Tell Pact more"
  // It opens at the newest, and stays there as more is said, unless they have scrolled up to read.
  const lines = useRef<HTMLDivElement>(null)
  const newest = useRef(true)
  useLayoutEffect(() => {
    if (newest.current && lines.current) lines.current.scrollTop = lines.current.scrollHeight
  }, [job.chat.length])
  const shown = open || job.chat.length > 0
  const form = (
    <form className="say gel" onSubmit={say}>
      <input aria-label={box} placeholder={box} value={words} onChange={(event) => setWords(event.target.value)} />
      <Button submit look="go" className="round" busy={busy} aria-label="Send">
        <Icon name="arrow-up" />
      </Button>
      {open && <CallButton job={job.id} />}
    </form>
  )
  return (
    <section aria-labelledby={shown ? "said" : undefined}>
      {shown && <h2 id="said">What was said</h2>}
      {shown ? (
        <Card className="said">
          <div ref={lines} className="said-lines" role="region" aria-labelledby="said" tabIndex={0} onScroll={({ currentTarget: at }) => (newest.current = at.scrollHeight - at.scrollTop - at.clientHeight < 40)}>
            {job.chat.length === 0 && <p className="note">Tell Pact something at any time, such as “the cheaper one”.</p>}
            <ol className="chat">
              {job.chat.map((message: Message) => (
                <li key={message.id} data-from={message.from}>
                  <span className="hidden">{message.from === "you" ? "You" : (me?.pact ?? "Pact")}: </span>
                  <p>{message.words}</p>
                  <time>{time(message.at)}</time>
                </li>
              ))}
            </ol>
          </div>
          {form}
        </Card>
      ) : (
        form
      )}
      <Problem why={why} />
      <CallSound job={job} />
    </section>
  )
}

/** The window it works in, live. At the Mac a press brings the window itself forward, as the button above does. Elsewhere the picture is where fingers go. */
function Seen({ job }: { job: Job }) {
  const { why, run } = useAction()
  // While they have the window themselves, they are at it: here on the Mac a picture of it would only be in the way.
  // Their Mac's locked screen is there to see even for a job that has no window yet.
  if ((!job.picture && !job.unlocking) || (job.control === "you" && !away()) || ended(job.state)) return null
  // Nor a picture of the whole screen on that screen itself, while they show it to a friend.
  if (job.shown && !away()) return <p className="note" role="status">Your friend sees your whole screen, so there is no picture of it here.</p>
  return (
    <>
      <Live job={job.id} control={job.control === "you" ? "you" : "pact"} line={job.line} whole={job.whole} shown={job.shown} still={job.picture ? <Picture address={job.picture} /> : <p className="note">The picture is on its way.</p>} onPress={!away() ? () => void run(() => send("show", { job: job.id, what: "window" })) : undefined} />
      {job.covered && <p className="note">{away() ? "Another window covers this one on your Mac, so the picture may stand still." : "Another window covers this one, so the picture may stand still. Show window brings it forward."}</p>}
      <Problem why={why} />
    </>
  )
}

/** Everything the recipe would hold, for the kind chosen, before any of it is kept. */
function Holds({ draft }: { draft: Draft | null | undefined }) {
  if (draft === undefined) {
    return (
      <Skeleton>
        <Line w="90%" />
        <ol className="numbered">
          {[0, 1, 2].map((i) => (
            <li key={i}>
              <Line w="70%" />
            </li>
          ))}
        </ol>
        <Line w="60%" />
      </Skeleton>
    )
  }
  if (draft === null) return <p>This job can’t be kept as a recipe.</p>
  if (draft.cannot) return <p>{draft.cannot}</p>
  return (
    <>
      <p>{told(draft.about)}</p>
      <RecipeSteps steps={draft.steps} />
      <p className="note">{draft.blanks.length ? `Can change each time: ${draft.blanks.map((blank) => (blank.private ? `${blank.ask} (you do this one)` : blank.ask)).join("; ")}` : "Nothing is asked each time."}</p>
      {draft.needs.signedIn.length > 0 && <p className="note">Needs you signed in to {draft.needs.signedIn.join(", ")}</p>}
      {draft.note && <p className="note">{draft.note}</p>}
    </>
  )
}

function SaveRecipe({ job, onClose }: { job: Job; onClose: () => void }) {
  const [name, setName] = useState(job.title)
  const [kind, setKind] = useState<"steps" | "exact">("steps")
  const draft = useView(`draft/${job.id}/${kind}`)
  const { busy, why, run } = useAction()
  const off = !draft || Boolean(draft.cannot)
  function save(event: FormEvent) {
    event.preventDefault()
    if (off || !name.trim()) return
    void run(async () => {
      const { recipe } = await send("saveRecipe", { job: job.id, kind, name: name.trim() })
      go(`/recipes/${recipe}`)
    })
  }
  return (
    <Dialog title="Save as a recipe" onClose={onClose}>
      <form onSubmit={save}>
        <label className="labelled">
          Name
          <input className="field" maxLength={100} value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <fieldset>
          <legend>Kind</legend>
          {(
            [
              ["steps", "Steps only", "The AI follows these steps as its plan."],
              ["exact", "Exact", "Pact does the same clicks again, without an AI."],
            ] as const
          ).map(([value, title, about]) => (
            <label key={value} className="tick">
              <input type="radio" name="kind" checked={kind === value} onChange={() => setKind(value)} />
              <span>
                <b>{title}</b>: {about}
              </span>
            </label>
          ))}
        </fieldset>
        {/* One height for both kinds, so that nothing jumps. */}
        <div className="draft" role="region" aria-label="What it holds" tabIndex={0}>
          <Holds draft={draft} />
        </div>
        <p className="note">Passwords, cards and sign-ins are never kept in a recipe.</p>
        <Problem why={why} />
        <div className="buttons end">
          <Button onClick={onClose}>Cancel</Button>
          <Button submit look="go" busy={busy} aria-disabled={off}>
            Save recipe
          </Button>
        </div>
      </form>
    </Dialog>
  )
}

function Forget({ job }: { job: Job }) {
  const [asking, setAsking] = useState(false)
  const [record, setRecord] = useState(false)
  const { busy, why, run } = useAction()
  const forget = () =>
    void run(async () => {
      await send("forget", { job: job.id, ...(record ? { record: true } : {}) })
      go("/history")
    })
  return (
    <>
      <button type="button" className="link small" onClick={() => setAsking(true)}>
        Forget this job
      </button>
      {asking && (
        <Dialog title="Forget this job?" onClose={() => setAsking(false)}>
          <p>Its words, pictures and recording are deleted. The signed record stays, so you can still prove what happened.</p>
          <label className="tick">
            <input type="checkbox" checked={record} onChange={(event) => setRecord(event.target.checked)} />
            <span>Delete the signed record too</span>
          </label>
          {record && (
            <p className="problem">
              <Icon name="triangle-alert" size={18} />
              <span>You can no longer prove that this job happened, what was allowed or who said yes.</span>
            </p>
          )}
          <Problem why={why} />
          <div className="buttons end">
            <Button onClick={() => setAsking(false)}>Cancel</Button>
            <Button look="danger" busy={busy} onClick={forget}>
              Forget
            </Button>
          </div>
        </Dialog>
      )}
    </>
  )
}

const STOPPED_EARLY = { disk: "The recording stopped early: the disk was nearly full.", sleep: "The recording stopped early: the Mac went to sleep.", "turned off": "The recording was turned off part way.", cut: "Pact was closed part way." }

function Kept({ job }: { job: Job }) {
  const me = useView("me")
  const last = job.recordings.at(-1)
  return (
    <section className="panel gel" aria-labelledby="kept">
      <h2 id="kept">Afterwards</h2>
      <div className="buttons">
        {(last || job.steps.length > 0) && (
          <Link className="btn plain" to={`/job/${job.id}/replay`}>
            <Icon name="play" size={18} />
            Replay
          </Link>
        )}
        <SaveProof job={job.id} />
      </div>
      {last && (
        <p className="note">
          Recording on this Mac, {size(job.recordings.reduce((sum, film) => sum + film.bytes, 0))}
          {last.ended && `. ${STOPPED_EARLY[last.ended]}`}
        </p>
      )}
      {job.used && (
        <p className="note">
          {me?.pact ?? "Pact"} used about {about(job.used.in + job.used.out)} tokens{job.ai && ` via ${job.ai}`}
        </p>
      )}
      <Forget job={job} />
    </section>
  )
}

function Body({ job }: { job: Job }) {
  const me = useView("me")
  const settings = useView("settings")
  const [saving, setSaving] = useState(false)
  const over = ended(job.state)
  const sub = (
    <div className="job-sub">
      <Chip tone={job.state === "done" ? "good" : job.state === "failed" ? "bad" : job.state === "asking" || job.state === "yours" ? "warm" : "soft"}>{STATES[job.state]}</Chip>
      <span>{over ? `${day(job.ended ?? job.started)}${job.cents !== undefined && job.currency ? `, ${written({ cents: job.cents, currency: job.currency }, me?.currency ?? "")}` : ""}` : job.line}</span>
      {job.part && <ForWhom part={job.part} />}
    </div>
  )
  const offered = job.offer && settings?.offerRecipes && !job.recipe
  return (
    <Page wide title={job.title || "Untitled"} sub={sub} back={over ? { to: "/history", words: "History" } : { to: "/", words: "Now" }} side={!over && <Controls job={job} />}>
      {job.control === "you" && !over && (
        <Card className="notice">
          <p>You’re in control. {me?.pact ?? "Pact"} can’t see the screen until you hand back.</p>
        </Card>
      )}
      {!over && <Friends job={job.id} />}
      {offered && (
        <Card className="notice">
          <p>This has worked twice. Save it, and next time is quicker.</p>
          <Button look="go" onClick={() => setSaving(true)}>
            Save as a recipe
          </Button>
        </Card>
      )}
      <div className="job-columns">
        <div className="job-main">
          <Card className="wish">
            <p className="note">You asked</p>
            <p>{job.wish}</p>
          </Card>
          {job.questions.map((question) => (
            <Question key={question.id} question={question} level={2} inJob />
          ))}
          {job.list?.you === "asker" && <YourList list={job.list} />}
          {job.part && <YourPart job={job} />}
          {job.result && (
            <section aria-labelledby="result">
              {/* an AI's own words are shown as its words: it may say it bought something that it didn't */}
              <h2 id="result">{job.state === "done" && job.ai && job.ai !== "the recipe" ? `What ${me?.pact ?? "Pact"} says` : "Result"}</h2>
              <Card className="result">
                <Markdown text={job.result} theirs={!!job.list} />
              </Card>
            </section>
          )}
          {job.again && (
            <div className="buttons">
              <Act look="go" onPress={async () => go(`/job/${(await send("ask", { words: job.wish, after: job.id })).job}`)}>
                {job.again}
              </Act>
            </div>
          )}
          {over && (
            <section aria-labelledby="why">
              <h2 id="why">Why?</h2>
              <WhyList job={job} />
            </section>
          )}
          <Seen job={job} />
          <Said job={job} />
        </div>
        <div className="job-side">
          <Plan plan={job.plan} />
          {!over && !job.list && !job.part && <GetHelp job={job.id} />}
          {over && <Kept job={job} />}
          {over && !job.recipe && !offered && (
            <Button icon="layers" onClick={() => setSaving(true)} hidden={job.state !== "done"}>
              Save as a recipe
            </Button>
          )}
          {job.recipe && (
            <Link className="btn plain" to={`/recipes/${job.recipe}`}>
              <Icon name="layers" size={18} />
              See its recipe
            </Link>
          )}
          {!over && job.why.length > 0 && (
            <section aria-labelledby="why">
              <h2 id="why">Why?</h2>
              <WhyList job={job} />
            </section>
          )}
        </div>
      </div>
      {saving && <SaveRecipe job={job} onClose={() => setSaving(false)} />}
    </Page>
  )
}

export function Missing({ title, words }: { title: string; words: string }) {
  return (
    <Page title={title}>
      <p>{words}</p>
      <div className="buttons">
        <Link className="btn go" to="/">
          Go to Now
        </Link>
        <Link className="btn plain" to="/history">
          History
        </Link>
      </div>
    </Page>
  )
}

/** A job as it goes on: what was asked, the picture, what was said, and the plan and Why? beside them. */
function JobSkeleton() {
  return (
    <PageSkeleton wide back sub>
      <div className="job-columns">
        <div className="job-main">
          <Card className="wish">
            <p className="note">
              <Line w="5em" />
            </p>
            <p>
              <Line w="70%" />
            </p>
          </Card>
          <div className="live-screen">
            <Block shape="3 / 2" />
          </div>
          <section>
            <h2>
              <Line w="8em" />
            </h2>
            <Card className="said">
              <div className="said-lines">
                <ol className="chat">
                  <li data-from="you">
                    <Block tall={40} w="13em" round={18} />
                  </li>
                  <li>
                    <Block tall={40} w="16em" round={18} />
                  </li>
                  <li data-from="you">
                    <Block tall={40} w="9em" round={18} />
                  </li>
                </ol>
              </div>
              <div className="say">
                <Pill w="100%" />
              </div>
            </Card>
          </section>
        </div>
        <div className="job-side">
          <section className="panel gel">
            <h2>
              <Line w="3em" />
            </h2>
            <ol className="plan">
              {[0, 1, 2].map((i) => (
                <li key={i}>
                  <span className="plan-mark" />
                  <Line w="70%" />
                </li>
              ))}
            </ol>
          </section>
          <section>
            <h2>
              <Line w="3em" />
            </h2>
            <WhySkeleton />
          </section>
        </div>
      </div>
    </PageSkeleton>
  )
}

export function JobPage({ id }: { id: string }) {
  const job = useView(`job/${id}`)
  if (job === undefined) return <JobSkeleton />
  if (job === null) return <Missing title="That job isn’t here" words="It may have been forgotten, or the address may be wrong." />
  return <Body job={job} />
}
