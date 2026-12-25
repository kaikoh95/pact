export type Sight = {
  paused: boolean
  still: boolean
  hidden: boolean
  full: boolean
  lost: boolean
  over: boolean
  inView: boolean
  showing: boolean
  face: boolean
}

const SMALL = 30

export function framesPerSecond(sight: Sight): number {
  const { paused, still, hidden, full, lost, over, inView, showing, face } = sight
  if (paused || still || hidden || full || lost || over || !(inView || face)) return 0
  return showing ? Infinity : SMALL
}

export const due = (gap: number, rate: number) => gap >= 1 / rate - 0.002
