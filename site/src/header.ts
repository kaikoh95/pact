// When the header is out of the way: tucked on a scroll down, back on a scroll up, as on kaikoh.
// Nothing here touches the page, and nothing is kept on the device.

export const NEAR_TOP = 80 // pixels from the top where it always shows
export const UP = 6 // a scroll up by more than this brings it back
export const DOWN = 14 // a scroll down by more than this tucks it away

/** anchor is where the page was when the header last changed its mind. */
export type Header = { tucked: boolean; anchor: number }

/** y is the scroll position, kept within the page. navigating: the keyboard or a link is moving the page. */
export function tuck(was: Header, y: number, navigating: boolean): Header {
  if (navigating || y < NEAR_TOP || y < was.anchor - UP) return { tucked: false, anchor: y }
  if (y > was.anchor + DOWN) return { tucked: true, anchor: y }
  return was
}
