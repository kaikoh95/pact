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

/** used: what it was on has been used or is gone, so the avatar stays there and nothing is outlined. */
export type Follows = { spot?: Box | undefined; used?: boolean | undefined }

/** Where the avatar goes: to a control, to a bare place, as in a game, or nowhere new. In one window's picture an old place means nothing once the window is another. */
export function follow(had: Follows, sight: Pick<Sight, "window" | "screen">, on: { control?: Frame | undefined; place?: [number, number] | undefined }, wide: boolean): Follows {
  const at: Frame | undefined = on.control ?? (on.place && [on.place[0] - 12, on.place[1] - 12, 24, 24])
  if (at) return { spot: box(sight, at, wide), used: false }
  return wide && had.spot ? { spot: had.spot, used: true } : { spot: undefined, used: false }
}

const ROAMS = { open: [[0.28, 0.06]], up: [[0.72, 0.3]], down: [[0.72, 0.68]], left: [[0.3, 0.5]], right: [[0.72, 0.5]], read: [[0.3, 0.3], [0.62, 0.45], [0.34, 0.62]] } as const
export type Roams = keyof typeof ROAMS

/** Where the avatar goes for what has no control of its own: opening, scrolling and reading. Nothing is outlined there. */
export function roam(had: Follows, sight: Pick<Sight, "window" | "screen">, what: Roams, wide: boolean): Follows {
  const [, , width, height] = sight.window.frame
  const spots = ROAMS[what].map(([x, y]) => box(sight, [x * width - 12, y * height - 12, 24, 24], wide))
  const spot = spots[(spots.findIndex(one => one && JSON.stringify(one) === JSON.stringify(had.spot)) + 1) % spots.length]
  return spot ? { spot, used: true } : { spot: had.spot, used: true }
}
