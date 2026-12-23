// The one place that knows whether a page is on the Mac or in the portal. On the Mac the service is at the page's own
// address. The portal puts its own way in here before anything is shown, so that none of it is loaded on the Mac.
import type { Hello } from "../../service/src/contract.ts"

/** One line's worth of words to the service and back. It opens once, closes once, and is not used again. */
export type Wire = {
  send(text: string): void
  quick(text: string): void // over the direct line, if there is one
  onopen: (() => void) | null
  onmessage: ((text: string) => void) | null
  onclose: ((why: { code: number }) => void) | null
  close(): void
  // The live picture: its pieces come in, and what is said about them goes back over the line each came by.
  picture(message: Uint8Array, over: Over): void
  onpicture: ((piece: Uint8Array, over: Over) => void) | null
}
export type Over = "line" | "direct"

export type Way = {
  away: boolean // a browser that is not on the Mac
  open(): Wire
  hello(): Hello["hello"] | undefined // nothing: the window has a code or a key of its own to say
  useFile(address: string | undefined): string | undefined // an address that an <img> or <video> can show
  piece(url: string, i: number, size: "full" | "small"): Promise<ArrayBuffer>
}

const PIECE = 128 * 1024

const mac: Way = {
  away: false,
  open() {
    const socket = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/line`)
    socket.binaryType = "arraybuffer"
    const wire: Wire = { send: (text) => socket.send(text), quick: (text) => socket.send(text), picture: (message) => socket.readyState === 1 && socket.send(message as Uint8Array<ArrayBuffer>), onpicture: null, onopen: null, onmessage: null, onclose: null, close: () => socket.close() }
    // A line that opens and then says nothing is as good as lost.
    const patience = setTimeout(() => socket.close(), 10_000)
    socket.onopen = () => wire.onopen?.()
    socket.onmessage = (event) => {
      clearTimeout(patience)
      if (typeof event.data === "string") wire.onmessage?.(event.data)
      else wire.onpicture?.(new Uint8Array(event.data), "line")
    }
    socket.onclose = (event) => {
      clearTimeout(patience)
      wire.onclose?.(event)
    }
    return wire
  },
  hello: () => undefined,
  useFile: (address) => address,
  piece: async (url, i) => (await fetch(url, { headers: { range: `bytes=${i * PIECE}-${(i + 1) * PIECE - 1}` } })).arrayBuffer(),
}

let way = mac
/** For the portal, before the first page is shown. */
export const comeBy = (other: Way) => void (way = other)

export const away = () => way.away
export const openWire = () => way.open()
export const hello = () => way.hello()
export const useFile = (address: string | undefined) => way.useFile(address)
export const piece = (url: string, i: number, size: "full" | "small") => way.piece(url, i, size)
