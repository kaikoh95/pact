// Promises: what Pact has given its word on. Open ones with when it looked last and looks next, and those that have
// ended: kept, broken or released. One opened shows its trail, every look with what it found, and Pause, Change and Release.
import { useEffect, useRef, useState, type FormEvent } from "react"
import { written } from "../../../engine/src/money.ts"
import { clock, dated, when, type Every } from "../../../engine/src/promise.ts"
import type { Commands, PromiseLine, PromiseLook } from "../../../service/src/contract.ts"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Act, Button, Card, Chip, Problem } from "../look/button.tsx"
import { Icon } from "../look/icon.tsx"
import { FIRST, Rows, useShown } from "../look/rows.tsx"
import { Line, Pill, Row, Skeleton } from "../look/skeleton.tsx"
import { about, day } from "../look/words.ts"
import { Dialog } from "./dialog.tsx"
import { Page } from "./page.tsx"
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
const tokens = (p: PromiseLine) => `About ${about(p.used)} of ${about(p.tokens)} tokens of your AI`

/** What a look found, or why it couldn't read. It never names a price it didn't see. */
function Found({ look }: { look: PromiseLook }) {
  if (look.trouble !== undefined) return <>Couldn’t read it: {look.trouble}. Trying another way next time</>
  return <>{look.found}</>
}

/** What its chip says, if anything needs saying. */
function State({ p }: { p: PromiseLine }) {
  if (p.state === "looking") return <Chip tone="good">Looking now</Chip>
  if (p.state === "asking") return <Chip tone="warm">Needs you</Chip>
  if (p.state === "paused") return <Chip>Paused</Chip>
  if (p.news) return <Chip tone="good">News</Chip>
  if (p.last?.trouble !== undefined) return <Chip tone="warm">Couldn’t read</Chip>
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
            <span>{p.state === "paused" ? "Paused" : p.state === "asking" ? "Waiting for your answer" : p.state === "looking" ? "Looking now" : p.next ? `${upper(when(p.next.at, now))}: ${p.next.why}` : "None"}</span>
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
function Change({ p, onClose }: { p: PromiseLine; onClose: () => void }) {
  const { busy, why, run, say } = useAction()
  const [what, setWhat] = useState(p.what)
  const [tell, setTell] = useState(p.tell ?? "")
  const [by, setBy] = useState(p.by !== undefined ? local(p.by).date : "")
  const [each, setEach] = useState<Every["each"]>(p.every?.each ?? "week")
  const [weekday, setWeekday] = useState(p.every?.day ?? 1)
  const [next, setNext] = useState(p.next ? `${local(p.next.at).date}T${local(p.next.at).time}` : "")
  const [perDay, setPerDay] = useState(String(p.perDay))
  const [cap, setCap] = useState(String(Math.round(p.tokens / 1000)))
  function save(event: FormEvent) {
    event.preventDefault()
    const change: Commands["changePromise"][0] = { id: p.id }
    if (what.trim() !== p.what) change.what = what.trim()
    if (tell.trim() !== (p.tell ?? "")) change.tell = tell.trim() || null
    if (p.by !== undefined) {
      const date = new Date(`${by}T23:59:00`).getTime()
      if (Number.isNaN(date)) return say("Choose a date.")
      if (by !== local(p.by).date) change.by = date
    } else if (each !== p.every?.each || (each === "week" && weekday !== (p.every?.day ?? 1))) {
      change.every = { each, ...(each === "week" && { day: weekday }), ...(p.every?.minute !== undefined && { minute: p.every.minute }) }
    }
    const at = next ? new Date(next).getTime() : NaN
    if (next && !Number.isNaN(at) && at !== p.next?.at && Math.abs(at - (p.next?.at ?? 0)) >= 60_000) change.next = at
    if (Number(perDay) !== p.perDay) change.perDay = Number(perDay)
    if (Number(cap) * 1000 !== Math.round(p.tokens / 1000) * 1000) change.tokens = Number(cap) * 1000
    void run(() => send("changePromise", change)).then((done) => done && onClose())
  }
  return (
    <Dialog title="Change this promise" onClose={onClose}>
      <form className="promise-form" onSubmit={save}>
        <label className="labelled">
          <span>What</span>
          <input className="field" value={what} maxLength={500} onChange={(event) => setWhat(event.target.value)} />
        </label>
        {p.by !== undefined ? (
          <label className="labelled">
            <span>By when</span>
            <input className="field" type="date" value={by} onChange={(event) => setBy(event.target.value)} />
          </label>
        ) : (
          <div className="promise-pair">
            <label className="labelled">
              <span>Every</span>
              <select className="field" value={each} onChange={(event) => setEach(event.target.value as Every["each"])}>
                <option value="day">Day</option>
                <option value="week">Week</option>
                <option value="month">Month</option>
              </select>
            </label>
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
          <input className="field" value={tell} maxLength={300} placeholder="Only at the end, and once a week" onChange={(event) => setTell(event.target.value)} />
        </label>
        <label className="labelled">
          <span>Next look</span>
          <input className="field" type="datetime-local" value={next} onChange={(event) => setNext(event.target.value)} />
        </label>
        <div className="promise-pair">
          <label className="labelled">
            <span>Looks a day, at most</span>
            <input className="field" inputMode="numeric" value={perDay} onChange={(event) => setPerDay(event.target.value)} />
          </label>
          <label className="labelled">
            <span>AI use, thousand tokens</span>
            <input className="field" inputMode="numeric" value={cap} onChange={(event) => setCap(event.target.value)} />
          </label>
        </div>
        {p.budget && <p className="note">Its budget was signed when it was given and stays as it is. For another budget, release this promise and give a new one.</p>}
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
  const question = useView("now")?.asks.find((ask) => ask.job === id)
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
          {p.state === "asking" && question && (
            <Card className="notice promise-ask">
              <p>
                <b>{question.title}</b> {question.lines.join(" ")}
              </p>
              <div className="buttons">
                <Act look="go" onPress={() => send("answer", { question: question.id, yes: true })}>
                  {question.yes}
                </Act>
                <Act onPress={() => send("answer", { question: question.id, yes: false })}>{question.no}</Act>
              </div>
            </Card>
          )}
          <dl className="promise-list">
            <div>
              <dt>{p.by !== undefined ? "By when" : "How often"}</dt>
              <dd>{p.by !== undefined ? dated(p.by, now) : upper(p.rhythm ?? "")}</dd>
            </div>
            <div>
              <dt>Tell me</dt>
              <dd>{p.tell ? `At once when: ${p.tell}` : p.by !== undefined ? "At the end, and one line a week" : "Each time, and when one is missed"}</dd>
            </div>
            {p.budget && (
              <div>
                <dt>Budget</dt>
                <dd>{written(p.budget, currency)}. Anything that pays still asks you first</dd>
              </div>
            )}
            {!over(p) && (
              <div>
                <dt>Next look</dt>
                <dd>{p.state === "paused" ? "Paused" : p.state === "asking" ? "Waiting for your answer" : p.state === "looking" ? "Looking now" : p.next ? `${upper(when(p.next.at, now))}: ${p.next.why}` : "None"}</dd>
              </div>
            )}
            <div>
              <dt>Used</dt>
              <dd>
                {tokens(p)}, at most {p.perDay} {p.perDay === 1 ? "look" : "looks"} a day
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
          <h3>Every look</h3>
          {p.trail.length === 0 ? (
            <p className="note">{over(p) ? "It never looked." : "It hasn’t looked yet."}</p>
          ) : (
            <ol className="promise-trail" reversed>
              {p.trail.map((look) => (
                <TrailLook key={look.n} look={look} currency={currency} />
              ))}
            </ol>
          )}
          <Link className="link" to={`/job/${p.id}`}>
            Open its job, with the signed record
          </Link>
          {open === "change" && <Change p={p} onClose={() => setOpen(undefined)} />}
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
