// A room keeping an eye out. Two switches on the room's page, each off until the person says so, with exactly what
// would be shared written beside the one that shares; the plain log of every tip their own Pact sent to that room;
// and on a promise, which rooms look out for it, the words they are told, and the way to keep that one to oneself.
import { limits } from "../../../engine/src/limits.ts"
import { useState, type FormEvent } from "react"
import { written } from "../../../engine/src/money.ts"
import { clock } from "../../../engine/src/promise.ts"
import type { Circle } from "../../../service/src/contract.ts"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Act, Button, Problem, Switch } from "../look/button.tsx"
import { cut } from "../look/people.tsx"
import { day } from "../look/words.ts"
import { Link } from "./router.tsx"

const ASK = "Ask this room’s Pacts to keep an eye out for my promises"
const HELP = "My Pact may tip this room off when it happens to see what they are watching"
const quoted = (words: string[]) => words.map((one) => `“${one}”`).join(", ")
const pacts = (n: number, where = "here") => (n === 1 ? `1 Pact ${where} helps` : `${n} Pacts ${where} help`)

/** The two switches, as two more lines of the room's own. Nothing until the Mac has said how they stand. */
export function EyesSwitches({ circle }: { circle: Circle }) {
  const eyes = useView(`eyes/${circle.id}`)
  const { busy, why, run } = useAction()
  if (!eyes) return null
  const name = (member: string) => cut(circle.people.find((one) => one.id === member)?.name ?? "Someone")
  const mine = eyes.kept.filter((one) => one.why === "off"), wordless = eyes.kept.filter((one) => one.why === "words")
  return (
    <>
      <li>
        <span>
          <span>{ASK}</span>
          <span className="note">
            {eyes.shares.length > 0
              ? `${eyes.ask ? "It shares" : "It would share"} only these words with the Pacts here that help: ${quoted(eyes.shares.map((one) => one.words))}. `
              : "You have no promise looking for anything now. When you do, only a few words to know it by are shared. "}
            Never your budget, your date, when to tell you, or anything else of a promise.
            {mine.length > 0 && ` Kept to yourself: ${quoted(mine.map((one) => one.title))}.`}
            {wordless.length > 0 && ` Not shared until you give it a few words on its page: ${quoted(wordless.map((one) => one.title))}.`}
            {eyes.ask && ` ${eyes.helpers.length ? pacts(eyes.helpers.length) : "No Pact here helps yet"}.`}
          </span>
        </span>
        <Switch label={ASK} on={eyes.ask} busy={busy} onChange={(on) => void run(() => send("eyes", { circle: circle.id, ask: on }))} />
      </li>
      <li>
        <span>
          <span>{HELP}</span>
          <span className="note">
            Only while it does your own jobs, never by looking for it. A tip says the site’s name, the price it read there and when, and nothing of your job, your tabs or your account. It is sent only from a page anyone can open without signing in, and each one is listed below.
            {eyes.asking.length > 0 && ` Asking now: ${eyes.asking.map((one) => `${name(one.member)} (${quoted(one.words)})`).join(", ")}.`}
          </span>
        </span>
        <Switch label={HELP} on={eyes.help} busy={busy} onChange={(on) => void run(() => send("eyes", { circle: circle.id, help: on }))} />
      </li>
      {why && (
        <li>
          <Problem why={why} />
        </li>
      )}
    </>
  )
}

/** Every tip this person's Pact sent to the room, the newest first: to whom, for which of their words, and what went. */
export function TipsSent({ circle }: { circle: Circle }) {
  const eyes = useView(`eyes/${circle.id}`)
  const currency = useView("me")?.currency ?? "USD"
  if (!eyes || (!eyes.help && eyes.total === 0)) return null
  return (
    <section aria-labelledby="tips-sent">
      <h2 id="tips-sent">Tips my Pact sent</h2>
      {eyes.total === 0 ? (
        <p className="note">None yet. When your Pact tips this room off, it is listed here with exactly what it sent.</p>
      ) : (
        <ol className="promise-trail tips-sent card">
          {eyes.sent.map((tip) => (
            <li key={`${tip.at} ${tip.to} ${tip.watch} ${tip.where}`}>
              <span className="promise-when">
                <b>To {cut(tip.name)}’s Pact</b>
                <span>
                  {day(tip.at)} {clock(tip.at)}
                </span>
              </span>
              <span className="promise-found">
                <span>
                  “{tip.words}” seen at {tip.where}
                  {tip.price && ` for ${written(tip.price, currency)}`}
                </span>
                <span className="note">That is all that was sent.</span>
              </span>
            </li>
          ))}
        </ol>
      )}
      {eyes.total > eyes.sent.length && <p className="note">The newest {eyes.sent.length} of {eyes.total}.</p>}
      {!eyes.help && <p className="note">Your Pact tips this room off no more. These are the ones it sent before.</p>}
    </section>
  )
}

/** On a promise that is looking: which rooms keep an eye out for it, the words they are told, and how to keep it out. */
export function PromiseEyes({ id }: { id: string }) {
  const eyes = useView("eyes")
  const { busy, why, run } = useAction()
  const [words, setWords] = useState<string>()
  const mine = eyes?.promises[id]
  if (!eyes || !mine) return null
  const asked = eyes.rooms.length > 0
  function save(event: FormEvent) {
    event.preventDefault()
    void run(async () => (await send("eyes", { promise: id, words: words?.trim() ? words.trim() : null }), setWords(undefined)))
  }
  return (
    <div className="promise-eyes">
      <h3>Rooms keeping an eye out</h3>
      {!asked && <p className="note">None. On a room’s page you can ask its Pacts to keep an eye out for your promises. They would be told only a few words{mine.words ? `: “${mine.words}”` : ""}.</p>}
      {asked && mine.off && <p className="note">None for this one: you keep it to yourself.</p>}
      {asked && !mine.off && (
        <ul className="lines">
          {eyes.rooms.map((room) => (
            <li key={room.circle}>
              <Link className="link" to={`/circles/${room.circle}`}>
                {cut(room.name)}
              </Link>
              <span className="note">{mine.words ? (room.helpers ? pacts(room.helpers, "there") : "No Pact there helps yet") : "Not told yet"}</span>
            </li>
          ))}
        </ul>
      )}
      {asked && !mine.off && words === undefined && (
        <p className="note">
          {mine.words ? `They are told only “${mine.words}”, and nothing else of this promise.` : "No few words say what this is, so no room is told. Write them."}{" "}
          <Act onPress={() => setWords(mine.words)}>Change the words</Act>
        </p>
      )}
      {words !== undefined && (
        <form className="say gel eyes-words" onSubmit={save}>
          <input aria-label="The few words the rooms are told" placeholder={mine.worked || "The name of the thing"} value={words} maxLength={limits.watch.letters} onChange={(event) => setWords(event.target.value)} />
          <Button submit look="go" busy={busy}>
            Save
          </Button>
          <Button onClick={() => setWords(undefined)}>Cancel</Button>
        </form>
      )}
      <ul className="lines">
        <li>
          <span>
            <span>Don’t ask the room about this one</span>
            <span className="note">No room is told of it, and a tip for it is not taken.</span>
          </span>
          <Switch label="Don’t ask the room about this one" on={!!mine.off} busy={busy} onChange={(off) => void run(() => send("eyes", { promise: id, off }))} />
        </li>
      </ul>
      <Problem why={why} />
    </div>
  )
}
