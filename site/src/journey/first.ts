// The first view: where the Pacts that can be picked stand, and how close the drawing looks, worked out from their boxes on the page.
import type { Avatar } from "./light.ts"
import { SHARE } from "./scene.ts"
import type { Place, Places } from "./scene.ts"
import type { View } from "./story.ts"

// A box: whose it is, the middle of its feet on a canvas of w by h, the height of its picture, and its width. One that isn't showing has none.
export function firstView(
  boxes: [name: Avatar, x: number, y: number, px: number, width: number][],
  w: number,
  h: number,
): { view: View; places: Partial<Places> } | null {
  const there = boxes.filter(box => box[4] > 0)
  // The middle one is put where it will live, so picking it is one small hop.
  const middle = there.find(([name]) => name === "fire") ?? there[0]
  if (!middle) return null
  const zoom = middle[3] / 560,
    view = { x: 700 - (middle[1] - w / 2) / zoom, y: 1000 - (middle[2] - h / 2) / zoom, zoom }
  const places: Partial<Places> = {}
  for (const [name, x, y, px] of there) {
    const at = [(x - w / 2) / zoom + view.x, (y - h / 2) / zoom + view.y] as Place
    at.size = (px / zoom) * SHARE[name]
    places[name] = at
  }
  return { view, places }
}
