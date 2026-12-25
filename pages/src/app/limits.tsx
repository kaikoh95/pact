import { useEffect, useState, type FormEvent } from "react"
import { asks } from "../../../engine/src/asks.ts"
import { typedCents, written } from "../../../engine/src/money.ts"
import type { Views } from "../../../service/src/contract.ts"
import type { Limits as Set_ } from "../../../engine/src/types.ts"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Button, Card, Chip, Problem } from "../look/button.tsx"
import { Line, Pill, Round, Skeleton } from "../look/skeleton.tsx"
import { Icon } from "../look/icon.tsx"
import { day, time, understood } from "../look/words.ts"
import { Remove } from "./browsers.tsx"
import { Pair } from "./pair.tsx"
import { Page, PanelSkeleton } from "./page.tsx"
import { Link } from "./router.tsx"

type Mine = Views["limits"]

const HOW = "Write an amount, such as 30 or 12.50."

function Amount({ name, field, limits }: { name: string; field: "freeCents" | "oneCents" | "monthCents"; limits: Mine }) {
  const [words, setWords] = useState<string>()
  const { busy, why, run, say } = useAction()
  function save(event: FormEvent) {
    event.preventDefault()
    const amount = typedCents(words ?? "", limits.currency)
    if (amount === undefined) return say(HOW)
    void run(async () => (await send("limits", { [field]: amount }), setWords(undefined)))
  }
  function leave() {
    const amount = understood(words ?? "", limits.currency)
    if (amount !== undefined) setWords(amount)
    else if (words?.trim()) say(HOW)
  }
  return (
    <li>
      <span>{name}</span>
      {words === undefined ? (
        <button type="button" className="amount" aria-label={`Change “${name}”`} onClick={() => setWords((limits[field] / 100).toFixed(2))}>
          <b>{written({ cents: limits[field], currency: limits.currency }, limits.currency)}</b>
          <Icon name="pencil" size={14} />
        </button>
      ) : (
        <form className="inline" onSubmit={save} onKeyDown={(event) => event.key === "Escape" && setWords(undefined)}>
          <input className="field" inputMode="decimal" aria-label={name} autoFocus value={words} onChange={(event) => (say(undefined), setWords(event.target.value))} onBlur={leave} />
          <Button submit look="go" busy={busy}>
            Save
          </Button>
          <Problem why={why} />
        </form>
      )}
    </li>
  )
}

/** A short list of names or sites, with one box to add to it. */
function Add({ label, most, onAdd }: { label: string; most?: number; onAdd: (words: string) => unknown }) {
  const [words, setWords] = useState("")
  const { busy, why, run } = useAction()
  function add(event: FormEvent) {
    event.preventDefault()
    if (words.trim()) void run(async () => (await onAdd(words.trim()), setWords("")))
  }
  return (
    <form className="inline" onSubmit={add}>
      <input className="field" aria-label={label} placeholder={label} maxLength={most} value={words} onChange={(event) => setWords(event.target.value)} />
      <Button submit busy={busy}>
        Add
      </Button>
      <Problem why={why} />
    </form>
  )
}

/** Above an amount, someone the person trusts says yes as well. */
function SecondYes({ limits }: { limits: Mine }) {
  const browsers = useView("browsers")
  const [name, setName] = useState("")
  const [amount, setAmount] = useState("")
  const [inviting, setInviting] = useState<{ name: string; cents: number }>()
  const [removing, setRemoving] = useState(false)
  const { why, run, say, busy } = useAction()
  const { second, secondName, secondLeft, byEmail, invited, mailAfter } = limits
  // After a mail no other goes for a short while. The line says how long, once, and goes when the wait is over.
  const [, look] = useState(0)
  const wait = mailAfter === undefined ? 0 : Math.ceil((mailAfter - Date.now()) / 1000)
  useEffect(() => {
    if (wait <= 0) return
    const over = setTimeout(() => look((n) => n + 1), mailAfter! - Date.now() + 50)
    return () => clearTimeout(over)
  }, [mailAfter])
  const waiting = wait > 0 && (
    <p className="note" role="status">
      You can send again in {wait} {wait === 1 ? "second" : "seconds"}.
    </p>
  )
  const theirs = browsers?.list.find((one) => one.id === second?.from)
  const sum = second && written({ cents: second.cents, currency: limits.currency }, limits.currency)
  function invite(event: FormEvent) {
    event.preventDefault()
    const cents = typedCents(amount, limits.currency)
    if (cents === undefined) return say(HOW)
    if (byEmail) {
      if (!/^\S+@\S+\.\S{2,}$/.test(name.trim())) return say("Write their email address, such as sam@example.com.")
      return void run(async () => (await send("inviteSecond", { email: name.trim(), cents }), setName(""), setAmount("")))
    }
    if (!name.trim()) return say("Write their name.")
    say(undefined)
    setInviting({ name: name.trim(), cents })
  }
  function change(event: FormEvent) {
    event.preventDefault()
    const cents = typedCents(amount, limits.currency)
    if (cents === undefined) return say(HOW)
    void run(async () => (await send("limits", { second: { ...second!, cents } }), setAmount("")))
  }
  return (
    <section className="panel gel" aria-labelledby="second">
      <h2 id="second">A second yes</h2>
      {second ? (
        <>
          <p>
            {secondLeft ? (
              <b>
                {secondName} no longer answers for you. Purchases over {sum} wait.
              </b>
            ) : (
              <>
                Over <b>{sum}</b>, {secondName} says yes as well.
              </>
            )}
          </p>
          {!secondLeft && (
            <form className="inline" onSubmit={change}>
              <input className="field" inputMode="decimal" aria-label="New amount" placeholder="New amount" value={amount} onChange={(event) => (say(undefined), setAmount(event.target.value))} />
              <Button submit busy={busy}>
                Change
              </Button>
            </form>
          )}
          <p>
            <Button onClick={() => (secondLeft ? void run(() => send("limits", { second: null })) : setRemoving(true))}>Stop asking for a second yes</Button>
          </p>
        </>
      ) : null}
      {(!second || secondLeft) && invited && (
        <>
          <p>
            Invitation sent to <b className="address">{invited.to}</b>. Until they accept, only you are asked. Works until {new Date(invited.until).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}.
          </p>
          <div className="buttons">
            <Button busy={busy} disabled={wait > 0} onClick={() => void run(() => send("inviteSecond", { again: true }))}>
              Send again
            </Button>
            <Button busy={busy} onClick={() => void run(() => send("inviteSecond", { cancel: true }))}>
              Cancel
            </Button>
          </div>
          {waiting}
        </>
      )}
      {(!second || secondLeft) && !invited && (
        <form className="stack" onSubmit={invite}>
          <p className="note">{secondLeft ? "Or ask someone again." : "Above an amount, someone you trust says yes too, after you."}</p>
          <div className="inline">
            {byEmail ? (
              <input className="field" type="email" autoComplete="off" aria-label="Their email" placeholder="Their email" maxLength={254} value={name} onChange={(event) => (say(undefined), setName(event.target.value))} />
            ) : (
              <input className="field" aria-label="Their name" placeholder="Their name" maxLength={40} value={name} onChange={(event) => (say(undefined), setName(event.target.value))} />
            )}
            <input className="field" inputMode="decimal" aria-label="Above this amount" placeholder="Above this amount" value={amount} onChange={(event) => (say(undefined), setAmount(event.target.value))} />
            <Button submit busy={byEmail ? busy : undefined} disabled={byEmail && wait > 0}>
              Invite
            </Button>
          </div>
          {byEmail && <p className="note">They get an email. Only that address can accept.</p>}
          {byEmail && waiting}
        </form>
      )}
      <Problem why={why} />
      {inviting && <Pair asks={browsers?.asks ?? []} second={inviting} onClose={() => (setInviting(undefined), setName(""), setAmount(""))} />}
      {removing && theirs && <Remove browser={theirs} onClose={() => setRemoving(false)} />}
    </section>
  )
}

const MESSAGES: [Set_["messages"], string, note?: string][] = [
  ["draft", "Write drafts only"],
  ["ask", "Ask before sending"],
  ["people", "Send to people I pick"],
  // the names are the ones in engine/src/messaging.ts
  ["never", "Stay out of my messages", "Mail, Gmail, Messages, WhatsApp, Telegram, Signal, Slack, Discord, Teams, Outlook, Spark and Messenger"],
]

function Messages({ limits }: { limits: Mine }) {
  const { why, run } = useAction()
  // The dot moves as soon as it is pressed, and goes back if the service says no.
  const [picked, setPicked] = useState<Set_["messages"]>()
  const chosen = picked ?? limits.messages
  return (
    <section className="panel gel" aria-labelledby="messages">
      <h2 id="messages">Messages</h2>
      <ul className="lines">
        {MESSAGES.map(([value, words, note]) => (
          <li key={value}>
            <label className="tick">
              <input type="radio" name="messages" checked={chosen === value} onChange={() => (setPicked(value), void run(() => send("limits", { messages: value })).then(() => setPicked(undefined)))} />
              <span>
                {words}
                {note && <span className="note names">{note}</span>}
              </span>
            </label>
          </li>
        ))}
      </ul>
      <Problem why={why} />
      {limits.messages === "people" && (
        <>
          <ul className="lines" aria-label="People you picked">
            {limits.people.map((person) => (
              <li key={person}>
                <span>{person}</span>
                <button type="button" className="link small" aria-label={`Remove ${person}`} onClick={() => void run(() => send("limits", { people: limits.people.filter((one) => one !== person) }))}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
          <p className="note">The first time in each app or on each site, I still ask.</p>
          <Add label="Add a person" most={200} onAdd={(person) => send("limits", { people: [...limits.people.filter((one) => one !== person), person] })} />
        </>
      )}
    </section>
  )
}

/** What a few apps are called, for when the Mac isn't there to say. */
const APPS: Record<string, string> = { "com.apple.Safari": "Safari", "com.google.Chrome": "Chrome", "com.apple.mail": "Mail", "com.apple.MobileSMS": "Messages" }
const host = (words: string) => words.replace(/^[a-z]+:\/\//i, "").split(/[/?#]/)[0]!.toLowerCase()

/** Everything is allowed until it is switched off here: only what they switched off is listed. */
function Apps({ limits }: { limits: Mine }) {
  const { why, run } = useAction()
  return (
    <section className="panel gel" aria-labelledby="apps">
      <h2 id="apps">Apps and sites</h2>
      <p className="note">Pact can use every app and site, unless you switch one off here.</p>
      <Add label="An app’s name or a website" most={200} onAdd={(words) => send("limits", { off: [...new Set([...limits.off, host(words)])] })} />
      {limits.off.length > 0 && (
        <ul className="lines" aria-label="Switched off">
          {limits.off.map((id) => {
            const name = limits.offNames?.[id] ?? APPS[id] ?? id
            return (
              <li key={id}>
                <span>{name}</span>
                <button type="button" className="link small" aria-label={`Allow ${name} again`} onClick={() => void run(() => send("limits", { off: limits.off.filter((one) => one !== id) }))}>
                  Allow again
                </button>
              </li>
            )
          })}
        </ul>
      )}
      <Problem why={why} />
    </section>
  )
}

const WHAT: Record<Set_["free"][number]["what"], string> = { book: "Booking", send: "Sending", delete: "Deleting", share: "Sharing", sign_in: "Signing in" }

function Ahead({ limits }: { limits: Mine }) {
  const { why, run } = useAction()
  const free = limits.free.filter((rule) => rule.until > Date.now())
  if (!free.length) return null
  return (
    <section className="panel gel" aria-labelledby="ahead">
      <h2 id="ahead">Allowed ahead</h2>
      <ul className="lines">
        {free.map((rule, i) => {
          const words = `${WHAT[rule.what]}${rule.where ? ` on ${rule.where}` : ""}`
          return (
            <li key={i}>
              <span>
                <span>{words}</span>
                <span className="note">
                  Until {day(rule.until)}, {time(rule.until)}
                </span>
              </span>
              <Button aria-label={`Withdraw ${words}`} onClick={() => void run(() => send("limits", { free: limits.free.filter((one) => one !== rule) }))}>
                Withdraw
              </Button>
            </li>
          )
        })}
      </ul>
      <Problem why={why} />
    </section>
  )
}

function LimitsSkeleton() {
  return (
    <>
      <div className="limits">
        {[0, 1, 2, 3].map((i) => (
          <PanelSkeleton key={i} rows={4} />
        ))}
      </div>
      <section className="panel gel">
        <h2>
          <Line w="8em" />
        </h2>
        <ul className="always">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <li key={i}>
              <Pill />
            </li>
          ))}
        </ul>
      </section>
      <Card className="yours">
        <Round size={38} />
        <div>
          <Line w="12em" />
          <Line w="70%" />
        </div>
        <Pill w="12em" />
      </Card>
    </>
  )
}

export function Limits() {
  const limits = useView("limits")
  const [stopped, setStopped] = useState(false)
  return (
    <Page wide title="Limits" sub="These hold whichever AI is working">
      {!limits && (
        <Skeleton>
          <LimitsSkeleton />
        </Skeleton>
      )}
      {limits && (
        <>
          <div className="limits">
            <section className="panel gel" aria-labelledby="money">
              <h2 id="money">Money</h2>
              <ul className="lines">
                <Amount name="Without asking" field="freeCents" limits={limits} />
                <Amount name="One thing" field="oneCents" limits={limits} />
                <Amount name="Each month" field="monthCents" limits={limits} />
                <li className="note">
                  <span>Used this month</span>
                  <b>{written({ cents: limits.usedCents, currency: limits.currency }, limits.currency)}</b>
                </li>
              </ul>
            </section>
            <SecondYes limits={limits} />
            <Messages limits={limits} />
            <Apps limits={limits} />
          </div>
          <section className="panel gel" aria-labelledby="always">
            <h2 id="always">Always asks you</h2>
            <ul className="always">
              {asks(limits, Date.now()).map(({ words }) => (
                <li key={words}>
                  <Chip tone="warm">{words}</Chip>
                </li>
              ))}
            </ul>
          </section>
          <Ahead limits={limits} />
          <Card className="yours">
            <span className="outcome" data-state="stopped">
              <Icon name="lock" />
            </span>
            <div>
              <p>
                <b>Only you can change these</b>
              </p>
              <p className="note">An AI can’t, and neither can anyone else.</p>
            </div>
            <Button aria-expanded={stopped} onClick={() => setStopped(!stopped)}>
              See what was stopped
            </Button>
          </Card>
          {stopped && (
            <section className="panel gel" aria-labelledby="stopped">
              <h2 id="stopped">Stopped</h2>
              {limits.stopped.length === 0 && <p className="note">Nothing has been stopped.</p>}
              <ul className="lines">
                {limits.stopped.map((one, i) => (
                  <li key={i}>
                    <span>
                      <span>{one.words}</span>
                      <span className="note">
                        {day(one.at)}, {time(one.at)}
                      </span>
                    </span>
                    <Link className="link small" to={`/job/${one.job}`}>
                      {one.jobTitle}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </Page>
  )
}
