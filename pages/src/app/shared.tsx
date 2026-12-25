// A list in its room: who did what, as one table, and the streams from the helpers to the Mac that asked. Titles,
// reasons and names of Macs may be somebody else's: they are only ever shown as text.
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from "react"
import type { PartLine, Room, WorkList } from "../../../service/src/contract.ts"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Act, Button, Card, Problem } from "../look/button.tsx"
import { cut } from "../look/people.tsx"
import { Receipt } from "../look/receipt.tsx"
import { Dialog } from "./dialog.tsx"
import { after, BACK, checked, marks, StateMark } from "./list.tsx"
import { checkBody, signedIn } from "./phone-sign.ts"
import { Link } from "./router.tsx"

const NEWS = 10_000

export const back = (list: WorkList) => `${list.parts.filter((part) => BACK.includes(part.state)).length} of ${list.parts.length} back`
const resultsOf = (list: WorkList, who: string) => list.parts.filter((part) => part.who === who && BACK.includes(part.state)).length

/** How far somebody is with a list, for under their avatar. */
export function farAlong(list: WorkList, who: string): string | undefined {
  const theirs = list.parts.filter((part) => part.who === who)
  const working = theirs.find((part) => part.state === "working")
  if (working) return working.of ? `${working.found ?? 0} of ${working.of}` : "Working"
  if (theirs.length) return `${resultsOf(list, who)} back`
  return list.helpers.includes(who) ? "Helping" : undefined
}

/** What changed, told at most once in ten seconds. */
function useNews(words: string) {
  const [said, setSaid] = useState("")
  const last = useRef(0)
  useEffect(() => {
    const later = setTimeout(() => ((last.current = Date.now()), setSaid(words)), Math.max(0, last.current + NEWS - Date.now()))
    return () => clearTimeout(later)
  }, [words])
  return said
}

/** Who has just sent something: their stream moves for a moment, and only then. */
function useFlowing(list: WorkList) {
  const [flowing, setFlowing] = useState<string[]>([])
  const had = useRef(new Map<string, number>())
  const counts = list.helpers.map((who) => `${who}:${resultsOf(list, who)}`).join()
  useEffect(() => {
    const came = list.helpers.filter((who) => resultsOf(list, who) > (had.current.get(who) ?? Infinity))
    had.current = new Map(list.helpers.map((who) => [who, resultsOf(list, who)]))
    if (!came.length || document.hidden) return
    setFlowing((were) => [...new Set([...were, ...came])])
    setTimeout(() => setFlowing((were) => were.filter((who) => !came.includes(who))), 1500)
  }, [counts])
  return flowing
}

/** The people, and under them the Mac that asked, with a stream from each helper to it. */
export function Streams({ list, people, row, children }: { list: WorkList; people: Room["people"]; row: RefObject<HTMLUListElement | null>; children: ReactNode }) {
  const whole = useRef<HTMLDivElement>(null)
  const hub = useRef<HTMLDivElement>(null)
  const [paths, setPaths] = useState<{ id: string; kind: string; d: string }[]>([])
  const flowing = useFlowing(list)
  const asker = people.find((person) => person.id === list.asker)
  useLayoutEffect(() => {
    const draw = () => {
      const at = whole.current!.getBoundingClientRect()
      const to = hub.current!.getBoundingClientRect()
      const end = [to.x + to.width / 2 - at.x, to.y - at.y] as const
      const items = [...row.current!.children]
      const next = people.flatMap((person, i) => {
        if (!list.helpers.includes(person.id) || !items[i]) return []
        const from = items[i]!.getBoundingClientRect()
        const [x, y] = [from.x + from.width / 2 - at.x, from.bottom - at.y]
        return [{ id: person.id, kind: person.avatar, d: `M${x} ${y} C${x} ${y + 36}, ${end[0]} ${end[1] - 36}, ${end[0]} ${end[1]}` }]
      })
      setPaths((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next))
    }
    draw()
    const watch = new ResizeObserver(draw)
    watch.observe(whole.current!)
    return () => watch.disconnect()
  })
  return (
    <div className="sharing" ref={whole}>
      {children}
      <svg className="streams" aria-hidden="true">
        {paths.map((path) => (
          <path key={path.id} d={path.d} data-kind={path.kind} data-flowing={flowing.includes(path.id) || undefined} />
        ))}
      </svg>
      <div className="hub" ref={hub}>
        <b>{cut(asker?.name ?? "Their")}’s Mac</b>
        <span>{back(list)}</span>
      </div>
    </div>
  )
}

export function WhoDidWhat({ list, room }: { list: WorkList; room: Room }) {
  const me = room.people.find((person) => person.you)!
  const name = (id: string) => (id === me.id ? "You" : cut(room.people.find((person) => person.id === id)?.name ?? id))
  const mac = (part: PartLine) => (part.mac ?? (part.who === me.id ? "Your Mac" : part.who ? `${name(part.who)}’s Mac` : part.for ? `For ${name(part.for)}` : "Nobody yet"))
  const [wrong, setWrong] = useState<PartLine>()
  const [stop, setStop] = useState(false)
  const [record, setRecord] = useState(false)
  const [saved, setSaved] = useState<string>()
  const saving = useAction()
  const news = useNews(back(list))
  const mine = list.asker === me.id
  const signer = useView("browsers")?.signer
  const check = async (part: PartLine, right: boolean, why?: string) => {
    const body = checkBody(list, part, right, why ?? "")
    return send("checkPart", { room: room.id, list: list.id, part: part.id, right, ...(why && { why }), ...(body && (await signedIn(room, list, signer, body))) })
  }
  if (list.state === "draft") return null
  return (
    <section aria-labelledby={`did-${list.id}`}>
      <h2 id={`did-${list.id}`}>Who did what</h2>
      <p className="note">
        {list.title} · Asked by {mine ? "you" : name(list.asker)}
      </p>
      <p className="hidden news" aria-live="polite">
        {news}
      </p>
      <Card className="did">
        <table aria-labelledby={`did-${list.id}`}>
          <thead>
            <tr>
              <th scope="col">Part</th>
              <th scope="col">Done by</th>
              <th scope="col">Checked</th>
            </tr>
          </thead>
          <tbody>
            {list.parts.map((part) => (
              <tr key={part.id}>
                <td>
                  <span className="n">{part.n}</span> {part.title}
                  {part.state === "waiting" && part.after.length > 0 && <span className="note">{after(part.after)}</span>}
                </td>
                <td>{mac(part)}</td>
                <td>
                  <StateMark state={part.state} />
                  {part.checks.map((one, i) => (
                    <span key={i} className="note">
                      {checked(one, name)}
                      {one.why && <span className="why">{one.why}</span>}
                    </span>
                  ))}
                  {marks(part, list, name).map((words) => (
                    <span key={words} className="note">
                      {words}
                    </span>
                  ))}
                  {room.state === "in" && BACK.includes(part.state) && part.who !== me.id && !part.checks.some((one) => one.by === me.id) && (
                    <span className="judge">
                      <Act onPress={() => check(part, true)}>It’s right</Act>
                      <Button onClick={() => setWrong(part)}>Something’s wrong</Button>
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <div className="buttons">
        <Button onClick={() => setRecord(true)}>See the record</Button>
      </div>
      {record && (
        <Dialog title="The record" onClose={() => setRecord(false)}>
          <ol className="receipts">
            {list.parts.map((part) => (
              <Receipt key={part.id} part={part} asker={mine ? "you" : name(list.asker)} name={name} mac={mac} />
            ))}
          </ol>
          <p className="note">The proof is the shared job’s entries about this list. It holds no words.{mine ? " You can add the results, so that they can be compared with what was signed." : ""}</p>
          {saved && (
            <p className="note" role="status">
              Saved to {saved}
            </p>
          )}
          <Problem why={saving.why} />
          <div className="buttons end">
            <Button onClick={() => setRecord(false)}>Close</Button>
            {mine && (
              <Button busy={saving.busy} onClick={() => void saving.run(async () => setSaved((await send("saveProof", { room: room.id, list: list.id, results: true })).file))}>
                Save with the results
              </Button>
            )}
            <Button look="go" icon="download" busy={saving.busy} onClick={() => void saving.run(async () => setSaved((await send("saveProof", { room: room.id, list: list.id })).file))}>
              Save proof
            </Button>
          </div>
        </Dialog>
      )}
      {mine && list.state === "going" && (
        <div className="buttons">
          {list.job && (
            <Link className="btn plain" to={`/job/${list.job}`}>
              Change the list
            </Link>
          )}
          <Button look="danger" onClick={() => setStop(true)}>
            Stop the job
          </Button>
        </div>
      )}
      {wrong && <Wrong part={wrong} onClose={() => setWrong(undefined)} onSend={(why) => check(wrong, false, why)} />}
      {stop && (
        <Dialog title="Stop the job?" onClose={() => setStop(false)}>
          <p>Nothing more is done for it. What is already back stays.</p>
          <div className="buttons end">
            <Button onClick={() => setStop(false)}>Cancel</Button>
            <Act look="danger" onPress={async () => (await send("list", { list: list.id, stop: true }), setStop(false))}>
              Stop it
            </Act>
          </div>
        </Dialog>
      )}
    </section>
  )
}

function Wrong({ part, onSend, onClose }: { part: PartLine; onSend: (why: string) => Promise<unknown>; onClose: () => void }) {
  const [why, setWhy] = useState("")
  const action = useAction()
  function submit(event: FormEvent) {
    event.preventDefault()
    void action.run(async () => (await onSend(why.trim()), onClose()))
  }
  return (
    <Dialog title={cut(part.title)} onClose={onClose}>
      <form onSubmit={submit}>
        <label className="labelled">
          What is wrong?
          <textarea className="field" rows={3} value={why} maxLength={2000} onChange={(event) => setWhy(event.target.value)} />
        </label>
        <Problem why={action.why} />
        <div className="buttons end">
          <Button onClick={onClose}>Cancel</Button>
          <Button submit look="go" busy={action.busy}>
            Send
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
