// Phones and other computers that are paired with this Mac: what a window can do about them, and the window that each
// of them is. Without a portal's address there is no meeting point, and nothing is asked of any.
import { PIECE, say, SMALLEST, type Sealed } from "../../sealed/src/seal.ts"
import type { Browser, Views as Seen } from "./contract.ts"
import type { Hands } from "./hands.ts"
import { TOGETHER } from "./sound.ts"
import { Sorry, type Handlers, type Wire } from "./line.ts"
import { openPortal } from "./portal.ts"
import { openNotices, pushAllowed } from "./push.ts"
import { reachOf, type Reach } from "./reach.ts"
import type { Views } from "./views.ts"

const NOT_UNDERSTOOD = "Pact couldn't use that. Check what you entered and try again."
const id = (value: unknown): value is string => typeof value === "string" && value.length <= 100

/** A sealed line as the window it is. Kind 0 is the line's words, kind 1 is files. */
export function wireOf(sealed: Sealed): Wire {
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

export function openBrowsers(o: {
  home: string; at?: string; now(): number; views: Views; hands: Hands
  later?(ms: number, done: () => void): () => void
  pretendPush?: string // the origin of a push service on this Mac, for tests
}): {
  handlers: Partial<Handlers>
  seen(window: object, showing: boolean, mac: boolean): void
  came(): void
  join(line: { serve(wire: Wire, reach: Reach, own?: Partial<Handlers>, who?: string): void }): void
  close(): void
} {
  if (!o.at) {
    o.views.provide("browsers", () => null)
    return { handlers: {}, seen: () => {}, came: () => {}, join: () => {}, close: () => {} }
  }
  const at = new URL(o.at).origin
  const portal = openPortal({ home: o.home, at, now: o.now })
  const seen = (): Seen["browsers"] => ({ list: portal.list(), asks: portal.asks() })
  o.views.provide("browsers", seen)
  portal.onChange(() => o.views.changed("browsers"))

  const later = o.later ?? ((ms: number, done: () => void) => { const timer = setTimeout(done, ms); return () => clearTimeout(timer) })
  const notices = openNotices({ subscribers: portal.subscribers, forget: id => portal.notices(id, null), contact: at, now: o.now, later })
  const unwatch = o.views.watch("now", 0, (_, value) => {
    const now = value as Seen["now"] | undefined
    if (now) notices.asks(now.asks.map(ask => ask.id))
  })

  // A window of the Mac's own shows nothing to anybody while the Mac is locked or asleep.
  const macs = new Set<object>()
  let awake = true
  const off = o.hands.onTold(told => {
    if (told.told !== "awake") return
    awake = told.awake && !told.locked
    for (const window of macs) notices.showing(window, awake, true)
    if (awake) portal.check()
  })

  /** What a browser of one's own is shown and may set about its own notices. */
  function ownOf(who: Browser): [Reach, Partial<Handlers>] {
    const reach = reachOf(who)
    if (who.what !== "mine") return [reach, {}]
    return [{
      ...reach,
      show<T>(name: string, value: T): T {
        const seen = reach.show(name, value)
        return name === "browsers" && seen ? { ...seen, push: portal.pushKey(who.id) } : seen
      },
    }, {
      async notices({ endpoint }) {
        if (endpoint !== null && (typeof endpoint !== "string" || !pushAllowed(endpoint, o.pretendPush))) throw new Sorry("Pact can't send notices through this browser.")
        portal.notices(who.id, endpoint)
      },
    }]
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
    seen(window, showing, mac) {
      if (mac && showing) macs.add(window)
      else macs.delete(window)
      notices.showing(window, showing && (!mac || awake), mac)
    },
    came: notices.came,
    join: line => void portal.onLine((who, sealed) => line.serve(wireOf(sealed), ...ownOf(who), who.id)),
    close() {
      off()
      unwatch()
      notices.close()
      portal.close()
    },
  }
}
