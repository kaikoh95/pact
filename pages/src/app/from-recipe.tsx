// What a job that used a recipe says about it: which one, and whether Pact did it alone.
import type { JobLine } from "../../../service/src/contract.ts"
import { fromWords, HOW } from "./recipe-words.ts"
import { Link } from "./router.tsx"

export function FromRecipe({ from }: { from: NonNullable<JobLine["from"]> }) {
  return (
    <span className="from-recipe note">
      {/* A recipe that was removed since is only named. */}
      {from.recipe ? (
        <>
          From recipe:{" "}
          <Link className="link" to={`/records/recipes/${from.recipe}`}>
            {from.name}
          </Link>
        </>
      ) : (
        fromWords(from)
      )}
      . {HOW[from.how]}.
    </span>
  )
}
