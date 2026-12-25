// The service on the person's Mac: it listens on 127.0.0.1 only, and puts the rest together.
import { execFileSync } from "node:child_process"
import { randomBytes } from "node:crypto"
import { chmodSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"
import { homedir, hostname, userInfo } from "node:os"
import { dirname, extname, join } from "node:path"
import { createInterface } from "node:readline"
import { DatabaseSync } from "node:sqlite"
import { fileURLToPath } from "node:url"
import type { Machine, Views as Seen } from "./contract.ts"
import type { Limits } from "../../engine/src/types.ts"
import { openAis } from "./ais.ts"
import { aiName } from "./ai-name.ts"
import { openCalls } from "./call.ts"
import { openVoice } from "./voice.ts"
import { openCallFiles } from "./call-files.ts"
import type { Question } from "./contract.ts"
import { openRoomCalls, type RoomSaid } from "./room-call.ts"
import { covers } from "./spoken.ts"
import { openPracticeCall } from "./practice-call.ts"
import { openVoices } from "./voices.ts"
import { openBrowsers } from "./browsers.ts"
import { openCircles } from "./circles.ts"
import { openMacNews } from "./mac-news.ts"
import { openClosing, RUNNING, updateWaits, UPDATE_LATER } from "./closing.ts"
import { openChat } from "./circle-chat.ts"
import { openChatPact } from "./chat-pact.ts"
import { cleanup } from "./direct.ts"
import { openRooms } from "./rooms.ts"
import { openPractice, PRACTICE, SHOP_WINDOW, withPractice } from "./practice.ts"
import type { Brain } from "./brains/brain.ts"
import { claude } from "./brains/claude.ts"
import { codex } from "./brains/codex.ts"
import { local } from "./brains/local.ts"
import { openFiles } from "./files.ts"
import { openHands } from "./hands.ts"
import { openFriends } from "./friends.ts"
import { openFingers } from "./fingers.ts"
import { openJobs, type Floor } from "./jobs.ts"
import { openViewing } from "./viewing.ts"
import { openDoor, openKeys, ours, resetPact } from "./keys.ts"
import { openLine, Sorry, type Handlers } from "./line.ts"
import { openMachine } from "./machine.ts"
import { ownAddress } from "./own.ts"
import { portalAddress } from "./portal-address.ts"
import { openPrivate } from "./private.ts"
import { PURCHASE_MINUTES, ruleFor } from "./promise-room.ts"
import { openReader } from "./promise-steer.ts"
import { habits } from "./habits.ts"
import { openOffers, SYSTEM as OFFER_SYSTEM } from "./offers.ts"
import { openEyes } from "./eyes.ts"
import { openPromises } from "./promises.ts"
import { openRoomPromises } from "./room-promises.ts"
import { openProof } from "./proof.ts"
import { openRecipes } from "./recipes.ts"
import { openRecord } from "./record.ts"
import { openRecordings, roomIn, type Room } from "./recordings.ts"
import { currencyOf, openSettings } from "./settings.ts"
import pack from "../../package.json" with { type: "json" }
import { repositoryOf } from "./newer.ts"
import { openUpdate } from "./update.ts"
import { macUpdate } from "./update-mac.ts"
import { get as askRelease, openNewer, type Get } from "./newer-ask.ts"
import { openSuggest } from "./suggest.ts"
import { followStore, openViews, storeViews } from "./views.ts"
import { openLive } from "./live.ts"
import { openShares } from "./shares.ts"
import { openFarTool } from "./far-tool.ts"
import { openMemberHands } from "./member-hands.ts"
import { clean, privateNames } from "./private-fields.ts"
import { shown } from "./tools.ts"
import { openMacs } from "./macs.ts"
import { openOwnMacs } from "./own-macs.ts"
import { socketFrom } from "./mesh.ts"
import { openTill } from "./till.ts"
import { openSharedRecipes } from "./shared-recipes.ts"
import { newId } from "./keys.ts"
import { openSeveral } from "./several.ts"

const PORT = 4180
/** PactVoice lies beside the app's own Node. From the source it is where a build of mac/ leaves it. */
const voiceProgram = () => {
  const beside = join(dirname(process.execPath), "PactVoice")
  return existsSync(beside) ? beside : process.env.PACT_VOICE ?? fileURLToPath(new URL("../../mac/.build/debug/PactVoice", import.meta.url))
}
const usual = join(homedir(), "Library", "Application Support", "Pact")

const ask = (command: string, args: string[]) => {
  try { return execFileSync(command, args, { encoding: "utf8", timeout: 2000, stdio: ["ignore", "pipe", "ignore"] }).trim() } catch { return "" }
}
const firstName = () => {
  const name = ask("/usr/bin/id", ["-F"]).split(/\s+/)[0] || userInfo().username
  return name.charAt(0).toUpperCase() + name.slice(1)
}
const computerName = () => ask("/usr/sbin/scutil", ["--get", "ComputerName"]) || "This Mac"

/** One service to a folder: two would write over each other. The lock goes with the process, however it ends. */
function lock(home: string): DatabaseSync {
  closeSync(openSync(join(home, "running.lock"), "a", 0o600))
  const db = new DatabaseSync(join(home, "running.lock"), { timeout: 0 })
  try {
    db.exec("PRAGMA locking_mode = EXCLUSIVE; BEGIN EXCLUSIVE; COMMIT")
    return db
  } catch {
    db.close()
    throw new Sorry("Pact is already running on this Mac.")
  }
}

const types: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json",
  ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".mp4": "video/mp4",
}

/** The built pages: index.html at every address of the app's window, stage.html for the layer, and their assets. */
function page(pages: string, request: IncomingMessage, response: ServerResponse) {
  if (request.method !== "GET" && request.method !== "HEAD") return void response.writeHead(405, { allow: "GET, HEAD" }).end()
  const path = (request.url ?? "/").split("?")[0]!
  const asset = path.startsWith("/assets/") ? path.slice("/assets/".length) : undefined
  // Only a plain name of a file in assets: no folders, nothing hidden, nothing encoded.
  if (asset !== undefined && !/^[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(asset)) return void response.writeHead(404).end()
  const file = asset !== undefined ? join(pages, "assets", asset) : join(pages, path === "/stage" ? "stage.html" : "index.html")
  let contents: Buffer
  try {
    contents = readFileSync(file)
  } catch {
    if (asset !== undefined) return void response.writeHead(404).end()
    return void response.writeHead(503, { "content-type": "text/plain; charset=utf-8" }).end("Pact's pages haven't been built yet. In Pact's folder, run: npx vite build pages")
  }
  // An asset's name changes with its contents. A page's doesn't.
  response.writeHead(200, {
    "content-type": types[extname(file)] ?? "application/octet-stream", "content-length": contents.length,
    "cache-control": asset === undefined ? "no-store" : "max-age=31536000, immutable",
  }).end(request.method === "HEAD" ? undefined : contents)
}

export async function start(o: {
  home: string; port?: number; secret?: string; now?: () => number; pages?: string; app?: number
  brains?: Brain[]; later?: (ms: number, done: () => void) => () => void // later: tests decide when a long wait is over
  room?: Room // on the disk that recordings go to
  dishonest?: Pick<Parameters<typeof openRooms>[0], "lie" | "drops" | "holds"> // a Mac that keeps a room's order badly, for tests
  portal?: string // the portal's address, for letting a phone in. There is none unless one is given
  pretendPush?: string // a push service on this Mac, for tests. The released app is never given one
  voice?: string // 0.5: the program that is the Mac's ears and mouth, or one that stands in for it when all the pieces are tried together
  update?: ReturnType<typeof macUpdate> // what an update does to the Mac. Without it this Pact can't update itself: tests give none, or one of their own
  newer?: Get // asks for the newest release. Without it nothing is asked: tests give none, or one of their own
  direct?: { stun: string[]; bind?: string } // of the direct line to a phone. Until Pact is online it stays on this Mac
}): Promise<{ address: string; code: string; close(): Promise<void> }> {
  const now = o.now ?? Date.now
  const later = o.later ?? ((ms: number, done: () => void) => { const timer = setTimeout(done, ms); return () => clearTimeout(timer) })
  const home = o.home
  const folder = home === usual ? join(homedir(), "Movies", "Pact") : join(home, "recordings")
  const pages = o.pages ?? fileURLToPath(new URL("../../pages/dist/", import.meta.url))
  for (const one of [home, folder, join(home, "files")]) {
    mkdirSync(one, { recursive: true, mode: 0o700 })
    chmodSync(one, 0o700)
  }

  const closing: (() => void)[] = []
  const shut = () => { for (const close of closing.splice(0).reverse()) close() }
  try {
    const locked = lock(home)
    closing.push(() => locked.close())
    let name: string | undefined
    const macName = () => name ??= computerName()
    const keys = openKeys(home, macName())
    const record = openRecord(home, keys, now)
    closing.push(() => record.close())
    const store = openPrivate(home)
    closing.push(() => store.close())
    const files = openFiles()
    const views = openViews()
    closing.push(() => views.close())
    followStore(views, store, record)
    const kept = storeViews(views, {
      record, private: store, files, device: id => id === keys.person.device ? keys.person.name : undefined,
      guest: id => store.get("known", `second ${id}`)?.name,
    })

    let port = 0
    const server = createServer((request, response) => {
      response.setHeader("content-security-policy", "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; media-src 'self'; " +
        `connect-src 'self' ws://127.0.0.1:${port} ws://localhost:${port}; manifest-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`)
      response.setHeader("x-content-type-options", "nosniff")
      response.setHeader("referrer-policy", "no-referrer")
      response.setHeader("permissions-policy", "camera=(), microphone=(self), geolocation=()")
      try {
        if (!ours(request)) return void response.writeHead(403).end()
        if (!files.serve(request, response)) page(pages, request, response)
      } catch (error) {
        console.error(`Pact couldn't answer a window: ${error instanceof Error ? error.name : "unknown"}`)
        if (response.headersSent) response.destroy()
        else response.writeHead(500).end("Pact couldn't open that. Try again.")
      }
    })
    const hands = openHands(server, o.secret ?? randomBytes(32).toString("base64url"))
    closing.push(() => hands.close())
    const door = openDoor(home, { secret: o.secret, now })
    let browsers: ReturnType<typeof openBrowsers> | undefined
    let newer: ReturnType<typeof openNewer> | undefined // once the Mac's notices are open
    const settings = openSettings({
      record, private: store, hands, views, keys, now, later, macName, firstName,
      currency: () => currencyOf(ask("/usr/bin/defaults", ["read", "-g", "AppleLocale"])),
      second: () => browsers?.second.who(),
      resetKey: () => resetPact(home, keys),
      newer: () => newer?.newer(),
      updates: () => o.update?.able() === true,
    })

    let runs = (): number[] => [] // the AIs' own processes, once there are jobs
    const machine = openMachine({ home, recordings: folder, private: store, hands, name: macName, pids: () => [...(o.app ? [o.app] : []), ...runs()] })
    let measured: Machine | undefined
    views.provide("machine", () => measured, changed => {
      let stopped = false, timer: NodeJS.Timeout | undefined
      const measure = async () => {
        try { measured = await machine.measure() } catch (error) { console.error(`Pact couldn't measure this Mac: ${error instanceof Error ? error.name : "unknown"}`) }
        if (stopped) return
        changed()
        timer = setTimeout(measure, 2000)
      }
      void measure()
      return () => { stopped = true; clearTimeout(timer) }
    })

    let aiChanged = () => {} // 0.3: the cards follow the AI in use, once the circles are open
    const ais = openAis({ brains: o.brains ?? [], private: store, now, later, changed: () => { views.changed("ais"); aiChanged() } })
    closing.push(() => ais.close())
    views.provide("ais", () => ais.list())
    const suggest = openSuggest({ ais, private: store, views, now, later })
    closing.push(() => suggest.close())
    let recordings: ReturnType<typeof openRecordings> | undefined
    let callsOf: ((job: string) => string[]) | undefined, onCall: (() => "listening" | "speaking" | undefined) | undefined // 0.5, once calls are open
    const recipes = openRecipes({ record, private: store, views, keys, now })
    closing.push(() => recipes.close())
    // 0.3, one person with several Macs: this Mac's line to the main one if it has one, and one limit over them all
    const month = () => { const from = new Date(now()); from.setDate(1); from.setHours(0, 0, 0, 0); return from.getTime() }
    let ownCircles: (() => void) | undefined // 0.3: this Mac comes into the main Mac's circles, once the circles are open
    const macs = openMacs({
      at: o.portal, name: macName, now, later, socket: o.portal ? socketFrom(o.portal) : undefined,
      kept: { get: () => store.get("main", "main"), put: value => store.put("main", "main", value), remove: () => store.remove("main", "main") },
      limits: all => void settings.limits(all).catch(() => {}),
      line: () => { till.line(); ownCircles?.() },
      changed: () => views.changed("macs"),
      // 0.3: a second Mac comes into its person's circles through the main one. Another main Mac is picked by hand
      circles: () => ownCircles?.(),
      alone: () => till.alone(),
      was: { get: () => store.get("wasMain", "wasMain"), put: value => store.put("wasMain", "wasMain", value), remove: () => store.remove("wasMain", "wasMain") },
      both: { get: () => store.get("both", "both"), put: value => store.put("both", "both", value), remove: () => store.remove("both", "both") },
    })
    closing.push(() => macs.close())
    const till = openTill({
      now, later, month, toMain: macs.toMain, both: macs.both,
      local: () => record.spent(store.get("limits", "limits")!.currency, month()),
      currency: () => store.get("limits", "limits")!.currency,
      held: { get: id => store.get("held", id), put: (id, value) => store.put("held", id, value), remove: id => store.remove("held", id), list: () => store.list("held") },
      owed: { get: id => store.get("owed", id), put: (id, value) => store.put("owed", id, value), remove: id => store.remove("owed", id), list: () => store.list("owed") },
      setLimits: change => settings.limits(change),
    })
    views.provide("macs", () => macs.view())
    let fromOthers: ReturnType<typeof openSharedRecipes> | undefined // 0.3: recipes from one's circles, once they are open
    let rooms: ReturnType<typeof openRooms> | undefined
    let held = () => 0 // 0.4: what a yes to shares holds in this month, once shares are open
    let letIn: ReturnType<typeof openFriends> | undefined
    const jobs = openJobs({
      held: () => held(),
      theirs: { firstRun: id => fromOthers?.firstRun(id) ?? false, quoted: id => fromOthers?.quoted(id) },
      till,
      second: { who: () => browsers?.second.who(), watch: listen => browsers?.second.watch(listen) ?? (() => {}) },
      friend: job => letIn?.holder(job),
      shown: job => letIn?.shown(job) ?? false,
      mayWork: room => rooms ? rooms.mayWork(room) : "Join that shared job first.",
      circleOf: room => rooms?.circleOf(room),
      group: room => rooms!.group(room),
      home, record, private: store, hands, views, keys, now, later, ais, recipes,
      looked: ais.look().catch(error => console.error(`Pact couldn't look for AIs: ${error instanceof Error ? error.name : "unknown"}`)),
      allow: free => void settings.handlers.limits!({ free: [...store.get("limits", "limits")!.free, free] }).catch(() => {}),
      onPause: settings.onPause,
      limitsPutBack: settings.limitsPutBack,
      recording: job => recordings?.on(job) ?? false,
      call: () => onCall?.(),
      own: address => ownAddress(address, port, o.portal),
    })
    runs = jobs.pids
    // Before Pact closes under a job that runs, the person is asked, wherever they are.
    let promiseOf: Pick<ReturnType<typeof openPromises>, "is" | "rest"> | undefined // once promises are open
    let stopJob: Handlers["stop"] | undefined // the same Stop as a window's, once everything that has one is open
    const running = () => ((views.value("now") as Seen["now"] | undefined)?.jobs ?? []).filter(job => job.state !== "done" && job.state !== "stopped" && job.state !== "failed" && !job.promise?.asleep).map(job => job.id) // a promise between looks is at nothing
    const closingAsk = openClosing({
      // a promise at a look is put down for the close, never released by it
      running, stop: async job => promiseOf?.is(job) ? promiseOf.rest(job) : (stopJob ?? jobs.handlers.stop)({ job }), update: () => updateWaits(home), now, changed: () => views.changed("closing"),
      putOff: () => { try { writeFileSync(join(home, UPDATE_LATER), "") } catch { /* its installer goes on waiting */ } },
      every: (ms, look) => { const timer = setInterval(look, ms); timer.unref(); return () => clearInterval(timer) },
    })
    views.provide("closing", closingAsk.view)
    // The Mac's own notices, which the app shows while its window is closed, hidden or on another page.
    const macNews = openMacNews({ now, changed: () => views.changed("macNews") })
    views.provide("macNews", macNews.view)
    // Whether a newer Pact is out: the version spots say so, and the Mac's person has one notice of each.
    if (o.newer) {
      const asks = newer = openNewer({
        version: pack.version, repository: repositoryOf((pack as { repository?: unknown }).repository), get: o.newer, now, later,
        told: { get: () => store.get("newer", "newer")?.told, put: told => store.put("newer", "newer", { told }) },
        changed: () => views.changed("me"), notify: macNews.newer,
      })
      closing.push(() => asks.close())
    }
    // Their yes to that newer Pact, and what follows it: no AI has any part in this, and no job is opened for it.
    const repository = repositoryOf((pack as { repository?: unknown }).repository)
    const update = o.update && openUpdate({
      ...o.update, version: pack.version, repository,
      release: () => newer?.release(), ask: async () => newer?.ask(),
      write: step => void record.write(record.own, step.kind === "update.approved" ? "person" : "gate", step),
      entries: () => record.entries(record.own).map(entry => ({ at: entry.at, body: entry.event.body })),
      pending: { get: () => store.get("update", "update"), put: pending => pending ? store.put("update", "update", pending) : store.remove("update", "update") },
      changed: () => views.changed("update"),
    })
    views.provide("update", () => update?.view() ?? { lines: [] })
    if (update) {
      update.look() // an update that was under way when this Pact opened: the record says how it ended
      const looking = setInterval(update.look, 2000)
      looking.unref()
      closing.push(() => { clearInterval(looking); update.close() })
    }
    closing.push(views.watch("now", 0, (_, value) => macNews.asks(((value as Seen["now"] | undefined)?.asks ?? []).filter(ask => !ask.entry))))
    closing.push(views.watch("now", 0, () => closingAsk.look()), () => closingAsk.close())
    const films = recordings = openRecordings({ folder, private: store, record, hands, jobs, now, room: o.room })
    const proof = openProof({
      home, folder, private: store, record, hands, now, room: o.room,
      copies: home === usual ? join(homedir(), "Documents", "Pact copies") : join(home, "copies"),
      settled: job => Promise.all([jobs.settled(job), films.settled(job)]),
      twoStories: room => rooms?.twoStories(room),
      calls: job => callsOf?.(job) ?? [],
      roomPart: job => {
        const room = store.get("job", job)?.room
        if (room === undefined) return
        return rooms?.part(room, record.entries(job).flatMap(({ event: { body } }) => body.kind === "action.asked" && body.action.step !== undefined ? [body.action.step] : []))
      },
    })

    const friends = letIn = openFriends({ record, jobs, hands, views, private: store, now, later })
    closing.push(() => friends.close())
    let circleOf: (circle: string, member: string) => string | undefined = () => undefined // once the circles are open
    const opened = browsers = openBrowsers({
      friends,
      // The list of friends: in the private store of this Mac, and nowhere else.
      known: { list: () => store.list("friend"), put: one => store.put("friend", one.id, one), remove: id => store.remove("friend", id), newId, circle: (circle, member) => circleOf(circle, member), invites: { list: () => store.list("invited"), put: one => store.put("invited", one.id, one), remove: id => store.remove("invited", id) } },
      home, at: o.portal, now, later, views, hands, pretendPush: o.pretendPush,
      mine: {
        person: keys.person.id,
        name: () => store.get("me", "me")!.name,
        currency: () => store.get("limits", "limits")!.currency,
        avatar: () => store.get("me", "me")?.avatar,
        macName,
        limits: settings.limits,
        // what widens power, asked from a paired browser, is written into the person's own record with that browser
        wider: (what, from) => void record.write(record.own, "person", { kind: "wider.asked", what, from }),
        ...(update && { update: (details, from) => update.handler(details, from) }),
        mac: details => macs.handlers.mac!(details),
        // 0.3: which paired line each of their other Macs came into a circle through, for when one is lost
        async ownMac(details, from) {
          const got = await ownCircleHandler(details)
          if ("circle" in details && got.start) ownMacs?.came(details.circle, details.mac.id, from)
          return got
        },
        voice: details => voices.handlers.voice(details),
        // A yes that this browser signs as spoken counts only if the call on it heard that yes. No window can claim one.
        answer: (details, from) => {
          const aloud = (details?.signed?.body as { spoken?: unknown } | undefined)?.spoken === true
          if (aloud && !calls.signs(from.id, details.question)) throw new Sorry("Pact didn't hear a yes to that. Please press it instead.")
          try { jobs.answer(details, from, aloud || undefined) } catch (error) {
            if (aloud) calls.press(details.question)
            throw error
          }
        },
        // a yes or a no of theirs. What waits for someone else is only taken back, and nothing is let through by that
        signed: question => typeof question === "string" && (store.get("question", question) as { kind?: string; sign?: unknown } | undefined)?.kind === "yes",
      },
      second: {
        now: settings.second, set: settings.setSecond, watch: settings.onSecond, answer: jobs.seconded,
        called: { get: id => store.get("known", `second ${id}`)?.name, put: (id, name) => store.put("known", `second ${id}`, { name }) },
      },
    })
    closing.push(() => opened.close())
    let ownCircleHandler: Handlers["ownMac"] = async () => { throw new Sorry("Pact is still starting. Try again.") }
    let ownMacs: ReturnType<typeof openOwnMacs> | undefined
    const circles = openCircles({ home, at: o.portal, private: store, now, befriended: opened.befriend })
    closing.push(() => circles.close())
    circleOf = circles.memberIn
    circles.onChange(() => { views.changed("known"); views.changed("invites") })
    opened.circling(circles.invited)
    ownCircleHandler = circles.handlers.ownMac!
    ownMacs = openOwnMacs({
      kept: { put: (id, value) => store.put("cameBy", id, value), remove: id => store.remove("cameBy", id), list: () => store.list("cameBy") },
      end: browser => void opened.handlers.browser!({ id: browser, end: true }).catch(() => {}),
      lose: (circle, mac) => void circles.handlers.circle!({ id: circle, lostMac: mac }).catch(() => {}),
    })
    ownCircles = () => circles.fromMain(macs.ask)
    ownCircles()
    // 0.3: a paired browser that is removed here goes off this person's card in every circle
    let paired: Set<string> | undefined
    closing.push(views.watch("browsers", 0, (_, value) => {
      const list = (value as { list?: { id: string; what: string }[] } | null | undefined)?.list
      if (!list) return
      const now = new Set(list.filter(one => one.what === "mine").map(one => one.id))
      const removed = [...paired ?? []].filter(id => !now.has(id))
      paired = now
      if (removed.length) {
        circles.unphone(removed)
        practice.unphone(removed)
      }
    }))
    const practice = openPractice({ home, now, me: () => store.get("me", "me")!, currency: () => store.get("limits", "limits")!.currency })
    closing.push(() => practice.close())
    practice.resume()
    const shared = rooms = openRooms({ circles: withPractice(circles, practice.under), private: store, now, jobs: kept.jobsIn, keeps: copy => record.keepRoom(copy), currency: () => store.get("limits", "limits")!.currency, ...o.dishonest })
    closing.push(() => shared.close())
    views.provide("room/", name => shared.list().find(room => `room/${room.id}` === name) ?? null)
    // 0.3: while a room that this Mac opened is on, the Mac doesn't fall asleep by itself. Practice needs nobody's Mac
    let stays = false
    const stay = (again = false) => {
      const on = shared.list().some(room => room.circle !== PRACTICE) && shared.keepsOne()
      if (on === stays && !again) return
      stays = on
      void hands.ask("stay", { on }).catch(() => {}) // without the hands it is said again when they are back
    }
    closing.push(shared.onChange(() => stay()), hands.onHere(here => { if (here) stay(true) }))
    stay()
    shared.onChange(id => {
      views.changed(`room/${id}`)
      jobs.roomChanged(id)
    })
    // A room is a group chat too: lines between its members' Macs, kept here. Practice has nobody to write to.
    const chatPact = openChatPact({
      pick: () => ais.pick(), paused: () => store.get("me", "me")?.paused ?? false, later, heard: (id, news) => ais.heard(id, news),
      own: () => [store.get("me", "me")?.name ?? "", userInfo().username, homedir(), macName(), hostname()].filter(Boolean),
    })
    const chat = openChat({
      circles: { list: () => circles.list().filter(circle => circle.id !== PRACTICE), of: id => circles.of(id), gone: circles.gone, onChange: circles.onChange },
      rooms: { list: () => shared.list(), onChange: shared.onChange },
      private: store, now, later,
      changed: id => { views.changed(`chat/${id}`); views.changed("circles"); views.changed(`circle/${id}`) },
      notify: notice => { opened.chatNotice(notice); macNews.room(notice) },
      answer: ask => chatPact.answer(ask),
    })
    closing.push(() => { chatPact.close(); chat.close() })
    // Promises: jobs that sleep and come back. One heartbeat asks whether any is due, and catches up when the Mac wakes.
    const steerReader = openReader({ pick: () => ais.pick(), later })
    let roomPromises: ReturnType<typeof openRoomPromises> | undefined
    let eyesOf: ReturnType<typeof openEyes> | undefined // once the rooms' eyes are open
    const promises = openPromises({
      jobs, record, private: store, views, now, later,
      notify: notice => { opened.promiseNotice(notice); macNews.promise(notice) },
      room: { says: (circle, words) => chat.says(circle, words), here: circle => circle !== PRACTICE && chat.here(circle) },
      onAwake: listen => hands.onTold(told => { if (told.told === "awake" && told.awake) listen() }),
      // steering in words: their own AI reads which parts change, and promises.ts checks every value
      read: question => (store.get("me", "me")?.paused ? Promise.resolve(undefined) : steerReader.ask(question)),
      // what a room's promise would buy is asked in a shared job of that room, opened then, under the room's rule
      shared: {
        on: room => shared.mayWork(room) === undefined,
        async open(circle, words) {
          const c = circles.of(circle)
          const people = c.members.filter(member => member !== c.me && c.cards[member]) // everyone in the room is asked
          if (!people.length) throw new Sorry("Nobody else is in that room, so there is nobody to ask.")
          return (await shared.handlers.openRoom({ circle, words, people, rule: ruleFor(c.rule, shared.rulesOf(circle), [c.me, ...people]), minutes: PURCHASE_MINUTES })).room
        },
      },
      roomChanged: circle => roomPromises?.tell(circle),
      // what somebody else's Pact saw for a promise: its own file keeps it, and only the promise's own look checks it
      sightings: {
        brief: id => eyesOf?.sightings.brief(id), looked: (id, n) => eyesOf?.sightings.looked(id, n),
        notes: (id, lookAt) => eyesOf?.sightings.notes(id, lookAt) ?? [],
      },
    })
    // A room keeping an eye out: its people's Pacts tip each other off, by each one's own say for each room
    const eyes = eyesOf = openEyes({
      circles: { list: () => circles.list().filter(circle => circle.id !== PRACTICE), of: id => circles.of(id), gone: circles.gone, onChange: circles.onChange },
      promises: { watching: () => promises.watching(), sooner: (id, why) => promises.sooner(id, why) },
      private: store, now,
      changed: what => {
        views.changed("eyes")
        if (what.circle !== undefined) views.changed(`eyes/${what.circle}`)
        else views.changed("eyes/")
        if (what.promise !== undefined) views.changed(`promise/${what.promise}`)
      },
    })
    jobs.eyes({ brief: id => eyes.job.brief(id), tool: (id, d, saw) => eyes.job.tool(id, d, saw) })
    closing.push(jobs.onEnded(id => eyes.job.ended(id)), () => eyes.close())
    views.provide("eyes", () => eyes.ofPromises())
    views.provide("eyes/", name => eyes.view(name.slice("eyes/".length)))
    // What the room's other members see of them: said over the circle's sealed lines, and only to read
    const promisesInRooms = roomPromises = openRoomPromises({
      circles: { list: () => circles.list().filter(circle => circle.id !== PRACTICE), of: id => circles.of(id), gone: circles.gone, onChange: circles.onChange },
      mine: circle => promises.ofRoom(circle), private: store, now,
      changed: circle => views.changed(`roomPromises/${circle}`),
    })
    views.provide("roomPromises/", name => promisesInRooms.view(name.slice("roomPromises/".length)))
    closing.push(() => { steerReader.close(); promisesInRooms.close() })
    closing.push(() => promises.close())
    promiseOf = promises
    later(0, () => promises.beat()) // what fell due while Pact wasn't running
    views.provide("chat/", name => chat.view(name.slice("chat/".length)))
    // Their Pact listens for its own person: a line of theirs that reads as a task is offered to them alone. See offers.ts
    const offerReader = openReader({ pick: () => ais.pick(), later, system: OFFER_SYSTEM })
    const offers = openOffers({
      private: store, views, now,
      room: circle => { const line = circle === PRACTICE ? undefined : chat.own(circle); return line && { id: line.id, at: line.at, words: line.words, before: line.before, about: line.room } },
      job(id) {
        const kept = store.get("job", id)
        // their own job alone: never a part of somebody else's, and a promise is steered by what they write
        if (!kept || kept.part || kept.apart || kept.promise) return
        const mine = store.list("message", id).filter(message => message.from === "you" && message.about !== "answer")
        const last = mine.at(-1)
        return last && { id: last.id, at: last.at, words: last.words, before: mine.slice(-4, -1).map(one => one.words), about: kept.wish.replace(/\s+/g, " ").trim().slice(0, 300) }
      },
      paused: () => store.get("me", "me")?.paused ?? false,
      habits: () => habits({ jobs: store.list("job"), recipes: store.list("recipe"), picks: store.list("pick"), learn: store.get("learn", "learn") }),
      ask: (question, signal) => offerReader.ask(question, signal),
      start: {
        job: async words => ({ job: (await jobs.handlers.ask({ words })).job }),
        promise: parts => promises.handlers.promise(parts),
        shared: (circle, room) => shared.list().some(one => one.id === room && one.circle === circle),
      },
    })
    closing.push(circles.onChange(id => { if (circles.gone(id)) offers.forget(id) }), () => { offers.close(); offerReader.close() })
    const everyCircle = () => {
      const made = practice.circle()
      return [...circles.list().filter(circle => circle.id !== PRACTICE).map(circle => { const mark = chat.mark(circle.id); return mark ? { ...circle, chat: mark } : circle }), ...made ? [made] : []]
    }
    views.provide("circles", everyCircle)
    views.provide("joining", () => circles.joining())
    views.provide("circle/", name => everyCircle().find(circle => `circle/${circle.id}` === name) ?? null)
    const circleChanged = (id: string) => { views.changed("joining"); views.changed("circles"); views.changed(`circle/${id}`) }
    circles.onChange(circleChanged)
    // 0.3: each card says what its Pact's AI is, for the sentence that is read before Control goes on
    const sayAi = () => { try { circles.ai(aiName(ais.list())) } catch (error) { console.error(`Pact couldn't put its AI's name on a card: ${error instanceof Error ? error.name : "unknown"}`) } }
    aiChanged = sayAi
    circles.onChange(sayAi) // a circle that was just started or joined
    closing.push(store.onChange(kind => { if (kind === "ai") sayAi() }))
    sayAi()
    practice.under.onChange(circleChanged)
    closing.push(hands.onTold(told => { if (told.told === "awake" && told.awake) circles.check() }))
    // 0.4, a job for several people: lists of parts between Macs, parts done in the clean window, and shares
    const several = openSeveral({
      home, rooms: shared, circles: withPractice(circles, practice.under), jobs, hands, ais, views, shown: kept, private: store, record, keys, macName, now, later,
      saveRecipe: recipes.handlers.saveRecipe!, saveProof: proof.handlers.saveProof, proofs: folder, till, month, pretend: circle => circle === PRACTICE ? SHOP_WINDOW : undefined,
      toMain: () => macs.toMain() && (<T>(what: string, details: unknown) => macs.askMain<T>(what, details)!),
    })
    held = () => several.owe.held()
    // Practice is over, or removed: what was asked in it goes from Now. It stays out of the history, see views.ts.
    const endPractice = () => {
      if (shared.list().some(room => room.circle === PRACTICE && room.state !== "over")) return
      for (const job of store.list("job")) {
        if (job.circle !== PRACTICE || job.state === "done" || job.state === "stopped" || job.state === "failed") continue
        if (job.apart) jobs.desk.questions.withdraw(job.id, "moot") // whoever asked it closes it
        else void jobs.handlers.stop({ job: job.id }).catch(() => {})
      }
    }
    closing.push(shared.onChange(room => { if ((shared.circleOf(room) ?? PRACTICE) === PRACTICE) endPractice() }))
    endPractice()
    closing.push(store.onChange(kind => { if (kind === "limits") several.owe.limitsChanged() })) // a yes to a share that no longer fits is taken back
    closing.push(() => several.close())
    // ---------- 0.5: calls ----------
    const voices = openVoices({
      private: store, views, voice: listener => openVoice({ program: o.voice ?? voiceProgram(), samples: () => {}, packet: () => {}, ...listener }),
      // signed with the limits. On a Mac that isn't the main one, the change goes to the main Mac first
      spoken: {
        now: () => store.get("limits", "limits")!.spoken,
        set: spoken => macs.toMain() ? till.limits({ spoken } as Partial<Limits>) : settings.limits({ spoken }),
      },
    })
    closing.push(store.onChange(kind => { if (kind === "limits") voices.changed() }))
    // When the Mac sleeps the call ends as a lost line. On waking it isn't started again by itself.
    closing.push(hands.onTold(told => { if (told.told === "awake" && !told.awake) calls.slept() }))
    const callFiles = openCallFiles({ private: store, views, files, record })
    callsOf = job => callFiles.forgotten(job)
    // A room's call goes over the lines of its circle. Practice has none.
    const meshOf = (room: string) => {
      const circle = shared.circleOf(room)
      if (circle === undefined || circle === PRACTICE) return
      try { return circles.of(circle).mesh as ReturnType<typeof circles.of>["mesh"] | undefined } catch { return }
    }
    const listened = new WeakSet<object>()
    let practiceCall: ReturnType<typeof openPracticeCall> | undefined
    const inRoom: Parameters<typeof openRoomCalls>[0]["net"]["room"] = id => {
      const room = shared.list().find(one => one.id === id)
      const me = room?.people.find(person => person.you)
      if (!room || room.state !== "in" || !me) return
      return { people: room.people.map(person => ({ id: person.id, name: person.name, in: person.state === "in" })), me: me.id }
    }
    const roomCalls = openRoomCalls({
      now, changed: room => views.changed(`roomCall/${room}`),
      net: {
        room: inRoom,
        // Practice has no lines: its friends are on this Mac, and speak with its voices.
        tell: (room, to, said) => shared.circleOf(room) === PRACTICE ? practiceCall?.told(room, said) : meshOf(room)?.send(to, said),
        sound: (room, to, message) => meshOf(room)?.sound?.(to, message),
        cut: (room, member) => {
          const mesh = meshOf(room), circle = shared.circleOf(room)
          if (!mesh || circle === undefined) return
          for (const mac of circles.of(circle).cards[member]?.macs ?? []) mesh.cut?.({ member, mac: mac.id })
        },
      },
    })
    practiceCall = openPracticeCall({
      voice: listener => openVoice({ program: o.voice ?? voiceProgram(), ...listener }), room: inRoom, now, later,
      heard: (from, said) => roomCalls.heard(from, said), sounded: (from, message) => roomCalls.sounded(from, message),
    })
    closing.push(() => practiceCall?.close())
    /** Hears what a room's circle says about calls, once for each of its lines. */
    const listenTo = (room: string) => {
      const mesh = meshOf(room)
      roomCalls.looked(room)
      if (!mesh || listened.has(mesh)) return
      listened.add(mesh)
      mesh.on((from, said) => { if ("call" in said || "callSaid" in said || "callAsk" in said) roomCalls.heard(from.member, said as RoomSaid) })
      mesh.onSound?.((from, message) => roomCalls.sounded(from.member, message))
    }
    shared.onChange(id => { listenTo(id); views.changed(`roomCall/${id}`) })
    for (const room of shared.list()) listenTo(room.id)
    views.provide("roomCall/", name => roomCalls.view(name.slice("roomCall/".length)))
    /** Whether a yes out loud may answer this question: what the person chose, against what the record says is asked. */
    const spokenCovers = (question: Question | undefined) => !!question && question.kind === "yes" && !question.waiting && !!question.sign && !question.sign.over &&
      covers(store.get("limits", "limits")!.spoken, record.state(question.sign.log).deeds[question.sign.action], store.get("limits", "limits")!.currency)
    const calls = openCalls({
      // the layer over the work window shows a call's rings, so it looks again when the call changes
      jobs, views: { ...views, changed: name => { views.changed(name); if (name === "call") views.changed("stage") } }, now, later,
      voice: listener => openVoice({ program: o.voice ?? voiceProgram(), ...listener }),
      model: fileURLToPath(new URL("../models/silero_vad.int8.onnx", import.meta.url)),
      record: { on: () => store.get("settings", "settings")?.record ?? false, folder, room: o.room ?? roomIn, first: voices.firstRecorded, title: job => store.get("job", job)?.title },
      speed: voices.speed, rooms: roomCalls, recorded: callFiles.kept,
      spoken: {
        covers: spokenCovers,
        // The same as a press at the Mac, and only if that question is still the one asked.
        async yes(id) {
          const question = store.get("question", id)
          if (!question || question.answered || !spokenCovers(question)) throw new Sorry("Please press it instead.")
          jobs.answer({ question: id, yes: true }, undefined, true)
        },
      },
    })
    onCall = calls.stage
    closing.push(() => void calls.close())
    // 0.3, Watch and Control in a room: who may see or use the window of this room's job, and whose turn it is
    const jobFloor = (jobs as unknown as { floor: Floor }).floor
    // a member's touches are in this Mac's own record: they are a guest of the room's job, as 0.2's friend is
    const memberHands = openMemberHands({
      record, now, newId,
      grant: job => jobFloor.job(job)?.grant,
      lend(job, on) {
        const going = jobFloor.job(job)
        if (!going || going.lent === on) return
        going.lent = on
        // what its own AI knew of the window is from before somebody else used it: it starts from a fresh look
        if (!on) going.taken = { n: going.taken.n + 1, why: "taken" }
        jobFloor.save(going)
        jobFloor.wake(going)
      },
    })
    const sharing = openShares({
      hands: memberHands,
      typing: jobs.typing,
      doing: job => { try { return Object.values(record.state(job).deeds).slice(-6).map(({ action }) => ({ act: action.act, place: action.where.site ?? action.where.app })) } catch { return [] } },
      async see(job) {
        const window = jobs.window(job)
        return window === undefined ? undefined : clean(await hands.ask("see", { window, settle: 0, blank: privateNames }))
      },
      shown(job, sight) { const going = jobFloor.job(job); if (going) going.sight = sight },
      given(room, owner) {
        const name = shared.list().find(one => one.id === room)?.people.find(person => person.id === owner)?.name ?? "Someone"
        for (const line of kept.jobsIn(room)) jobFloor.job(line.id)?.notices.push(`${name} gave you control of the window on their Mac. Use their_window to look at it and to use it.`)
      },
      now, later, circles: withPractice(circles, practice.under), rooms: shared,
      words: circle => everyCircle().find(one => one.id === circle)?.shows === "words",
      window: jobs.window, holds: jobs.holds, recording: job => films.on(job),
      live: watch => openLive({ hands, ...watch, moved() {} }),
      act: (job, wanted) => jobs.act(job, wanted, new AbortController().signal),
      frame: async window => {
        const found = (await hands.ask("windows", {})).windows.find(one => one.id === window)
        return found && [found.frame[2], found.frame[3]]
      },
      changed: room => views.changed(`sharing/${room}`),
    })
    closing.push(() => sharing.close())
    // 0.3: a Pact uses the window that somebody gave its person control of, by itself
    jobs.theirWindow(openFarTool({ room: job => store.get("job", job)?.room, givers: sharing.givers, line: sharing.pact, shown: sight => shown(sight) }))
    closing.push(store.onChange(kind => { if (kind === "job") sharing.look() })) // what a room reads of a job follows the job
    views.provide("sharing/", name => sharing.view(name.slice("sharing/".length)))

    // 0.3, recipes in a circle: what goes is shown first, and what comes is checked and kept apart until it is taken
    const theirs = openSharedRecipes({
      circles: { list: () => circles.list().filter(c => c.id !== PRACTICE), of: id => circles.of(id), onChange: listen => circles.onChange(listen) },
      mine: id => recipes.own(id),
      adopt: recipe => recipes.adopt(recipe),
      names: () => [store.get("me", "me")!.name, firstName(), ...circles.list().flatMap(c => c.people.map(p => p.name))],
      theirs: { get: id => store.get("theirs", id), put: (id, value) => store.put("theirs", id, value), list: () => store.list("theirs") },
      sent: { get: id => store.get("sent", id), put: (id, value) => store.put("sent", id, value), list: () => store.list("sent") },
      newId, now,
      changed: () => views.changed("theirs"),
    })
    fromOthers = theirs
    closing.push(() => theirs.close())
    views.provide("theirs", () => theirs.list())
    jobs.onEnded((job, outcome) => { if (outcome !== "stopped") theirs.ended(store.get("job", job)?.recipe, outcome === "done") })

    let address = ""
    const line = openLine({
      calls,
      server, door, views, files,
      viewing: openViewing({ hands, jobs, direct: o.direct ?? { stun: [], bind: "127.0.0.1" }, far: sharing.watch }),
      seen: browsers.seen,
      came: browsers.came,
      commands: {
        ...browsers.handlers,
        ...circles.handlers,
        ...shared.handlers,
        ...chat.handlers,
        ...promises.handlers,
        ...offers.handlers,
        ...eyes.handlers,
        async newer() { newer?.opened() },
        ...(update && { update: details => update.handler(details) }),
        async tryRoom() {
          const on = shared.list().find(room => room.circle === PRACTICE && room.state !== "over")
          if (on) return { circle: PRACTICE, room: on.id }
          const people = practice.start()
          const { room } = await shared.handlers.openRoom({ circle: PRACTICE, words: "Try an example", people, rule: { by: "all" }, minutes: 120 })
          return { circle: PRACTICE, room }
        },
        // Practice has no invitations and nobody to hand it to: all that can be done with it is to remove it
        async invite(details) {
          if (details.circle === PRACTICE) throw new Sorry("Practice takes no real people.")
          return circles.handlers.invite!(details)
        },
        async circle(details) {
          if (details.id !== PRACTICE) {
            if (details.lostMac !== undefined && macs.toMain()) {
              // From a Mac that isn't the main one, the main Mac takes it off: it knows the lost Mac in every circle
              // and holds its line. With the main Mac away, or itself the lost one, it comes off this circle's card here.
              try { return void await macs.askMain("circle", { id: details.id, lostMac: details.lostMac }) } catch { /* here, then */ }
            }
            await circles.handlers.circle!(details)
            // a lost Mac is lost everywhere, and its own line to this Mac ends
            if (details.lostMac !== undefined) ownMacs?.lost(details.lostMac)
            return
          }
          // an answer from a paired browser is signed there, and its key goes on the card first, as in any circle
          if (details.phone !== undefined && !details.leave) return practice.phone(details.phone)
          if (!details.leave) throw new Sorry("Practice can only be removed.")
          shared.forget(PRACTICE)
          practice.remove()
        },
        ...settings.handlers,
        ...jobs.handlers,
        // the person's own fingers, from any window of theirs: not while a friend has the window, until they take over
        ...openFingers({ hands, jobs: { window: jobs.window, unlocking: jobs.unlocking, whole: jobs.whole, note: jobs.note, holds: job => jobs.holds(job) && friends.holder(job) === undefined }, mac: { locked: jobs.locked } }),
        ...ais.handlers,
        ...suggest.handlers,
        ...recipes.handlers,
        ...proof.handlers,
        ...sharing.handlers,
        ...theirs.handlers,
        ...macs.handlers,
        till: said => till.take(said),
        // on a Mac that isn't the main one, a change of limits goes to the main Mac first
        limits: details => macs.toMain() ? till.limits(details as Partial<Limits>) : settings.handlers.limits!(details),
        keepRecipe: details => theirs.keep(details),
        ...voices.handlers,
        tidy: ({ what, ids }) => machine.tidy(what, ids),
        door: async () => ({ address: `${address}/#code=${door.code()}` }),
        ...friends.handlers, // after the jobs' own: taking over, handing back and giving control while a friend is there
        ...several.handlers, // 0.4: after the others, because it takes shares, a part's Stop and a recipe for several first
        closing: closingAsk.handler,
      },
    })
    stopJob = several.handlers.stop
    browsers.join(line)
    jobs.onEnded(recipes.ended)
    // After the line's and the hands' own: anything else that asks to stay open is let go.
    server.on("upgrade", (request, socket) => { if (request.url !== "/line" && request.url !== "/hand") socket.destroy() })

    const listen = (at: number) => new Promise<void>((done, fail) => {
      server.once("error", fail)
      server.listen(at, "127.0.0.1", () => { server.off("error", fail); done() })
    })
    try {
      await listen(o.port ?? PORT)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE") throw error
      await listen(0)
    }
    port = (server.address() as AddressInfo).port
    address = `http://127.0.0.1:${port}`

    let closed: Promise<void> | undefined
    return {
      address,
      code: door.code(),
      close: () => closed ??= (async () => {
        await calls.close()
        line.close()
        browsers.close()
        shared.close()
        circles.close()
        cleanup() // the direct lines' own threads
        jobs.close() // nothing new starts, and what only reads or waits is let go
        await films.close() // while the hands can still be asked
        hands.close() // whatever waits for them now fails, so what asked can finish
        // Every write under way is finished before the databases close. Nothing is waited for longer than this.
        let late: NodeJS.Timeout | undefined
        await Promise.race([Promise.all([line.idle(), jobs.idle().then(() => recipes.idle()), films.idle()]), new Promise<void>(done => { late = setTimeout(done, 3000) })])
        clearTimeout(late)
        server.closeAllConnections()
        await new Promise<void>(done => server.close(() => done()))
        shut()
      })(),
    }
  } catch (error) {
    shut()
    throw error
  }
}

/** The sentence for the person about why Pact didn't start. Nothing else that goes wrong is for them. */
export function forPerson(error: unknown): string | undefined {
  if (error instanceof Sorry) return error.message
  if (!(error instanceof Error)) return
  // Node says it by a code, SQLite in words.
  if ((error as NodeJS.ErrnoException).code === "ENOSPC" || error.message.includes("database or disk is full")) return "This Mac's disk is full. Make some room, then try again."
}

if (import.meta.main) {
  // A fault's message could hold something the person wrote: only its kind and where it was are printed.
  process.on("uncaughtException", error => {
    console.error(`Pact stopped: ${error.name}\n${(error.stack ?? "").split("\n").filter(line => line.startsWith("    at ")).join("\n")}`)
    process.exit(1)
  })
  const withApp = process.argv.includes("--app")
  try {
    let secret: string | undefined
    let input: ReturnType<typeof createInterface> | undefined
    let ended = false
    if (withApp) {
      input = createInterface({ input: process.stdin })
      const first = new Promise<string>(done => { input!.once("line", done); input!.once("close", () => done("")) })
      input.once("close", () => { ended = true })
      try { secret = (JSON.parse(await first) as { secret?: string }).secret } catch { /* said below */ }
      if (typeof secret !== "string" || secret.length < 16) throw new Error("The app didn't send its secret, so Pact can't start.")
    }
    const home = process.env.PACT_HOME || usual
    // A test that starts Pact as a program must not reach for the person's own AIs. Node's test runner sets this.
    const brains = process.env.NODE_TEST_CONTEXT ? [] : [claude({ home }), codex({ home }), local()]
    // PACT_PORTAL is for trying it with a meeting point on this Mac
    const service = await start({ home, secret, ...(!process.env.NODE_TEST_CONTEXT && { newer: askRelease }), ...(withApp && !process.env.NODE_TEST_CONTEXT && { update: macUpdate({ home, resources: fileURLToPath(new URL("../../", import.meta.url)).replace(/\/$/, "") }) }), app: withApp ? process.ppid : undefined, brains, portal: process.env.PACT_PORTAL ?? (withApp ? portalAddress() : undefined) }) // PACT_PORTAL as it is given: for trying it with a meeting point on this Mac
    // For the installer, which opens Pact again after an update and looks whether it is well.
    const running = withApp ? join(home, RUNNING) : undefined
    const stop = () => {
      if (running) rmSync(running, { force: true })
      void service.close().then(() => process.exit(0), () => process.exit(1))
    }
    process.on("SIGTERM", stop)
    process.on("SIGINT", stop)
    if (running) try { writeFileSync(running, `${process.pid} ${service.address}\n`) } catch { /* the installer then says that Pact didn't start */ }
    console.log(JSON.stringify({ ready: { address: service.address, code: service.code } }))
    if (ended) stop()
    else input?.once("close", stop)
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Pact couldn't start.")
    const sorry = forPerson(error)
    if (withApp && sorry) process.stdout.write(`${JSON.stringify({ sorry })}\n`, () => process.exit(1))
    else process.exit(1)
  }
}
