// A job for several people, as whoever asked sees it: the list before it is sent, and how each part stands after.
// Titles, words, notes and reasons may be somebody else's: they are only ever shown as text.
import { useState, type FormEvent } from "react"
import type { ListBody } from "../../../engine/src/types.ts"
import type { PartAsk } from "../../../service/src/parts.ts"
import type { Commands, PartLine, Room, WorkList } from "../../../service/src/contract.ts"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Act, Button, Card, Chip, Problem } from "../look/button.tsx"
import { Icon } from "../look/icon.tsx"
import { Menu } from "../look/menu.tsx"
import { cut } from "../look/people.tsx"
import { time } from "../look/words.ts"
import { useCircles } from "./circles.tsx"
import { Dialog } from "./dialog.tsx"
import { AT_THE_MAC, offered } from "./here.tsx"
import { signedIn } from "./phone-sign.ts"
import { Link } from "./router.tsx"

type State = PartLine["state"]
const STATES: Record<State, { words: string; icon: "clock" | "plus" | "play" | "search" | "check" | "info" | "triangle-alert" | "pause"; tone: "soft" | "warm" | "good" | "bad" }> = {
  waiting: { words: "Waiting", icon: "clock", tone: "soft" },
  open: { words: "Open", icon: "plus", tone: "soft" },
  working: { words: "Working", icon: "play", tone: "warm" },
  checking: { words: "Being checked", icon: "search", tone: "warm" },
  right: { words: "Checked", icon: "check", tone: "good" },
  used: { words: "Used, not checked", icon: "info", tone: "soft" },
  disputed: { words: "Disputed", icon: "triangle-alert", tone: "bad" },
  stuck: { words: "Stuck", icon: "pause", tone: "bad" },
}
export const BACK: State[] = ["checking", "right", "used", "disputed"]
const SETTLED: State[] = ["right", "used", "disputed"]
const TAKEN: State[] = ["working", "checking"]

export function StateMark({ state }: { state: State }) {
  const { words, icon, tone } = STATES[state]
  return (
    <Chip tone={tone}>
      <Icon name={icon} size={14} />
      {words}
    </Chip>
  )
}

export type Named = (id: string) => string
/** Who an id is, as the list's room knows them. */
export function useNames(list: WorkList): { name: Named; people: Room["people"] } {
  const room = useView(list.room && offered("room") ? `room/${list.room}` : undefined)
  const people = room?.people ?? []
  const name = (id: string) => {
    const person = people.find((one) => one.id === id)
    return person?.you ? "You" : cut(person?.name ?? id)
  }
  return { name, people }
}

const and = (words: string[]) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`)

/** "after 1 to 4" */
export function after(numbers: number[]) {
  const inARow = numbers.length > 2 && numbers.every((n, i) => i === 0 || n === numbers[i - 1]! + 1)
  return `after ${inARow ? `${numbers[0]} to ${numbers.at(-1)}` : and(numbers.map(String))}`
}

/** What has to be said beside a part that was spoiled or never checked. */
export function marks(part: PartLine, list: WorkList, name: Named): string[] {
  const out: string[] = []
  const wrong = part.checks.filter((check) => !check.right).map((check) => name(check.by))
  if (part.state === "used" && wrong.length) out.push(`Used although ${and(wrong)} ${wrong.length > 1 || wrong[0] === "You" ? "say" : "says"} something’s wrong`)
  if (part.state === "used" && !part.checks.length) out.push("Nobody else has checked this")
  if (part.state === "disputed") {
    const built = list.parts.filter((one) => one.after.includes(part.n) && (BACK.includes(one.state) || one.state === "working")).map((one) => String(one.n))
    if (built.length) out.push(`${built.length > 1 ? "Parts" : "Part"} ${and(built)} ${built.length > 1 ? "were" : "was"} built on it.`)
  }
  return out
}

export function checked(check: PartLine["checks"][number], name: Named) {
  const by = name(check.by)
  if (check.how === "person") return `${by} ${by === "You" ? "say" : "says"} ${check.right ? "it’s right" : "something’s wrong"}`
  const how = { form: "Form checked by", looked: "Pages opened again by", read: "Read by" }[check.how]
  return `${how} ${by === "You" ? "you" : by}${check.right ? "" : ": wrong"}`
}

const MARKS: Record<string, string> = { address: "This part holds your address.", name: "This part holds a name you know.", phone: "This part holds a phone number.", card: "This part holds a card." }

// ---------- Changing the list: the whole of it goes again, what is unchanged by its id ----------

type Change = Extract<Commands["list"][0], { parts: unknown }>["parts"][number]
type Draft = { id?: string; after: string[]; ask?: PartAsk; minutes: number; for?: string | undefined; from?: number | undefined; own?: string[] | undefined; changed?: true }

const drafts = (list: WorkList): Draft[] =>
  list.parts.map((part) => ({ id: part.id, after: part.after.map((n) => list.parts.find((one) => one.n === n)!.id), ask: list.asks?.[part.id], minutes: part.minutes, for: part.for, from: part.from, own: part.own }))

function sendParts(list: WorkList, next: Draft[]) {
  const was = drafts(list)
  const parts = next.map((draft): Change => {
    const before = was.find((one) => one.id === draft.id)
    const after = draft.after.filter((id) => next.some((one) => one.id === id))
    if (before && !draft.changed && after.length === before.after.length) return { id: draft.id! }
    const { title, words, columns, rows, files } = draft.ask!
    return { title, words, columns, rows, files, after: after.map((id) => next.findIndex((one) => one.id === id) + 1), minutes: draft.minutes, for: draft.for, from: draft.from, own: draft.own } as Change
  })
  return send("list", { list: list.id, parts })
}

// ---------- The list ----------

type Asking = { edit: PartLine | "new" } | { sure: PartLine; then: "edit" | "drop" }

export function YourList({ list }: { list: WorkList }) {
  const { name, people } = useNames(list)
  const [dialog, setDialog] = useState<Asking>()
  const { why, run } = useAction()
  const room = useView(list.room && offered("room") ? `room/${list.room}` : undefined) ?? undefined
  const signer = useView("browsers")?.signer
  const draft = list.state === "draft"
  const going = list.state === "going"
  if (list.state === "stopped") return null
  const may = offered("list") // a browser elsewhere only reads it
  const others = people.filter((person) => !person.you)

  function pick(part: PartLine, what: string) {
    if (what === "file") return void run(() => send("addFile", { job: list.job!, list: list.id, part: part.id }))
    if (what === "up") {
      const next = drafts(list), i = next.findIndex((one) => one.id === part.id)
      next.splice(i - 1, 2, next[i]!, next[i - 1]!)
      return void run(() => sendParts(list, next))
    }
    const then = what === "drop" ? "drop" : "edit"
    if (going && TAKEN.includes(part.state)) return setDialog({ sure: part, then })
    if (then === "edit") return setDialog({ edit: part })
    void run(() => (going ? send("list", { list: list.id, drop: part.id }) : sendParts(list, drafts(list).filter((one) => one.id !== part.id))))
  }

  return (
    <section aria-labelledby="list">
      <h2 id="list">{draft ? "Your list" : "The parts"}</h2>
      {!draft && (
        <p className="note">
          {list.parts.filter((part) => BACK.includes(part.state)).length} of {list.parts.length} back
          {going && list.helpers.length === 0 && " · Nobody is helping yet"}
        </p>
      )}
      {list.stuck && going && may && (
        <Card className="notice" role="group" aria-label={list.stuck.words}>
          <p>{list.stuck.words}</p>
          <div className="buttons">
            {([["Do it on my Mac", "mine"], ["Use it anyway", "use"], ["Leave it out", "drop"]] as const).map(([words, key]) => (
              <Act key={key} look={key === "mine" ? "go" : "plain"} onPress={() => send("list", { list: list.id, [key]: list.stuck!.part } as Commands["list"][0])}>
                {words}
              </Act>
            ))}
          </div>
        </Card>
      )}
      <ol className="parts" aria-label="The list">
        {list.parts.map((part, i) => {
          const menu = may && (draft || going) && !SETTLED.includes(part.state)
          return (
            <PartRow key={part.id} part={part} list={list} name={name} draft={draft}>
              {menu && (
                <Menu
                  label={`More about ${cut(part.title)}`}
                  button={<Icon name="ellipsis" size={18} />}
                  items={[
                    { id: "edit", label: "Change", icon: "pencil" },
                    ...(draft && i > 0 ? [{ id: "up", label: "Move up", icon: "arrow-up" as const }] : []),
                    ...(draft && list.job ? [{ id: "file", label: "Add a file", icon: "folder" as const }] : []),
                    { id: "drop", label: "Leave it out", icon: "trash-2" },
                  ]}
                  onPick={(what) => pick(part, what)}
                />
              )}
            </PartRow>
          )
        })}
      </ol>
      {draft && others.length > 0 && <p className="note">{and(others.map((person) => cut(person.name)))} see the titles. Helpers see their part.</p>}
      <div className="buttons">
        {!may && (draft || going) && <p className="note">{AT_THE_MAC}</p>}
        {may && (draft || going) && (
          <Button icon="plus" onClick={() => setDialog({ edit: "new" })}>
            Add a part
          </Button>
        )}
        {may && draft && (
          <>
            <Act onPress={() => send("list", { list: list.id, stop: true })}>Not now</Act>
            <Act look="go" onPress={() => send("list", { list: list.id, send: true, ...(list.sign?.made && signedIn(room, list, signer, list.sign.made as ListBody)) })}>
              Send
            </Act>
          </>
        )}
        {!draft && list.room && (
          <Link className="btn plain" to={`/room/${list.room}`}>
            See who did what
          </Link>
        )}
      </div>
      <Problem why={why} />
      {dialog && "sure" in dialog && (
        <Dialog title={cut(dialog.sure.title)} onClose={() => setDialog(undefined)}>
          <p>{name(dialog.sure.who!)} is on this one. Ask for it again?</p>
          <div className="buttons end">
            <Button onClick={() => setDialog(undefined)}>Cancel</Button>
            {dialog.then === "drop" ? (
              <Act look="danger" onPress={async () => (await send("list", { list: list.id, drop: dialog.sure.id }), setDialog(undefined))}>
                Yes, leave it out
              </Act>
            ) : (
              <Button look="go" onClick={() => setDialog({ edit: dialog.sure })}>
                Yes, change it
              </Button>
            )}
          </div>
        </Dialog>
      )}
      {dialog && "edit" in dialog && <Edit list={list} part={dialog.edit} people={others} onClose={() => setDialog(undefined)} />}
    </section>
  )
}

/** One part: its number and title, how it stands, and what is in it on asking. */
export function PartRow({ part, list, name, draft, children }: { part: PartLine; list: WorkList; name: Named; draft?: boolean; children?: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  const ask = list.asks?.[part.id]
  const who = part.who ? name(part.who) : part.for ? name(part.for) : "anyone"
  const plan = [part.after.length > 0 && (draft || part.state === "waiting") && after(part.after), part.from && `from ${time(part.from)}`, draft && `${who} · ${part.minutes} min`].filter(Boolean).join(" · ")
  const doing = [part.who && !draft && name(part.who), part.state === "working" && part.of && `${part.found ?? 0} of ${part.of}`, !part.who && !draft && part.for && `for ${name(part.for)}`].filter(Boolean).join(" · ")
  const title = (
    <>
      <span className="n">{part.n}</span> {part.title}
    </>
  )
  return (
    <li className="part">
      <div className="part-words">
        {ask ? (
          <button type="button" className="part-title" aria-expanded={open} onClick={() => setOpen(!open)}>
            {title}
            <Icon name={open ? "chevron-down" : "chevron-right"} size={16} />
          </button>
        ) : (
          <p className="part-title">{title}</p>
        )}
        {plan && <p className="note">{plan}</p>}
        {doing && <p className="note">{doing}</p>}
        {!draft && part.checks.map((check, i) => (
          <p key={i} className="note">
            {checked(check, name)}
            {check.why && <span className="why">{check.why}</span>}
          </p>
        ))}
        {marks(part, list, name).map((words) => (
          <p key={words} className="note">
            {words}
          </p>
        ))}
        {part.note && <p className="note said">{part.note}</p>}
        {ask && ask.mentions.map((what) => (
          <p key={what} className="holds">
            <Icon name="info" size={14} />
            {MARKS[what] ?? `This part holds your ${what}.`}
          </p>
        ))}
        {open && ask && (
          <div className="asked-words">
            <p>{ask.words}</p>
            {ask.columns && <p className="note">Columns: {ask.columns.join(", ")}</p>}
            {ask.files?.map((file) => (
              <p key={file.print} className="note">
                File: {file.name}
              </p>
            ))}
          </div>
        )}
      </div>
      {!draft && <StateMark state={part.state} />}
      {children}
    </li>
  )
}

function Edit({ list, part, people, onClose }: { list: WorkList; part: PartLine | "new"; people: Room["people"]; onClose: () => void }) {
  const was = part === "new" ? undefined : list.asks?.[part.id]
  const [title, setTitle] = useState(was?.title ?? "")
  const [words, setWords] = useState(was?.words ?? "")
  const [who, setWho] = useState(part === "new" ? "" : (part.for ?? ""))
  const [minutes, setMinutes] = useState(part === "new" ? 30 : part.minutes)
  const { busy, why, run, say } = useAction()
  function save(event: FormEvent) {
    event.preventDefault()
    if (!title.trim() || !words.trim()) return say("Say what it is called and what to do.")
    const { mentions: _, ...ask } = was ?? { mentions: [] as string[] }
    const next = drafts(list)
    const changed = { ask: { ...ask, title: title.trim(), words: words.trim() } as PartAsk, minutes, for: who || undefined, changed: true as const }
    if (part === "new") next.push({ after: [], ...changed })
    else Object.assign(next.find((one) => one.id === part.id)!, changed, { id: part.id })
    void run(async () => (await sendParts(list, next), onClose()))
  }
  return (
    <Dialog title={part === "new" ? "Add a part" : "Change a part"} onClose={onClose}>
      <form onSubmit={save}>
        <label className="labelled">
          Title
          <input className="field" value={title} maxLength={200} onChange={(event) => setTitle(event.target.value)} />
        </label>
        <label className="labelled">
          What to do
          <textarea className="field" rows={4} value={words} maxLength={20_000} onChange={(event) => setWords(event.target.value)} />
        </label>
        <label className="labelled">
          Who
          <span className="select">
            <select className="field" value={who} onChange={(event) => setWho(event.target.value)}>
              <option value="">Anyone</option>
              {people.map((person) => (
                <option key={person.id} value={person.id}>
                  {cut(person.name)}
                </option>
              ))}
            </select>
            <Icon name="chevron-down" size={16} />
          </span>
        </label>
        <label className="labelled">
          At most, in minutes
          <input className="field" type="number" min={1} max={720} value={minutes} onChange={(event) => setMinutes(Number(event.target.value))} />
        </label>
        <Problem why={why} />
        <div className="buttons end">
          <Button onClick={onClose}>Cancel</Button>
          <Button submit look="go" busy={busy}>
            Save
          </Button>
        </div>
      </form>
    </Dialog>
  )
}

// ---------- Asking for help with a job ----------

export function GetHelp({ job }: { job: string }) {
  const circles = useCircles()?.filter((circle) => circle.people.length > 1)
  const [open, setOpen] = useState(false)
  if (!offered("getHelp") || !circles?.length) return null
  return (
    <>
      <Button icon="users" onClick={() => setOpen(true)}>
        Get help
      </Button>
      {open && <Ask job={job} circles={circles} onClose={() => setOpen(false)} />}
    </>
  )
}

function Ask({ job, circles, onClose }: { job: string; circles: NonNullable<ReturnType<typeof useCircles>>; onClose: () => void }) {
  const [id, setId] = useState(circles[0]!.id)
  const [left, setLeft] = useState(() => new Set<string>())
  const { busy, why, run, say } = useAction()
  const circle = circles.find((one) => one.id === id) ?? circles[0]!
  const people = circle.people.filter((person) => !person.you)
  const asked = people.filter((person) => !left.has(person.id))
  function ask(event: FormEvent) {
    event.preventDefault()
    if (!asked.length) return say("Ask at least one person.")
    void run(async () => (await send("getHelp", { job, circle: circle.id, people: asked.map((person) => person.id) }), onClose()))
  }
  return (
    <Dialog title="Get help" onClose={onClose}>
      <form onSubmit={ask}>
        <label className="labelled">
          Which circle
          <span className="select">
            <select className="field" value={id} onChange={(event) => setId(event.target.value)}>
              {circles.map((one) => (
                <option key={one.id} value={one.id}>
                  {cut(one.name)}
                </option>
              ))}
            </select>
            <Icon name="chevron-down" size={16} />
          </span>
        </label>
        <fieldset>
          <legend>Who</legend>
          {people.map((person) => (
            <label key={person.id} className="tick">
              <input type="checkbox" checked={!left.has(person.id)} onChange={() => setLeft((was) => new Set(was.has(person.id) ? [...was].filter((one) => one !== person.id) : [...was, person.id]))} />
              <span>{cut(person.name)}</span>
            </label>
          ))}
        </fieldset>
        <Problem why={why} />
        <div className="buttons end">
          <Button onClick={onClose}>Cancel</Button>
          <Button submit look="go" busy={busy}>
            Ask them
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
