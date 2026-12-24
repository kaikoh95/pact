// A room: who is there, what it was asked, what people write, and the way out. And opening one.
import { useState, type FormEvent } from "react"
import type { Rule } from "../../../engine/src/types.ts"
import type { Circle, GroupQuestion, Room } from "../../../service/src/contract.ts"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Act, Button, Card, Loading, Problem } from "../look/button.tsx"
import type { Mood } from "../look/face.tsx"
import { Group } from "../look/group.tsx"
import { Icon } from "../look/icon.tsx"
import { useNarrow } from "../look/narrow.ts"
import { cut, marks, Someone } from "../look/people.tsx"
import { time } from "../look/words.ts"
import { Dialog } from "./dialog.tsx"
import { AT_THE_MAC, offered } from "./here.tsx"
import { Page } from "./page.tsx"
import { go, Link } from "./router.tsx"

type Member = Room["people"][number]

export const ruled = (rule: Rule, people: { id: string; name: string }[]) =>
  rule.by === "all" ? "everyone says yes" : rule.by === "most" ? "most say yes" : `${cut(people.find((one) => one.id === rule.leader)?.name ?? "one person")} decides`
const capital = (words: string) => words.charAt(0).toUpperCase() + words.slice(1)

function left(until: number) {
  const minutes = Math.max(0, Math.round((until - Date.now()) / 60_000))
  if (minutes < 90 && minutes !== 60) return `${minutes} min left`
  return minutes < 36 * 60 ? `${Math.round(minutes / 60)} h left` : `${Math.round(minutes / 1440)} days left`
}

const and = (words: string[]) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`)

/** What a person is doing, as far as the room knows, and how their avatar shows it. */
function doing(person: Member, asked: GroupQuestion | undefined): { words?: string; mood: Mood } {
  if (person.state === "left") return { words: "Left", mood: "away" }
  if (person.state === "asked") return { words: "Hasn’t joined", mood: "resting" }
  if (!person.here) return { words: "Not here", mood: "resting" }
  if (!asked || asked.without.includes(person.id)) return { mood: "resting" }
  const answer = asked.answers[person.id]
  if (answer === undefined) return { words: "Waiting to answer", mood: "asking" }
  return answer ? { words: "Said yes", mood: "pleased" } : { words: "Said no", mood: "resting" }
}

export function RoomPage({ id }: { id: string }) {
  if (!offered("room")) {
    return (
      <Page title="Room">
        <p>{AT_THE_MAC}</p>
      </Page>
    )
  }
  return <Inside id={id} />
}

function Inside({ id }: { id: string }) {
  const room = useView(`room/${id}`)
  const circle = useView(room ? `circle/${room.circle}` : undefined)
  if (!room) {
    return (
      <Page title="Room" back={{ to: "/circles", words: "All circles" }}>
        {room === null ? <p>That room isn’t here any more.</p> : <Loading />}
      </Page>
    )
  }
  return <Shown room={room} circle={circle ?? undefined} />
}

type Asked = "leave" | "close" | "remove"

function Shown({ room, circle }: { room: Room; circle: Circle | undefined }) {
  const [dialog, setDialog] = useState<Asked>()
  const face = useNarrow() ? 68 : 80
  const me = room.people.find((person) => person.you)!
  const opener = room.people.find((person) => person.id === room.opener)!
  const over = room.state === "over"
  const inIt = room.state === "in"
  const waiting = room.steps.find((step) => step.state === "waiting")
  const others = room.people.filter((person) => !person.you && person.state === "in")
  const alone = !over && inIt && others.length === 0
  const shown = alone ? [me] : room.people
  const mark = marks(shown)
  const title = `${cut(opener.name)} opened a room`
  return (
    <Page
      title={room.title}
      back={{ to: `/circles/${room.circle}`, words: circle?.name ?? "The circle" }}
      sub={`${room.people.length} people · ${ruled(room.rule, room.people)}${over ? "" : ` · ${left(room.until)}`}`}
      side={
        inIt && (
          <div className="buttons">
            {me.id === room.opener ? (
              <>
                <Button look="quiet" onClick={() => setDialog("remove")}>
                  Take someone out
                </Button>
                <Button look="danger" onClick={() => setDialog("close")}>
                  Close the room
                </Button>
              </>
            ) : (
              <Button look="danger" onClick={() => setDialog("leave")}>
                Leave
              </Button>
            )}
          </div>
        )
      }
    >
      {room.trouble && (
        <Card className="notice">
          <p role="alert">{room.trouble.words}</p>
          {room.trouble.goOn && <GoOn room={room} without={opener} />}
        </Card>
      )}
      {over && !room.trouble && (
        <Card className="notice">
          <p>{me.state === "left" ? "You’re no longer in this room." : "This room is over."}</p>
        </Card>
      )}
      {room.state === "asked" && (
        <Card as="section" className="notice invited" role="group" aria-label={title}>
          <h2>{title}</h2>
          <p>
            {capital(ruled(room.rule, room.people))}. It ends at {time(room.until)}.
          </p>
          <p className="note">Everyone’s own AI is used, each only for its own person.</p>
          <div className="buttons">
            <Act onPress={() => send("room", { id: room.id, join: false })}>Not this time</Act>
            <Act look="go" onPress={() => send("room", { id: room.id, join: true })}>
              Join
            </Act>
          </div>
        </Card>
      )}
      <ul className="someones in-room" aria-label="Who is in the room">
        {shown.map((person, i) => {
          const at = doing(person, over ? undefined : waiting)
          return <Someone key={person.id} size={face} name={person.you ? "You" : person.name} avatar={person.avatar} mark={mark[i]!} mood={at.mood} doing={at.words} faded={person.state !== "in" || !person.here} />
        })}
      </ul>
      {alone && (
        <div className="empty">
          <p>
            <b>Nobody else is here yet</b>
          </p>
          <p>Asked: {and(room.people.filter((person) => !person.you && person.state === "asked").map((person) => cut(person.name)))}</p>
          <Link className="btn plain" to={`/circles/${room.circle}`}>
            Invite someone
          </Link>
        </div>
      )}
      {room.steps.length > 0 && (
        <section aria-labelledby="asked">
          <h2 id="asked">Asked of the room</h2>
          <div className="asks">
            {[...room.steps].reverse().map((step) => (
              <Group key={step.step} step={step} room={room} />
            ))}
          </div>
        </section>
      )}
      {(room.chat.length > 0 || (inIt && !alone)) && <Chat room={room} say={inIt} />}
      {dialog === "leave" && (
        <Sure title="Leave the room?" go="Leave the room" onClose={() => setDialog(undefined)} onGo={() => send("room", { id: room.id, leave: true })}>
          You can’t come back into this room.
        </Sure>
      )}
      {dialog === "close" && (
        <Sure title="Close the room?" go="Close it" onClose={() => setDialog(undefined)} onGo={() => send("room", { id: room.id, close: true })}>
          It ends for everyone, and all sharing ends with it.
        </Sure>
      )}
      {dialog === "remove" && <TakeOut room={room} onClose={() => setDialog(undefined)} />}
    </Page>
  )
}

/** A new room that goes on from this one, without the Mac that keeps its order. */
function GoOn({ room, without }: { room: Room; without: Member }) {
  return (
    <Act
      look="go"
      onPress={async () => {
        const made = await send("openRoom", {
          circle: room.circle, words: room.title, rule: room.rule, after: room.id,
          people: room.people.filter((person) => !person.you && person.state !== "left").map((person) => person.id),
          minutes: Math.max(1, Math.ceil((room.until - Date.now()) / 60_000)),
        })
        go(`/room/${made.room}`)
      }}
    >
      Go on without {cut(without.name)}
    </Act>
  )
}

function Chat({ room, say }: { room: Room; say: boolean }) {
  const [words, setWords] = useState("")
  const { busy, why, run } = useAction()
  const who = (id: string) => room.people.find((person) => person.id === id)
  function send_(event: FormEvent) {
    event.preventDefault()
    if (words.trim()) void run(async () => (await send("room", { id: room.id, say: words.trim() }), setWords("")))
  }
  return (
    <section aria-labelledby="said">
      <h2 id="said">What people write</h2>
      {room.chat.length > 0 && (
        <ul className="chat">
          {room.chat.map((line) => (
            <li key={line.id} data-from={who(line.who)?.you ? "you" : "them"}>
              <span className="who" data-kind={who(line.who)?.avatar}>
                {who(line.who)?.you ? "You" : cut(who(line.who)?.name ?? "Someone")}
              </span>
              <p>{line.words}</p>
              <time>{time(line.at)}</time>
            </li>
          ))}
        </ul>
      )}
      {say && (
        <>
          <form className="say gel" onSubmit={send_}>
            <input aria-label="Say something to everyone" placeholder="Say something to everyone" value={words} onChange={(event) => setWords(event.target.value)} />
            <Button submit look="go" busy={busy} className="round" aria-label="Say it">
              <Icon name="arrow-up" size={18} />
            </Button>
          </form>
          <Problem why={why} />
        </>
      )}
    </section>
  )
}

function Sure({ title, go: label, onGo, onClose, children }: { title: string; go: string; onGo: () => Promise<unknown>; onClose: () => void; children: string }) {
  const { busy, why, run } = useAction()
  return (
    <Dialog title={title} onClose={onClose}>
      <p>{children}</p>
      <Problem why={why} />
      <div className="buttons end">
        <Button onClick={onClose}>Cancel</Button>
        <Button look="danger" busy={busy} onClick={() => void run(async () => (await onGo(), onClose()))}>
          {label}
        </Button>
      </div>
    </Dialog>
  )
}

function TakeOut({ room, onClose }: { room: Room; onClose: () => void }) {
  return (
    <Dialog title="Take someone out" onClose={onClose}>
      <p>Everyone sees it. They can’t come back into this room.</p>
      <ul className="lines">
        {room.people
          .filter((person) => !person.you && person.state !== "left")
          .map((person) => (
            <li key={person.id}>
              <span>{cut(person.name)}</span>
              <Act look="danger" onPress={async () => (await send("room", { id: room.id, remove: person.id }), onClose())}>
                Take out {cut(person.name)}
              </Act>
            </li>
          ))}
      </ul>
      <div className="buttons end">
        <Button onClick={onClose}>Cancel</Button>
      </div>
    </Dialog>
  )
}

const LASTS: [number, string][] = [[30, "30 minutes"], [60, "1 hour"], [120, "2 hours"], [1440, "1 day"], [10080, "7 days"]]

export function OpenRoom({ circle, onClose }: { circle: Circle; onClose: () => void }) {
  const others = circle.people.filter((person) => !person.you)
  const [words, setWords] = useState("")
  const [asked, setAsked] = useState(() => new Set(others.map((person) => person.id)))
  const [by, setBy] = useState<Rule["by"]>("all")
  const [leader, setLeader] = useState(circle.people[0]!.id)
  const [minutes, setMinutes] = useState(120)
  const { busy, why, run, say } = useAction()
  const people = others.filter((person) => asked.has(person.id))
  const may = [...circle.people.filter((person) => person.you), ...people]
  const chosen = may.some((person) => person.id === leader) ? leader : may[0]!.id
  function open(event: FormEvent) {
    event.preventDefault()
    if (!words.trim()) return say("Say what it is for.")
    if (!people.length) return say("Ask at least one person.")
    void run(async () => {
      const { room } = await send("openRoom", { circle: circle.id, words: words.trim(), people: people.map((person) => person.id), rule: by === "leader" ? { by, leader: chosen } : { by }, minutes })
      onClose()
      go(`/room/${room}`)
    })
  }
  const toggle = (id: string) => setAsked((was) => new Set(was.has(id) ? [...was].filter((one) => one !== id) : [...was, id]))
  return (
    <Dialog title="Open a room" onClose={onClose}>
      <form onSubmit={open}>
        <label className="labelled">
          What is it for?
          <input className="field" value={words} maxLength={2000} placeholder="Five desk lamps" onChange={(event) => setWords(event.target.value)} />
        </label>
        <fieldset>
          <legend>Who is asked</legend>
          {others.map((person) => (
            <label key={person.id} className="tick">
              <input type="checkbox" checked={asked.has(person.id)} onChange={() => toggle(person.id)} />
              <span>{cut(person.name)}</span>
            </label>
          ))}
        </fieldset>
        <fieldset>
          <legend>Who says yes</legend>
          {([["all", "Everyone says yes"], ["most", "Most say yes"], ["leader", "One leader decides"]] as const).map(([value, label]) => (
            <label key={value} className="tick">
              <input type="radio" name="rule" checked={by === value} onChange={() => setBy(value)} />
              <span>{label}</span>
            </label>
          ))}
        </fieldset>
        {by === "leader" && (
          <Pick label="Who decides" value={chosen} onPick={setLeader} options={may.map((person) => [person.id, person.you ? "You" : cut(person.name)])} />
        )}
        <Pick label="How long" value={String(minutes)} onPick={(value) => setMinutes(Number(value))} options={LASTS.map(([value, label]) => [String(value), label])} />
        <Problem why={why} />
        <div className="buttons end">
          <Button onClick={onClose}>Cancel</Button>
          <Button submit look="go" busy={busy}>
            Open it
          </Button>
        </div>
      </form>
    </Dialog>
  )
}

function Pick({ label, value, options, onPick }: { label: string; value: string; options: [string, string][]; onPick: (value: string) => void }) {
  return (
    <label className="labelled">
      {label}
      <span className="select">
        <select className="field" value={value} onChange={(event) => onPick(event.target.value)}>
          {options.map(([id, words]) => (
            <option key={id} value={id}>
              {words}
            </option>
          ))}
        </select>
        <Icon name="chevron-down" size={16} />
      </span>
    </label>
  )
}
