// Phones and other computers that are paired with this Mac: what a window can do about them, and the window that each
// of them is. Without a portal's address there is no meeting point, and nothing is asked of any.
import { PIECE, say, SMALLEST, type Sealed } from "../../sealed/src/seal.ts"
import type { Views as Seen } from "./contract.ts"
import type { Hands } from "./hands.ts"
import { TOGETHER } from "./sound.ts"
import { Sorry, type Handlers, type Wire } from "./line.ts"
import { openPortal } from "./portal.ts"
import { reachOf, type Reach } from "./reach.ts"
import type { Views } from "./views.ts"

const NOT_UNDERSTOOD = "Pact couldn't use that. Check what you entered and try again."
const id = (value: unknown): value is string => typeof value === "string" && value.length <= 100

export function openBrowsers(o: { home: string; at?: string; now(): number; views: Views; hands: Hands }): {
  handlers: Partial<Handlers>
  join(line: { serve(wire: Wire, reach: Reach): void }): void
  close(): void
} {
  if (!o.at) {
    o.views.provide("browsers", () => null)
    return { handlers: {}, join: () => {}, close: () => {} }
  }
  const at = new URL(o.at).origin
  const portal = openPortal({ home: o.home, at, now: o.now })
  const seen = (): Seen["browsers"] => ({ list: portal.list(), asks: portal.asks() })
  o.views.provide("browsers", seen)
  portal.onChange(() => o.views.changed("browsers"))
  const off = o.hands.onTold(told => { if (told.told === "awake" && told.awake) portal.check() })

  /** A sealed line as the window it is. Kind 0 is the line's words, kind 1 is files. */
  function wireOf(sealed: Sealed): Wire {
    const wire: Wire = {
      send: text => sealed.send(0, text),
      file: data => sealed.send(1, data),
      picture: piece => sealed.send(2, piece),
      signal: text => sealed.send(3, text),
      sound: message => sealed.send(4, message),
      together: TOGETHER,
      spread: bits => {
        sealed.piece = bits ? SMALLEST : PIECE
        sealed.pace = bits
      },
      get behind() { return sealed.behind },
      close: () => sealed.close(),
      enter: hello => Object(hello).paired === true ? { key: "" } : null, // the seal has already said who it is
      onmessage: () => {}, onfile: () => {}, ondrain: () => {}, onclose: () => {},
    }
    sealed.onmessage = (kind, data) => {
      if (kind === 0) wire.onmessage(say(data))
      else if (kind === 1) wire.onfile(data)
      else if (kind === 2) wire.onpicture?.(Buffer.from(data))
      else if (kind === 3) wire.onsignal?.(say(data))
      else if (kind === 4) wire.onsound?.(data)
    }
    sealed.ondrain = () => wire.ondrain()
    sealed.onclose = () => wire.onclose()
    return wire
  }

  return {
    handlers: {
      async code(details) {
        if (details.what !== "mine") throw new Sorry("Friends come in a later version.")
        const { code, until } = await portal.code({ what: "mine" })
        return { code: `${at}/#pair=${code}`, until }
      },
      async pair(details) {
        if (!id(details.id) || typeof details.yes !== "boolean") throw new Sorry(NOT_UNDERSTOOD)
        portal.answer(details.id, details.yes)
      },
      async browser(details) {
        if (!id(details.id) || details.end !== true) throw new Sorry(NOT_UNDERSTOOD)
        portal.end(details.id)
      },
    },
    join: line => void portal.onLine((who, sealed) => line.serve(wireOf(sealed), reachOf(who))),
    close() {
      off()
      portal.close()
    },
  }
}
