export const NEAR_TOP = 80 // pixels from the top where it always shows
export const UP = 6 // a scroll up by more than this brings it back
export const DOWN = 14 // a scroll down by more than this tucks it away

export type Header = { tucked: boolean; anchor: number }

export function tuck(was: Header, y: number, navigating: boolean): Header {
  if (navigating || y < NEAR_TOP || y < was.anchor - UP) return { tucked: false, anchor: y }
  if (y > was.anchor + DOWN) return { tucked: true, anchor: y }
  return was
}
