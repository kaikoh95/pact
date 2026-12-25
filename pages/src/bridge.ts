// The few things that only the Mac app around a page can do. In a browser there is no app, and these do nothing.
// The app shows two pages: the window at /, and the layer over the window that Pact is using at /stage.
import type { Frame } from "../../service/src/hand.ts"

/** From a page to the app, as webkit.messageHandlers.pact.postMessage(…). */
export type ToApp =
  | { areas: Frame[] } // the layer: where a click belongs to it, in points from the window's top left. Everywhere else it goes to the app below
  | { drag: true } // the window: pressed on an empty part of its top edge, so move it
  | { at: string } // the window: the address it shows now, such as /circles/abc
  | { folder: true } // the window: ask the person for a folder, in the Mac's own window for choosing. The answer is FromApp's folder
  | { go: string } // the layer: bring Pact's own window forward at this address, such as /job/abc
  | { typing: boolean } // the layer: it needs the keyboard for its box, or no longer does

/** From the app to a page, as an event named "pact" on window, with this as its detail. */
export type FromApp =
  | { pointer: [x: number, y: number] | null } // the layer: where the pointer is over the window, up to 30 times a second. null: not over it
  | { clicked: "page" | "outside" } // the layer: in the window but not on the layer, or anywhere else
  | { go: string } // the window: show this address
  | { folder: string | null } // the window: the folder that was chosen. null: none was
  | { call: "mute" | "end" } // the window: the menu bar's Mute and End, for the call that is on in this page

type Handler = { postMessage(message: ToApp): void }
const app = (globalThis as { webkit?: { messageHandlers?: { pact?: Handler } } }).webkit?.messageHandlers?.pact

export const inApp = Boolean(app)
export const tell = (message: ToApp) => app?.postMessage(message)
export function hear(listen: (message: FromApp) => void) {
  const heard = (event: Event) => listen((event as CustomEvent<FromApp>).detail)
  addEventListener("pact", heard)
  return () => removeEventListener("pact", heard)
}

/** The Mac's own window for choosing a folder. Nothing chosen is undefined. Only in the app. */
export const chooseFolder = () =>
  new Promise<string | undefined>((chosen) => {
    const stop = hear((message) => {
      if (!("folder" in message)) return
      stop()
      chosen(message.folder ?? undefined)
    })
    tell({ folder: true })
  })
