// What Pact has noticed about how its person asks: plain lines, each with where it came from. All of it is on their
// Mac, and goes only to their own AI with the task box's question.
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Act, Problem, Switch } from "../look/button.tsx"
import type { Learning } from "../../../service/src/contract.ts"
import { LinesSkeleton } from "./page.tsx"

/** Where this tab is, for the one link to it from Settings. */
export const LEARNINGS = "/records/learnings"

/** Each switch answers for itself, so that pressing the next one is never ignored. */
function SwitchRow({ name, about, on, onChange }: { name: string; about: string; on: boolean; onChange: () => Promise<unknown> }) {
  const { why, run } = useAction()
  return (
    <li>
      <span>
        <span>{name}</span>
        <span className="note">{about}</span>
      </span>
      <Switch label={name} on={on} onChange={() => void run(onChange)} />
      <Problem why={why} />
    </li>
  )
}

function Line({ line }: { line: Learning }) {
  const { why, run } = useAction()
  return (
    <li>
      <span>
        <span>{line.words}</span>
        <span className="note">{line.from}</span>
      </span>
      <button type="button" className="link small" aria-label={`Remove “${line.words}”`} onClick={() => void run(() => send("learn", { remove: line.id }))}>
        Remove
      </button>
      <Problem why={why} />
    </li>
  )
}

export function Learnings() {
  const learnings = useView("learnings")
  const settings = useView("settings")
  const lines = learnings?.lines ?? []
  return (
    <div className="learnings">
      <section className="panel gel" aria-label="What Pact learns">
        <ul className="lines">
          {learnings && (
            <SwitchRow name="Learn from my jobs" about="Pact notices what you usually ask and pick, to suggest it next time. It stays on your Mac and goes only to your own AI." on={learnings.on} onChange={() => send("learn", { on: !learnings.on })} />
          )}
          {settings && <SwitchRow name="Offer to save recipes" about="After a job that went well, Pact offers to keep its steps" on={settings.offerRecipes} onChange={() => send("settings", { offerRecipes: !settings.offerRecipes })} />}
        </ul>
        {(!learnings || !settings) && (
          <div className="skeleton-shapes" aria-hidden="true">
            <LinesSkeleton rows={2} />
          </div>
        )}
      </section>
      <section className="panel gel" aria-labelledby="learned">
        <div className="row">
          <h2 id="learned">What Pact has learned</h2>
          {lines.length > 0 && (
            <Act look="quiet" onPress={() => send("learn", { clear: true })}>
              Clear all
            </Act>
          )}
        </div>
        {learnings && !learnings.on && <p className="note">Learning is off. Nothing is noticed, and nothing about your habits goes with a suggestion.</p>}
        {learnings?.on && lines.length === 0 && <p className="note">Nothing yet. As you run jobs, what you usually ask for shows here, and you can remove any of it.</p>}
        <ul className="lines">
          {lines.map((line) => (
            <Line key={line.id} line={line} />
          ))}
        </ul>
      </section>
    </div>
  )
}
