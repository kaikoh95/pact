import { CallButton, CallSound } from "./call.tsx"
import { CallCard, useCallHere } from "./call-card.tsx"
import { Proposed } from "./promises.tsx"
import { ForWhom, usePart, YourPart } from "./help.tsx"
import { GetHelp, YourList } from "./list.tsx"
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react"
import { written } from "../../../engine/src/money.ts"
import type { Draft, Job, Message, PlanStep } from "../../../service/src/contract.ts"
import { Live } from "../live/live.tsx"
import { send, useView } from "../line.ts"
import { farOf } from "../../../service/src/mac-id.ts"
import { away, direct } from "../wire.ts"
import { Picture } from "./picture.tsx"
import { useAction } from "../look/action.ts"
import { Act, Button, Card, Chip, Problem } from "../look/button.tsx"
import { Block, Line, Pill, Skeleton } from "../look/skeleton.tsx"
import { Icon } from "../look/icon.tsx"
import { useCounted } from "../look/resumes.ts"
import { Question } from "../look/question.tsx"
import { about, day, ended, size, STATES, time, lineOf } from "../look/words.ts"
import { Dialog } from "./dialog.tsx"
import { ForgetJob } from "./forget.tsx"
import { FromRecipe } from "./from-recipe.tsx"
import { RecipeSteps, told } from "./recipes.tsx"
import { Markdown } from "./markdown.tsx"
import { Page, PageSkeleton } from "./page.tsx"
import { SaveProof } from "./proof.tsx"
import { OfferLine, useOffers } from "./offer.tsx"
import { OnMac } from "./now.tsx"
import { go, Link } from "./router.tsx"
import { WhyList, WhySkeleton } from "./why.tsx"
import { Friends, LetSomeoneIn } from "./friends.tsx"

// A job that has the desktop can be watched before any still of it was kept.
const pictured = (job: Job) => !job.on && !ended(job.state) && !!(job.picture || job.unlocking || job.desktop) && (job.control !== "you" || away())

const TakeOver = ({ job }: { job: Job }) => (
  <Act data-turn="take" next="[data-turn]" icon="hand" onPress={() => send("take", { job: job.id })}>
    Take over
  </Act>
)

const EndButton = ({ onEnd }: { onEnd: () => void }) => (
  <Button look="danger" icon="square" onClick={onEnd}>
    End
  </Button>
)

function EndDialog({ job, onClose }: { job: Job; onClose: () => void }) {
  const me = useView("me")
  const { busy, why, run } = useAction()
  const over = ended(job.state)
  const pact = me?.pact ?? "Pact"
  const end = () =>
    void run(async () => {
      await send(over ? "close" : "stop", { job: job.id })
      onClose()
    })
  return (
    <Dialog title={over ? "Close what this job opened?" : "End this job?"} onClose={onClose}>
      <p>
        {over ? `The windows and apps ${pact} opened for this job will close` : `${pact} stops working on it, and the windows and apps it opened for this job will close`}, with every tab in those windows. What you had open yourself stays open.
      </p>
      <p className="note">{over ? "The job and its result stay in History." : "What was already done isn’t undone. The job stays in History."}</p>
      <Problem why={why} />
      <div className="buttons end">
        <Button onClick={onClose}>Cancel</Button>
        <Button look="danger" busy={busy} onClick={end}>
          End
        </Button>
      </div>
    </Dialog>
  )
}

function Controls({ job, onEnd }: { job: Job; onEnd: () => void }) {
  if (ended(job.state)) return <div className="buttons"><EndButton onEnd={onEnd} /></div>
  // The window of a job on another Mac is on that Mac: here it can be carried on and stopped.
  if (job.on) {
    return (
      <div className="buttons">
        {job.carry && (
          <Act look="go" icon="play" onPress={() => send("carryOn", { job: job.id })}>
            Carry on
          </Act>
        )}
        <EndButton onEnd={onEnd} />
      </div>
    )
  }
  if (job.queued) return <div className="buttons"><LetSomeoneIn job={job.id} /><StopJob job={job} onEnd={onEnd} /></div>
  return (
    <div className="buttons">
      {job.carry && (
        <Act look="go" icon="play" onPress={() => send("carryOn", { job: job.id })}>
          Carry on
        </Act>
      )}
      {job.look && (
        <Act onPress={() => send("look", {})}>Look again</Act>
      )}
      <LetSomeoneIn job={job.id} />
      <StopJob job={job} onEnd={onEnd} />
    </div>
  )
}

function StopJob({ job, onEnd }: { job: Job; onEnd: () => void }) {
  const part = usePart(job.part)
  if (!part.list) return <EndButton onEnd={onEnd} />
  return (
    <Act look="danger" icon="square" onPress={() => send("help", { room: job.part!.room!, list: part.list!.id, yes: false })}>
      Stop helping
    </Act>
  )
}

const WHEN: Record<PlanStep["state"], string> = { done: "done", doing: "now", next: "next" }

export function Plan({ plan, goal }: { plan: PlanStep[]; goal?: string }) {
  const me = useView("me")
  return (
    <section className="panel gel" aria-labelledby="plan">
      <h2 id="plan">Plan</h2>
      {goal && <p className="note">Done when: {goal}</p>}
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
  const offers = useOffers({ job: job.id })
  function say(event: FormEvent) {
    event.preventDefault()
    const said = words.trim()
    if (said)
      void run(async () => {
        const started = await send("say", { job: job.id, words: said })
        setWords("")
        if (started) go(`/job/${started.job}`)
        else if (open && !job.promise && !job.on) offers.wrote()
      })
  }
  const box = open ? (job.promise ? "Tell Pact what should change" : "Tell Pact something") : "Tell Pact more"
  const lines = useRef<HTMLDivElement>(null)
  const answer = useRef<HTMLLIElement>(null)
  const newest = useRef(true)
  const said = job.result && !job.chat.some((message) => message.about === "result") ? [...job.chat, { id: "result", from: "pact" as const, words: job.result, at: job.ended ?? job.started, about: "result" as const }] : job.chat
  useLayoutEffect(() => {
    if (!newest.current || !lines.current) return
    // A finished job opens at the start of what Pact answered, not at its last line.
    lines.current.scrollTop = !open && answer.current ? answer.current.offsetTop - 12 : lines.current.scrollHeight
  }, [said.length, open])
  const form = (
    <form className="say gel" onSubmit={say}>
      <input aria-label={box} placeholder={box} value={words} onChange={(event) => (setWords(event.target.value), event.target.value && !job.on && offers.writing())} />
      <Button submit look="go" className="round" busy={busy} aria-label="Send">
        <Icon name="arrow-up" />
      </Button>
      {open && !job.on && <CallButton job={job.id} />}
    </form>
  )
  return (
    <section aria-labelledby="said">
      <h2 id="said" className="hidden">What was said</h2>
      <Card className="said">
        <div ref={lines} className="said-lines" role="region" aria-labelledby="said" tabIndex={0} onScroll={({ currentTarget: at }) => (newest.current = at.scrollHeight - at.scrollTop - at.clientHeight < 40)}>
          <ol className="chat">
            <li data-from="you">
              <span className="hidden">You asked: </span>
              <p>{job.wish}</p>
              <time>{time(job.started)}</time>
            </li>
            {said.map((message: Message) => {
              const result = message.about === "result"
              return (
                <li key={message.id} ref={result ? answer : undefined} data-from={message.from} data-result={result || undefined}>
                  <span className="hidden">{message.from === "you" ? "You" : (me?.pact ?? "Pact")}: </span>
                  {result ? (
                    <div className="chat-result">
                      <Markdown text={message.words} theirs={!!job.list} />
                    </div>
                  ) : (
                    <p>{message.words}</p>
                  )}
                  <time>{time(message.at)}</time>
                </li>
              )
            })}
          </ol>
          {open && job.chat.length === 0 && <p className="note">Tell Pact something at any time, such as “the cheaper one”.</p>}
        </div>
        <OfferLine id={job.id} />
        {form}
      </Card>
      <Problem why={why} />
      <CallSound job={job} />
    </section>
  )
}

function Seen({ job }: { job: Job }) {
  if (job.on) return ended(job.state) ? null : <p className="note">The picture of this job shows on {job.on.name}.</p>
  if (!pictured(job)) return null
  return <Live key={String(job.desktop)} job={job.id} control={job.control === "you" ? "you" : "pact"} line={job.line} turn={job.control !== "you" && <TakeOver job={job} />} still={job.picture ? <Picture address={job.picture} /> : <p className="note">The picture is on its way.</p>} />
}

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
      go(`/records/recipes/${recipe}`)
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
      <ForgetJob job={job} onDone={() => go("/records/history")} />
    </section>
  )
}

function Body({ job }: { job: Job }) {
  const me = useView("me")
  const settings = useView("settings")
  const [saving, setSaving] = useState(false)
  const [ending, setEnding] = useState(false)
  const over = ended(job.state)
  const onCall = useCallHere(`/job/${job.id}`)
  const line = useCounted(lineOf(job), job.resumes)
  const sub = (
    <div className="job-sub">
      <Chip tone={job.state === "done" ? "good" : job.state === "failed" ? "bad" : job.state === "asking" || job.state === "yours" ? "warm" : "soft"}>{STATES[job.state]}</Chip>
      <span>{over ? `${day(job.ended ?? job.started)}${job.cents !== undefined && job.currency ? `, ${written({ cents: job.cents, currency: job.currency }, me?.currency ?? "")}` : ""}` : line}</span>
      {job.part && <ForWhom part={job.part} />}
      {job.from && <FromRecipe from={job.from} />}
      {job.on && <OnMac on={job.on} />}
    </div>
  )
  const offered = job.offer && settings?.offerRecipes && !job.recipe
  return (
    <Page title={job.title || "Untitled"} sub={sub} back={over ? { to: "/records/history", words: "History" } : { to: "/", words: "Now" }} side={(!over || job.closes) && <Controls job={job} onEnd={() => setEnding(true)} />}>
      {job.control === "you" && !over && (
        <Card className="notice">
          <p>You’re in control. {me?.pact ?? "Pact"} can’t see the screen until you hand back.</p>
          {!job.on && (
            <Act data-turn="back" next="[data-turn]" look="go" icon="hand" onPress={() => send("back", { job: job.id })}>
              Hand back
            </Act>
          )}
        </Card>
      )}
      {!over && !job.on && <Friends job={job.id} />}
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
          {onCall && <CallCard call={onCall.call} within />}
          {job.promise && !over && <Proposed id={job.id} />}
          {job.questions.map((question) => (
            <Question key={question.id} question={question} level={2} inJob />
          ))}
          {job.list?.you === "asker" && <YourList list={job.list} />}
          {job.part && <YourPart job={job} />}
          <Said job={job} />
          {job.again && (
            <div className="buttons">
              <Act look="go" onPress={async () => go(`/job/${(await send("ask", { words: job.wish, after: job.id })).job}`)}>
                {job.again}
              </Act>
            </div>
          )}
          {over && (
            <section className="card why-card" aria-labelledby="why">
              <h2 id="why">Why?</h2>
              <WhyList job={job} />
            </section>
          )}
          <Seen job={job} />
        </div>
        <div className="job-side">
          <Plan plan={job.plan} goal={job.goal} />
          {!!job.using?.length && (
            <p className="note using">
              Using:{" "}
              {job.using.map((one, i) => (
                <span key={one.id}>
                  {i > 0 && ", "}
                  <Link className="link" to={one.kind === "recipe" ? `/records/recipes/${one.id}` : "/records/learnings"}>
                    {one.title}
                  </Link>
                </span>
              ))}
            </p>
          )}
          {!over && !job.list && !job.part && !job.on && <GetHelp job={job.id} />}
          {over && !job.on && <Kept job={job} />}
          {over && job.on && <p className="note">Its recording and its proof are kept on {job.on.name}.</p>}
          {over && !job.recipe && !offered && !job.on && (
            <Button icon="layers" onClick={() => setSaving(true)} hidden={job.state !== "done"}>
              Save as a recipe
            </Button>
          )}
          {job.recipe && (
            <Link className="btn plain" to={`/records/recipes/${job.recipe}`}>
              <Icon name="layers" size={18} />
              See its recipe
            </Link>
          )}
          {!over && job.why.length > 0 && (
            <section className="card why-card" aria-labelledby="why">
              <h2 id="why">Why?</h2>
              <WhyList job={job} />
            </section>
          )}
        </div>
      </div>
      {saving && <SaveRecipe job={job} onClose={() => setSaving(false)} />}
      {ending && (!over || job.closes) && <EndDialog job={job} onClose={() => setEnding(false)} />}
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
        <Link className="btn plain" to="/records/history">
          History
        </Link>
      </div>
    </Page>
  )
}

function JobSkeleton() {
  return (
    <PageSkeleton back sub>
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
  const far = farOf(id)
  const mac = useView(far ? "myMacs" : undefined)?.macs.find((one) => one.id === far!.mac)
  // A browser that is paired with the Mac that holds the job goes to that Mac itself: there it has the picture, and
  // signs its own yes.
  const hop = mac && !mac.here && mac.reach !== "away" && mac.meet !== undefined ? direct(mac.meet) : undefined
  const there = hop && far ? `/job/${far.id}` : undefined
  useEffect(() => {
    if (there) hop!(there)
  }, [there])
  const job = useView(there ? undefined : `job/${id}`)
  if (there || job === undefined) return <JobSkeleton />
  if (job === null && far) return <Missing title={`Pact can’t reach ${mac?.name ?? "that Mac"} right now`} words="Its jobs show again when it is on and within reach." />
  if (job === null) return <Missing title="That job isn’t here" words="It may have been forgotten, or the address may be wrong." />
  return <Body job={job} />
}
