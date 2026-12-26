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
  covered?: true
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
}
export type Did =
  | { did: true; how: "press" | "pointer" | "value" | "keys" | "scroll" }
  | { did: false; why: "gone" | "covered" | "off" | "secret" | "not allowed" | "locked" | "unsure" | "busy" | "away"; options?: string[] }
  // unsure: it may have happened. Never try again blindly.

/** Stands for the Mac's locked screen where a live picture names a window. No window has this number. */
export const LOCK_SCREEN = 0

export type Do = {
  windows: [{ bundle?: string }, { windows: Window[] }]
  apps: [Record<string, never>, { apps: { name: string; bundle: string; running: boolean }[]; browser: string }]
  open: [{ bundle?: string; url?: string; window?: number; borrow?: boolean; clean?: { part: string; door: number; folder: string } }, { window: Window }]
  cleanEnd: [{ part: string }, void]
  pick: [Record<string, never>, { files: string[] }]
  textOf: [{ file: string }, { pages: string[] }]
  see: [{ window: number; picture?: { longest: number; tags: boolean }; blank: string[]; settle: number; all?: boolean }, Sight]
  // blank: names of private fields, as patterns. settle: ms to wait for it to stop changing.
  glance: [{ window: number; at: Frame }, { words: string }]
  press: [{ window: number; mark: string }, Did]
  choose: [{ window: number; mark: string; option: string; borrow?: boolean }, Did]
  point: [{ window: number; mark?: string; at: [x: number, y: number]; times?: 1 | 2; again?: true; right?: boolean; seen?: number }, Did]
  type: [{ window: number; mark?: string; words: string; clear?: boolean; borrow?: boolean; secret?: true; blank?: string[] }, Did] // secret: only into a private field, and nothing is said about what was typed
  keys: [{ window: number; keys: string; borrow?: boolean }, Did] // "Return", "cmd+f"
  scroll: [{ window: number; mark?: string; at?: [x: number, y: number]; by: [x: number, y: number] }, Did] // in window heights
  drag: [{ window: number; from: [x: number, y: number]; to: [x: number, y: number]; seen?: number }, Did]
  front: [{ window: number }, Did]
  watch: [{ windows: number[] }, void]
  stage: [{ window: number | null }, void]
  record: [{ window: number; file: string }, { started: number }]
  recordNext: [{ file: string; window: number }, void]
  recordEnd: [{ file: string }, { seconds: number; bytes: number; gaps?: [from: number, to: number][]; small?: string }]
  switches: [Record<string, never>, { see: boolean; click: boolean; mic: boolean }]
  openSwitch: [{ which: "see" | "click" | "mic" }, void]
  still: [{ window: number; longest: number; blank: string[] }, { picture: string }]
  icon: [{ bundle: string }, { picture: string }]
  trash: [{ files: string[] }, { bytes: number }]
  reveal: [{ file: string }, void]
  stay: [{ on: boolean; display: boolean }, void]
  login: [{ on?: boolean }, { on: boolean }]
  live: [{ window: number | null; longest: number; rate: number; blank: string[]; whole?: true; over?: true }, void]
  liveNext: [Record<string, never>, void]
  liveChange: [{ rate?: number; fresh?: true }, void] // rate: bits a second
  unlock: [{ at?: [x: number, y: number]; words?: string; keys?: "return" | "backspace"; password?: string }, Did] // at: shares of the screen, from 0 to 1
  screen: [{ at?: [x: number, y: number]; to?: [x: number, y: number]; by?: [x: number, y: number]; right?: true; again?: true; words?: string; keys?: string }, Did] // at, to, by: shares of the screen
  screenLook: [{ longest: number; black: number[]; window?: number; blank: string[] }, { picture: string; front: { app: string; title: string }[] }]
  clipGet: [Record<string, never>, { text: string }]
  clipSet: [{ text: string }, void]
  wake: [Record<string, never>, { woke: boolean }]
}

export type Told =
  | { told: "touched"; window: number; how: "click" | "type" | "scroll" }
  | { told: "switches"; see: boolean; click: boolean; mic: boolean }
  | { told: "changed"; window: number }
  | { told: "front"; window: number | null }
  | { told: "gone"; window: number }
  | { told: "opened"; window: Window }
  | { told: "covered"; window: number; covered: boolean }
  | { told: "usable"; window: number }
  | { told: "awake"; awake: boolean; locked: boolean }
  | { told: "recordingEnded"; file: string; why: "disk" | "sleep" | "gone" }
  | { told: "downloaded"; part: string; file: string; from: string }

// Pictures of a live window are binary messages: u8 flags (1: can be shown by itself), u8 0, u32 window, f64 ms since
// 1970 when it was captured, then H.264. Numbers are big endian.

export type Hello = { hello: { secret: string; mac: string; system: string } }
export type Request = { [K in keyof Do]: { id: number; do: K; with: Do[K][0] } }[keyof Do]
export type Answer = { id: number; ok: true; got: unknown } | { id: number; ok: false; why: string }
