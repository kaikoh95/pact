import { useState, type FormEvent } from "react"
import type { Question as Asked } from "../../../service/src/contract.ts"
import type { Private } from "../../../engine/src/types.ts"
import { usePart } from "../app/help.tsx"
import { send, useView } from "../line.ts"
import { typeHere } from "../live/private.tsx"
import { away, signs } from "../wire.ts"
import { useAction } from "./action.ts"
import { Act, Button, Problem } from "./button.tsx"
import { Icon } from "./icon.tsx"
import { useKeepPlace } from "./keep.ts"
import { onMac } from "./macs.ts"
import { time } from "./words.ts"
import { WhoPays, type Shares } from "./shares.tsx"

const KEPT: Record<Private, string> = {
  password: "Pact won’t see your password. It covers its eyes until you hand back.",
  card: "Pact won’t see your card. It covers its eyes until you hand back.",
  code: "Pact won’t see the code. It covers its eyes until you hand back.",
  check: "This check is for a person. Pact covers its eyes until you hand back.",
}

export function Question({ question, open, level = 3, inJob }: { question: Asked; open?: () => void; level?: 2 | 3; inJob?: true }) {
  const { busy, why, run } = useAction()
  const [answered, setAnswered] = useState(false)
  const [ahead, setAhead] = useState(false)
  const [words, setWords] = useState("")
  const theirs = question.kind === "room" ? question.lines.at(-1) : undefined
  const [line, setLine] = useState(theirs ?? "")
  const [leaving, setLeaving] = useState(question.shows ?? "")
  const [shares, setShares] = useState<Shares | null | undefined>(null)
  const Title = `h${level}` as const
  const stuck = busy || answered
  const signer = useView("browsers")?.signer
  const decide = (yes: boolean, more: { ahead?: true; words?: string; shares?: Shares } = {}) => {
    const about = question.kind === "yes" ? question.sign : undefined
    const signed = about && signer && signs()?.(about.log, { as: "person", id: signer.person, device: signer.device },
      { kind: "action.answered", action: about.action, yes, ...(yes && about.over && { over: true }) })
    return send("answer", { question: question.id, yes, ...more, ...(signed && { signed }) })
  }
  const [allows, stillAsks] = question.ahead?.split(/\. (.*)/s) ?? []
  const card = useKeepPlace<HTMLDivElement>('[data-turn="back"]')
  // A yes or no that is signed belongs to the device it is pressed on, so it is pressed on the Mac that holds the job.
  const there = question.on && (question.kind === "yes" || question.kind === "yours" || !!question.private) ? question.on.name : undefined

  const answer = (work: () => Promise<unknown>) =>
    void run(async () => {
      await work()
      setAnswered(true)
    })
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
      {question.on && !inJob && (
        <span className="on-mac" data-away={question.on.away || undefined}>
          <Icon name="laptop" size={14} />
          {onMac(question.on)}
        </span>
      )}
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
      {!there && (
        <>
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
              <span>
                {allows}
                {stillAsks && <span className="note">{stillAsks}</span>}
              </span>
            </label>
          )}
          <div className="ask-buttons">
            {question.no && (
              <Button busy={stuck} onClick={() => answer(() => decide(false))}>
                {question.no}
              </Button>
            )}
            {question.kind !== "open" && question.kind !== "second" && !(question.kind === "yes" && question.choices) && (
              <Button look="go" busy={stuck} disabled={shares === undefined} onClick={yes}>
                {here ? "Type it here" : question.yes}
              </Button>
            )}
          </div>
        </>
      )}
      {there && (
        <>
          <p className="note">This one is answered on {there}, the Mac that does the job.</p>
          {open && (
            <div className="ask-buttons">
              <Button look="go" onClick={open}>
                Open
              </Button>
            </div>
          )}
        </>
      )}
      <Problem why={why} />
    </div>
  )
}

function AddFile({ job }: { job: string }) {
  const part = usePart(useView(`job/${job}`)?.part)
  if (!part.list || !part.line) return null
  return (
    <Act icon="plus" onPress={() => send("addFile", { job, list: part.list!.id, part: part.line!.id })}>
      Add a file
    </Act>
  )
}
