// Watch and Control in a room: who may see or use the window of this room's job on this Mac, each switch off until it
// is turned on, and the windows that others show from theirs. "Recording" shows to everyone while one runs.
import { useState, type FormEvent, type MouseEvent } from "react"
import type { Room, Sharing as Shown } from "../../../service/src/contract.ts"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Button, Card, Problem, Switch } from "../look/button.tsx"
import { Live } from "../live/live.tsx"
import { cut } from "../look/people.tsx"
import { ended } from "../look/words.ts"
import { away } from "../wire.ts"
import { Dialog } from "./dialog.tsx"
import { Picture } from "./picture.tsx"

type Member = Room["people"][number]
const and = (words: string[]) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`)

/** What each one's Pact shows of itself to the room, for the line under their avatar. */
export function useSigns(room: string): Shown["signs"] {
  return useView(`sharing/${room}`)?.signs ?? {}
}

export function Sharing({ room }: { room: Room }) {
  const shown = useView(`sharing/${room.id}`)
  if (!shown || room.state !== "in") return null
  const name = (id: string) => { const person = room.people.find((one) => one.id === id); return person?.you ? "You" : cut(person?.name ?? "Someone") }
  const others = room.people.filter((person) => !person.you && person.state === "in" && shown.gave[person.id])
  const theirs = Object.entries(shown.got)
  return (
    <>
      {shown.recording.length > 0 && (
        <p className="note recording-sign" role="status">
          <span aria-hidden="true">● </span>
          Recording: {and(shown.recording.map(name))}
        </p>
      )}
      {others.length > 0 && <Mine room={room} shown={shown} others={others} />}
      <Yours room={room} />
      {theirs.map(([owner, got]) => (
        <Theirs key={owner} room={room.id} owner={owner} name={name(owner)} may={got.may} practice={room.people.some((one) => one.id === owner && one.practice)} line={shown.signs[owner]?.line ?? ""} />
      ))}
    </>
  )
}

/** Two switches for each person. Control is read about before it goes on. */
function Mine({ room, shown, others }: { room: Room; shown: Shown; others: Member[] }) {
  const [asking, setAsking] = useState<Member>()
  const { busy, why, run } = useAction()
  const any = others.some((person) => shown.gave[person.id]!.watch || shown.gave[person.id]!.control)
  const hand = shown.hand && others.find((person) => person.id === shown.hand!.who)
  return (
    <Card as="section" className="who-can" aria-labelledby="who-can">
      <h2 id="who-can">Who can use your Mac</h2>
      <p className="note">Only the window your job here works in. Both are off until you turn them on, and end when the shared job closes.</p>
      <ul className="lines">
        {others.map((person) => {
          const gave = shown.gave[person.id]!
          return (
            <li key={person.id}>
              <span>
                <span title={person.name}>{cut(person.name)}</span>
                {gave.changed && <span className="note">Their Pact now uses {gave.changed}. Turn Control on again to let its hands in.</span>}
              </span>
              <span className="switches">
                <label>
                  Watch <Switch label={`${cut(person.name)} can watch`} on={gave.watch} onChange={(on) => void run(() => send("share", { room: room.id, person: person.id, watch: on }))} />
                </label>
                <label>
                  Control{" "}
                  <Switch
                    label={`${cut(person.name)} and ${cut(person.name)}’s Pact can control`}
                    on={gave.control && !gave.changed}
                    onChange={(on) => (on ? setAsking(person) : void run(() => send("share", { room: room.id, person: person.id, control: false })))}
                  />
                </label>
              </span>
            </li>
          )
        })}
      </ul>
      <div className="row keep-showing">
        <span>Keep showing my window while I use it myself</span>
        <Switch label="Keep showing my window while I use it myself" on={shown.keeps} onChange={(keep) => void run(() => send("share", { room: room.id, keep }))} />
      </div>
      {hand && (
        <p className="note" role="status">
          {cut(hand.name)}
          {shown.hand!.pact ? "’s Pact" : ""} has the window now. Take over in your job to take it back.
        </p>
      )}
      <Problem why={why} />
      {any && (
        <Button busy={busy} onClick={() => void run(() => Promise.all(others.map((person) => send("share", { room: room.id, person: person.id, watch: false, control: false }))))}>
          Stop all sharing
        </Button>
      )}
      {asking && (
        <Dialog title={`Let ${cut(asking.name)} and ${cut(asking.name)}’s Pact control?`} onClose={() => setAsking(undefined)}>
          <p>{shown.gave[asking.id]?.says}</p>
          <p className="note">One hand at a time. Your limits hold, and you are asked as always.</p>
          <div className="buttons end">
            <Button onClick={() => setAsking(undefined)}>Not now</Button>
            <Button look="go" busy={busy} onClick={() => void run(async () => (await send("share", { room: room.id, person: asking.id, control: true }), setAsking(undefined)))}>
              Turn on Control
            </Button>
          </div>
        </Dialog>
      )}
    </Card>
  )
}

/** Their own Mac: the window this room's job works in, as the others would see it. While they have the window themselves
 *  at the Mac, they are at it, and a picture of it would only be in the way. */
function Yours({ room }: { room: Room }) {
  const [open, setOpen] = useState(false)
  const job = room.mine.jobs.findLast((one) => !ended(one.state))
  if (!job) return null
  const seen = job.picture && !(job.state === "yours" && !away())
  return (
    <Card as="section" className="their-mac" aria-label="Your Mac">
      <Button aria-expanded={open} onClick={() => setOpen(!open)}>
        Your Mac · {job.line || job.title}
      </Button>
      {open && (seen ? <Live job={job.id} control={job.state === "yours" ? "you" : "pact"} line={job.line} still={<Picture address={job.picture!} />} /> : <p className="note">{job.picture ? "You have the window yourself." : "Nothing to see yet."}</p>)}
    </Card>
  )
}

/** Somebody else's window, as they show it. With control, a press in the picture is a press there. */
/** A practice friend has no Mac: what there is to watch is a drawing of the pretend shop, and nothing in it can be pressed. */
function PretendScreen() {
  return (
    <figure className="pretend-screen">
      <div className="pretend-window" aria-hidden="true">
        <div className="pretend-bar">
          <i />
          <i />
          <i />
          <span>practice.shop/lamps</span>
        </div>
        <div className="pretend-page">
          <b>The pretend shop</b>
          <ul>
            {[["Lamp A", "$18.00"], ["Lamp B", "$24.00"], ["Lamp C", "$31.00"]].map(([lamp, price]) => (
              <li key={lamp}>
                <span>{lamp}</span>
                <span>{price}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <figcaption className="note">A pretend screen. Practice people have no Mac, and nothing real is opened.</figcaption>
    </figure>
  )
}

function Theirs({ room, owner, name, may, line, practice }: { room: string; owner: string; name: string; may: "watch" | "control"; line: string; practice?: boolean }) {
  const [open, setOpen] = useState(false)
  const [words, setWords] = useState("")
  const { busy, why, run } = useAction()
  const reach = (what: { point?: [number, number]; words?: string; key?: "Return"; pass?: true }) => run(() => send("reach", { room, person: owner, ...what }))
  function press(event: MouseEvent<HTMLDivElement>) {
    const screen = (event.target as HTMLElement).closest(".live-screen")
    if (may !== "control" || !screen) return
    const box = screen.getBoundingClientRect()
    if (box.width && box.height) void reach({ point: [(event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height] })
  }
  function type(event: FormEvent) {
    event.preventDefault()
    if (words) void reach({ words }).then(() => setWords(""))
  }
  return (
    <Card as="section" className="their-mac" aria-label={`${name}’s Mac`}>
      <Button aria-expanded={open} onClick={() => setOpen(!open)}>
        {name}’s Mac · {may === "control" ? "You can control" : "You can watch"}
      </Button>
      {open && practice && <PretendScreen />}
      {open && !practice && (
        <div onClickCapture={press}>
          <Live job={`far/${room}/${owner}`} control="pact" line={line} still={<p className="note">Nothing to see yet.</p>} />
          {may === "control" && (
            <form className="say" onSubmit={type}>
              <label className="labelled">
                Type there
                <input className="field" value={words} onChange={(event) => setWords(event.target.value)} />
              </label>
              <div className="buttons">
                <Button submit busy={busy}>
                  Type
                </Button>
                <Button onClick={() => void reach({ key: "Return" })}>Return</Button>
                <Button look="quiet" onClick={() => void reach({ pass: true })}>
                  Pass it on
                </Button>
              </div>
            </form>
          )}
          <Problem why={why} />
        </div>
      )}
    </Card>
  )
}
