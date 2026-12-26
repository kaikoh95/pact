import type { Box } from "./contract.ts"
import type { Frame, Sight } from "./hand.ts"

export const share = ([x, y, w, h]: Frame, [width, height]: [number, number]): Box => [x / width, y / height, w / width, h / height]

/** A place in a window, in shares of the picture it is shown on: the whole display for their own job, the one window for the rest.
 *  Nothing for a place that isn't on that display. */
export function box(sight: Pick<Sight, "window" | "screen">, at: Frame, wide: boolean): Box | undefined {
  const [left, top, width, height] = sight.window.frame
  if (!wide || !sight.screen) return share(at, [width, height])
  const [x, y, w, h] = share([left + at[0], top + at[1], at[2], at[3]], sight.screen)
  return x < 1 && y < 1 && x + w > 0 && y + h > 0 ? [x, y, w, h] : undefined
}
