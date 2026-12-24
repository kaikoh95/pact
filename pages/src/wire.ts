// The one place that knows whether a page is on the Mac or in the portal. On the Mac the service is at the page's own
// address. The portal puts its own way in here before anything is shown, so that none of it is loaded on the Mac.
import type { Body, Event, Hex, Id, RoomBody, Seen, Signer } from "../../engine/src/types.ts"
import type { FilmSize } from "../../sealed/src/files.ts"
import type { Hello } from "../../service/src/contract.ts"
import { SOUND } from "../../service/src/sound.ts"
import type { Film, Player } from "./look/player.ts"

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
  // A call's sound, a packet at a time, as service/src/sound.ts writes them. Which line it takes is this wire's own affair.
  sound(packet: Uint8Array): void
  onsound: ((packet: Uint8Array) => void) | null
}
export type Over = "line" | "direct"

/** Why there is no piece of a recording: it isn't there, it isn't the one it was, or it can't be read. */
export class NoFilm extends Error {
  why: "gone" | "changed" | "broken"
  constructor(why: "gone" | "changed" | "broken") {
    super(why)
    this.why = why
  }
}

export type PieceOptions = {
  signal?: AbortSignal // nobody needs it any more
  stamp?: string // what "about" said, so that another film isn't mixed in
  spare?(): boolean // it can wait behind what is needed now
  part?(bytes: Uint8Array<ArrayBuffer>): void // what has come of it, in order, as it comes
}

/** "home": only once the page is on the Home Screen. "blocked": the browser was told no. */
export type NoticeState = "off" | "on" | "blocked" | "home"
export type Notices = {
  state(): NoticeState
  watch(changed: () => void): () => void
  look(key: string): Promise<void> // how things stand, and the Mac is told again where to reach this browser
  on(key: string): Promise<void> // call it straight from a press, so that the browser may ask
  off(): Promise<void>
}

/** This browser's own signing key for one circle. No other circle sees it, and its secret half never leaves the browser.
 *  told: the Mac has heard of it. heard: remembers that it has. */
export type Phone = { key: Hex; told: boolean; heard(): Promise<void>; write<B extends RoomBody>(log: Id, by: Signer, body: B, seen: Seen): Event<B> }

export type Way = {
  notices?: Notices | undefined // only a browser away from the Mac has them
  away: boolean // a browser that is not on the Mac
  sign?(log: Id, by: Signer, body: Body): Event // only away: what this browser signs with a key of its own
  phone?(circle: Id): Promise<Phone> // only away: made when first needed, and kept beside the browser's usual key
  open(): Wire
  hello(): Hello["hello"] | undefined // nothing: the window has a code or a key of its own to say
  useFile(address: string | undefined): string | undefined // an address that an <img> or <video> can show
  piece(url: string, i: number, size: FilmSize, o?: PieceOptions): Promise<ArrayBuffer>
  play?(video: HTMLVideoElement, canvas: HTMLCanvasElement, film: Film): Player // only where a recording can't be played from its address
}

function marked(packet: Uint8Array) {
  const message = new Uint8Array(packet.length + 1)
  message[0] = SOUND
  message.set(packet, 1)
  return message
}

const mac: Way = {
  away: false,
  open() {
    const socket = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/line`)
    socket.binaryType = "arraybuffer"
    const wire: Wire = { send: (text) => socket.send(text), quick: (text) => socket.send(text), picture: (message) => socket.readyState === 1 && socket.send(message as Uint8Array<ArrayBuffer>), onpicture: null, sound: (packet) => socket.readyState === 1 && socket.send(marked(packet)), onsound: null, onopen: null, onmessage: null, onclose: null, close: () => socket.close() }
    // A line that opens and then says nothing is as good as lost.
    const patience = setTimeout(() => socket.close(), 10_000)
    socket.onopen = () => wire.onopen?.()
    socket.onmessage = (event) => {
      clearTimeout(patience)
      if (typeof event.data === "string") wire.onmessage?.(event.data)
      else {
        const data = new Uint8Array(event.data)
        if (data[0] === SOUND) wire.onsound?.(data.subarray(1))
        else wire.onpicture?.(data, "line")
      }
    }
    socket.onclose = (event) => {
      clearTimeout(patience)
      wire.onclose?.(event)
    }
    return wire
  },
  hello: () => undefined,
  useFile: (address) => address,
  piece: () => Promise.reject(new Error("On the Mac a recording is played from its address.")),
}

let way = mac
/** For the portal, before the first page is shown. */
export const comeBy = (other: Way) => void (way = other)

export const away = () => way.away
export const signs = () => way.sign
export const phones = () => way.phone
export const openWire = () => way.open()
export const hello = () => way.hello()
export const useFile = (address: string | undefined) => way.useFile(address)
export const piece = (url: string, i: number, size: FilmSize, o?: PieceOptions) => way.piece(url, i, size, o)
export const plays = () => way.play
export const notices = () => way.notices
