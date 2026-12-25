// What the service and the Mac's hands say to each other. The hands are a small native part: they see one
// window, press, type, record and keep the layer over it. They decide nothing. Mirrored in mac/Sources/Hand/Contract.swift.
//
// It is a WebSocket at /hand on 127.0.0.1. The hands connect, say hello with the secret they share with the service, and
// then answer each request once. There is one pair of hands at a time: a new one takes the place of the old.
import type { Role } from "../../engine/src/types.ts"
export type { Role }

export type Frame = [x: number, y: number, w: number, h: number] // in points, from the window's own top left

export type Window = {
  id: number
  app: string // "Safari"
  bundle: string // "com.apple.Safari"
  title: string
  url?: string // in a browser
  frame: Frame // on the screen, in points
  front: boolean
  covered?: true // another window hides all of it, so its app may not be drawing it: the picture and the list may be old
}

export type Control = {
  /**
   * Finds this same control again, or nothing. Never a second best. The same control keeps its mark in every later look,
   * also if the page made it anew and only this one is like it. One that says something else now has a new one. A mark
   * is a plain number, the one the AI reads and the picture shows. They start at 1 again when no window is watched.
   */
  mark: string
  role: Role
  name: string
  value?: string // never for a private one
  at: Frame
  after: number // how many of the words come before it, as the window is read
  on?: boolean // ticked or chosen
  off?: boolean // can't be used now
  focused?: boolean
  options?: string[] // what a list that opens has to offer, where that can be read. Web pages don't say before it opens
  secret?: boolean // the Mac itself says that it is a password field
  search?: boolean // a search field or an address bar
  many?: boolean // a field with several lines, such as a message
  opens?: boolean // it only opens or folds something here, such as a menu
  near?: string // the words beside it, when it has no name of its own or shares it with others
}
/** A window that lies over the one looked at and belongs with it: a sheet, a bubble or a dialog of the same app, or one
 *  of the Mac's own prompts. It is in the picture. Windows of other apps that only overlap never are. */
export type Over = {
  app: string
  title: string
  system?: true // the Mac's own: Touch ID, its password, a passkey, a permission. Only the person answers it
  at: Frame
  words: string[] // what it says, where its app lets that be read. Nothing of a system one
}
export type Sight = {
  window: Window
  picture?: string // JPEG in base64, with each control's number on it and private fields blanked
  scale: number // picture pixels for each point
  controls: Control[] // in reading order. Its number is its place here, from 1
  words: string[] // the rest of what can be read, in reading order
  figures?: { line: number; at: Frame }[] // where each line of words with a digit in it stands, only of what shows, nearest the top first, 300 at most
  more: { up: boolean; down: boolean } // whether it scrolls
  over?: Over[] // what lies over it and belongs with it, front to back
}
export type Did =
  | { did: true; how: "press" | "pointer" | "value" | "keys" | "scroll" }
  | { did: false; why: "gone" | "covered" | "off" | "secret" | "not allowed" | "locked" | "unsure" | "busy" | "away"; options?: string[] }
  // busy: they are using another window of the same app and the keyboard is needed. Nothing was done: see borrow and usable
  // away: the window is there but not on the screen, minimised or on another Space. Nothing was done. see and open fail
  // with exactly "away" then. Either way usable is told once, when it is on the screen again, and gone if it closed
  // unsure: it may have happened. Never try again blindly. options: what choose went by when it didn't find the one it was given

/** Stands for the Mac's locked screen where a live picture names a window. No window has this number. */
export const LOCK_SCREEN = 0

export type Do = {
  windows: [{ bundle?: string }, { windows: Window[] }]
  apps: [Record<string, never>, { apps: { name: string; bundle: string; running: boolean }[]; browser: string }]
  open: [{ bundle?: string; url?: string; window?: number; borrow?: boolean; clean?: { part: string; door: number; folder: string } }, { window: Window }] // an address goes to the given window, or else gets a window of its own. An app shows the window it has, or a new one. When they are busy there, it fails with why "busy"
  // clean: in the clean window of this part, app "pact.clean": signed in to nothing, out only through the doorway on this port, downloads into folder
  cleanEnd: [{ part: string }, void] // its windows close, and what it stored is gone
  pick: [Record<string, never>, { files: string[] }] // the Mac's own window for choosing files. Nothing chosen: none
  textOf: [{ file: string }, { pages: string[] }] // a PDF's words, page by page (PDFKit)
  see: [{ window: number; picture?: { longest: number; tags: boolean }; blank: string[]; settle: number; all?: boolean }, Sight]
  // blank: names of private fields, as patterns. settle: wait up to this many ms for it to stop changing.
  // Only what shows in the window now, unless all: then also what has to be scrolled to
  glance: [{ window: number; at: Frame }, { words: string }] // reads the picture itself there, to compare with what a control calls itself
  press: [{ window: number; mark: string }, Did]
  choose: [{ window: number; mark: string; option: string; borrow?: boolean }, Did] // from a list that opens, such as a country, by the option's exact words
  point: [{ window: number; mark?: string; at: [x: number, y: number]; times?: 1 | 2; again?: true; right?: boolean; seen?: number }, Did] // again: only the second click of a double click, after the first has already pressed. mark: what should be there. If something else is, nothing is done: gone. seen: the ms of the live picture the finger was on. If it looks different there now: gone
  type: [{ window: number; mark?: string; words: string; clear?: boolean; borrow?: boolean; secret?: true; blank?: string[] }, Did] // a new line in words never sends anything: it goes in as part of the text. secret: only into a field that is private (the Mac's own, or a name in blank), and nothing is said about what was typed
  keys: [{ window: number; keys: string; borrow?: boolean }, Did] // "Return", "cmd+f". borrow, here and above: the person has said yes to taking their app's keyboard for a moment
  scroll: [{ window: number; mark?: string; at?: [x: number, y: number]; by: [x: number, y: number] }, Did] // in window heights. at: where the finger is
  drag: [{ window: number; from: [x: number, y: number]; to: [x: number, y: number]; seen?: number }, Did]
  front: [{ window: number }, Did]
  watch: [{ windows: number[] }, void] // every window a job is using. It takes the place of the last list. The news below is about these
  stage: [{ window: number | null }, void] // keep the layer over it
  record: [{ window: number; file: string }, { started: number }] // an ordinary .mp4 with its app's sound. Jobs at the same time each have a file of their own
  recordNext: [{ file: string; window: number }, void] // the same recording goes on in another window
  recordEnd: [{ file: string }, { seconds: number; bytes: number; gaps?: [from: number, to: number][]; small?: string }] // small: a second file beside it, 640 wide, with fresh pictures at the same places. gaps: times of day that aren't in the file, such as while the Mac slept. Asked again, it says the same
  switches: [Record<string, never>, { see: boolean; click: boolean; mic: boolean }]
  openSwitch: [{ which: "see" | "click" | "mic" }, void]
  still: [{ window: number; longest: number; blank: string[] }, { picture: string }] // for a list, without numbers, with private fields blanked
  icon: [{ bundle: string }, { picture: string }]
  trash: [{ files: string[] }, { bytes: number }]
  reveal: [{ file: string }, void]
  stay: [{ on: boolean }, void] // 0.3: the Mac doesn't fall asleep by itself while a room it opened is on. Closing the lid still wins
  live: [{ window: number | null; longest: number; rate: number; blank: string[]; whole?: true; over?: true }, void] // a live picture of one window. It takes the place of the last. null ends it. whole: window 0 is the whole screen while the Mac is unlocked, for its person alone. over: with what lies over the window and belongs with it
  liveNext: [Record<string, never>, void] // one more, please. They add up to at most 6
  liveChange: [{ rate?: number; fresh?: true }, void] // bits a second. fresh: the next can be shown by itself
  unlock: [{ at?: [x: number, y: number]; words?: string; keys?: "return" | "backspace"; password?: string }, Did] // the person's own finger and keys on the locked screen, never an AI's. at: shares of the screen, from 0 to 1. password: all of it at once: the field is brought up, it goes in, and Return sends it. Only while the Mac is locked, and nothing is said about what was typed
  screen: [{ at?: [x: number, y: number]; to?: [x: number, y: number]; by?: [x: number, y: number]; right?: true; again?: true; words?: string; keys?: string }, Did] // the person's own finger and keys on the whole screen, never an AI's, as unlock is on the locked one. at, to, by: shares of the screen. to: a drag. by: a scroll. Only while the Mac is unlocked, and nothing is said about what was typed
  screenLook: [{ longest: number; black: number[]; window?: number; blank: string[] }, { picture: string; front: { app: string; title: string }[] }] // one picture of the whole screen, and the windows on it front to back. black: windows that aren't shown. Pact's own never are. window, blank: the private fields of that window are black too
  clipGet: [Record<string, never>, { text: string }] // the Mac's clipboard as text, for its person
  clipSet: [{ text: string }, void]
  wake: [Record<string, never>, { woke: boolean }] // turns a sleeping display on, for a job that would work but for that. woke: it came on. awake is told as ever, and a locked Mac stays locked
}

/** What the hands say without being asked. */
export type Told =
  | { told: "touched"; window: number; how: "click" | "type" | "scroll" } // by the person, never by Pact
  | { told: "switches"; see: boolean; click: boolean; mic: boolean }
  | { told: "changed"; window: number } // what it shows changed and then stayed still for a second
  | { told: "front"; window: number | null } // which watched window came in front of every other one, or that none of them is any more
  | { told: "gone"; window: number }
  | { told: "opened"; window: Window } // the app being used opened another window, such as a sign-in
  | { told: "covered"; window: number; covered: boolean } // a watched window: another one hides all of it, or no longer does. A browser stops drawing such a window, so its pictures stand still
  | { told: "usable"; window: number } // once, after busy or away: keys can go to this window now, or it is on the screen again
  | { told: "awake"; awake: boolean; locked: boolean }
  | { told: "recordingEnded"; file: string; why: "disk" | "sleep" | "gone" } // gone: a minute after its window went, so that a job can go on in another
  | { told: "downloaded"; part: string; file: string; from: string } // by a clean window, once for each file

// ---------- On the line ----------
// Pictures of a live window are binary messages: u8 flags (1: can be shown by itself), u8 0, u32 window, f64 ms since
// 1970 when it was captured, then H.264. Numbers are big endian.

export type Hello = { hello: { secret: string; mac: string; system: string } } // "Kai's MacBook Pro", "26.0"
export type Request = { [K in keyof Do]: { id: number; do: K; with: Do[K][0] } }[keyof Do]
export type Answer = { id: number; ok: true; got: unknown } | { id: number; ok: false; why: string }
