// When the drawing draws, and how often. It has no DOM, so the rule is read from a table.

export type Sight = {
  paused: boolean
  still: boolean // reduced motion
  hidden: boolean // the tab
  full: boolean // the film has the whole screen
  lost: boolean // the graphics chip has dropped the drawing
  over: boolean
  inView: boolean // enough of the first screen for the story to run
  showing: boolean // any of the first screen
  face: boolean // there is an avatar in the round window, or out of it
}

const SMALL = 30

/** How many frames a second it draws at most: 0 while it rests. */
export function framesPerSecond(sight: Sight): number {
  const { paused, still, hidden, full, lost, over, inView, showing, face } = sight
  if (paused || still || hidden || full || lost || over || !(inView || face)) return 0
  // With the first screen gone only the small avatar is left to draw.
  return showing ? Infinity : SMALL
}

/** Whether it is time for the next frame, gap seconds after the last. The screen's own frames are never quite even. */
export const due = (gap: number, rate: number) => gap >= 1 / rate - 0.002
