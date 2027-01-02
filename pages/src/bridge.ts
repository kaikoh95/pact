import type { Frame } from "../../service/src/hand.ts"

export type ToApp =
  | { areas: Frame[] } // in points from the window's top left
  | { drag: true }
  | { at: string }
  | { folder: true }
  | { go: string }
  | { typing: boolean }
  | { open: boolean } // what opens from the floating Pact
  | { call: true | string } // about something new, or about this job

export type FromApp =
  | { pointer: [x: number, y: number] | null }
  | { clicked: "page" | "outside" }
  | { go: string }
  | { folder: string | null }
  | { call: "start" | "mute" | "end"; job?: string }
  | { summon: boolean } // their shortcut: open it ready to type, or close it

type Handler = { postMessage(message: ToApp): unknown }
const app = (globalThis as { webkit?: { messageHandlers?: { pact?: Handler } } }).webkit?.messageHandlers?.pact

export const inApp = Boolean(app)
/** WebKit gives a promise back here, whatever its types say. An effect that returned it would have React call it to clean up. */
export const tell = (message: ToApp): void => void app?.postMessage(message)
export function hear(listen: (message: FromApp) => void) {
  const heard = (event: Event) => listen((event as CustomEvent<FromApp>).detail)
  addEventListener("pact", heard)
  return () => removeEventListener("pact", heard)
}

export const chooseFolder = () =>
  new Promise<string | undefined>((chosen) => {
    const stop = hear((message) => {
      if (!("folder" in message)) return
      stop()
      chosen(message.folder ?? undefined)
    })
    tell({ folder: true })
  })
