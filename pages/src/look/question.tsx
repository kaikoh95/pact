// Pact's question, the same on a page and on the layer over other apps.
import { useState, type FormEvent } from "react"
import type { Question as Asked } from "../../../service/src/contract.ts"
import type { Private } from "../../../engine/src/types.ts"
import { usePart } from "../app/help.tsx"
import { offered } from "../app/here.tsx"
import { send, useView } from "../line.ts"
import { typeHere } from "../live/private.tsx"
import { away, signs } from "../wire.ts"
import { useAction } from "./action.ts"
import { Act, Button, Problem } from "./button.tsx"
import { Icon } from "./icon.tsx"
import { useKeepPlace } from "./keep.ts"
import { time } from "./words.ts"
import { WhoPays, type Shares } from "./shares.tsx"

const KEPT: Record<Private, string> = {
  password: "Pact won’t see your password. It covers its eyes until you hand back.",
  card: "Pact won’t see your card. It covers its eyes until you hand back.",
  code: "Pact won’t see the code. It covers its eyes until you hand back.",
  check: "This check is for a person. Pact covers its eyes until you hand back.",
}

/** `inJob`: on the job's own page, whose heading is its title already. */
export function Question({ question, open, level = 3, inJob }: { question: Asked; open?: () => void; level?: 2 | 3; inJob?: true }) {
  const { busy, why, run } = useAction()
  const [answered, setAnswered] = useState(false)
  const [ahead, setAhead] = useState(false)
  const [words, setWords] = useState("")
  // What the room would read: the last line can be changed before it goes.
  const theirs = question.kind === "room" ? question.lines.at(-1) : undefined
  const [line, setLine] = useState(theirs ?? "")
  // Exactly what would leave this Mac, to be read and changed before it goes.
  const [leaving, setLeaving] = useState(question.shows ?? "")
  // Whether the price is shared, and how: nothing means they pay it, undefined means it doesn't add up yet.
  const [shares, setShares] = useState<Shares | null | undefined>(null)
  const Title = `h${level}` as const
  const stuck = busy || answered
  // Away from the Mac, a yes or a no is signed here, with a key this browser never gives away.
  const signer = useView("browsers")?.signer
  const decide = (yes: boolean, more: { ahead?: true; words?: string; shares?: Shares } = {}) => {
    const about = question.kind === "yes" ? question.sign : undefined
    const signed = about && signer && signs()?.(about.log, { as: "person", id: signer.person, device: signer.device },
      { kind: "action.answered", action: about.action, yes, ...(yes && about.over && { over: true }) })
    return send("answer", { question: question.id, yes, ...more, ...(signed && { signed }) })
  }
  // Once it goes: to Hand back if they took over, or else the next question or the heading.
  const card = useKeepPlace<HTMLDivElement>('[data-turn="back"]')

  const answer = (work: () => Promise<unknown>) =>
    void run(async () => {
      await work()
      // The card goes when the view says so. Until then a second press must not answer again.
      setAnswered(true)
    })
  // A paired browser can type a private thing itself. A check is for eyes and fingers, not for a field.
  const here = away() && !!question.private && question.private !== "check"
  const yes = () =>
    here
      ? answer(async () => {
          // Asked for before the take, so that the field is there as soon as the window is theirs.
          typeHere(question.job, question.private, question.title)
          await send("take", { job: question.job })
          open?.()
        })
      : answer(() => (question.kind === "yours" ? send("take", { job: question.job }) : decide(true, { ...(ahead ? { ahead: true as const } : {}), ...(theirs !== undefined && line.trim() !== theirs ? { words: line.trim() } : {}), ...(question.kind === "leaves" && leaving !== question.shows ? { words: leaving } : {}), ...(shares ? { shares } : {}) })))
  const say = (event: FormEvent) => {
    event.preventDefault()
    if (words.trim() && !stuck) answer(() => send("answer", { question: question.id, words: words.trim() }))
  }

  return (
    <div ref={card} className="ask" role="group" aria-label={question.title} tabIndex={-1}>
      {question.jobTitle && !inJob &&
        (open ? (
          <button type="button" className="ask-job link" onClick={open}>
            {question.jobTitle}
          </button>
        ) : (
          <p className="ask-job">{question.jobTitle}</p>
        ))}
      <Title className="ask-title">{question.title}</Title>
      {question.lines.slice(0, theirs === undefined ? undefined : -1).map((line, i) => (
        <p key={i} className="ask-line">
          {line}
        </p>
      ))}
      {question.kind === "second" && <p className="ask-line">Since {time(question.at)}</p>}
      {theirs !== undefined && (
        <label className="labelled">
          Everyone in the job will read this
          <input className="field" value={line} maxLength={500} onChange={(event) => setLine(event.target.value)} />
        </label>
      )}
      {question.kind === "leaves" && (
        <>
          <label className="labelled">
            Exactly this goes
            <textarea className="field" rows={Math.min(12, leaving.split("\n").length + 2)} value={leaving} onChange={(event) => setLeaving(event.target.value)} />
          </label>
          <AddFile job={question.job} />
        </>
      )}
      {question.kind === "room" && question.money && <WhoPays job={question.job} price={question.money} onShares={setShares} />}
      {question.private && (
        <p className="ask-kept">
          <Icon name="lock" size={16} />
          <span>{KEPT[question.private]}</span>
        </p>
      )}
      {question.choices && (
        <div className="ask-choices">
          {question.choices.map((choice) => (
            <Button key={choice} busy={stuck} onClick={() => answer(() => send("answer", { question: question.id, words: choice }))}>
              {choice}
            </Button>
          ))}
        </div>
      )}
      {question.kind === "open" && (
        <form className="ask-say" onSubmit={say}>
          <input className="field" aria-label="Your answer" placeholder="Your answer" value={words} onChange={(event) => setWords(event.target.value)} />
          <Button submit look="go" busy={stuck}>
            {question.yes}
          </Button>
        </form>
      )}
      {question.ahead && (
        <label className="tick">
          <input type="checkbox" checked={ahead} onChange={(event) => setAhead(event.target.checked)} />
          <span>{question.ahead}</span>
        </label>
      )}
      <div className="ask-buttons">
        {/* What has nothing to say no to has no such button. */}
        {question.no && (
          <Button busy={stuck} onClick={() => answer(() => decide(false))}>
            {question.no}
          </Button>
        )}
        {/* Where a yes is one of several, each of them is a button above. */}
        {question.kind !== "open" && question.kind !== "second" && !(question.kind === "yes" && question.choices) && (
          <Button look="go" busy={stuck} disabled={shares === undefined} onClick={yes}>
            {here ? "Type it here" : question.yes}
          </Button>
        )}
      </div>
      <Problem why={why} />
    </div>
  )
}

/** A file of this Mac to go with a part. */
function AddFile({ job }: { job: string }) {
  const part = usePart(useView(`job/${job}`)?.part)
  if (!offered("addFile") || !part.list || !part.line) return null
  return (
    <Act icon="plus" onPress={() => send("addFile", { job, list: part.list!.id, part: part.line!.id })}>
      Add a file
    </Act>
  )
}
