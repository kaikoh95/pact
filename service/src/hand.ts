// Mirrored in mac/Sources/Hand/Contract.swift.
import type { Role } from "../../engine/src/types.ts"
export type { Role }

export type Frame = [x: number, y: number, w: number, h: number] // in points, from the window's own top left

export type Window = {
  id: number
  app: string
  bundle: string
  title: string
  url?: string
  frame: Frame // on the screen, in points
  front: boolean
}

export type Control = {
  mark: string
  role: Role
  name: string
  value?: string // never for a private one
  at: Frame
  after: number
  on?: boolean
  off?: boolean
  focused?: boolean
  options?: string[]
  secret?: boolean
  search?: boolean
  many?: boolean
  opens?: boolean
  near?: string
}
export type Over = {
  app: string
  title: string
  system?: true
  at: Frame
  words: string[]
  window?: number // a prompt of the Mac that may be shown: its own window
}
export type Sight = {
  window: Window
  picture?: string // JPEG in base64
  scale: number // picture pixels for each point
  controls: Control[]
  words: string[]
  figures?: { line: number; at: Frame }[]
  more: { up: boolean; down: boolean }
  over?: Over[]
  screen?: [w: number, h: number] // the main display, in points
  prompt?: "open" | "shut"
}
export type Did =
  | { did: true; how: "press" | "pointer" | "value" | "keys" | "scroll" }
  | { did: false; why: "gone" | "off" | "secret" | "not allowed" | "locked" | "unsure" | "theirs"; options?: string[] }
  // unsure: it may have happened. Never try again blindly. gone: the pointer or keys would have reached another window than
  // the one named. theirs: the person used the Mac while it was being done.

/** How the pointer looks: a picture with two pixels for each point, left out when the page has it already. */
export type Cursor = { id: string; png?: string; size: [w: number, h: number]; spot: [x: number, y: number] } // spot: what of it points

/** Stands for the whole screen, locked or not, where a live picture names a window. No window has this number. */
export const SCREEN = 0

/** What an open brought to the screen: a window, or an app that wasn't running. owner: its process and when that started. */
export type Made = { owner: string; window?: number; started?: true }

export type Do = {
  windows: [{ bundle?: string }, { windows: Window[] }] // front to back. front: the one the keys would reach
  apps: [Record<string, never>, { apps: { name: string; bundle: string; running: boolean }[]; browser: string }]
  open: [{ bundle?: string; url?: string; window?: number; clean?: { part: string; door: number; folder: string } }, { window: Window; made?: Made[] }]
  close: [{ made: Made[] }, { left: Made[] }]
  cleanEnd: [{ part: string }, void]
  pick: [Record<string, never>, { files: string[] }]
  textOf: [{ file: string }, { pages: string[] }]
  see: [{ window: number; picture?: { longest: number; tags: boolean }; blank: string[]; settle: number; all?: boolean }, Sight]
  // blank: names of private fields, as patterns. settle: ms to wait for it to stop changing.
  glance: [{ window: number; at: Frame }, { words: string }]
  press: [{ window: number; mark: string }, Did]
  choose: [{ window: number; mark: string; option: string }, Did]
  point: [{ window: number; mark?: string; at: [x: number, y: number]; times?: 1 | 2; again?: true; right?: boolean; seen?: number }, Did]
  type: [{ window: number; mark?: string; words: string; clear?: boolean; secret?: true; blank?: string[] }, Did] // secret: only into a private field, and nothing is said about what was typed
  keys: [{ window: number; keys: string }, Did] // "Return", "cmd+f"
  scroll: [{ window: number; mark?: string; at?: [x: number, y: number]; by: [x: number, y: number] }, Did] // in window heights
  drag: [{ window: number; from: [x: number, y: number]; to: [x: number, y: number]; hold?: number; seen?: number }, Did] // from, to: points of the named window, and to may lie outside it. hold: ms the button stays down before it moves
  hold: [{ window: number; keys: string; ms: number }, Did]
  under: [{ at: [x: number, y: number] }, { window: number | null; system?: true; own?: true }] // at: a point of the screen. system: the Mac's own, like the Dock. own: Pact's
  front: [{ window: number }, Did]
  watch: [{ window: number | null }, void]
  stage: [{ on: boolean }, void]
  record: [{ file: string }, { started: number }]
  recordEnd: [{ file: string }, { seconds: number; bytes: number; gaps?: [from: number, to: number][]; small?: string }]
  switches: [Record<string, never>, { see: boolean; click: boolean; mic: boolean }]
  openSwitch: [{ which: "see" | "click" | "mic" }, void]
  still: [{ window: number; longest: number; blank: string[] }, { picture: string }]
  icon: [{ bundle: string }, { picture: string }]
  trash: [{ files: string[] }, { bytes: number }]
  reveal: [{ file: string }, void]
  stay: [{ on: boolean; display: boolean; mains?: true }, void] // mains: the display only while it has mains power
  login: [{ on?: boolean }, { on: boolean }]
  shortcut: [{ keys: string | null }, void] // what brings up the floating Pact from any app. null: nothing does
  live: [{ window: number | null; longest: number; rate: number; blank: string[]; whole?: true; over?: true; off?: string[] }, void] // off: apps and sites to paint over in a picture of the whole screen
  liveNext: [Record<string, never>, void]
  liveChange: [{ rate?: number; fresh?: true }, void] // rate: bits a second
  unlock: [{ at?: [x: number, y: number]; words?: string; keys?: "return" | "backspace"; password?: string }, Did] // at: shares of the screen, from 0 to 1
  screen: [{ at?: [x: number, y: number]; to?: [x: number, y: number]; by?: [x: number, y: number]; right?: true; again?: true; words?: string; keys?: string; seen?: number }, Did] // at, to, by: shares of the screen
  mouse: [{ act: "move" | "press" | "lift" | "leave"; at: [x: number, y: number]; right?: true; times?: 1 | 2 | 3; with?: string; saw?: string }, Did & { cursor?: Cursor }] // at: shares of the screen. with: "cmd+shift". saw: the cursor their page has
  screenLook: [{ longest: number; black: number[]; blank: string[]; tags?: number }, { picture: string; scale: number; windows: Window[] }]
  // black: windows to paint over. tags: the window whose controls are numbered in the picture. windows: front to back
  clipGet: [Record<string, never>, { text: string }]
  clipSet: [{ text: string }, void]
  wake: [Record<string, never>, { woke: boolean }]
}

export type Told =
  | { told: "theirs"; how: "move" | "use" }
  | { told: "secure"; on: boolean } // secure input: keys may be typed that nothing here hears
  | { told: "switches"; see: boolean; click: boolean; mic: boolean }
  | { told: "changed"; window: number }
  | { told: "front"; window: number | null }
  | { told: "gone"; window: number }
  | { told: "opened"; window: Window; owner?: string }
  | { told: "awake"; awake: boolean; locked: boolean }
  | { told: "recordingEnded"; file: string; why: "disk" | "sleep" | "gone" }
  | { told: "downloaded"; part: string; file: string; from: string }

// Pictures of a live window are binary messages: u8 flags (1: can be shown by itself), u8 0, u32 window, f64 ms since
// 1970 when it was captured, then H.264. Numbers are big endian.

export type Hello = { hello: { secret: string; mac: string; system: string } }
export type Request = { [K in keyof Do]: { id: number; do: K; with: Do[K][0] } }[keyof Do]
export type Answer = { id: number; ok: true; got: unknown } | { id: number; ok: false; why: string }
