import type { Frame } from "../../service/src/hand.ts"

export type ToApp =
  | { areas: Frame[] } // in points from the window's top left
  | { drag: true }
  | { at: string }
  | { folder: true }
  | { go: string }
  | { typing: boolean }

export type FromApp =
  | { pointer: [x: number, y: number] | null }
  | { clicked: "page" | "outside" }
  | { go: string }
  | { folder: string | null }
  | { call: "mute" | "end" }

type Handler = { postMessage(message: ToApp): void }
const app = (globalThis as { webkit?: { messageHandlers?: { pact?: Handler } } }).webkit?.messageHandlers?.pact

export const inApp = Boolean(app)
export const tell = (message: ToApp) => app?.postMessage(message)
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
