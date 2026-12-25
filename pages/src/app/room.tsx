// A room: who is there, what it was asked, what people write, and the way out. And opening one.
import { limits, shown } from "../../../engine/src/limits.ts"
import { RoomCallBar } from "./call.tsx"
import { Fragment, useRef, useState, type FormEvent } from "react"
import type { Rule } from "../../../engine/src/types.ts"
import type { Circle, GroupQuestion, Room } from "../../../service/src/contract.ts"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Act, Button, Card, Problem } from "../look/button.tsx"
import { Block, Line, Pill, Round } from "../look/skeleton.tsx"
import type { Mood } from "../look/face.tsx"
import { Group } from "../look/group.tsx"
import { Icon } from "../look/icon.tsx"
import { Menu } from "../look/menu.tsx"
import { useNarrow } from "../look/narrow.ts"
import { cut, marks, Someone } from "../look/people.tsx"
import { Question } from "../look/question.tsx"
import { time } from "../look/words.ts"
import { Dialog } from "./dialog.tsx"
import { Helping } from "./help.tsx"
import { Owed } from "./owed.tsx"
import { farAlong, Streams, WhoDidWhat } from "./shared.tsx"
import { JobRow } from "./now.tsx"
import { Page, PageSkeleton } from "./page.tsx"
import { SaveProof } from "./proof.tsx"
import { aboutRoom, ruleAtFirst, ruleWithout, troubleButton } from "./room-words.ts"
import { WhoSaysYes } from "./room-rule.tsx"
import { go, Link } from "./router.tsx"
import { Sharing, useSigns } from "./far.tsx"

type Member = Room["people"][number]

export const ruled = (rule: Rule, people: { id: string; name: string }[]) =>
  rule.by === "all" ? "everyone says yes" : rule.by === "most" ? "most say yes" : rule.by === "own" ? "everyone buys for themselves" : `${cut(people.find((one) => one.id === rule.leader)?.name ?? "one person")} decides`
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
  // Who said what is in the question's card; here only their face shows it.
  if (!asked || asked.without.includes(person.id)) return { mood: "resting" }
  const answer = asked.answers[person.id]
  return { mood: answer === undefined ? "asking" : answer ? "pleased" : "resting" }
}

/** Who is in the room, then what happens in it beside what people write. */
function RoomSkeleton() {
  const face = useNarrow() ? 68 : 80
  return (
    <PageSkeleton wide back sub>
      <ul className="someones in-room">
        {[0, 1, 2].map((i) => (
          <li key={i} className="someone">
            <Round size={face} />
            <Line w="3.5em" />
          </li>
        ))}
      </ul>
      <div className="job-columns">
        <div className="job-main">
          <section>
            <h2>
              <Line w="9em" />
            </h2>
            <div className="say">
              <Pill w="100%" />
            </div>
          </section>
        </div>
        <div className="job-side">
          <section>
            <h2>
              <Line w="9em" />
            </h2>
            <ul className="chat">
              <li>
                <Block tall={40} w="10em" round={18} />
              </li>
              <li data-from="you">
                <Block tall={40} w="8em" round={18} />
              </li>
            </ul>
            <div className="say">
              <Pill w="100%" />
            </div>
          </section>
        </div>
      </div>
    </PageSkeleton>
  )
}

export function RoomPage({ id }: { id: string }) {
  const room = useView(`room/${id}`)
  const circle = useView(room ? `circle/${room.circle}` : undefined)
  if (room === undefined) return <RoomSkeleton />
  if (!room) {
    return (
      <Page title="Shared job" back={{ to: "/rooms", words: "Rooms" }}>
        <p>That shared job isn’t here any more.</p>
      </Page>
    )
  }
  return <Shown room={room} circle={circle ?? undefined} />
}

type Asked = "leave" | "close" | { out: Member }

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
  const row = useRef<HTMLUListElement>(null)
  const signs = useSigns(room.id) // what each one's Pact shows of itself
  // The streams are drawn once somebody helps.
  const going = over ? undefined : room.lists.find((list) => list.state === "going" && list.helpers.length > 0)
  const mark = marks(shown)
  const title = `${cut(opener.name)} started a shared job`
  const narrow = useNarrow()
  const mine = me.id === room.opener
  // One button: beside the title, or on a phone on the line that says how long is left.
  const way = inIt && (
    <Button look="danger" onClick={() => setDialog(mine ? "close" : "leave")}>
      {mine ? "Close the job" : "Leave"}
    </Button>
  )
  const about = aboutRoom(room.people.length, ruled(room.rule, room.people), over ? undefined : left(room.until))
  const help = room.trouble && troubleButton(room.trouble)
  const happens = room.steps.length > 0 || room.lists.length > 0 || room.shares.length > 0 || (inIt && !alone)
  const written = room.chat.length > 0 || (inIt && !alone)
  return (
    <Page
      title={room.title}
      back={{ to: `/circles/${room.circle}`, words: circle?.name ?? "The room" }}
      sub={
        narrow ? (
          <div className="room-sub">
            <span>{about}</span>
            {way}
          </div>
        ) : (
          about
        )
      }
      side={!narrow && way}
      wide
    >
      {inIt && !over && <RoomCallBar room={room.id} />}
      {room.trouble && (
        <Card className="notice">
          <p role="alert">{room.trouble.words}</p>
          {help === "proof" && <SaveProof room={room.id} look="go" />}
          {help === "goOn" && <GoOn room={room} without={opener} />}
        </Card>
      )}
      {over && !room.trouble && (
        <Card className="notice">
          <p>{me.state === "left" ? "You’re no longer in this job." : "This job is over."}</p>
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
      {sharing(going, shown, row, (
      <ul ref={row} className="someones in-room" aria-label="Who is in this job">
        {shown.map((person, i) => {
          const at = doing(person, over ? undefined : waiting)
          return (
            <Someone key={person.id} size={face} name={person.you ? "You" : person.name} avatar={person.avatar} mark={mark[i]!} mood={at.mood} doing={at.words ?? ((going && farAlong(going, person.id)) || (person.state === "in" && !over ? signs[person.id]?.line : undefined))} faded={person.state !== "in" || !person.here}>
              {mine && inIt && !person.you && person.state !== "left" && (
                <Menu
                  className="person-more"
                  label={`More about ${cut(person.name)}`}
                  button={<Icon name="ellipsis" size={18} />}
                  items={[{ id: "out", label: `Take out ${cut(person.name)}`, icon: "x" }]}
                  onPick={() => setDialog({ out: person })}
                />
              )}
            </Someone>
          )
        })}
      </ul>
      ))}
      {alone && (
        <div className="empty">
          <p>
            <b>Nobody else is here yet</b>
          </p>
          <p>Asked: {and(room.people.filter((person) => !person.you && person.state === "asked").map((person) => cut(person.name)))}</p>
          <Link className="btn plain" to={`/circles/${room.circle}`}>
            Add someone to the room
          </Link>
        </div>
      )}
      {happens && written ? (
        <div className="job-columns">
          <div className="job-main">
            <Happens room={room} mine={inIt && !alone} />
          </div>
          <div className="job-side">
            <Chat room={room} say={inIt} />
          </div>
        </div>
      ) : (
        <>
          {happens && <Happens room={room} mine={inIt && !alone} />}
          {written && <Chat room={room} say={inIt} />}
        </>
      )}
      <Sharing room={room} />
      {dialog === "leave" && (
        <Sure title="Leave the job?" go="Leave the job" onClose={() => setDialog(undefined)} onGo={() => send("room", { id: room.id, leave: true })}>
          You can’t come back into this job.
        </Sure>
      )}
      {dialog === "close" && (
        <Sure title="Close the job?" go="Close it" onClose={() => setDialog(undefined)} onGo={() => send("room", { id: room.id, close: true })}>
          It ends for everyone, and all sharing ends with it.
        </Sure>
      )}
      {typeof dialog === "object" && (
        <Sure title={`Take out ${cut(dialog.out.name)}?`} go={`Take out ${cut(dialog.out.name)}`} onClose={() => setDialog(undefined)} onGo={() => send("room", { id: room.id, remove: dialog.out.id })}>
          Everyone sees it. They can’t come back into this job.
        </Sure>
      )}
    </Page>
  )
}

/** What happens in the room: what it is asked, and their own Pact's part in it. */
/** While a list is going, the people stand over the streams to the Mac that asked. */
function sharing(list: Room["lists"][number] | undefined, people: Member[], row: React.RefObject<HTMLUListElement | null>, members: React.ReactNode) {
  return list ? (
    <Streams list={list} people={people} row={row}>
      {members}
    </Streams>
  ) : (
    members
  )
}

function Happens({ room, mine }: { room: Room; mine: boolean }) {
  return (
    <>
      {room.lists.map((list) => (
        <Fragment key={list.id}>
          <Helping list={list} room={room} />
          <WhoDidWhat list={list} room={room} />
        </Fragment>
      ))}
      {room.steps.length > 0 && (
        <section aria-labelledby="asked">
          <h2 id="asked">Asked of everyone</h2>
          <div className="asks">
            {[...room.steps].reverse().map((step) => (
              <Group key={step.step} step={step} room={room} />
            ))}
          </div>
        </section>
      )}
      {room.shares.length > 0 && <Owed room={room} />}
      {mine && <YourPact room={room} />}
    </>
  )
}

/** Their own Pact's work for this room: asking it, what it needs from them, and how far it is. */
function YourPact({ room }: { room: Room }) {
  const now = useView("now")
  const [words, setWords] = useState("")
  const { busy, why, run } = useAction()
  function ask(event: FormEvent) {
    event.preventDefault()
    if (words.trim()) void run(async () => (await send("ask", { words: words.trim(), room: room.id }), setWords("")))
  }
  return (
    <section aria-labelledby="mine">
      <h2 id="mine">Your Pact</h2>
      {room.mine.jobs.length > 0 && (
        // One place for each job: what it asks while it asks, else how far it is.
        <ul className="rows">
          {room.mine.jobs.map((job) => {
            const needs = now?.asks.filter((one) => one.job === job.id) ?? []
            return needs.length ? (
              <li key={job.id} className="rows">
                {needs.map((one) => (
                  <Question key={one.id} question={one} open={() => go(`/job/${job.id}`)} />
                ))}
              </li>
            ) : (
              <JobRow key={job.id} job={job} />
            )
          })}
        </ul>
      )}
      <form className="say gel" onSubmit={ask}>
        <input aria-label="Ask your Pact" placeholder="Ask your Pact" value={words} onChange={(event) => setWords(event.target.value)} enterKeyHint="send" />
        <Button submit look="go" busy={busy} className="round" aria-label="Ask it">
          <Icon name="arrow-up" size={18} />
        </Button>
      </form>
      <Problem why={why} />
    </section>
  )
}

/** A new room that goes on from this one, without the Mac that keeps its order. */
function GoOn({ room, without }: { room: Room; without: Member }) {
  return (
    <Act
      look="go"
      onPress={async () => {
        const made = await send("openRoom", {
          circle: room.circle, words: room.title, rule: ruleWithout(room.rule, without.id), after: room.id,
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

// The choices up to the longest a shared job lasts, which is in limits.json, and that one last.
const LONGEST = limits.sharedJob.days * 1440
const LASTS: [number, string][] = [
  ...([[30, "30 minutes"], [60, "1 hour"], [120, "2 hours"], [1440, "1 day"]] as [number, string][]).filter(([minutes]) => minutes < LONGEST),
  [LONGEST, `${shown(limits.sharedJob.days)} ${limits.sharedJob.days === 1 ? "day" : "days"}`],
]

/** words: what it starts with, from a line of theirs their Pact offered to do. onOpened: it was started, and this is it. */
export function OpenRoom({ circle, onClose, words: given = "", onOpened }: { circle: Circle; onClose: () => void; words?: string; onOpened?: (room: string) => unknown }) {
  const others = circle.people.filter((person) => !person.you)
  const [words, setWords] = useState(given)
  const [asked, setAsked] = useState(() => new Set(others.map((person) => person.id))) // everyone in the room, to begin with
  // The room's own rule to begin with. Another choice here is for this one job.
  const first = ruleAtFirst(circle.rule, circle.people.map((person) => person.id))
  const [by, setBy] = useState<Rule["by"]>(first.by)
  const [leader, setLeader] = useState(first.by === "leader" ? first.leader : circle.people[0]!.id)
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
      await onOpened?.(room)
      onClose()
      go(`/room/${room}`)
    })
  }
  const toggle = (id: string) => setAsked((was) => new Set(was.has(id) ? [...was].filter((one) => one !== id) : [...was, id]))
  return (
    <Dialog title="Start a job together" onClose={onClose}>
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
        <WhoSaysYes by={by} onBy={setBy} leader={chosen} onLeader={setLeader} may={may}>
          {circle.rule && <p className="note">{by === first.by && (first.by !== "leader" || chosen === first.leader) ? "This is the room’s rule." : "The room’s rule is another. This choice is for this job only."}</p>}
        </WhoSaysYes>
        <Pick label="How long" value={String(minutes)} onPick={(value) => setMinutes(Number(value))} options={LASTS.map(([value, label]) => [String(value), label])} />
        <Problem why={why} />
        <div className="buttons end">
          <Button onClick={onClose}>Cancel</Button>
          <Button submit look="go" busy={busy}>
            Start it
          </Button>
        </div>
      </form>
    </Dialog>
  )
}

export function Pick({ label, value, options, onPick }: { label: string; value: string; options: [string, string][]; onPick: (value: string) => void }) {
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
