// Pact's question, the same on a page and on the layer over other apps.
import { useState, type FormEvent } from "react"
import type { Question as Asked } from "../../../service/src/contract.ts"
import type { Private } from "../../../engine/src/types.ts"
import { send, useView } from "../line.ts"
import { typeHere } from "../live/private.tsx"
import { away, signs } from "../wire.ts"
import { useAction } from "./action.ts"
import { Button, Problem } from "./button.tsx"
import { Icon } from "./icon.tsx"
import { useKeepPlace } from "./keep.ts"
import { time } from "./words.ts"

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
  const Title = `h${level}` as const
  const stuck = busy || answered
  // Away from the Mac, a yes or a no is signed here, with a key this browser never gives away.
  const signer = useView("browsers")?.signer
  const decide = (yes: boolean, more: { ahead?: true } = {}) => {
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
      :
    answer(() => (question.kind === "yours" ? send("take", { job: question.job }) : decide(true, ahead ? { ahead: true } : {})))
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
      {question.lines.map((line, i) => (
        <p key={i} className="ask-line">
          {line}
        </p>
      ))}
      {question.kind === "second" && <p className="ask-line">Since {time(question.at)}</p>}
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
        {question.kind !== "open" && question.kind !== "second" && (
          <Button look="go" busy={stuck} onClick={yes}>
            {here ? "Type it here" : question.yes}
          </Button>
        )}
      </div>
      <Problem why={why} />
    </div>
  )
}
