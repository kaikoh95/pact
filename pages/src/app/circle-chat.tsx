// A room's chat: what its people write to each other, job or no job. The lines are kept on each one's own Mac, and
// this page only shows them. Also the mark that says something new came, and the strip that says so on every page.
import { limits } from "../../../engine/src/limits.ts"
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react"
import type { ChatLine, Circle, CircleChat as Chat } from "../../../service/src/contract.ts"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Act, Button, Card, Problem, Switch } from "../look/button.tsx"
import { Icon } from "../look/icon.tsx"
import { cut } from "../look/people.tsx"
import { Block, Pill, Skeleton } from "../look/skeleton.tsx"
import { day, time } from "../look/words.ts"
import { OfferLine, useOffers } from "./offer.tsx"
import { EyesSwitches } from "./room-eyes.tsx"
import { Link } from "./router.tsx"

const when = (at: number) => (day(at) === "Today" ? time(at) : `${day(at)}, ${time(at)}`)

/** How many rooms have something new that isn't muted, and how many lines that is. */
export function unseenIn(circles: Circle[] | null | undefined) {
  const loud = (circles ?? []).filter((circle) => circle.chat && circle.chat.unseen > 0 && !circle.chat.mute)
  return { rooms: loud, lines: loud.reduce((sum, circle) => sum + circle.chat!.unseen, 0) }
}

/** A dot with a number, beside a room or the Circle place. Nothing while all is seen. */
export function Unseen({ count, quiet, label }: { count: number; quiet?: boolean; label?: string }) {
  if (count <= 0) return null
  return (
    <span className="unseen" data-quiet={quiet || undefined} aria-label={label ? `${count} ${label}` : count === 1 ? "1 new line" : `${count} new lines`}>
      {count > 99 ? "99+" : count}
    </span>
  )
}

const names = (by: string[] | undefined) => {
  const all = (by ?? []).map((name) => cut(name))
  if (all.length === 0) return "Someone"
  if (all.length === 1) return all[0]!
  if (all.length === 2) return `${all[0]} and ${all[1]}`
  return `${all[0]} and ${all.length - 1} others`
}

/** On every page but the room's own: somebody wrote, or started a job. It goes once the room is looked at. */
export function ChatStrip({ path }: { path: string }) {
  const { rooms, lines } = unseenIn(useView("circles"))
  const [hidden, setHidden] = useState(0) // how many lines there were when it was put away
  const here = rooms.filter((circle) => path !== `/circles/${circle.id}`)
  if (!here.length || lines <= hidden) return null
  const one = here.length === 1 ? here[0]! : undefined
  return (
    <aside className="call-strip chat-strip gel" aria-label="New in your rooms">
      <Link to={one ? `/circles/${one.id}` : "/rooms"} className="call-strip-to">
        <Icon name="users" size={20} />
        <span>{one ? `${names(one.chat!.by)} ${one.chat!.job ? "started a shared job" : "wrote"} in ${cut(one.name)}` : `New in ${here.length} rooms`}</span>
      </Link>
      <Button onClick={() => setHidden(lines)}>Not now</Button>
    </aside>
  )
}

export function ChatSkeleton() {
  return (
    <Skeleton>
      <section>
        <Card className="said">
          <div className="said-lines">
            <ol className="chat">
              <li>
                <Block tall={40} w="13em" round={18} />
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
    </Skeleton>
  )
}

/** The room's chat, for whoever is in it. It tells the Mac when it is looked at, so no notice comes for what is read. */
export function CircleChat({ circle }: { circle: Circle }) {
  const chat = useView(`chat/${circle.id}`)
  if (chat === undefined) return <ChatSkeleton />
  if (!chat) return null
  return <Lines circle={circle} chat={chat} />
}

function Lines({ circle, chat }: { circle: Circle; chat: Chat }) {
  const [words, setWords] = useState("")
  const [older, setOlder] = useState<{ lines: ChatLine[]; more: boolean }>()
  const { busy, why, run } = useAction()
  const earlier = useAction()
  const switches = useAction()
  const id = circle.id
  const offers = useOffers({ circle: id })
  const who = (member?: string) => circle.people.find((person) => person.id === member)
  // what was fetched before the view's own, without a line twice
  const seen = new Set(chat.lines.map((line) => line.id))
  const lines = [...(older?.lines ?? []).filter((line) => !seen.has(line.id)), ...chat.lines]
  const more = older ? older.more : chat.more

  // It opens at the newest, and stays there as more is written, unless they have scrolled up to read.
  const box = useRef<HTMLDivElement>(null)
  const newest = useRef(true)
  const last = chat.lines.at(-1)?.id
  useLayoutEffect(() => {
    if (newest.current && box.current) box.current.scrollTop = box.current.scrollHeight
  }, [last, chat.answering])

  // Looked at: the page can be seen. Said again whenever something new came while it is.
  useEffect(() => {
    const look = () => {
      if (chat.unseen > 0 && document.visibilityState === "visible") void send("chat", { circle: id, seen: true }).catch(() => {})
    }
    look()
    document.addEventListener("visibilitychange", look)
    return () => document.removeEventListener("visibilitychange", look)
  }, [id, chat.unseen])

  function say(event: FormEvent) {
    event.preventDefault()
    const said = words.trim()
    if (!said) return
    newest.current = true
    void run(async () => (await send("chat", { circle: id, say: said }), setWords(""), offers.wrote()))
  }
  const showEarlier = () =>
    earlier.run(async () => {
      const first = lines[0]
      if (!first) return
      const got = await send("chat", { circle: id, before: first.id })
      if (!got) return
      const at = box.current, from = at ? at.scrollHeight - at.scrollTop : 0
      setOlder({ lines: [...got.lines, ...(older?.lines ?? [])], more: got.more })
      // what they were reading stays where it was
      requestAnimationFrame(() => at && (at.scrollTop = at.scrollHeight - from))
    })

  const myPact = cut(chat.pactName)
  return (
    <section aria-labelledby="chat" className="room-chat">
      <h2 id="chat">Chat</h2>
      <Card className="said">
        <div ref={box} className="said-lines" role="region" aria-labelledby="chat" tabIndex={0} onScroll={({ currentTarget: at }) => (newest.current = at.scrollHeight - at.scrollTop - at.clientHeight < 40)}>
          {lines.length === 0 && <p className="note">Nothing here yet. Write to everyone in {cut(circle.name)}.</p>}
          {more && (
            <p className="chat-earlier">
              <Act onPress={showEarlier}>Show earlier</Act>
            </p>
          )}
          <ol className="chat">
            {lines.map((line) => {
              const person = who(line.who)
              const name = person?.you ? "You" : cut(person?.name ?? "Someone")
              if (line.job) {
                return (
                  <li key={line.id} className="chat-job">
                    <span>
                      {line.job.is === "started" ? `${line.who ? name : "Someone"} started a shared job: ` : "A shared job ended: "}
                      <Link to={`/room/${line.job.room}`}>{cut(line.job.title)}</Link>
                    </span>
                    <time>{when(line.at)}</time>
                  </li>
                )
              }
              return (
                <li key={line.id} data-from={person?.you && !line.pact ? "you" : "them"} data-pact={line.pact || undefined}>
                  <span className="who" data-kind={person?.avatar}>
                    {line.pact ? (person?.you ? "Your Pact" : `${name}’s Pact`) : name}
                  </span>
                  <p>{line.words}</p>
                  <time>{when(line.at)}</time>
                </li>
              )
            })}
            {chat.answering && (
              <li className="chat-job" role="status">
                <span>Your Pact is writing…</span>
              </li>
            )}
          </ol>
        </div>
        <OfferLine id={id} circle={circle} />
        <form className="say gel" onSubmit={say}>
          <input aria-label={`Write to everyone in ${cut(circle.name)}`} placeholder="Write to everyone" value={words} maxLength={limits.chat.letters} onChange={(event) => (setWords(event.target.value), event.target.value && offers.writing())} />
          <Button submit look="go" busy={busy} className="round" aria-label="Send">
            <Icon name="arrow-up" size={18} />
          </Button>
        </form>
      </Card>
      <Problem why={why ?? earlier.why ?? switches.why} />
      <ul className="lines chat-switches">
        <li>
          <span>
            <span>Mute</span>
            <span className="note">No notices from this room.</span>
          </span>
          <Switch label="Mute this room" on={chat.mute} busy={switches.busy} onChange={(on) => void switches.run(() => send("chat", { circle: id, mute: on }))} />
        </li>
        <li>
          <span>
            <span>My Pact may answer here</span>
            <span className="note">
              {chat.pact ? `It answers a line that says “@pact” or “${myPact}”. ` : ""}It only talks. It sees this chat and nothing else, and can’t do anything on your Mac from here.
            </span>
          </span>
          <Switch label="My Pact may answer here" on={chat.pact} busy={switches.busy} onChange={(on) => void switches.run(() => send("chat", { circle: id, pact: on }))} />
        </li>
        <EyesSwitches circle={circle} />
      </ul>
    </section>
  )
}
