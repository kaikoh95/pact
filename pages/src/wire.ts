import type { Body, Event, Hex, Id, RoomBody, Seen, Signer } from "../../engine/src/types.ts"
import type { FilmSize } from "../../sealed/src/files.ts"
import type { Hello } from "../../service/src/contract.ts"
import { SOUND } from "../../service/src/sound.ts"
import type { Film, Player } from "./look/player.ts"

export type Wire = {
  send(text: string): void
  quick(text: string): void
  onopen: (() => void) | null
  onmessage: ((text: string) => void) | null
  onclose: ((why: { code: number }) => void) | null
  close(): void
  /** The Mac has been told what this window shows. */
  watched?(): void
  picture(message: Uint8Array, over: Over): void
  onpicture: ((piece: Uint8Array, over: Over) => void) | null
  sound(packet: Uint8Array): void
  onsound: ((packet: Uint8Array) => void) | null
}
/** Another Mac of the person this browser is paired with, and whether it can be reached now. */
export type OwnMac = { meet: string; name?: string | undefined; reach: "here" | "away" }
export type Over = "line" | "direct"

export class NoFilm extends Error {
  why: "gone" | "changed" | "broken"
  constructor(why: "gone" | "changed" | "broken") {
    super(why)
    this.why = why
  }
}

export type PieceOptions = {
  signal?: AbortSignal
  stamp?: string
  spare?(): boolean
  part?(bytes: Uint8Array<ArrayBuffer>): void
}

export type NoticeState = "off" | "on" | "blocked" | "home"
export type Notices = {
  state(): NoticeState
  watch(changed: () => void): () => void
  look(key: string): Promise<void>
  on(key: string): Promise<void>
  off(): Promise<void>
}

export type Phone = { key: Hex; told: boolean; heard(): Promise<void>; write<B extends RoomBody>(log: Id, by: Signer, body: B, seen: Seen): Event<B> }

export type Way = {
  notices?: Notices | undefined
  away: boolean
  sign?(log: Id, by: Signer, body: Body): Event
  phone?(circle: Id): Promise<Phone>
  open(): Wire
  hello(): Hello["hello"] | undefined
  useFile(address: string | undefined): string | undefined
  piece(url: string, i: number, size: FilmSize, o?: PieceOptions): Promise<ArrayBuffer>
  play?(video: HTMLVideoElement, canvas: HTMLCanvasElement, film: Film): Player
  /** In a paired browser: the file as it is on the Mac, fetched whole, also over a line that drops. Gives an address in this browser for it. */
  whole?(name: string, find: () => Promise<{ url: string; stamp?: string | undefined }>, got: (share: number, waits: boolean) => void): Promise<string>
  /** How much of it is in this browser from before, as a share. */
  begun?(name: string): Promise<number | undefined>
  unkeep?(name: string): Promise<void>
  /** Asks again when the line dropped before the answer. Only for what may be asked twice. */
  through?<T>(work: () => Promise<T>): Promise<T>
  /** In a browser that is paired with another Mac of the person as well: the way to go to that Mac itself. */
  direct?(meet: string): ((path: string) => void) | undefined
  /** Only while this browser is at another Mac for its screen or its lock: the way back to the Mac it came from. */
  back?(): (() => void) | undefined
  /** In a browser that came in by signing in: sign this browser out, and add a Mac to the account. */
  signOut?: (() => void) | undefined
  /** In a browser that isn't signed in. */
  signIn?: (() => Promise<void>) | undefined
  own?: { list(): OwnMac[]; watch(changed: () => void): () => void }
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
export const comeBy = (other: Way) => void (way = other)

export const away = () => way.away
export const signs = () => way.sign
export const phones = () => way.phone
export const openWire = () => way.open()
export const hello = () => way.hello()
export const useFile = (address: string | undefined) => way.useFile(address)
export const piece = (url: string, i: number, size: FilmSize, o?: PieceOptions) => way.piece(url, i, size, o)
export const plays = () => way.play
export const wholeFile = () => way.whole
export const begun = async (name: string) => way.begun?.(name)
export const unkeep = (name: string) => void way.unkeep?.(name)
export const through = <T>(work: () => Promise<T>) => way.through?.(work) ?? work()
export const notices = () => way.notices
export const direct = (meet: string) => way.direct?.(meet)
export const backFromMac = () => way.back?.()
const NONE: OwnMac[] = []
export const ownMacs = () => way.own?.list() ?? NONE
export const watchOwnMacs = (changed: () => void) => way.own?.watch(changed) ?? (() => {})
export const browserAccount = (): Pick<Way, "signOut" | "signIn"> => ({ signOut: way.signOut, signIn: way.signIn })
