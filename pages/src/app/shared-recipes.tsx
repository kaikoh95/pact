// Recipes that people in a circle shared, and the look at one's own before it goes. Both take what they show and what
// their buttons do from whoever places them, so they sit on Recipes or in a circle alike.
import type { Draft } from "../../../service/src/contract.ts"
import type { TheirsLine } from "../../../service/src/shared-recipes.ts"
import { Act, Card, Chip } from "../look/button.tsx"
import { RecipeSteps, told } from "./recipes.tsx"

const times = (n: number) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`)
const macs = (n: number) => `Needs ${n} ${n === 1 ? "Mac" : "Macs"}`

/** What would go to the circle, whole, before it does. */
export function SharePreview({ shown, circle, onSend }: { shown: Draft & { name?: string }; circle: string; onSend: () => unknown }) {
  return (
    <Card as="section" aria-label="What would be shared">
      <h2>{shown.name ? told(shown.name) : "This recipe"}</h2>
      <p>{told(shown.about)}</p>
      <p className="quiet">{macs(shown.needs.macs)}. This is all that goes: the steps, and nothing you filled in.</p>
      <RecipeSteps steps={shown.steps} />
      {shown.note && <p role="note">{shown.note}</p>}
      <Act look="go" onPress={onSend}>Share with {circle}</Act>
    </Card>
  )
}

export function SharedRecipes({ lines, onKeep }: { lines: TheirsLine[]; onKeep: (id: string, newer?: true) => unknown }) {
  if (!lines.length) return null
  return (
    <section aria-label="Recipes from others">
      <h2>From others</h2>
      <ul className="plain">
        {lines.map((line) => (
          <Card as="li" key={line.id}>
            <h3>{told(line.name)}</h3>
            <p className="quiet">
              From {line.by} · {line.kind === "exact" ? "Exact" : "General"} · {macs(line.needs.macs)} · {line.worked ? `Worked ${times(line.worked)} for them` : "Not used by them yet"}
            </p>
            {line.marks.map((mark) => (
              <p key={mark} role="note">
                <Chip tone="warm">Check</Chip> {mark}
              </p>
            ))}
            {line.stopped ? (
              <p role="note">Stopped working</p>
            ) : line.kept === undefined ? (
              <>
                <p className="quiet">The first time, Pact asks before every step that matters.</p>
                <Act onPress={() => onKeep(line.id)}>Keep</Act>
              </>
            ) : (
              <p className="quiet">Kept with your recipes{line.firstRun ? ". The first time, Pact asks before every step that matters." : ""}</p>
            )}
            {line.newer && !line.stopped && (
              <div>
                <p>
                  {line.by} shared a newer one. {line.newer.changed.join(". ")}.
                </p>
                {line.newer.marks.map((mark) => (
                  <p key={mark} role="note">
                    <Chip tone="warm">Check</Chip> {mark}
                  </p>
                ))}
                <Act onPress={() => onKeep(line.id, true)}>Use the newer one</Act>
              </div>
            )}
          </Card>
        ))}
      </ul>
    </section>
  )
}
