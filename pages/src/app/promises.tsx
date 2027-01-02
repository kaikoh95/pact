import { NOTHING, RunPath } from "./run-path.tsx"
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react"
import { typedCents, written } from "../../../engine/src/money.ts"
import { clock, dated, when, type Every } from "../../../engine/src/promise.ts"
import type { Commands, Met, PromiseLine, PromiseLook, PromiseNote, PromiseSighting, PromiseWhole } from "../../../service/src/contract.ts"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Act, Button, Chip, Problem } from "../look/button.tsx"
import { Fold } from "../look/fold.tsx"
import { Icon } from "../look/icon.tsx"
import { FIRST, Rows, useShown } from "../look/rows.tsx"
import { Line, Pill, Row, Skeleton } from "../look/skeleton.tsx"
import { about, day } from "../look/words.ts"
import { Dialog } from "./dialog.tsx"
import { Page, PageSkeleton } from "./page.tsx"
import { byDay, short, type DayRow, type LookRow } from "./promise-days.ts"
import { OnMac } from "./now.tsx"
import { PromiseEyes } from "./room-eyes.tsx"
import { Link } from "./router.tsx"

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
const ENDED = { kept: "Kept", broken: "Broken", released: "Released" } as const
const over = (p: PromiseLine): p is PromiseLine & { state: keyof typeof ENDED } => p.state === "kept" || p.state === "broken" || p.state === "released"

const upper = (words: string) => words.charAt(0).toUpperCase() + words.slice(1)
const due = (p: PromiseLine, now: number) => (p.does && p.rhythm ? `${upper(p.rhythm)}${p.by !== undefined ? `, until ${dated(p.by, now)}` : ""}` : p.by !== undefined ? `By ${dated(p.by, now)}` : upper(p.rhythm ?? "It repeats"))
const was = (at: number) => `${day(at)} ${clock(at)}`
const on = (at: number) => { const said = day(at); return /^(Today|Yesterday|Tomorrow|Last week)$/.test(said) ? said.toLowerCase() : `on ${said}` }
const used = (p: PromiseLine) => (p.used === undefined ? undefined : `About ${about(p.used)} tokens of your AI`)
/** What is done once a day is told apart by its day. */
const shortDay = (at: number) => (/^(Today|Yesterday)$/.test(day(at)) ? day(at) : new Date(at).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }))
const nextOf = (p: PromiseLine, now: number) => (p.state === "paused" ? "Paused" : p.state === "looking" ? (p.does ? "Doing it now" : "Looking now") : p.next ? upper(when(p.next.at, now)) : "None")

function Found({ look }: { look: PromiseLook }) {
  if (look.limit) return <>Couldn’t look: {look.trouble}. Trying again at the next look</>
  if (look.trouble !== undefined) return <>Couldn’t read it: {look.trouble}. Trying another way next time</>
  return <>{look.found}</>
}

function State({ p }: { p: PromiseLine }) {
  if (p.state === "looking") return <Chip tone="good">{p.does ? "Doing it now" : "Looking now"}</Chip>
  if (p.state === "paused") return <Chip>Paused</Chip>
  if (p.news) return <Chip tone="good">News</Chip>
  if (p.last?.trouble !== undefined) return <Chip tone="warm">{p.does ? "Didn’t work" : p.last.limit ? "Couldn’t look" : "Couldn’t read"}</Chip>
  return null
}

function OpenRow({ p, uses, currency }: { p: PromiseLine; uses?: string | undefined; currency: string }) {
  const now = Date.now()
  return (
    <Link className="card promise-row" to={`/promises/${p.id}`}>
      <span className="promise-head">
        <b>{p.title}</b>
        <State p={p} />
      </span>
      {p.on && <OnMac on={p.on} />}
      {uses !== undefined && (
        <span className="promise-of">
          <Icon name="layers" size={14} />
          Uses {uses}
        </span>
      )}
      <span className="promise-due">
        {due(p, now)}
        {p.budget && `, budget ${written(p.budget, currency)}`}
      </span>
      {p.news && <span className="promise-news">{p.news.words}</span>}
      <span className="promise-facts">
        <span>
          <i>{p.does ? "Last time" : "Last look"}</i>
          {p.last ? (
            <span>
              {was(p.last.at)}: <Found look={p.last} />
            </span>
          ) : (
            <span>Not yet</span>
          )}
        </span>
        <span>
          <i>{p.does ? "Next time" : "Next look"}</i>
          <span>
            {nextOf(p, now)}
            {!p.does && p.state === "open" && p.next && `: ${p.next.why}`}
          </span>
        </span>
        {(used(p) !== undefined || p.missed > 0) && (
          <span>
            <i>{used(p) === undefined ? "Missed" : "Used"}</i>
            <span>{[used(p), p.missed > 0 && `${used(p) === undefined ? "" : "Missed "}${p.missed} ${p.does ? (p.missed === 1 ? "time" : "times") : p.missed === 1 ? "look" : "looks"}`].filter(Boolean).join(". ")}</span>
          </span>
        )}
      </span>
    </Link>
  )
}

/** Those that use another stand under it, as long as that one is open too. */
function families(open: PromiseLine[]): { id: string; p: PromiseLine; kids: PromiseLine[] }[] {
  const here = new Set(open.map((p) => p.id))
  return open.filter((p) => p.from === undefined || !here.has(p.from)).map((p) => ({ id: p.id, p, kids: open.filter((one) => one.from === p.id) }))
}

const local = (at: number) => {
  const d = new Date(at), two = (n: number) => String(n).padStart(2, "0")
  return { date: `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`, time: `${two(d.getHours())}:${two(d.getMinutes())}` }
}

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
      const cents = budget.trim() ? typedCents(budget, currency) : null
      if (cents === undefined) return say("Write the budget as an amount, such as 200. Leave it empty for none.")
      change.budgetCents = cents
    }
    if (what.trim() !== p.what) change.what = what.trim()
    if (tell.trim() !== (p.tell ?? "")) change.tell = tell.trim() || null
    if (p.by !== undefined) {
      const date = new Date(`${by}T23:59:00`).getTime()
      if (!by && p.every) change.by = null
      else if (Number.isNaN(date)) return say("Choose a date.")
      else if (by !== local(p.by).date) change.by = date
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
          <input className="field" value={what} onChange={(event) => setWhat(event.target.value)} />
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
          <input className="field" value={tell} placeholder="Only at the end, and once a week" onChange={(event) => setTell(event.target.value)} />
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

function LookFold({ row: { look, said }, currency, under, does, met }: { row: LookRow; currency: string; met: Met[] | undefined; under?: true; does?: boolean | undefined }) {
  const bad = look.trouble !== undefined
  return (
    <Fold
      name={
        <>
          <span className="fold-time">{does ? shortDay(look.at) : clock(look.at)}</span>
          <span className="fold-found">{look.price && !bad ? `${short(look.price, currency)}${look.where && !under ? ` ${look.where}` : ""}` : bad ? look.trouble : look.found}</span>
        </>
      }
      end={said && (said.tone ? <Chip tone={said.tone}>{said.words}</Chip> : said.words)}
    >
      <p>
        <Found look={look} />
      </p>
      {does && <p className="note">At {clock(look.at)}</p>}
      {look.price && !bad && (
        <p className="note">
          {written(look.price, currency)}
          {look.where && ` at ${look.where}`}
        </p>
      )}
      {look.missed !== undefined && (
        <p className="note">
          Missed {look.missed} before this one, while the Mac was asleep or off
        </p>
      )}
      {look.told && <p className="note">Told you</p>}
      {look.path && (look.path.length ? <RunPath path={look.path} met={met ?? []} /> : <p className="note">{NOTHING}</p>)}
    </Fold>
  )
}

function Day({ day: { at, looks, range, missed }, currency, does, met }: { day: DayRow; currency: string; does: boolean; met: Met[] | undefined }) {
  const [many, more] = useShown()
  const one = does ? "time" : "look"
  return (
    <Fold
      name={
        <span className="fold-found">
          <b>{new Date(at).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}</b>{" "}
          <span className="note">
            {looks.length} {looks.length === 1 ? one : `${one}s`}
          </span>
        </span>
      }
      end={missed > 0 ? <Chip tone="warm">{missed} missed</Chip> : range}
    >
      <Rows items={looks.slice(0, many)} total={looks.length} more={more} scroll label="Looks of this day" className="folds" tall={48}>
        {(row) => <LookFold row={row} currency={currency} met={met} under />}
      </Rows>
    </Fold>
  )
}

function Trail({ p, currency }: { p: PromiseWhole; currency: string }) {
  const { newest, days } = useMemo(() => byDay(p.trail, currency, p.does), [p.trail, currency, p.does])
  const [many, more] = useShown()
  return (
    <section className="panel gel" aria-labelledby="promise-looks">
      <h2 id="promise-looks">{p.does ? "Latest" : "Latest looks"}</h2>
      {newest.length === 0 && <p className="note">{p.does ? (over(p) ? "It never did it." : "Not done yet.") : over(p) ? "It never looked." : "It hasn’t looked yet."}</p>}
      {newest.length > 0 && (
        <ol className="folds" data-under>
          {newest.map((row) => (
            <li key={row.id}>
              <LookFold row={row} currency={currency} met={p.met} does={p.does} />
            </li>
          ))}
        </ol>
      )}
      {days.length > 0 && (
        <>
          <h2 id="promise-earlier">Earlier</h2>
          <Rows items={days.slice(0, many)} total={days.length} more={more} scroll label="Earlier days" className="folds" tall={48}>
            {(day) => <Day day={day} currency={currency} met={p.met} does={!!p.does} />}
          </Rows>
        </>
      )}
    </section>
  )
}

function Notes({ list }: { list: PromiseNote[] }) {
  return (
    <ol className="promise-trail">
      {[...list].reverse().map((note) => (
        <li key={`${note.at} ${note.words}`} data-note={note.by}>
          <span className="promise-when">
            <b>{note.by === "you" ? "You" : note.by === "room" ? "Room" : note.by === "tip" ? "Tip" : "Pact"}</b>
            <span>{was(note.at)}</span>
          </span>
          <span className="promise-found">{note.words}</span>
        </li>
      ))}
    </ol>
  )
}

function Sightings({ list, currency }: { list: PromiseSighting[]; currency: string }) {
  return (
    <ol className="promise-trail">
      {[...list].reverse().map((seen) => (
        <li key={`${seen.at} ${seen.job}`}>
          <span className="promise-when">
            <b>Seen</b>
            <span>{was(seen.at)}</span>
          </span>
          <span className="promise-found">
            <span>{seen.found}</span>
            <span className="note">
              {seen.price && written(seen.price, currency)}
              {seen.price && seen.where && " at "}
              {seen.where}
              {(seen.price || seen.where) && ". "}
              While doing: {seen.title}
            </span>
          </span>
          {seen.told && <Chip tone="good">Told you</Chip>}
        </li>
      ))}
    </ol>
  )
}

/** What Pact would do as well, at its own times. It is a promise only once they say yes. */
export function Proposed({ id }: { id: string }) {
  const added = useView(`promise/${id}`)?.proposed
  const { busy, why, run } = useAction()
  if (!added) return null
  const here = clock(added.first)
  const answer = (yes: boolean) => void run(() => send("addPromise", { id, yes }))
  return (
    <div className="ask" role="group" aria-label="Add this promise?">
      <h2 className="ask-title">Add this promise?</h2>
      <p className="ask-line">{added.sentence}</p>
      {here !== added.clock && (
        <p className="ask-line">
          {added.clock} on your Mac is {here} where you are.
        </p>
      )}
      <Problem why={why} />
      <div className="ask-buttons">
        <Button disabled={busy} onClick={() => answer(false)}>
          Not now
        </Button>
        <Button look="go" busy={busy} onClick={() => answer(true)}>
          Add promise
        </Button>
      </div>
    </div>
  )
}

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
        <input aria-label="Tell Pact what should change" placeholder="Change it in your words" value={words} onChange={(event) => setWords(event.target.value)} />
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

function PromisePage({ id }: { id: string }) {
  const p = useView(`promise/${id}`)
  const currency = useView("me")?.currency ?? "USD"
  const [open, setOpen] = useState<"change" | "release">()
  const now = Date.now()
  const news = p?.news?.at
  const back = { to: "/promises", words: "All promises" }
  useEffect(() => {
    if (news !== undefined) void send("changePromise", { id, seen: true }).catch(() => {})
  }, [id, news])
  if (p === undefined) {
    return (
      <PageSkeleton back>
        <div className="promise-page">
          <section className="panel gel">
            <Line w="90%" />
            <Line w="60%" />
            <Row />
            <Row />
            <div className="buttons">
              <Pill w="7em" />
              <Pill w="7em" />
              <Pill w="7em" />
            </div>
          </section>
          <section className="panel gel">
            <Line w="8em" />
            <Row />
            <Row />
            <Row />
          </section>
        </div>
      </PageSkeleton>
    )
  }
  if (p === null) {
    return (
      <Page title="Promise" back={back}>
        <p>That promise isn’t here any more.</p>
      </Page>
    )
  }
  const yours = p.notes?.filter((note) => note.by === "you") ?? [], others = p.notes?.filter((note) => note.by !== "you") ?? []
  return (
    <Page title={p.title} back={back}>
      <div className="promise-page">
        <div>
          <section className="panel gel" aria-label="The promise">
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
              {p.about && (
                <div>
                  <dt>Uses</dt>
                  <dd>
                    <Link className="link" to={`/promises/${p.about.id}`}>
                      {p.about.title}
                    </Link>
                  </dd>
                </div>
              )}
              {p.lowest?.price && (
                <div>
                  <dt>Lowest seen</dt>
                  <dd>
                    {written(p.lowest.price, currency)}
                    {p.lowest.where && ` at ${p.lowest.where}`}, {on(p.lowest.at)}
                  </dd>
                </div>
              )}
              {!over(p) && (
                <div>
                  <dt>{p.does ? "Next time" : "Next look"}</dt>
                  <dd>
                    {nextOf(p, now)}
                    {p.does && p.state === "open" && p.next?.clock !== undefined && p.next.clock !== clock(p.next.at) && <span className="note"> ({p.next.clock} on your Mac)</span>}
                  </dd>
                </div>
              )}
              {!p.does && (
                <div>
                  <dt>Tell me</dt>
                  <dd>{p.tell ? `At once when: ${p.tell}` : p.by !== undefined ? "At the end, and one line a week" : "Each time, and when one is missed"}</dd>
                </div>
              )}
              {p.sends && (
                <div>
                  <dt>Messages</dt>
                  <dd>To {p.sends.join(", ")}: go without asking</dd>
                </div>
              )}
              {p.budget && (
                <div>
                  <dt>Budget</dt>
                  <dd>
                    {written(p.budget, currency)}. Anything that pays still asks you first{p.room !== undefined && ", and then the room"}
                  </dd>
                </div>
              )}
              {used(p) !== undefined && (
                <div>
                  <dt>Used</dt>
                  <dd>{used(p)}</dd>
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
                {p.sends && <Act onPress={() => send("changePromise", { id, askAgain: true })}>Ask me again</Act>}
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
          </section>
          <Proposed id={id} />
          {p.linked && (
            <section aria-labelledby="promise-linked">
              <h2 id="promise-linked">Uses what this finds</h2>
              <ul className="history-rows">
                {p.linked.map((one) => (
                  <li key={one.id}>
                    <OpenRow p={one} currency={currency} />
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section className="panel gel promise-more" aria-label="More about it">
            <ul className="folds">
              {yours.length > 0 && (
                <li>
                  <Fold name={<Counted words="Your changes" n={yours.length} />}>
                    <Notes list={yours} />
                  </Fold>
                </li>
              )}
              {others.length > 0 && (
                <li>
                  <Fold name={<Counted words="Notes and tips" n={others.length} />}>
                    <Notes list={others} />
                  </Fold>
                </li>
              )}
              {!!p.seen?.length && (
                <li>
                  <Fold name={<Counted words="Seen along the way" n={p.seen.length} />}>
                    <Sightings list={p.seen} currency={currency} />
                  </Fold>
                </li>
              )}
              {!over(p) && p.state !== "paused" && !p.does && <PromiseEyes id={p.id} />}
              <li>
                <Link className="fold" to={`/job/${p.id}`}>
                  <b>Its job, with the signed record</b>
                  <span className="fold-end" />
                  <Icon name="chevron-right" size={18} />
                </Link>
              </li>
            </ul>
          </section>
        </div>
        <Trail p={p} currency={currency} />
      </div>
      {open === "change" && <Change p={p} currency={currency} onClose={() => setOpen(undefined)} />}
      {open === "release" && <Release p={p} onClose={() => setOpen(undefined)} />}
    </Page>
  )
}

const Counted = ({ words, n }: { words: string; n: number }) => (
  <span>
    <b>{words}</b> <span className="note">{n}</span>
  </span>
)

export function Promises({ picked }: { picked?: string | undefined }) {
  return picked ? <PromisePage key={picked} id={picked} /> : <AllPromises />
}

function AllPromises() {
  const all = useView("promises")
  const currency = useView("me")?.currency ?? "USD"
  const [many, more] = useShown()
  const sent = useView(all && all.done > 0 ? `promises/${many}` : undefined)
  const last = useRef(sent)
  if (sent) last.current = sent
  const done = sent ?? last.current
  const [opened, moreOpen] = useShown()
  const open = families(all?.open ?? [])
  const empty = all && all.open.length === 0 && all.done === 0

  return (
    <Page title="Promises">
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
        <div className="promises promise-links">
          <div className="history-list">
            <h2 id="promises-open">Open</h2>
            {all.open.length === 0 ? (
              <p className="note">Nothing is open. Pact has no word to keep just now.</p>
            ) : (
              <Rows items={open.slice(0, opened)} total={open.length} more={moreOpen} scroll label="Open" className="history-rows" tall={170}>
                {({ p, kids }) => (
                  <>
                    <OpenRow p={p} currency={currency} />
                    {kids.length > 0 && (
                      <ul className="promise-kids">
                        {kids.map((kid) => (
                          <li key={kid.id}>
                            <OpenRow p={kid} uses={p.title} currency={currency} />
                          </li>
                        ))}
                      </ul>
                    )}
                  </>
                )}
              </Rows>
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
                  <Link className="card history-row" to={`/promises/${p.id}`}>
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
        </div>
      )}
    </Page>
  )
}
