// Promises: what Pact has given its word on. Open ones with when it looked last and looks next, and those that have
// ended: kept, broken or released. One opened shows its trail, every look with what it found, and Pause, Change and Release.
// It is steered as a job is: what its person writes in the box changes its parts, the budget too, or goes to its next look.
import { limits } from "../../../engine/src/limits.ts"
import { useEffect, useRef, useState, type FormEvent } from "react"
import { typedCents, written } from "../../../engine/src/money.ts"
import { clock, dated, when, type Every } from "../../../engine/src/promise.ts"
import type { Commands, PromiseLine, PromiseLook, PromiseNote, PromiseSighting, PromiseWhole } from "../../../service/src/contract.ts"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Act, Button, Chip, Problem } from "../look/button.tsx"
import { Icon } from "../look/icon.tsx"
import { FIRST, Rows, useShown } from "../look/rows.tsx"
import { Line, Pill, Row, Skeleton } from "../look/skeleton.tsx"
import { about, day } from "../look/words.ts"
import { Dialog } from "./dialog.tsx"
import { Page } from "./page.tsx"
import { PromiseEyes } from "./room-eyes.tsx"
import { Link, usePath } from "./router.tsx"

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
const ENDED = { kept: "Kept", broken: "Broken", released: "Released" } as const
const over = (p: PromiseLine): p is PromiseLine & { state: keyof typeof ENDED } => p.state === "kept" || p.state === "broken" || p.state === "released"

const upper = (words: string) => words.charAt(0).toUpperCase() + words.slice(1)
/** "By 15 January", or "Every Monday" for a routine. */
const due = (p: PromiseLine, now: number) => (p.by !== undefined ? `By ${dated(p.by, now)}` : upper(p.rhythm ?? "It repeats"))
/** "Today 9:02", for something that has been. */
const was = (at: number) => `${day(at)} ${clock(at)}`
/** "yesterday", "on Tuesday", "on 3 December": a day inside a sentence. */
const on = (at: number) => { const said = day(at); return /^(Today|Yesterday|Tomorrow|Last week)$/.test(said) ? said.toLowerCase() : `on ${said}` }
const tokens = (p: PromiseLine) => `About ${about(p.used)} tokens of your AI`

/** What a look found, or why it couldn't read. It never names a price it didn't see. */
function Found({ look }: { look: PromiseLook }) {
  if (look.limit) return <>Couldn’t look: {look.trouble}. Trying again at the next look</>
  if (look.trouble !== undefined) return <>Couldn’t read it: {look.trouble}. Trying another way next time</>
  return <>{look.found}</>
}

/** What its chip says, if anything needs saying. */
function State({ p }: { p: PromiseLine }) {
  if (p.state === "looking") return <Chip tone="good">Looking now</Chip>
  if (p.state === "paused") return <Chip>Paused</Chip>
  if (p.news) return <Chip tone="good">News</Chip>
  if (p.last?.trouble !== undefined) return <Chip tone="warm">{p.last.limit ? "Couldn’t look" : "Couldn’t read"}</Chip>
  return null
}

/** One open promise in the list: what, by when, the last look, the next one and why, and what it has used. */
function OpenRow({ p, current, currency }: { p: PromiseLine; current: boolean; currency: string }) {
  const now = Date.now()
  return (
    <li>
      <Link className="card promise-row" to={`/promises/${p.id}`} aria-current={current ? "true" : undefined}>
        <span className="promise-head">
          <b>{p.title}</b>
          <State p={p} />
        </span>
        <span className="promise-due">
          {due(p, now)}
          {p.budget && `, budget ${written(p.budget, currency)}`}
        </span>
        {p.news && <span className="promise-news">{p.news.words}</span>}
        <span className="promise-facts">
          <span>
            <i>Last look</i>
            {p.last ? (
              <span>
                {was(p.last.at)}: <Found look={p.last} />
              </span>
            ) : (
              <span>Not yet</span>
            )}
          </span>
          <span>
            <i>Next look</i>
            <span>{p.state === "paused" ? "Paused" : p.state === "looking" ? "Looking now" : p.next ? `${upper(when(p.next.at, now))}: ${p.next.why}` : "None"}</span>
          </span>
          <span>
            <i>Used</i>
            <span>
              {tokens(p)}
              {p.missed > 0 && `. Missed ${p.missed} ${p.missed === 1 ? "look" : "looks"}`}
            </span>
          </span>
        </span>
      </Link>
    </li>
  )
}

const local = (at: number) => {
  const d = new Date(at), two = (n: number) => String(n).padStart(2, "0")
  return { date: `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`, time: `${two(d.getHours())}:${two(d.getMinutes())}` }
}

/** Any part can be changed. Only what was changed is sent. */
function Change({ p, currency, onClose }: { p: PromiseLine; currency: string; onClose: () => void }) {
  const { busy, why, run, say } = useAction()
  const [what, setWhat] = useState(p.what)
  const [tell, setTell] = useState(p.tell ?? "")
  const [by, setBy] = useState(p.by !== undefined ? local(p.by).date : "")
  const [each, setEach] = useState<Every["each"]>(p.every?.each ?? "week")
  const [weekday, setWeekday] = useState(p.every?.day ?? 1)
  const [next, setNext] = useState(p.next ? `${local(p.next.at).date}T${local(p.next.at).time}` : "")
  const [n, setN] = useState(String(p.every?.n ?? 1))
  const had = p.budget ? String(p.budget.cents / 100) : ""
  const [budget, setBudget] = useState(had)
  function save(event: FormEvent) {
    event.preventDefault()
    const change: Commands["changePromise"][0] = { id: p.id }
    if (budget.trim() !== had) {
      // signed by them as a fresh grant: the one it was given with stays in the record as it was
      const cents = budget.trim() ? typedCents(budget, currency) : null
      if (cents === undefined) return say("Write the budget as an amount, such as 200. Leave it empty for none.")
      change.budgetCents = cents
    }
    if (what.trim() !== p.what) change.what = what.trim()
    if (tell.trim() !== (p.tell ?? "")) change.tell = tell.trim() || null
    if (p.by !== undefined) {
      const date = new Date(`${by}T23:59:00`).getTime()
      if (Number.isNaN(date)) return say("Choose a date.")
      if (by !== local(p.by).date) change.by = date
    }
    if (p.every) {
      const fine = each === "minute" || each === "hour", many = Number(n)
      if (fine && !(Number.isSafeInteger(many) && many >= 1)) return say("Write how many, such as 1 or 10.")
      if (each !== p.every.each || (fine && many !== (p.every.n ?? 1)) || (each === "week" && weekday !== (p.every.day ?? 1))) {
        change.every = fine ? { each, ...(many > 1 && { n: many }) } : { each, ...(each === "week" && { day: weekday }), ...(p.every.minute !== undefined && { minute: p.every.minute }) }
      }
    }
    const at = next ? new Date(next).getTime() : NaN
    if (next && !Number.isNaN(at) && at !== p.next?.at && Math.abs(at - (p.next?.at ?? 0)) >= 60_000) change.next = at
    void run(() => send("changePromise", change)).then((done) => done && onClose())
  }
  return (
    <Dialog title="Change this promise" onClose={onClose}>
      <form className="promise-form" onSubmit={save}>
        <label className="labelled">
          <span>What</span>
          <input className="field" value={what} maxLength={limits.promise.whatLetters} onChange={(event) => setWhat(event.target.value)} />
        </label>
        {p.by !== undefined && (
          <label className="labelled">
            <span>By when</span>
            <input className="field" type="date" value={by} onChange={(event) => setBy(event.target.value)} />
          </label>
        )}
        {p.every && (
          <div className="promise-pair">
            <label className="labelled">
              <span>Every</span>
              <select className="field" value={each} onChange={(event) => setEach(event.target.value as Every["each"])}>
                <option value="minute">Minutes</option>
                <option value="hour">Hours</option>
                <option value="day">Day</option>
                <option value="week">Week</option>
                <option value="month">Month</option>
              </select>
            </label>
            {(each === "minute" || each === "hour") && (
              <label className="labelled">
                <span>How many</span>
                <input className="field" inputMode="numeric" value={n} onChange={(event) => setN(event.target.value)} />
              </label>
            )}
            {each === "week" && (
              <label className="labelled">
                <span>On</span>
                <select className="field" value={weekday} onChange={(event) => setWeekday(Number(event.target.value))}>
                  {DAYS.map((name, n) => (
                    <option key={name} value={n}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}
        <label className="labelled">
          <span>Tell me at once when</span>
          <input className="field" value={tell} maxLength={limits.promise.tellLetters} placeholder="Only at the end, and once a week" onChange={(event) => setTell(event.target.value)} />
        </label>
        <label className="labelled">
          <span>Next look</span>
          <input className="field" type="datetime-local" value={next} onChange={(event) => setNext(event.target.value)} />
        </label>
        <label className="labelled">
          <span>Budget</span>
          <input className="field" inputMode="decimal" value={budget} placeholder="None" onChange={(event) => setBudget(event.target.value)} />
        </label>
        <p className="note">The most it may spend, in {currency}. Anything that pays still asks you first.</p>
        <Problem why={why} />
        <div className="buttons end">
          <Button onClick={onClose}>Cancel</Button>
          <Button look="go" submit busy={busy}>
            Save
          </Button>
        </div>
      </form>
    </Dialog>
  )
}

function Release({ p, onClose }: { p: PromiseLine; onClose: () => void }) {
  const { busy, why, run } = useAction()
  return (
    <Dialog title="Release this promise?" onClose={onClose}>
      <p>Pact stops looking. The record says that you released it, and keeps every look it did.</p>
      <Problem why={why} />
      <div className="buttons end">
        <Button onClick={onClose}>Cancel</Button>
        <Button look="danger" busy={busy} onClick={() => void run(() => send("changePromise", { id: p.id, release: true })).then((done) => done && onClose())}>
          Release
        </Button>
      </div>
    </Dialog>
  )
}

/** One look in the trail: when, what it found, where and for how much, and what went wrong if something did. */
function TrailLook({ look, currency }: { look: PromiseLook; currency: string }) {
  return (
    <li data-trouble={look.trouble !== undefined || undefined}>
      <span className="promise-when">
        <b>Look {look.n}</b>
        <span>{was(look.at)}</span>
      </span>
      <span className="promise-found">
        <span>
          <Found look={look} />
        </span>
        {(look.price || look.where) && look.trouble === undefined && (
          <span className="note">
            {look.price && written(look.price, currency)}
            {look.price && look.where && " at "}
            {look.where}
          </span>
        )}
        {look.missed !== undefined && (
          <span className="note">
            Missed {look.missed} {look.missed === 1 ? "look" : "looks"} before this one, while the Mac was asleep or off
          </span>
        )}
      </span>
      {look.told && <Chip tone="good">Told you</Chip>}
    </li>
  )
}

/** One line of the trail that is no look: a part they changed, words for the next look, or what the room said. */
function TrailNote({ note }: { note: PromiseNote }) {
  return (
    <li data-note={note.by}>
      <span className="promise-when">
        <b>{note.by === "you" ? "You" : note.by === "room" ? "Room" : note.by === "tip" ? "Tip" : "Pact"}</b>
        <span>{was(note.at)}</span>
      </span>
      <span className="promise-found">
        <span>{note.words}</span>
      </span>
    </li>
  )
}

/** What another job of theirs saw of it along the way: no look, so it has no number. It names the job that saw it. */
function TrailSeen({ seen, currency }: { seen: PromiseSighting; currency: string }) {
  return (
    <li data-seen>
      <span className="promise-when">
        <b>Seen along the way</b>
        <span>{was(seen.at)}</span>
      </span>
      <span className="promise-found">
        <span>{seen.found}</span>
        {(seen.price || seen.where) && (
          <span className="note">
            {seen.price && written(seen.price, currency)}
            {seen.price && seen.where && " at "}
            {seen.where}
          </span>
        )}
        <span className="note">Seen while doing: {seen.title}</span>
      </span>
      {seen.told && <Chip tone="good">Told you</Chip>}
    </li>
  )
}

/** Looks, what happened between them and what was seen along the way, the newest first. */
const trailOf = (p: PromiseWhole): ({ look: PromiseLook } | { note: PromiseNote } | { seen: PromiseSighting })[] =>
  [...p.trail.map((look) => ({ look, at: look.at })), ...(p.notes ?? []).map((note) => ({ note, at: note.at })), ...(p.seen ?? []).map((seen) => ({ seen, at: seen.at }))].sort((a, b) => b.at - a.at)

/** The box a promise is steered with, as a job is: what should change, in their own words. What their words change of
 *  its parts shows in its sentence and trail above and below. What Pact couldn't read, it asks back here. */
function Steer({ p }: { p: PromiseWhole }) {
  const [words, setWords] = useState("")
  const [done, setDone] = useState<string>()
  const { busy, why, run } = useAction()
  function steer(event: FormEvent) {
    event.preventDefault()
    const said = words.trim()
    if (!said) return
    setDone(undefined)
    void run(async () => {
      const got = await send("steerPromise", { id: p.id, words: said })
      setWords("")
      setDone(got.ask ? undefined : got.changed.length ? `${got.changed.join(". ")}.` : undefined)
    })
  }
  return (
    <div className="promise-steer">
      <form className="say gel" onSubmit={steer}>
        <input aria-label="Tell Pact what should change" placeholder="Change it in your words, such as “make it under $200”" value={words} maxLength={limits.promise.sayLetters} onChange={(event) => setWords(event.target.value)} />
        <Button submit look="go" className="round" busy={busy} aria-label="Send">
          <Icon name="arrow-up" />
        </Button>
      </form>
      {busy && (
        <p className="note" role="status">
          Reading what should change
        </p>
      )}
      {!busy && p.asked && (
        <p className="promise-ended promise-asked" data-state="released" role="status">
          <Icon name="message-circle" size={18} />
          <span>
            <b>Nothing changed yet.</b> {p.asked.words}
          </span>
        </p>
      )}
      {!busy && !p.asked && done && (
        <p className="note" role="status">
          {done}
        </p>
      )}
      <Problem why={why} />
    </div>
  )
}

function PickedSkeleton() {
  return (
    <Skeleton>
      <h2>
        <Line w="9em" />
      </h2>
      <Line w="90%" />
      <Line w="60%" />
      <div className="buttons">
        <Pill w="calc(33% - 7px)" />
        <Pill w="calc(33% - 7px)" />
        <Pill w="calc(33% - 7px)" />
      </div>
      <Row />
      <Row />
    </Skeleton>
  )
}

/** One promise: its word, how it stands, what to do with it, and its trail. */
function Picked({ id, currency }: { id: string; currency: string }) {
  const p = useView(`promise/${id}`)
  const [open, setOpen] = useState<"change" | "release">()
  const now = Date.now()
  // reading it is seeing its news
  const news = p?.news?.at
  useEffect(() => {
    if (news !== undefined) void send("changePromise", { id, seen: true }).catch(() => {})
  }, [id, news])
  return (
    <section className="history-why promise-one panel gel" aria-labelledby="promise-title">
      {p === undefined && <PickedSkeleton />}
      {p === null && (
        <>
          <h2 id="promise-title">Promise</h2>
          <p>That promise isn’t here any more.</p>
        </>
      )}
      {p && (
        <>
          <h2 id="promise-title">{p.title}</h2>
          <p className="promise-word">{p.sentence}</p>
          {over(p) && (
            <p className="promise-ended" data-state={p.state}>
              <Icon name={p.state === "kept" ? "check" : p.state === "broken" ? "triangle-alert" : "square"} size={18} />
              <span>
                <b>
                  {ENDED[p.state]} {p.ended && on(p.ended.at)}.
                </b>{" "}
                {p.ended?.why}
              </span>
            </p>
          )}
          {p.news && !over(p) && (
            <p className="promise-ended" data-state="kept">
              <Icon name="info" size={18} />
              <span>{p.news.words}</span>
            </p>
          )}
          <dl className="promise-list">
            {p.by !== undefined && (
              <div>
                <dt>By when</dt>
                <dd>{dated(p.by, now)}</dd>
              </div>
            )}
            {p.rhythm && (
              <div>
                <dt>How often</dt>
                <dd>{upper(p.rhythm)}</dd>
              </div>
            )}
            <div>
              <dt>Tell me</dt>
              <dd>{p.tell ? `At once when: ${p.tell}` : p.by !== undefined ? "At the end, and one line a week" : "Each time, and when one is missed"}</dd>
            </div>
            {p.budget && (
              <div>
                <dt>Budget</dt>
                <dd>
                  {written(p.budget, currency)}. Anything that pays still asks you first{p.room !== undefined && ", and then the room"}
                </dd>
              </div>
            )}
            {!over(p) && (
              <div>
                <dt>Next look</dt>
                <dd>{p.state === "paused" ? "Paused" : p.state === "looking" ? "Looking now" : p.next ? `${upper(when(p.next.at, now))}: ${p.next.why}` : "None"}</dd>
              </div>
            )}
            <div>
              <dt>Used</dt>
              <dd>
                {tokens(p)}
              </dd>
            </div>
            {p.lowest?.price && (
              <div>
                <dt>Lowest seen</dt>
                <dd>
                  {written(p.lowest.price, currency)}
                  {p.lowest.where && ` at ${p.lowest.where}`}, {on(p.lowest.at)}
                </dd>
              </div>
            )}
          </dl>
          {!over(p) && (
            <div className="buttons">
              <Act icon={p.state === "paused" ? "play" : "pause"} onPress={() => send("changePromise", { id, pause: p.state !== "paused" })}>
                {p.state === "paused" ? "Resume" : "Pause"}
              </Act>
              <Button icon="pencil" onClick={() => setOpen("change")}>
                Change
              </Button>
              <Button look="danger" onClick={() => setOpen("release")}>
                Release
              </Button>
            </div>
          )}
          {!over(p) && <Steer p={p} />}
          {!over(p) && p.asking && (
            <p className="promise-ended" data-state="kept">
              <Icon name="users" size={18} />
              <span>
                It asks the room before it buys.{" "}
                <Link className="link" to={`/room/${p.asking}`}>
                  Open the shared job
                </Link>
              </span>
            </p>
          )}
          {!over(p) && p.state !== "paused" && <PromiseEyes id={p.id} />}
          <h3>Its trail</h3>
          {p.trail.length === 0 && <p className="note">{over(p) ? "It never looked." : "It hasn’t looked yet."}</p>}
          {trailOf(p).length > 0 && (
            <ol className="promise-trail">
              {trailOf(p).map((one) =>
                "look" in one ? <TrailLook key={`look ${one.look.n}`} look={one.look} currency={currency} /> : "seen" in one ? <TrailSeen key={`seen ${one.seen.at} ${one.seen.job}`} seen={one.seen} currency={currency} /> : <TrailNote key={`note ${one.note.at} ${one.note.words}`} note={one.note} />,
              )}
            </ol>
          )}
          <Link className="link" to={`/job/${p.id}`}>
            Open its job, with the signed record
          </Link>
          {open === "change" && <Change p={p} currency={currency} onClose={() => setOpen(undefined)} />}
          {open === "release" && <Release p={p} onClose={() => setOpen(undefined)} />}
        </>
      )}
    </section>
  )
}

/** picked: the promise that is open. Without it, the one the address names. */
export function Promises({ picked: given }: { picked?: string | undefined }) {
  const [, , inPath] = usePath().split("/")
  const picked = given ?? (inPath || undefined)
  const all = useView("promises")
  const currency = useView("me")?.currency ?? "USD"
  const [many, more] = useShown()
  const sent = useView(all && all.done > 0 ? `promises/${many}` : undefined)
  const last = useRef(sent)
  if (sent) last.current = sent
  const done = sent ?? last.current
  const wide = typeof matchMedia === "undefined" || !matchMedia("(max-width: 62em)").matches
  const shown = picked ?? (wide ? all?.open[0]?.id ?? done?.list[0]?.id : undefined)
  const empty = all && all.open.length === 0 && all.done === 0

  return (
    <Page wide title="Promises" back={picked ? { to: "/promises", words: "All promises" } : undefined}>
      {!all && (
        <Skeleton>
          <div className="history">
            <div className="history-list">
              {Array.from({ length: FIRST }, (_, i) => (
                <div key={i} className="card history-row">
                  <Row mark={38} />
                </div>
              ))}
            </div>
          </div>
        </Skeleton>
      )}
      {empty && (
        <div className="empty">
          <Icon name="calendar" size={32} />
          <p>No promises yet. Ask for something that takes time, such as “tell me when the price drops under $150” or “every Monday”, and Pact gives its word here.</p>
          <Link className="btn go" to="/">
            Go to Now
          </Link>
        </div>
      )}
      {all && !empty && (
        <div className="history promises" data-picked={picked ? true : undefined}>
          <div className="history-list">
            <h2 id="promises-open">Open</h2>
            {all.open.length === 0 ? (
              <p className="note">Nothing is open. Pact has no word to keep just now.</p>
            ) : (
              <ul className="history-rows" aria-labelledby="promises-open">
                {all.open.map((p) => (
                  <OpenRow key={p.id} p={p} current={p.id === shown} currency={currency} />
                ))}
              </ul>
            )}
            {all.done > 0 && <h2 id="promises-done">Done</h2>}
            {all.done > 0 && !done && (
              <Skeleton>
                <div className="card history-row">
                  <Row mark={38} />
                </div>
              </Skeleton>
            )}
            {done && done.total > 0 && (
              <Rows items={done.list} total={done.total} more={more} label="Done" className="history-rows" tall={74}>
                {(p) => (
                  <Link className="card history-row" to={`/promises/${p.id}`} aria-current={p.id === shown ? "true" : undefined}>
                    <span className="outcome" data-state={p.state === "kept" ? "done" : p.state === "broken" ? "failed" : "stopped"}>
                      <Icon name={p.state === "kept" ? "check" : p.state === "broken" ? "triangle-alert" : "square"} />
                    </span>
                    <span className="row-words">
                      <b>{p.title}</b>
                      <span>
                        {over(p) && ENDED[p.state]}
                        {p.ended && ` ${on(p.ended.at)}`}
                        {p.state === "broken" && p.ended && `. ${p.ended.why}`}
                      </span>
                    </span>
                  </Link>
                )}
              </Rows>
            )}
          </div>
          {shown && <Picked key={shown} id={shown} currency={currency} />}
        </div>
      )}
    </Page>
  )
}
