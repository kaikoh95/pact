// Sharing one of one's recipes with a circle: what would go is shown whole first. And the recipes that came from others.
import { useState } from "react"
import type { Draft } from "../../../service/src/contract.ts"
import { send, useView } from "../line.ts"
import { useAction } from "../look/action.ts"
import { Button, Problem } from "../look/button.tsx"
import { cut } from "../look/people.tsx"
import { go } from "./router.tsx"
import { SharePreview, SharedRecipes } from "./shared-recipes.tsx"

export function ShareRecipe({ recipe }: { recipe: string }) {
  const circles = useView("circles")?.filter((circle) => circle.people.length > 1 && !circle.people.some((person) => person.practice))
  const [shown, setShown] = useState<{ circle: string; what: Draft & { name: string } }>()
  const [sent, setSent] = useState<string>()
  const { why, run } = useAction()
  if (!circles?.length) return null
  const name = (id: string) => cut(circles.find((circle) => circle.id === id)?.name ?? "the room")
  return (
    <div className="share-recipe">
      <p className="note">Share the steps with a room. Never a password, a sign-in or a way into your Mac.</p>
      <div className="buttons">
        {circles.map((circle) => (
          <Button key={circle.id} onClick={() => void run(async () => (setSent(undefined), setShown({ circle: circle.id, what: (await send("sendRecipe", { recipe, circle: circle.id, see: true })).shown })))}>
            Share with {cut(circle.name)}
          </Button>
        ))}
      </div>
      <Problem why={why} />
      {shown && <SharePreview shown={shown.what} circle={name(shown.circle)} onSend={async () => (await send("sendRecipe", { recipe, circle: shown.circle }), setSent(name(shown.circle)), setShown(undefined))} />}
      {sent && <p role="status">Shared with {sent}.</p>}
    </div>
  )
}

export function FromOthers() {
  const theirs = useView("theirs")
  return <SharedRecipes lines={theirs ?? []} onKeep={async (id, newer) => go(`/records/recipes/${(await send("keepRecipe", { id, ...(newer && { newer }) })).recipe}`)} />
}
