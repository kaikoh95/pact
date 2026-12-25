// Phones and other computers that are paired with this Mac: what a window can do about them, and the window that each
// of them is. Without a portal's address there is no meeting point, and nothing is asked of any.
import { PIECE, say, SMALLEST, type Sealed } from "../../sealed/src/seal.ts"
import type { Device, Kind, Limits } from "../../engine/src/types.ts"
import type { Browser, Commands, Views as Seen } from "./contract.ts"
import type { Seconding } from "./jobs.ts"
import type { Hands } from "./hands.ts"
import { TOGETHER } from "./sound.ts"
import { Sorry, type Handlers, type Wire } from "./line.ts"
import { openPortal, type Visit } from "./portal.ts"
import { approved, notSent, openAccount } from "./account.ts"
import { portalPages } from "./portal-address.ts"
import { openNotices, pushAllowed } from "./push.ts"
import { reachOf, type Reach } from "./reach.ts"
import type { Friends } from "./friends.ts"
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

/** Mailing invitations as this Mac's account, for whatever invites by email: whether it can be, until when no mail goes,
 *  sending (the sender's avatar goes along, and the wait starts), and asking the place that sends about what was sent. */
export type Mail = {
  can(): boolean
  after(): number | undefined
  send(details: Record<string, unknown>): Promise<{ status: number; said: Record<string, unknown> }>
  ask(action: "state" | "cancel" | "waiting" | "offer", details: Record<string, unknown>): Promise<{ status: number; said: Record<string, unknown> }>
}

export function openBrowsers(o: {
  home: string; at?: string; now(): number; views: Views; hands: Hands
  later?(ms: number, done: () => void): () => void
  pretendPush?: string // the origin of a push service on this Mac, for tests
  mine: {
    person: string // the id a paired browser of the person's own signs as
    name(): string
    currency?(): string // what their amounts are in, for an invitation that names one
    avatar?(): Kind | undefined // their own avatar, whose colour a mailed invitation takes
    limits(details: Commands["limits"][0], from?: string): Promise<void>
    macName?(): string // this Mac's, as a signed-in browser is shown it
    wider?(what: "device" | "mac" | "second" | "spoken" | "signIn", from: string): void // writes down what a paired browser asked that widens power
    mac?: Handlers["mac"]
    ownMac?(details: Commands["ownMac"][0], from: string): Promise<Commands["ownMac"][1]> // 0.3: another Mac of theirs asks to come into a circle, over this paired line
    voice?: Handlers["voice"]
    answer(details: Commands["answer"][0], from: Device): void
    signed(question: string): boolean // whether an answer to it has to be signed
  }
  second: {
    now(): Limits["second"]
    set(second: Limits["second"]): void
    watch(listen: () => void): () => void
    answer(details: Commands["second"][0], guest: string): void
    called: { get(id: string): string | undefined; put(id: string, name: string): void }
  }
  friends?: Friends // someone else in one job for a while. Without it, no friend is let in
}): {
  handlers: Partial<Handlers>
  second: Seconding
  /** A second yes by email, as the page of limits shows it: whether it can be, the open invitation, and until when no mail goes. */
  invite(): { byEmail?: true; invited?: { to: string; until: number }; mailAfter?: number }
  mail: Mail
  seen(window: object, showing: boolean, mac: boolean): void
  came(): void
  join(line: { serve(wire: Wire, reach: Reach, own?: Partial<Handlers>, who?: string): void }): void
  close(): void
} {
  if (!o.at) {
    o.views.provide("browsers", () => null)
    o.views.provide("account", () => null)
    return { handlers: {}, second: { who: () => undefined, watch: () => () => {} }, invite: () => ({}), mail: { can: () => false, after: () => undefined, send: async () => ({ status: 0, said: {} }), ask: async () => ({ status: 0, said: {} }) }, seen: () => {}, came: () => {}, join: () => {}, close: () => {} }
  }
  const at = new URL(o.at).origin
  const portal = openPortal({
    home: o.home, at, now: o.now, owner: o.mine.name,
    leaving: id => o.friends?.ending(id),
    link: said => account.linked(said),
    // A mailed invitation: whoever sent the mail says which browser the invited address accepted with.
    async approve(code, them) {
      const { status, said } = await account.invite("state", { kind: "second", code })
      return status === 200 && approved(said, them, o.now()) ? { name: typeof said.name === "string" ? said.name : "" } : undefined
    },
    // The one who says a second yes counts from their pairing, and takes the place of who did before.
    paired({ id, key, name }, visit) {
      if (visit.what === "friend") return o.friends?.came({ id, key, name }, visit)
      if (visit.what !== "second") return
      o.second.called.put(id, visit.name)
      for (const other of portal.list()) if (other.what === "second" && other.id !== id) portal.end(other.id)
      o.second.set({ cents: visit.cents, from: id, key })
      // An invitation that was mailed has done its work, or isn't wanted any more.
      const open = portal.mailed()
      if (open) portal.drop(open.id)
      if (open || visit.to !== undefined) void account.invite("cancel", { kind: "second" })
    },
  })
  const offFriends = o.friends?.bind({ list: portal.list, end: portal.end, onChange: portal.onChange })
  const seen = (): Seen["browsers"] => ({ list: portal.list(), asks: portal.asks() })
  o.views.provide("browsers", seen)
  const changes = new Set<() => void>()
  const tellChanged = () => { for (const look of [...changes]) look() }
  const offSecond = o.second.watch(tellChanged)
  portal.onChange(() => {
    o.views.changed("browsers")
    o.views.changed("me")
    o.views.changed("limits")
    o.views.changed("second")
    tellChanged()
  })

  /** Who says a second yes, and whether their browser is still paired. */
  function who() {
    const second = o.second.now()
    if (!second) return
    return { id: second.from, key: second.key, name: o.second.called.get(second.from) ?? "Someone", here: portal.list().some(one => one.id === second.from) }
  }

  // Whether a mail can go, and until when none does, shows where a second yes and where a circle invites.
  const mailChanged = () => { o.views.changed("limits"); o.views.changed("circles"); o.views.changed("circle/") }
  const later = o.later ?? ((ms: number, done: () => void) => { const timer = setTimeout(done, ms); return () => clearTimeout(timer) })
  // Signing in to the person's account: a browser signed in to the same one is let in as a paired one of their own.
  const account = openAccount({
    home: o.home, at, now: o.now, later, portal, mac: () => o.mine.macName?.() ?? "Mac",
    changed: () => { o.views.changed("account"); mailChanged() },
    added: id => o.mine.wider?.("signIn", id),
  })
  o.views.provide("account", account.seen)
  const notices = openNotices({ subscribers: portal.subscribers, forget: id => portal.notices(id, null), contact: at, now: o.now, later })
  // The one who says a second yes is told in the same way, of what waits for them.
  const theirs = openNotices({ subscribers: () => portal.subscribers("second"), forget: id => portal.notices(id, null), contact: at, now: o.now, later })
  let forThem: NonNullable<Seen["second"]>["asks"] = []
  o.views.provide("second", (): Seen["second"] => ({ guest: o.second.now()?.from ?? "", asks: forThem }))
  const unwatch = o.views.watch("now", 0, (_, value) => {
    const now = value as Seen["now"] | undefined
    if (!now) return
    // Waiting for someone else is nothing the person is needed for.
    notices.asks(now.asks.filter(ask => !ask.entry).map(ask => ask.id))
    const waiting = now.asks.filter(ask => ask.kind === "second" && ask.entry)
    forThem = waiting.map(ask => ({ id: ask.id, at: ask.at, entry: ask.entry!, thing: [...ask.jobTitle].slice(0, 60).join("") }))
    theirs.asks(waiting.map(ask => ask.id))
    o.views.changed("second")
  })

  const secondWindows = new WeakSet<object>()

  // A window of the Mac's own shows nothing to anybody while the Mac is locked or asleep.
  const macs = new Set<object>()
  let awake = true
  const off = o.hands.onTold(told => {
    if (told.told !== "awake") return
    awake = told.awake && !told.locked
    for (const window of macs) notices.showing(window, awake, true)
    if (told.awake) portal.check() // also behind a locked screen: the line is the Mac's, not the screen's
  })

  /** What a paired browser is shown, and the commands that mean that browser and no other. */
  function ownOf(who: Browser): [Reach, Partial<Handlers>] {
    const reach = reachOf(who)
    if (who.what === "friend") return o.friends ? o.friends.window(who) : [reach, {}]
    const view = who.what === "mine" ? "browsers" : "second"
    const signer = { person: o.mine.person, device: who.id }
    const own: Partial<Handlers> = {
      async notices({ endpoint }) {
        if (endpoint !== null && (typeof endpoint !== "string" || !pushAllowed(endpoint, o.pretendPush))) throw new Sorry("Pact can't send notices through this browser.")
        portal.notices(who.id, endpoint)
      },
    }
    if (who.what === "second") {
      own.second = async details => {
        if (o.second.now()?.from !== who.id) throw new Sorry("You don't say a second yes for this Mac any more.")
        o.second.answer(details, who.id)
      }
      own.browser = async details => {
        if (details.id !== who.id || details.end !== true) throw new Sorry(NOT_UNDERSTOOD)
        portal.end(who.id)
      }
    } else {
      // The same as at the Mac. What widens power is written down with the browser it was asked from.
      own.limits = details => o.mine.limits(details, who.id)
      own.account = details => account.ask(details, false) // the default browser of the Mac is not where they are
      own.browser = async details => {
        const second = id(details?.id) && details.id === o.second.now()?.from
        await handlers.browser!(details)
        if (second) o.mine.wider?.("second", who.id)
      }
      own.inviteSecond = async details => {
        await handlers.inviteSecond!(details)
        if (!Object.hasOwn(Object(details), "cancel")) o.mine.wider?.("device", who.id)
      }
      own.code = async details => {
        // for this browser's own copy on the Home Screen: it came over the sealed line, so nobody compares words
        const got = details.what === "mine" && details.home === true ? await code({ what: "mine", home: true }) : await handlers.code!(details)
        o.mine.wider?.("device", who.id)
        return got
      }
      own.pair = async details => {
        await handlers.pair!(details)
        if (details.yes) o.mine.wider?.("device", who.id)
      }
      const { mac, voice } = o.mine
      if (mac) own.mac = async details => {
        const got = await mac(details)
        if ("join" in details) o.mine.wider?.("mac", who.id)
        return got
      }
      const { ownMac } = o.mine
      if (ownMac) own.ownMac = details => ownMac(details, who.id)
      if (voice) own.voice = async details => {
        await voice(details)
        if (details.spoken) o.mine.wider?.("spoken", who.id)
      }
      own.answer = async details => {
        const sign = portal.signsWith(who.id)
        if (!sign || (o.mine.signed(details?.question) && !details.signed)) throw new Sorry("That answer wasn't signed by this browser.")
        o.mine.answer(details, { id: who.id, name: who.name, key: sign })
      }
    }
    return [{
      ...reach,
      show<T>(name: string, value: T): T {
        const seen = reach.show(name, value)
        return name === view && seen ? { ...seen, push: portal.pushKey(who.id), ...(name === "browsers" && { signer }) } : seen
      },
    }, own]
  }

  const code = async (visit: Visit) => {
    const { code, until } = await portal.code(visit)
    return { code: `${portalPages(at)}#pair=${code}`, until }
  }
  // Whoever mails the invitation waits this long between two of one account's. The page says so and doesn't try.
  const MAIL_WAIT = 30_000
  let mailedAt = -Infinity
  const mailAfter = () => (o.now() < mailedAt + MAIL_WAIT ? mailedAt + MAIL_WAIT : undefined)
  /** One send, of one mail or several. The wait after it is one account's, whatever the invitation is for. */
  async function post(details: Record<string, unknown>) {
    const got = await account.invite("send", { ...details, avatar: o.mine.avatar?.() })
    // 429 soon: somewhere else of theirs sent one
    if (got.status === 200 || (got.status === 429 && got.said.why === "soon")) mailedAt = o.now()
    if (got.status === 200) later(MAIL_WAIT, mailChanged)
    mailChanged()
    return got
  }
  async function mail(to: string, cents: number, code: string) {
    const { status, said } = await post({ kind: "second", to, cents, currency: o.mine.currency?.() ?? "USD", code })
    if (status !== 200) throw new Sorry(notSent(status, said.why))
  }
  const handlers: Partial<Handlers> = {
    account: details => account.ask(details, true),
    async inviteSecond(details) {
      const said = Object(details) as { email?: unknown; cents?: unknown; again?: unknown; cancel?: unknown }
      const open = portal.mailed()
      try {
        if (said.cancel === true) {
          if (open) portal.drop(open.id)
          return void account.invite("cancel", { kind: "second" }).catch(() => {}) // without it, it ends by itself in a week
        }
        if (!account.mails()) throw new Sorry("Invitations by email aren’t available right now. Check that this Mac is signed in.")
        if (said.again === true) {
          if (!open) throw new Sorry("That invitation has ended. Invite them again.")
          return await mail(open.to, open.cents, open.code)
        }
        const to = typeof said.email === "string" ? said.email.trim().toLowerCase() : "", { cents } = said
        if (typeof cents !== "number" || !Number.isSafeInteger(cents) || cents < 0) throw new Sorry(NOT_UNDERSTOOD)
        if (to.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(to)) throw new Sorry("Write their email address, such as sam@example.com.")
        if (who()?.here) throw new Sorry(`Remove ${who()!.name} first.`)
        if (mailAfter()) throw new Sorry(notSent(429, "soon"))
        if (open) portal.drop(open.id) // one invitation at a time: the newest
        const { code } = await portal.code({ what: "second", cents, name: to, to })
        try { await mail(to, cents, code) } catch (error) {
          const made = portal.mailed()
          if (made) portal.drop(made.id) // nothing went out, so nothing waits
          throw error
        }
      } finally {
        o.views.changed("limits")
      }
    },
    async code(details) {
      if (details.what === "friend" && !o.friends) throw new Sorry("Friends come in a later version.")
      let visit: Visit = details.what === "friend" ? o.friends!.invite(details) : { what: "mine" }
      if (details.what === "second") {
        const { cents, name } = details
        const called = typeof name === "string" ? name.trim() : ""
        if (!Number.isSafeInteger(cents) || cents < 0 || !called || called.length > 40) throw new Sorry(NOT_UNDERSTOOD)
        if (who()?.here) throw new Sorry(`Remove ${who()!.name} first.`)
        visit = { what: "second", cents, name: called }
      }
      return code(visit)
    },
    async pair(details) {
      if (!id(details.id) || typeof details.yes !== "boolean") throw new Sorry(NOT_UNDERSTOOD)
      portal.answer(details.id, details.yes)
    },
    async browser(details) {
      if (!id(details.id) || details.end !== true) throw new Sorry(NOT_UNDERSTOOD)
      const second = details.id === o.second.now()?.from
      portal.end(details.id)
      // Ended by the person: what was above the amount asks only them from now on.
      if (second) o.second.set(undefined)
    },
  }

  return {
    handlers,
    second: {
      who,
      watch(listen) {
        changes.add(listen)
        return () => void changes.delete(listen)
      },
    },
    invite() {
      const open = portal.mailed()
      return {
        ...account.mails() && { byEmail: true as const },
        ...open && { invited: { to: open.to, until: open.until } },
        ...mailAfter() && { mailAfter: mailAfter()! },
      }
    },
    mail: { can: account.mails, after: mailAfter, send: post, ask: account.invite },
    seen(window, showing, mac) {
      if (mac && showing) macs.add(window)
      else macs.delete(window)
      // A paired browser of the one who says a second yes is theirs, not the person's.
      const audience = !mac && secondWindows.has(window) ? theirs : notices
      audience.showing(window, showing && (!mac || awake), mac)
    },
    came: notices.came,
    join: line => void portal.onLine((who, sealed) => {
      const wire = wireOf(sealed)
      if (who.what === "second") secondWindows.add(wire)
      line.serve(wire, ...ownOf(who), who.id)
    }),
    close() {
      offFriends?.()
      account.close()
      off()
      unwatch()
      offSecond()
      notices.close()
      theirs.close()
      portal.close()
    },
  }
}
