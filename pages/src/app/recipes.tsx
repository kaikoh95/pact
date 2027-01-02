import { useRef, useState, type FormEvent, type ReactNode } from "react"
import type { Recipe } from "../../../engine/src/types.ts"
import type { RecipeLine, Views } from "../../../service/src/contract.ts"
import { send, useView } from "../line.ts"
import { useNarrow } from "../look/narrow.ts"
import { useAction } from "../look/action.ts"
import { Button, Card, Chip, Problem } from "../look/button.tsx"
import { Line, Pill, Round, Skeleton } from "../look/skeleton.tsx"
import { Face } from "../look/face.tsx"
import { Icon } from "../look/icon.tsx"
import { useLanded } from "../look/landed.ts"
import { Rows, useShown } from "../look/rows.tsx"
import { day } from "../look/words.ts"
import { Dialog } from "./dialog.tsx"
import { OnMac } from "./now.tsx"
import { Page } from "./page.tsx"
import { failingWords, HOW, RAN, ranWords, UNFINISHED } from "./recipe-words.ts"
import { go, Link } from "./router.tsx"
import { FromOthers, ShareRecipe } from "./share-recipe.tsx"

const needs = ({ needs }: RecipeLine) => `Needs ${needs.macs} ${needs.macs === 1 ? "Mac" : "Macs"}`
const kind = (kind: RecipeLine["kind"]) => (kind === "exact" ? "Exact" : "Steps only")
const RECIPES = "/records/recipes"
export const told = (words: string, filled: Record<string, string> = {}) => words.replace(/\{([^{}]*)\}/g, (_, blank: string) => (Object.hasOwn(filled, blank) && filled[blank]!.trim()) || "…")

export function RecipeSteps({ steps, filled }: { steps: Recipe["steps"]; filled?: Record<string, string> }) {
  return (
    <ol className="numbered">
      {steps.map((step, i) => (
        <li key={i}>
          <span>{told(step.words, filled)}</span>
        </li>
      ))}
    </ol>
  )
}

type Shown = Views[`recipe/${string}`]

function Use({ recipe, filled, onFill }: { recipe: Shown; filled: Record<string, string>; onFill: (blank: string, words: string) => void }) {
  const { busy, why, run, say } = useAction()
  // Private blanks are never asked for here: the person does those while the job runs.
  const blanks = recipe.blanks.filter((blank) => !blank.private)
  const known = blanks.length > 0 && blanks.every((blank) => recipe.last?.[blank.id]?.trim())
  function use(event: FormEvent) {
    event.preventDefault()
    const missing = blanks.find((blank) => !filled[blank.id]?.trim())
    if (missing) return say(`Fill in “${missing.ask}” first.`)
    void run(async () => {
      const { job } = await send("ask", { words: recipe.name, recipe: recipe.id, ...(blanks.length ? { blanks: filled } : {}) })
      go(`/job/${job}`)
    })
  }
  const fields = blanks.map((blank) => {
    const Field = recipe.last?.[blank.id]?.includes("\n") ? "textarea" : "input"
    return (
      <label key={blank.id} className="labelled">
        {blank.ask}
        <Field className="field" placeholder={blank.like ? `Such as ${blank.like}` : undefined} value={filled[blank.id] ?? ""} onChange={(event) => onFill(blank.id, event.target.value)} />
      </label>
    )
  })
  return (
    <form className="use" onSubmit={use}>
      {!known && fields}
      <Button submit look="go" busy={busy}>
        Use it
      </Button>
      <Problem why={why} />
      {known && (
        <details>
          <summary>
            Same details as last time <span className="link">Change</span>
          </summary>
          {fields}
        </details>
      )}
    </form>
  )
}

function Rename({ recipe }: { recipe: RecipeLine }) {
  const [name, setName] = useState<string>()
  const { busy, why, run } = useAction()
  if (name === undefined) {
    return (
      <button type="button" className="link small" onClick={() => setName(recipe.name)}>
        Rename
      </button>
    )
  }
  function save(event: FormEvent) {
    event.preventDefault()
    if (!name?.trim()) return
    void run(async () => (await send("changeRecipe", { id: recipe.id, name: name.trim() }), setName(undefined)))
  }
  return (
    <form className="inline" onSubmit={save} onKeyDown={(event) => event.key === "Escape" && setName(undefined)}>
      <input className="field" aria-label="Name" maxLength={100} autoFocus value={name} onChange={(event) => setName(event.target.value)} />
      <Button submit look="go" busy={busy}>
        Save
      </Button>
      <Problem why={why} />
    </form>
  )
}

function Remove({ recipe }: { recipe: RecipeLine }) {
  const [asking, setAsking] = useState(false)
  const { busy, why, run } = useAction()
  return (
    <>
      <button type="button" className="link small" onClick={() => setAsking(true)}>
        Remove
      </button>
      {asking && (
        <Dialog title="Remove this recipe?" onClose={() => setAsking(false)}>
          <p>“{recipe.name}” is removed. The jobs it came from stay in History.</p>
          <Problem why={why} />
          <div className="buttons end">
            <Button onClick={() => setAsking(false)}>Cancel</Button>
            <Button look="danger" busy={busy} onClick={() => void run(async () => (await send("changeRecipe", { id: recipe.id, remove: true }), go(RECIPES)))}>
              Remove
            </Button>
          </div>
        </Dialog>
      )}
    </>
  )
}

function Runs({ recipe }: { recipe: Shown }) {
  const [open, setOpen] = useState(false)
  const [many, more] = useShown(recipe.id)
  const { runs, ran } = recipe
  const failing = failingWords(runs)
  return (
    <div className="recipe-runs">
      {runs.ran === 0 ? (
        <p className="note">{ranWords(runs)}</p>
      ) : (
        <button type="button" className="runs-line" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span>
            <span>{ranWords(runs)}</span>
            {runs.last !== undefined && <span className="note">Last run: {day(runs.last)}</span>}
          </span>
          <Icon name={open ? "chevron-down" : "chevron-right"} size={16} />
        </button>
      )}
      {failing && (
        <p className="problem" role="status">
          <Icon name="triangle-alert" size={18} />
          <span>{failing}</span>
        </p>
      )}
      {open && (
        <Rows scroll items={ran.slice(0, many)} total={ran.length} more={more} label="Its runs" className="history-rows" tall={74}>
          {(job) => (
            <Link className="card history-row" to={`/job/${job.id}`}>
              <span className="outcome" data-state={job.state}>
                <Icon name={job.state === "done" ? "check" : job.state === "failed" ? "triangle-alert" : "square"} />
              </span>
              <span className="row-words">
                <b>
                  {day(job.ended ?? job.started)}: {RAN[job.state]}
                </b>
                {job.from && <span>{HOW[job.from.how]}</span>}
              </span>
            </Link>
          )}
        </Rows>
      )}
    </div>
  )
}

function OneSkeleton() {
  return (
    <section className="panel gel recipe">
      <div>
        <div className="recipe-head">
          <h2>
            <Line w="7em" />
          </h2>
          <Pill tall={30} w="5em" />
        </div>
        <Line w="90%" />
        <Line w="50%" />
        <Pill w="100%" />
      </div>
      <ol className="numbered">
        {[0, 1, 2].map((i) => (
          <li key={i}>
            <Line w="70%" />
          </li>
        ))}
      </ol>
      <div>
        <dl>
          {[0, 1, 2, 3].map((i) => [
            <dt key={`t${i}`}>
              <Line w="5em" />
            </dt>,
            <dd key={`d${i}`}>
              <Line w="min(100%, 13em)" />
            </dd>,
          ])}
        </dl>
      </div>
    </section>
  )
}

function One({ recipe }: { recipe: Views[`recipe/${string}`] | null | undefined }) {
  const [changed, setChanged] = useState<Record<string, string>>({})
  if (recipe === undefined) {
    return (
      <Skeleton now>
        <OneSkeleton />
      </Skeleton>
    )
  }
  if (recipe === null) return <p className="panel gel">That recipe isn’t here any more.</p>
  const filled = { ...recipe.last, ...changed }
  return (
    <section className="panel gel recipe" aria-labelledby="recipe">
      <div>
        <div className="recipe-head">
          <h2 id="recipe">{recipe.name}</h2>
          <Chip tone="warm">{kind(recipe.kind)}</Chip>
        </div>
        {recipe.on && <OnMac on={recipe.on} />}
        {recipe.about && <p className="note">{told(recipe.about, filled)}</p>}
        {recipe.unfinished && <p className="note">{UNFINISHED}</p>}
        <Runs recipe={recipe} />
        <Use recipe={recipe} filled={filled} onFill={(blank, words) => setChanged({ ...changed, [blank]: words })} />
      </div>
      <RecipeSteps steps={recipe.steps} filled={filled} />
      <div>
        <dl>
          <dt>Inside</dt>
          <dd>These steps and nothing else</dd>
          <dt>Never inside</dt>
          <dd>Passwords, cards or sign-ins</dd>
          {recipe.last && (
            <>
              <dt>Your details</dt>
              <dd>Stay on your Mac, not in the recipe</dd>
            </>
          )}
          <dt>Runs on</dt>
          <dd>{recipe.on ? recipe.on.name : "The Mac of whoever uses it"}</dd>
          {recipe.needs.signedIn.length > 0 && (
            <>
              <dt>Signed in to</dt>
              <dd>{recipe.needs.signedIn.join(", ")}</dd>
            </>
          )}
        </dl>
        <div className="row-links">
          <Rename recipe={recipe} />
          <Remove recipe={recipe} />
        </div>
        <ShareRecipe recipe={recipe.id} />
      </div>
    </section>
  )
}

export function Recipes({ picked, tabs }: { picked: string | undefined; tabs: ReactNode }) {
  const recipes = useView("recipes")
  const shown = picked ?? recipes?.[0]?.id
  // Without the list beside it, one recipe is a page of its own.
  const narrow = useNarrow(), alone = narrow && !!picked
  const one = useLanded(shown, useView(shown === undefined ? undefined : `recipe/${shown}`))
  const opening = useRef(true)
  if (recipes && (shown === undefined || one.at || one.slow)) opening.current = false
  const [many, more] = useShown()
  return (
    <Page title={alone ? recipes?.find((one) => one.id === picked)?.name ?? "Recipe" : "Records"} back={picked ? { to: RECIPES, words: "All recipes" } : undefined}>
      {!alone && tabs}
      {opening.current && (
        <Skeleton>
          <div className="recipes" data-picked={picked ? true : undefined}>
            <div className="recipes-list">
              <ul>
                {[0, 1, 2].map((i) => (
                  <li key={i}>
                    <Card className="recipe-card">
                      <a>
                        <span className="recipe-face">
                          <Round size={96} />
                        </span>
                        <b>
                          <Line w="7em" />
                        </b>
                        <Line w="5em" />
                        <Line w="8em" />
                        <Pill className="chip" tall={30} w="5em" />
                      </a>
                    </Card>
                  </li>
                ))}
              </ul>
            </div>
            <OneSkeleton />
          </div>
        </Skeleton>
      )}
      {!opening.current && recipes?.length === 0 && (
        <div className="empty">
          <Icon name="layers" size={32} />
          <p>No recipes yet. When something works twice, Pact offers to save it, so next time is quicker.</p>
        </div>
      )}
      {!opening.current && recipes && recipes.length > 0 && (
        <div className="recipes" data-picked={picked ? true : undefined} data-few={recipes.length < 3 ? true : undefined}>
          <div className="recipes-list">
            <Rows scroll items={recipes.slice(0, many)} total={recipes.length} more={more} label="Your recipes" className="recipe-cards" tall={260}>
              {(recipe) => (
                <Card className={recipe.id === shown ? "recipe-card picked" : "recipe-card"}>
                  <Link to={`${RECIPES}/${recipe.id}`} still={!narrow} aria-current={recipe.id === shown ? "true" : undefined}>
                    <span className="recipe-face">
                      <Face kind={recipe.avatar} size={96} />
                    </span>
                    <b>{recipe.name}</b>
                    <span className="note">{needs(recipe)}</span>
                    {recipe.on && <OnMac on={recipe.on} />}
                    <span className="note">{ranWords(recipe.runs)}</span>
                    {failingWords(recipe.runs) && <span className="recipe-failing">{failingWords(recipe.runs)}</span>}
                    <Chip tone={recipe.kind === "exact" ? "warm" : "soft"}>{kind(recipe.kind)}</Chip>
                  </Link>
                </Card>
              )}
            </Rows>
          </div>
          {shown && <One key={one.at?.id ?? shown} recipe={one.at?.value} />}
        </div>
      )}
      <FromOthers />
    </Page>
  )
}
