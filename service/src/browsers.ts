import type { Paired } from "../../sealed/src/browser.ts"
import { days, limits } from "../../engine/src/limits.ts"
import { PIECE, say, SMALLEST, type Sealed } from "../../sealed/src/seal.ts"
import { signed } from "../../engine/src/crypto.ts"
import type { Device, Event, Kind, Limits } from "../../engine/src/types.ts"
import type { Asked, Browser, Commands, Views as Seen } from "./contract.ts"
import { forMacOf, seenFrom } from "./all-macs.ts"
import type { Seconding } from "./jobs.ts"
import type { Hands } from "./hands.ts"
import { TOGETHER } from "./sound.ts"
import { Sorry, type Handlers, type Wire } from "./line.ts"
import { openPortal, type Visit } from "./portal.ts"
import { openAccount } from "./account.ts"
import { visit } from "./visit.ts"
import { joinsNow, mayTake, type Together } from "./together.ts"
import { socketFrom } from "./mesh.ts"
import { newSigning } from "../../sealed/src/sign.ts"
import { portalPages } from "./portal-address.ts"
import { chatPush, promisePush, openNotices, pushAllowed, sealable, topicOf, wake } from "./push.ts"
import { MY, ownMac, reachOf, type Reach } from "./reach.ts"
import type { Friends } from "./friends.ts"
import { hkdf } from "@noble/hashes/hkdf.js"
import { sha256 } from "@noble/hashes/sha2.js"
import { x25519 } from "@noble/curves/ed25519.js"
import { addresses, addressTrouble, hashOf, linkOf, newToken, openCard, roomsSaid, sealCard, sealTo, TOKEN, wayAbout, type Card } from "../../sealed/src/invite.ts"
import { b64, newKeys, printOf, unb64 } from "../../sealed/src/seal.ts"
import { became, leftFor, lookIn, notSent, readLook, roomsOf, type InviteKept, type Look } from "./invites.ts"
import { befriend as withFriend, keysOf, shownAs, type Came, type FriendKept } from "./known.ts"
import type { Views } from "./views.ts"

const NOT_UNDERSTOOD = "Pact couldn't use that. Check what you entered and try again."
const id = (value: unknown): value is string => typeof value === "string" && value.length <= 100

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

export type Circling = {
  list(): { id: string; name: string }[]
  reserve(place: { circle: string; them: string; tie: string; to: string; name: string }): void
  release(them: string): void
  looked(look: Look, way: (them: string, key: string, sealed: string | null) => Promise<boolean>): Promise<void>
  since(): number | undefined
}
const OPEN = limits.room.mailedOpen
const JOIN_AFTER = 3000
const JOIN_AGAIN = 60_000
const ASKED_AGAIN = 30_000
const MAIL_WAIT = 30_000 // the place that keeps invitations waits this long between two of one account's

type Shown = Pick<Paired, "meet" | "mac" | "me" | "pass"> & { sign?: Paired["sign"] }

export function openBrowsers(o: {
  home: string; at?: string; now(): number; views: Views; hands: Hands
  later?(ms: number, done: () => void): () => void
  openDoor?(): void
  /** setUp: when this Pact was first set up. whole: every Mac that was missing is joined again. */
  /** The newest release, looked up now. A Mac that is asked to update takes only the newest. */
  newest?(): Promise<string>
  together?: { get(): Together; put(value: Together): void; setUp(): number; whole(): void }
  mine: {
    person: string
    name(): string
    currency?(): string
    avatar?(): Kind | undefined
    limits(details: Commands["limits"][0], from?: string): Promise<void>
    macName?(): string
    wider?(what: "device" | "mac" | "second" | "spoken" | "signIn", from: string): void
    mac?: Handlers["mac"]
    update?(details: Commands["update"][0], from: Pick<Browser, "id" | "what" | "mac">): Promise<void>
    ownMac?(details: Commands["ownMac"][0], from: Pick<Browser, "id" | "what" | "mac">): Promise<Commands["ownMac"][1]>
    onMac?(details: Commands["onMac"][0], from: Pick<Browser, "id" | "what" | "mac">): Promise<unknown>
    macTells?(details: Commands["macTells"][0], from: Pick<Browser, "id" | "what" | "mac">): Promise<void>
    /** An ask or a promise from a browser: the person is at no Mac. */
    ask?: Handlers["ask"]
    promise?: Handlers["promise"]
    voice?: Handlers["voice"]
    /** What this Mac alone does, for another Mac of the person. It is checked as one each time it asks. */
    forMac?(mac: string): Partial<Handlers>
    /** Whether that Mac is revoked. It is told so, and has nothing else. */
    revoked?(mac: string): boolean
    stamp?: Handlers["stamp"]
    /** The Mac that takes the place of this one as the main Mac says that this one is revoked. */
    stampOff?(): Promise<void>
    /** The Mac that what is asked is about, when that is another one of the person. */
    elsewhere?(what: keyof Commands, details: unknown): Promise<unknown> | undefined
    answer(details: Commands["answer"][0], from: Device): void | Promise<void>
    signed(question: string): boolean
  }
  second: {
    now(): Limits["second"]
    set(second: Limits["second"]): void
    watch(listen: () => void): () => void
    answer(details: Commands["second"][0], guest: string): void
    called: { get(id: string): string | undefined; put(id: string, name: string): void }
  }
  friends?: Friends
  known?: { list(): FriendKept[]; put(one: FriendKept): void; remove(id: string): void; newId(): string; circle(circle: string, member: string): string | undefined; invites: { list(): InviteKept[]; put(one: InviteKept): void; remove(id: string): void } }
}): {
  handlers: Partial<Handlers>
  second: Seconding
  befriend(came: Omit<Came, "at">): void
  circling(circles: Circling): void
  seen(window: object, showing: boolean, mac: boolean): void
  came(): void
  meet(): string | undefined
  chatNotice(notice: Parameters<typeof chatPush>[0]): void
  promiseNotice(notice: Parameters<typeof promisePush>[0]): void
  /** Lets another Mac of the person in, to use the jobs here. An earlier way in of the same Mac ends. */
  letMac(of: string): Promise<{ code: string }>
  signedBy(browser: string, event: unknown): boolean
  /** The person's other Macs, as they are now: one that isn't among them has no way in any more. */
  onlyMacs(macs: string[]): void
  /** Another Mac is shown that this one is on its account: that Mac asks the sign-in server itself. */
  prove(paired: Shown, again?: true): Promise<boolean>
  /** Whether that Mac is on this account and here, as the portal says it. line: the key it has to have. */
  onAccount(meet: string, line?: string): boolean
  account(): string | undefined
  /** Makes that Mac on this account a second one of this Mac. */
  bring(meet: string): Promise<void>
  /** Ends the pairing of another Mac. It doesn't join by itself again. */
  takeOff(meet: string | undefined, mac?: string): void
  /** The second Macs of this one are free to join another. */
  letGo(): void
  join(line: { serve(wire: Wire, reach: Reach, own?: Partial<Handlers>, who?: string): void }): void
  close(): void
} {
  if (!o.at) {
    o.views.provide("browsers", () => null)
    o.views.provide("account", () => null)
    o.views.provide("known", () => null)
    o.views.provide("invites", () => null)
    o.views.provide("asked", () => null)
    return { handlers: {}, second: { who: () => undefined, watch: () => () => {} }, befriend: () => {}, circling: () => {}, seen: () => {}, came: () => {}, meet: () => undefined, chatNotice: () => {}, promiseNotice: () => {}, letMac: () => Promise.reject(new Sorry("Pact was given no portal, so no Mac can be reached.")), signedBy: () => false, onlyMacs: () => {}, prove: async () => false, onAccount: () => false, account: () => undefined, bring: () => Promise.reject(new Sorry("Pact was given no portal, so no Mac can be reached.")), takeOff: () => {}, letGo: () => {}, join: () => {}, close: () => {} }
  }
  const at = new URL(o.at).origin
  let circles: Circling | undefined
  let closed = false, looking = false, adopted = false, lookedAt = -Infinity, mailedAt = -Infinity
  let lookTimer: (() => void) | undefined, lastLook: Look | undefined
  function remember(came: Omit<Came, "at">): FriendKept | undefined {
    if (!o.known) return
    const one = withFriend(o.known.list(), { ...came, at: o.now() }, o.known.newId)
    o.known.put(one)
    o.views.changed("known")
    return one
  }
  const befriend = (came: Omit<Came, "at">) => {
    try { remember(came) } catch (error) { console.error(`Pact couldn't write down a Pact in your Circle: ${error instanceof Error ? error.name : "unknown"}`) }
  }
  const portal = openPortal({
    home: o.home, at, now: o.now, owner: o.mine.name,
    leaving: id => o.friends?.ending(id),
    link: said => account.linked(said),
    paired({ id, key, name }, visit) {
      if (visit.what === "friend") return o.friends?.came({ id, key, name }, visit)
    },
  })
  const without = ({ secondFor: _, ...rest }: FriendKept): FriendKept => rest
  const offFriends = o.friends?.bind({ list: portal.list, end: portal.end, onChange: portal.onChange })
  const seen = (): Seen["browsers"] => ({ list: portal.list(), asks: portal.asks() })
  o.views.provide("browsers", seen)
  const changes = new Set<() => void>()
  const tellChanged = () => { for (const look of [...changes]) look() }
  const offSecond = o.second.watch(() => { tellChanged(); o.views.changed("known") })
  portal.onChange(() => {
    secondHere()
    o.views.changed("known")
    o.views.changed("browsers")
    o.views.changed("me")
    o.views.changed("limits")
    o.views.changed("second")
    tellChanged()
    soon()
  })

  function who() {
    const second = o.second.now()
    if (!second) return
    return { id: second.from, key: second.key, name: o.second.called.get(second.from) ?? "Someone", here: portal.list().some(one => one.id === second.from) }
  }

  const secondFriend = () => o.known?.list().find(one => one.them !== undefined && one.secondFor !== undefined)
  /** Until a browser of a newly invited person is let in, whoever said the second yes before goes on saying it: there is no moment without one. */
  function secondHere(from?: string) {
    const friend = secondFriend()
    if (!friend) return
    const theirs = portal.secondsOf(friend.them), now = o.second.now()
    const asked = theirs.find(one => one.id === now?.from)
    const next = (from !== undefined ? theirs.find(one => one.id === from) : undefined) ?? (asked?.here ? asked : theirs.find(one => one.here) ?? asked ?? theirs[0])
    if (!next || next.id === now?.from) return
    for (const other of portal.list()) if (other.what === "second" && portal.accountOf(other.id) !== friend.them) portal.end(other.id)
    o.second.called.put(next.id, friend.name || friend.to)
    o.second.set({ cents: asked && now ? now.cents : friend.secondFor!, from: next.id, key: next.sign })
  }

  function endSecond(id: string) {
    const whose = portal.accountOf(id)
    if (whose === undefined) return portal.end(id)
    for (const friend of o.known?.list() ?? []) if (friend.them === whose && friend.secondFor !== undefined) o.known!.put(without(friend))
    for (const one of portal.secondsOf(whose)) portal.end(one.id)
    const tie = lastLook?.ties.find(one => one.them === whose)
    for (const left of leftFor(tie, "second")) if (left.way) void account.invite("way", { them: whose, key: left.key, way: null }).catch(() => {})
    o.views.changed("known")
  }

  const mailChanged = () => { o.views.changed("invites"); o.views.changed("asked"); o.views.changed("limits") }
  const later = o.later ?? ((ms: number, done: () => void) => { const timer = setTimeout(done, ms); return () => clearTimeout(timer) })
  const isSecond = () => (o.views.value("macs") as Seen["macs"] | undefined)?.role === "other"
  // One that took a Mac off it stays a main Mac: the Mac it took off may be the first on the account, and must not lead it.
  const stateNow = () => isSecond() ? "second" as const : o.together?.get().skip?.length || portal.list().some(one => one.what === "mine" && one.mac) ? "main" as const : o.together?.get().off ? "off" as const : "alone" as const
  const letGo = () => { for (const one of portal.list()) if (one.what === "mine" && one.mac) portal.end(one.id) }
  let bringing = false, settling: (() => void) | undefined, due = Infinity, notBefore = 0, failed = 0
  // Not at once, so that every Mac on the account is heard first.
  const soon = (ms = JOIN_AFTER) => {
    if (closed || !o.together || o.now() + ms >= due) return
    settling?.()
    due = o.now() + ms
    settling = later(ms, () => {
      due = Infinity
      void together().catch(() => {
        // Most often a Mac is between two main Macs and free in a moment. One that stays closed is asked less and less.
        const wait = Math.min(JOIN_AGAIN, JOIN_AFTER * 2 ** failed++)
        notBefore = o.now() + wait
        soon(wait)
      })
    })
  }
  const selfNow = () => {
    const chosen = o.together!.get().chosen
    return { meet: portal.own().meet, about: { since: account.since() ?? o.together!.setUp(), as: stateNow(), ...chosen !== undefined && { chosen } } }
  }
  async function together() {
    const kept = o.together!.get(), meets = { ...kept.meets }
    // The id a Mac was joined under tells nothing of it once it is taken off or away.
    for (const one of (o.views.value("myMacs") as Seen["myMacs"] | undefined)?.macs ?? []) if (one.meet !== undefined && portal.list().some(paired => paired.id === one.id)) meets[one.id] = one.meet
    if (JSON.stringify(meets) !== JSON.stringify(kept.meets ?? {})) o.together!.put({ ...kept, meets })
    account.tell()
    if (bringing || o.now() < notBefore) return soon(Math.max(JOIN_AFTER, notBefore - o.now()))
    const others = account.others(), self = selfNow()
    let why: unknown
    for (const meet of joinsNow(self, others, kept.skip)) await take(meet).catch((error: unknown) => { why = error })
    if (why) throw why
    failed = 0
  }
  async function visitMac(meet: string, asks: (name: string) => Parameters<typeof visit>[1]["asks"]) {
    const me = newKeys(), pass = b64(crypto.getRandomValues(new Uint8Array(32))), as = `${(o.mine.macName?.() ?? "Mac").slice(0, 60)}, joining`
    const mac = await account.enter(meet, { print: printOf(pass), key: b64(me.public), sign: newSigning().key, name: as })
    if (!mac) throw new Sorry("Pact can't reach that Mac right now. Check that it is on and Pact is open there, then try again.")
    await visit({ paired: { at, meet, mac: mac.line, pass, me: { secret: b64(me.secret), public: b64(me.public) } }, as, name: mac.name }, { socket: socketFrom(at), later, asks: asks(mac.name) })
  }
  async function take(meet: string) {
    if (bringing) throw new Sorry("Another Mac is joining now. Try again in a moment.")
    bringing = true
    try {
      // It says itself whether it has second Macs. One that is listed there though it has none is the Mac that was its main or its second before.
      const alone = account.others().find(one => one.meet === meet)?.about?.as === "alone"
      await visitMac(meet, name => async (ask, list) => {
        if (!alone && list.some(one => one.mac)) throw new Sorry(`${name} has second Macs of its own. Join from there, or take them off it first.`)
        // The code carries no words to compare: both Macs are on one account, and each asked the sign-in server that itself.
        await ask("mac", { join: (await code({ what: "mine", home: true })).code, ...o.together && { by: selfNow() } })
      })
      const kept = o.together?.get(), earlier = Object.entries(kept?.meets ?? {}).filter(([, one]) => one === meet).map(([id]) => id)
      if (earlier.length) o.together!.put({ ...kept!, meets: Object.fromEntries(Object.entries(kept!.meets!).filter(([, one]) => one !== meet)) })
      for (const id of earlier) if (portal.list().some(one => one.id === id && one.mac && !one.here)) portal.end(id)
      o.together?.whole()
    } finally {
      bringing = false
    }
  }
  /** Taken off by its person: it doesn't come back by itself. */
  function skip(browser: string) {
    const kept = o.together?.get(), meet = kept?.meets?.[browser] ?? (o.views.value("myMacs") as Seen["myMacs"] | undefined)?.macs.find(one => one.id === browser)?.meet
    if (meet !== undefined && !kept!.skip?.includes(meet)) o.together!.put({ ...kept!, skip: [...kept!.skip ?? [], meet] })
  }
  // Which ways in belong to a Mac on the account this one is signed in to. Kept in memory only, and checked against the
  // account each time, so that signing out ends it.
  const proven = new Map<string, string>()
  const proved = new Set<string>(), PROVING = ", proving"
  const sameAs = (way: string) => { const mine = account.id(); return mine !== undefined && proven.get(way) === mine }
  const account = openAccount({
    home: o.home, at, now: o.now, later,
    portal: {
      ...portal,
      async admit(said) {
        const way = portal.macWith(said.print, said.key)
        if (way === undefined) {
          // Its pairing has ended meanwhile, as when it was revoked: a proof never makes another.
          if (said.name.endsWith(PROVING)) return
          const id = await portal.admit(said)
          if (id !== undefined) o.mine.wider?.("signIn", id)
          return id
        }
        proven.set(way, account.id()!)
        return way
      },
    }, mac: () => o.mine.macName?.() ?? "Mac",
    changed: () => { o.views.changed("account"); mailChanged(); arm(); soon() },
    added: () => {},
    about: since => ({ since: since ?? o.together?.setUp() ?? o.now(), as: stateNow(), ...o.together?.get().chosen !== undefined && { chosen: o.together.get().chosen! } }),
  })
  o.views.provide("account", () => {
    const seen = account.seen(), skipped = o.together?.get().skip ?? []
    return seen?.macs ? { ...seen, macs: seen.macs.map(one => skipped.includes(one.meet) ? { ...one, off: true as const } : one) } : seen
  })
  const offMacs = ["macs", "myMacs"].map(name => o.views.watch(name, 0, () => soon()))
  const notices = openNotices({ subscribers: portal.subscribers, forget: id => portal.notices(id, null), contact: at, now: o.now, later })
  const theirs = openNotices({ subscribers: () => portal.subscribers("second"), forget: id => portal.notices(id, null), contact: at, now: o.now, later })
  let forThem: NonNullable<Seen["second"]>["asks"] = []
  o.views.provide("second", (): Seen["second"] => ({ guest: o.second.now()?.from ?? "", asks: forThem }))
  let waited = false
  const CLOSING = "closing"
  function tellAsks() {
    const now = o.views.value("now") as Seen["now"] | undefined, closing = o.views.value(CLOSING) as Seen["closing"] | undefined
    notices.asks([...(now?.asks ?? []).filter(ask => !ask.entry).map(ask => ask.id), ...(closing && !closing.go ? [CLOSING] : [])])
  }
  const unwatchClosing = o.views.watch(CLOSING, 0, tellAsks)
  const unwatch = o.views.watch("now", 0, (_, value) => {
    const now = value as Seen["now"] | undefined
    if (!now) return
    tellAsks()
    const waiting = now.asks.filter(ask => ask.kind === "second" && ask.entry)
    forThem = waiting.map(ask => ({ id: ask.id, at: ask.at, entry: ask.entry!, thing: [...ask.jobTitle].slice(0, 60).join("") }))
    theirs.asks(waiting.map(ask => ask.id))
    o.views.changed("second")
    if (waited !== !!now.asks.some(ask => ask.kind === "second")) {
      waited = !waited
      arm()
    }
  })

  const secondWindows = new WeakSet<object>()

  // A window of the Mac's own shows nothing to anybody while the Mac is locked or asleep.
  const macs = new Set<object>()
  let awake = true
  const off = o.hands.onTold(told => {
    if (told.told !== "awake") return
    awake = told.awake && !told.locked
    for (const window of macs) notices.showing(window, awake, true)
    if (told.awake) portal.check()
  })

  function ownOf(who: Browser): [Reach, Partial<Handlers>] {
    const isFriend = (id: unknown) => portal.asks().some(ask => ask.id === id && ask.friend) || portal.list().some(one => one.id === id && one.what === "friend")
    const same = () => sameAs(who.id)
    const reach = who.what === "mine" && who.of !== undefined ? ownMac(isFriend, same) : reachOf(who)
    const revoked = () => who.mac === true && o.mine.revoked?.(who.id) === true
    if (who.what === "friend") return o.friends ? o.friends.window(who) : [reach, {}]
    const view = who.what === "mine" ? "browsers" : "second"
    const signer = { person: o.mine.person, device: who.id }
    const own: Partial<Handlers> = {
      async notices({ endpoint, keys }) {
        if (endpoint !== null && (typeof endpoint !== "string" || !pushAllowed(endpoint))) throw new Sorry("Pact can't send notices through this browser.")
        portal.notices(who.id, endpoint, sealable(keys) ? { p256dh: keys.p256dh, auth: keys.auth } : undefined)
      },
    }
    if (who.what === "second") {
      own.second = async details => {
        if (o.second.now()?.from !== who.id) {
          const account = portal.accountOf(who.id)
          if (account === undefined || account !== secondFriend()?.them || portal.accountOf(o.second.now()?.from ?? "") !== account) throw new Sorry("You don't say a second yes for this Mac any more.")
          secondHere(who.id)
          throw new Sorry("It is asked in this browser now. Answer it again.")
        }
        o.second.answer(details, who.id)
      }
      own.browser = async details => {
        if (details.id !== who.id || details.end !== true) throw new Sorry(NOT_UNDERSTOOD)
        endSecond(who.id)
      }
    } else {
      own.limits = details => o.mine.limits(details, who.id)
      own.account = details => account.ask(details, false) // the default browser of the Mac is not where they are
      // The way in carries a code that lets a browser in, so it opens on the Mac and is never sent to where they are.
      own.door = async () => { o.openDoor?.(); return {} }
      own.browser = async details => {
        const second = id(details?.id) && details.id === o.second.now()?.from
        await handlers.browser!(details)
        if (second) o.mine.wider?.("second", who.id)
      }
      own.invitePeople = async details => {
        const got = await handlers.invitePeople!(details)
        o.mine.wider?.(Object(details).second !== undefined ? "second" : "device", who.id)
        return got
      }
      own.invitation = async details => {
        await handlers.invitation!(details)
        if (Object(details).let === true) o.mine.wider?.("device", who.id)
      }
      own.letFriendIn = async details => {
        await handlers.letFriendIn!(details)
        o.mine.wider?.("device", who.id)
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
        const by = "join" in details && o.together ? details.by : undefined
        if (by !== undefined && !mayTake(by, selfNow())) throw new Sorry("This Mac comes before that one on the account.")
        // Its main Mac is off, and its person has made the one that asks the main one since.
        if (by !== undefined && isSecond() && !(o.views.value("macs") as Seen["macs"]).here) await mac({ leave: true })
        const got = await mac(details)
        // Its own second Macs are let go, and join the same main Mac by themselves.
        if (by !== undefined) later(1000, () => { if (isSecond()) letGo() })
        if ("join" in details) o.mine.wider?.("mac", who.id)
        // The person made the asking Mac the main one: the Macs of this one are free to join it, and so is this one.
        if ("both" in details && details.picked && who.mac && o.together && !isSecond()) later(1000, letGo)
        return got
      }
      const { stamp, stampOff } = o.mine
      if (stamp) own.stamp = async details => {
        const what = Object(details).do as unknown
        if (who.mac && what !== "pause" && what !== "resume" && !same()) throw new Sorry("That can only be done from a Mac on the same account.")
        if (what === "off") {
          if (!who.mac || !stampOff) throw new Sorry(NOT_UNDERSTOOD)
          return stampOff()
        }
        await stamp(details)
        if (what === "again") o.mine.wider?.("mac", who.id)
      }
      own.bringMac = async details => {
        await handlers.bringMac!(details)
        o.mine.wider?.("mac", who.id)
      }
      const { ownMac } = o.mine
      if (ownMac) own.ownMac = details => ownMac(details, who)
      const { onMac, macTells, ask, promise } = o.mine
      if (onMac) own.onMac = details => onMac(details, who)
      if (macTells) own.macTells = details => macTells(details, who)
      if (ask) own.ask = ask
      if (promise) own.promise = promise
      const { update } = o.mine
      if (update) own.update = details => update(details, who)
      if (voice) own.voice = async details => {
        await voice(details)
        if (details.spoken) o.mine.wider?.("spoken", who.id)
      }
      own.answer = async details => {
        const sign = portal.signsWith(who.id)
        if (!sign || (o.mine.signed(details?.question) && !details.signed)) throw new Sorry("That answer wasn't signed by this browser.")
        await o.mine.answer(details, { id: who.id, name: who.name, key: sign })
      }
      if (who.of !== undefined) {
        const { answer, pair, browser, code, letFriendIn, door, account, invitePeople, invitation, stamp } = own
        for (const name of Object.keys(own)) delete own[name as keyof Commands]
        Object.assign(own, o.mine.forMac?.(who.of), { answer, pair, browser, code, letFriendIn, door, account, invitePeople, invitation, stamp })
      } else for (const name of ["pair", "browser", "code", "letFriendIn"] as const) {
        const here = own[name] as (details: unknown) => Promise<unknown>
        Object.assign(own, { [name]: (details: unknown) => o.mine.elsewhere?.(name, details) ?? here(details) })
      }
    }
    return [{
      ...reach,
      view: name => revoked() ? name === "forMac" : reach.view(name),
      may: (command, details) => revoked() ? command === "macTells" && "off" in Object(details) : reach.may(command, details),
      show<T>(name: string, value: T): T {
        if (revoked() && name !== "forMac") return null as T
        const seen = reach.show(name, value)
        // Each Mac of the person is told only what the others want of it, and which of the Macs it is. A browser is at none.
        if (name === "forMac") return (who.what === "mine" && who.mac ? forMacOf(seen, who.id) : null) as T
        if (name === "myMacs") return seenFrom(seen as Seen["myMacs"], who.what === "mine" && who.mac ? who.id : undefined) as T
        // Another Mac is shown the friends who visit a job here. The person's own devices only if it is on the same account.
        if (who.of !== undefined) {
          if (name !== "browsers" && name !== `${MY}browsers`) return seen
          const all = seen as Seen["browsers"]
          if (same()) return { list: all?.list ?? [], asks: all?.asks ?? [], whole: true, signer } as T
          return { list: all?.list.filter(one => one.what === "friend") ?? [], asks: all?.asks?.filter(ask => ask.friend) ?? [], signer } as T
        }
        return name === view && seen ? { ...seen, push: portal.pushKey(who.id), ...(name === "browsers" && { signer }), ...(name === "second" && { guest: who.id }) } : seen
      },
    }, own]
  }

  const code = async (visit: Visit) => {
    const { code, until } = await portal.code(visit)
    return { code: `${portalPages(at)}#pair=${code}`, until }
  }

  const mailAfter = () => (o.now() < mailedAt + MAIL_WAIT ? mailedAt + MAIL_WAIT : undefined)
  const invites = () => o.known?.invites.list() ?? []
  const pages = portalPages(at)
  const sealKeys = (() => {
    const secret = hkdf(sha256, unb64(portal.own().me.secret), undefined, new TextEncoder().encode("pact/1 invite seal"), 32)
    return { secret: b64(secret), public: b64(x25519.getPublicKey(secret)) }
  })()
  const stillOpen = (one: InviteKept) => one.state !== "sent" || one.until > o.now()
  const putInvite = (one: InviteKept) => { o.known!.invites.put(one); o.views.changed("invites") }
  const dropInvite = (id: string) => { o.known!.invites.remove(id); o.views.changed("invites") }

  function grant(kept: InviteKept, who: { them: string; tie: string; address: string; name: string }) {
    const friend = remember({ to: who.address, name: who.name, them: who.them, tie: who.tie })
    if (!friend) return
    if (kept.second !== undefined) {
      for (const other of o.known!.list()) if (other.id !== friend.id && other.secondFor !== undefined) o.known!.put(without(other))
      o.known!.put({ ...friend, secondFor: kept.second })
    }
    for (const circle of roomsOf(kept)) circles?.reserve({ circle, them: who.them, tie: who.tie, to: who.address, name: who.name })
    void account.invite("cancel", { code: kept.token }).catch(() => {})
    putInvite({ ...kept, state: "accepted", them: who.them, tie: who.tie, name: who.name, address: who.address })
  }

  const leave = (them: string, tie: string, use: "friend" | "second", key: string) =>
    account.invite("way", { them, key, way: sealTo(key, wayAbout(tie, use), { meet: portal.own().meet, mac: portal.own().line, name: o.mine.name() }) }).catch(() => undefined)

  async function settle(look: Look) {
    if (!o.known) return
    for (const kept of invites()) {
      if (kept.state !== "sent") {
        if (o.now() >= kept.until) dropInvite(kept.id)
        continue
      }
      const now = became(kept, look, o.now())
      if (now.state === "gone") dropInvite(kept.id)
      else if (now.state === "declined") putInvite({ ...kept, state: "declined" })
      else if (now.state === "asks") putInvite({ ...kept, state: "asks", them: now.them, tie: now.tie, name: now.name, address: now.address })
      else if (now.state === "accepted") grant(kept, now)
    }
    // Someone who accepted under an older Pact: the browser this Mac knew has claimed them for its account. The
    // address the sign-in server confirmed has to be the one that was invited.
    for (const friend of o.known.list()) {
      if (friend.them !== undefined) continue
      const paired = friend.second !== undefined ? portal.signsWith(friend.second) : undefined
      const tie = look.ties.find(one => one.who?.address === friend.to && one.devices.some(left => left.sign !== undefined && (left.sign === friend.browser?.sign || left.sign === paired)))
      if (!tie) continue
      const second = paired !== undefined && tie.devices.some(left => left.use === "second" && left.sign === paired) && o.second.now()?.from === friend.second
      if (second) portal.tag(paired, tie.them)
      o.known.put({ ...friend, them: tie.them, tie: tie.id, ...second && { secondFor: o.second.now()!.cents } })
      adopted = false
    }
    for (const friend of o.known.list()) {
      const tie = friend.them === undefined ? undefined : look.ties.find(one => one.them === friend.them)
      if (!tie) continue
      const left = leftFor(tie, "friend"), devices = left.map(({ print, key, sign, seen }) => ({ print, key, sign, seen }))
      if (JSON.stringify(devices) !== JSON.stringify(friend.devices ?? [])) o.known.put({ ...o.known.list().find(one => one.id === friend.id)!, devices })
      for (const one of left) if (!one.way) await leave(tie.them, tie.id, "friend", one.key)
      if (friend.secondFor === undefined) continue
      const seconds = leftFor(tie, "second")
      portal.seconds(tie.them, friend.name || friend.to, seconds)
      secondHere()
      for (const one of seconds) if (!one.way) await leave(tie.them, tie.id, "second", one.key)
    }
    await circles?.looked(look, async (them, key, sealed) => (await account.invite("way", { them, key, way: sealed }).catch(() => undefined))?.status === 200)
    o.views.changed("known")
  }

  async function look(): Promise<Look | undefined> {
    const owner = account.id()
    if (looking || closed || !o.known || !account.mails() || owner === undefined) return
    looking = true
    lookTimer?.()
    lookTimer = undefined
    try {
      if (!adopted) {
        // The browsers this Mac knew before there were accounts here, by the keys they sign with: each can claim its person once.
        const old = o.known.list().filter(one => one.them === undefined)
        const friends = old.flatMap(one => one.browser?.sign ?? []), seconds = old.flatMap(one => (one.second !== undefined ? portal.signsWith(one.second) ?? [] : []))
        const told = await account.invite("adopt", { friends, seconds, seal: sealKeys.public })
        adopted = told.status === 200
      }
      const { status, said } = await account.invite("look", {})
      if (status !== 200 || account.id() !== owner) return
      lookedAt = o.now()
      lastLook = readLook(said, { me: sealKeys, owner, by: account.signs() })
      await settle(lastLook)
      return lastLook
    } catch (error) {
      console.error(`Pact couldn't look at its invitations: ${error instanceof Error ? error.name : "unknown"}`)
    } finally {
      looking = false
      arm()
    }
  }

  function arm() {
    if (closed || lookTimer || looking || !o.known || !account.mails()) return
    const open = [...invites().filter(one => one.state === "sent").map(one => one.at), ...circles?.since() !== undefined ? [circles!.since()!] : []]
    const wait = lookIn(o.now(), { open: open.length ? Math.max(...open) : undefined, asked: waited && !!secondFriend(), ties: o.known.list().length > 0 })
    if (wait === undefined) return
    lookTimer = later(wait, () => {
      lookTimer = undefined
      void look()
    })
  }
  const lookSoon = () => { if (o.now() - lookedAt > 10_000) void look() }

  o.views.provide("known", (): Seen["known"] => ({
    list: (o.known?.list() ?? []).map(one => shownAs(one, {
      second: o.second.now()?.from,
      account: portal.accountOf,
      circle: o.known!.circle,
      visiting: print => portal.list().find(browser => browser.id === portal.byPrint(print))?.job,
    })),
  }))
  o.views.provide("invites", (): Seen["invites"] => {
    const can = account.mails() && !!o.known, after = mailAfter(), named = circles?.list() ?? [], second = who()
    if (can) lookSoon()
    return {
      // One that ran out is kept until the next look, as it may have been confirmed just before.
      list: invites().filter(stillOpen).sort((a, b) => b.at - a.at).map(one => ({
        id: one.id, at: one.at, until: one.until, state: one.state,
        ...one.to !== undefined ? { to: one.to } : one.state === "sent" && { link: linkOf(pages, one.token) },
        ...roomsOf(one).length > 0 && { circles: roomsOf(one).map(id => named.find(circle => circle.id === id)?.name ?? "A room") },
        ...one.second !== undefined && { second: one.second },
        ...one.name !== undefined && { name: one.name }, ...one.address !== undefined && { address: one.address },
      })),
      ...can && { can: true as const }, ...after !== undefined && { mailAfter: after },
      circles: named, currency: o.mine.currency?.() ?? "USD", ...second && { second: second.name },
    }
  })
  let askedOfMe: { owner: string; list: Asked[] } | undefined, asking = false
  async function lookAsked() {
    const owner = account.id()
    if (asking || closed || !account.mails() || owner === undefined) return
    asking = true
    try {
      const { status, said } = await account.invite("waiting", {})
      if (status !== 200 || !Array.isArray(said.waiting) || account.id() !== owner) return
      askedOfMe = { owner, list: said.waiting.flatMap(one => {
        const { token, card, until } = Object(one) as Record<string, unknown>
        const open = typeof token === "string" && TOKEN.test(token) && typeof card === "string" ? openCard(token, card) : undefined
        if (!open || typeof until !== "number") return []
        const { name, avatar, circle, second } = open
        return [{ id: hashOf(token as string), name, ...avatar && { avatar }, ...circle !== undefined && { rooms: circle }, ...second && { second }, until, link: linkOf(pages, token as string) }]
      }) }
      o.views.changed("asked")
    } catch { /* asked again while somebody looks */ } finally { asking = false }
  }
  o.views.provide("asked", (): Seen["asked"] => {
    if (!account.mails()) return { list: [] }
    return { can: true, list: askedOfMe && askedOfMe.owner === account.id() ? askedOfMe.list.filter(one => one.until > o.now()) : [] }
  }, () => {
    let stop: (() => void) | undefined
    const again = () => { void lookAsked(); stop = later(ASKED_AGAIN, again) }
    again()
    return () => stop?.()
  })

  function takeBack(kept: InviteKept) {
    dropInvite(kept.id)
    if (kept.state === "accepted") return
    void account.invite("cancel", { code: kept.token }).catch(() => {}) // without it, it ends by itself in a week
    if (kept.state === "asks" && kept.them !== undefined && !o.known!.list().some(one => one.them === kept.them)) void account.invite("untie", { them: kept.them }).catch(() => {})
  }
  const handlers: Partial<Handlers> = {
    account: details => account.ask(details, true),
    async updateMac(details) {
      const meet = Object(details).meet as unknown
      if (typeof meet !== "string") throw new Sorry(NOT_UNDERSTOOD)
      if (!o.newest) throw new Sorry("Pact can't tell the newest version here. Update that Mac in its own Settings.")
      const to = await o.newest()
      await visitMac(meet, () => ask => ask("update", { to }))
    },
    async bringMac(details) {
      const meet = Object(details).meet as unknown
      if (typeof meet !== "string") throw new Sorry(NOT_UNDERSTOOD)
      if ((o.views.value("macs") as Seen["macs"] | undefined)?.role === "other") throw new Sorry("This Mac is a second one. Do that on your main Mac.")
      const kept = o.together?.get()
      // Its person has this Mac take the other one in, so this one is the main one of the two.
      if (kept) o.together!.put({ ...kept, chosen: o.now(), ...kept.skip && { skip: kept.skip.filter(one => one !== meet) } })
      await take(meet)
    },
    async invitePeople(details) {
      const said = Object(details) as { to?: unknown; circles?: unknown; second?: unknown }
      try {
        if (!o.known || !account.mails()) throw new Sorry("Invitations aren’t available right now. Check that this Mac is signed in.")
        const asked = said.circles === undefined ? [] : Array.isArray(said.circles) ? [...new Set(said.circles as unknown[])] : undefined
        if (!asked) throw new Sorry(NOT_UNDERSTOOD)
        if (asked.length > limits.room.perInvitation) throw new Sorry(`One invitation can add them to ${limits.room.perInvitation} rooms. Untick some, and invite them again for the rest.`)
        const all = circles?.list() ?? [], rooms = asked.flatMap(id => all.find(one => one.id === id) ?? [])
        if (rooms.length < asked.length) throw new Sorry("Only whoever started that room can add someone to it.")
        const { second } = said
        if (second !== undefined && (typeof second !== "number" || !Number.isSafeInteger(second) || second < 0)) throw new Sorry(NOT_UNDERSTOOD)
        let to: (string | undefined)[] = [undefined]
        if (said.to !== undefined) {
          const read = addresses(typeof said.to === "string" ? said.to : ""), trouble = addressTrouble(read)
          if (trouble !== undefined || !("to" in read)) throw new Sorry(trouble ?? NOT_UNDERSTOOD)
          to = read.to
        }
        if (mailAfter()) throw new Sorry(notSent(429, "soon"))
        const before = invites().filter(one => one.state === "sent" && stillOpen(one))
        if (before.length + to.length > OPEN) throw new Sorry("Too many invitations wait for an answer. Revoke one first.")
        const currency = o.mine.currency?.() ?? "USD", avatar = o.mine.avatar?.()
        const into = rooms.length > 0 && { circle: roomsSaid(rooms.map(one => one.name)), ...rooms.length > 1 && { rooms: rooms.length } }
        const card: Card = { name: o.mine.name(), ...avatar && { avatar }, ...into, ...second !== undefined && { second: { cents: second, currency } } }
        const made = to.map(one => { const token = newToken(); return { ...one !== undefined && { to: one }, token, card: sealCard(token, card) } })
        const got = await account.invite("invite", { invites: made, seal: sealKeys.public, avatar, ...into, ...second !== undefined && { second: { cents: second, currency } } })
        // 429 soon: somewhere else of theirs made one
        if (got.status === 200 || (got.status === 429 && got.said.why === "soon")) mailedAt = o.now()
        if (got.status === 200) later(MAIL_WAIT, mailChanged)
        if (got.status !== 200 || !Array.isArray(got.said.sent)) throw new Sorry(notSent(got.status, got.said.why, to.length > 1))
        const went = (i: number) => (got.said.sent as unknown[])[i] === true, at = o.now()
        for (const [i, one] of made.entries()) {
          if (!went(i)) continue
          for (const old of before) if (one.to !== undefined && old.to === one.to) takeBack(old)
          o.known.invites.put({ id: hashOf(one.token), token: one.token, at, until: at + days(limits.room.mailedDays), ...one.to !== undefined && { to: one.to }, ...rooms.length > 0 && { circles: rooms.map(one => one.id) }, ...second !== undefined && { second }, state: "sent" })
        }
        const link = made.find((one, i) => one.to === undefined && went(i))
        return { sent: made.flatMap((one, i) => (one.to !== undefined ? [{ to: one.to, ok: went(i) }] : [])), ...link && { id: hashOf(link.token) } }
      } finally {
        mailChanged()
        arm()
      }
    },
    async invitation(details) {
      const said = Object(details) as { id?: unknown; back?: unknown; let?: unknown }
      const kept = invites().find(one => one.id === said.id)
      if (!kept) return
      if (said.back === true) return takeBack(kept)
      if (typeof said.let !== "boolean" || kept.state !== "asks" || kept.them === undefined || kept.tie === undefined || kept.address === undefined) throw new Sorry(NOT_UNDERSTOOD)
      if (!said.let) return takeBack(kept)
      grant(kept, { them: kept.them, tie: kept.tie, address: kept.address, name: kept.name ?? "" })
      void look()
    },
    async friend(details) {
      const said = Object(details) as { id?: unknown; remove?: unknown }
      if (!id(said.id) || said.remove !== true) throw new Sorry(NOT_UNDERSTOOD)
      const one = o.known?.list().find(friend => friend.id === said.id)
      if (!one) return
      // Taking the second yes away widens what this Mac pays without anybody else: that is done where it is said so.
      const second = o.second.now()?.from
      if (second !== undefined && (one.second === second || (one.them !== undefined && portal.accountOf(second) === one.them))) throw new Sorry(`${one.name || one.to} says your second yes. Remove that in Limits first.`)
      o.known!.remove(one.id)
      const visiting = keysOf(one).map(keys => portal.byPrint(keys.print)).find(found => found !== undefined)
      if (visiting !== undefined) portal.end(visiting)
      if (one.them !== undefined) {
        circles?.release(one.them)
        void account.invite("untie", { them: one.them }).catch(() => {})
      }
      o.views.changed("known")
    },
    async letFriendIn(details) {
      if (!o.friends || !o.known) throw new Sorry("Letting someone in comes in a later version.")
      const said = Object(details) as Record<string, unknown>
      if (o.now() - lookedAt > 10_000) await look()
      const one = o.known.list().find(friend => friend.id === said.friend)
      if (!one) throw new Sorry("They aren’t in your Circle any more.")
      const name = [...(one.name || "Someone in your Circle")].slice(0, 40).join(""), keys = keysOf(one)
      if (!keys.length) throw new Sorry(`Pact doesn’t know a browser of ${one.name ? `${one.name}’s` : "theirs"} yet. Ask them to open Pact’s portal, signed in. Or show them a code instead.`)
      const visit = o.friends.invite({ what: "friend", job: said.job, may: said.may, minutes: said.minutes, name, ...(said.keep === true && { keep: true }) })
      portal.visit(keys, name, visit)
    },
    async code(details) {
      if (details.what === "friend" && !o.friends) throw new Sorry("Letting someone in comes in a later version.")
      // Only these two: a second yes is asked by an invitation, never by a code that pairs a browser.
      if (details.what !== "friend" && details.what !== "mine") throw new Sorry(NOT_UNDERSTOOD)
      return code(details.what === "friend" ? o.friends!.invite(details) : { what: "mine" })
    },
    async pair(details) {
      if (!id(details.id) || typeof details.yes !== "boolean") throw new Sorry(NOT_UNDERSTOOD)
      portal.answer(details.id, details.yes)
    },
    async browser(details) {
      if (!id(details.id) || details.end !== true) throw new Sorry(NOT_UNDERSTOOD)
      const now = o.second.now()?.from, theirs = portal.accountOf(details.id)
      const second = details.id === now || (theirs !== undefined && now !== undefined && portal.accountOf(now) === theirs)
      if (!second) skip(details.id)
      if (second) endSecond(details.id)
      else portal.end(details.id)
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
    befriend,
    circling(with_) {
      circles = with_
      o.views.changed("invites")
      arm()
    },
    seen(window, showing, mac) {
      if (mac && showing) macs.add(window)
      else macs.delete(window)
      // A paired browser of the one who says a second yes is theirs, not the person's.
      const audience = !mac && secondWindows.has(window) ? theirs : notices
      audience.showing(window, showing && (!mac || awake), mac)
    },
    came: notices.came,
    meet: () => portal.own().meet,
    chatNotice(notice: Parameters<typeof chatPush>[0]): void {
      const words = JSON.stringify(chatPush(notice)), topic = topicOf(notice.circle)
      for (const one of portal.subscribers()) {
        if (!one.to) continue
        void wake(one.endpoint, one.keys, { contact: at, now: o.now(), sealed: { to: one.to, words, topic } }).then(said => { if (said === "gone") portal.notices(one.id, null) }, () => {})
      }
    },
    promiseNotice(notice: Parameters<typeof promisePush>[0]): void {
      const words = JSON.stringify(promisePush(notice))
      for (const one of portal.subscribers()) {
        if (!one.to) continue
        void wake(one.endpoint, one.keys, { contact: at, now: o.now(), sealed: { to: one.to, words, topic: "pact-promise" } }).then(said => { if (said === "gone") portal.notices(one.id, null) }, () => {})
      }
    },
    async letMac(of: string): Promise<{ code: string }> {
      portal.endOwn(one => one !== of)
      return { code: (await portal.code({ what: "mine", home: true, of })).code }
    },
    signedBy(browser: string, event: unknown): boolean {
      const { sig, ...rest } = Object(event) as Event, key = portal.signsWith(browser)
      return !!key && typeof sig === "string" && rest.by?.as === "person" && rest.by.device === browser && signed(rest, sig, key)
    },
    async prove(paired: Shown, again?: true): Promise<boolean> {
      const { meet, mac: line, me: { public: key } } = paired, mine = account.id(), mark = `${mine} ${key}`
      if (mine === undefined) return false
      if (!again && proved.has(mark)) return true
      if (!account.others().some(one => one.meet === meet && one.line === line)) return false
      if (!await account.enter(meet, { print: printOf(paired.pass), key, sign: (paired.sign ?? newSigning()).key, name: `${(o.mine.macName?.() ?? "Mac").slice(0, 60)}${PROVING}` })) return false
      proved.add(mark)
      return true
    },
    onAccount: (meet: string, line?: string) => account.others().some(one => one.meet === meet && (line === undefined || one.line === line)),
    account: account.id,
    bring: (meet: string) => handlers.bringMac!({ meet }),
    takeOff(meet: string | undefined, mac?: string): void {
      const kept = o.together?.get()
      if (kept && meet !== undefined && !kept.skip?.includes(meet)) o.together!.put({ ...kept, skip: [...kept.skip ?? [], meet] })
      if (mac !== undefined) portal.end(mac)
    },
    letGo,
    onlyMacs: (macs: string[]) => portal.endOwn(of => macs.includes(of)),
    join: line => void portal.onLine((who, sealed) => {
      const wire = wireOf(sealed)
      if (who.what === "second") secondWindows.add(wire)
      line.serve(wire, ...ownOf(who), who.id)
    }),
    close() {
      closed = true
      lookTimer?.()
      offFriends?.()
      account.close()
      off()
      unwatch()
      unwatchClosing()
      settling?.()
      for (const off of offMacs) off()
      offSecond()
      notices.close()
      theirs.close()
      portal.close()
    },
  }
}
