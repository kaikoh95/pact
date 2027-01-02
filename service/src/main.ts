import { execFile, execFileSync } from "node:child_process"
import { randomBytes } from "node:crypto"
import { copyFile } from "node:fs/promises"
import { chmodSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"
import { homedir, hostname, userInfo } from "node:os"
import { dirname, extname, join } from "node:path"
import { createInterface } from "node:readline"
import { DatabaseSync } from "node:sqlite"
import { fileURLToPath } from "node:url"
import type { Browser, Commands, MacCard, MacDisplay, MacPact, Machine, Views as Seen } from "./contract.ts"
import type { Event, Limits } from "../../engine/src/types.ts"
import { openAis } from "./ais.ts"
import { aiName } from "./ai-name.ts"
import { openCalls } from "./call.ts"
import { openVoice } from "./voice.ts"
import { openCallFiles, type CallKept } from "./call-files.ts"
import type { Question } from "./contract.ts"
import { openRoomCalls, type RoomSaid } from "./room-call.ts"
import { covers } from "./spoken.ts"
import { openVoices } from "./voices.ts"
import { openFilmer } from "./filming.ts"
import { openFarFiles } from "./far-files.ts"
import { openBrowsers } from "./browsers.ts"
import { openCircles } from "./circles.ts"
import { openMacNews } from "./mac-news.ts"
import { openClosing, RUNNING, updateWaits, UPDATE_LATER } from "./closing.ts"
import { openChat } from "./circle-chat.ts"
import { openChatPact } from "./chat-pact.ts"
import { cleanup } from "./direct.ts"
import { openRooms } from "./rooms.ts"
import { onlyReal } from "./only-real.ts"
import type { Brain } from "./brains/brain.ts"
import { claude } from "./brains/claude.ts"
import { codex } from "./brains/codex.ts"
import { local } from "./brains/local.ts"
import { openFiles } from "./files.ts"
import { openHands } from "./hands.ts"
import { openFriends } from "./friends.ts"
import { openFingers } from "./fingers.ts"
import { openUnlock } from "./unlock.ts"
import { openJobs, type Floor } from "./jobs.ts"
import { placesOff } from "../../engine/src/gate.ts"
import { MY, PRACTICE, YOUR_MAC } from "./reach.ts"
import { macSeen, openViewing, seenBy } from "./viewing.ts"
import { openDoor, openKeys, ours, resetPact } from "./keys.ts"
import { openLine, Sorry, type Handlers } from "./line.ts"
import { openMachine } from "./machine.ts"
import { ownAddress } from "./own.ts"
import { portalAddress } from "./portal-address.ts"
import { openPrivate } from "./private.ts"
import { PURCHASE_MINUTES, ruleFor } from "./promise-room.ts"
import { openReader } from "./promise-steer.ts"
import { joined, openAllNotes } from "./all-notes.ts"
import { habits } from "./habits.ts"
import { openHops, type Hops } from "./hop.ts"
import { openOffers, SYSTEM as OFFER_SYSTEM } from "./offers.ts"
import { openEyes } from "./eyes.ts"
import { openPromises } from "./promises.ts"
import { openRoomPromises } from "./room-promises.ts"
import { openProof } from "./proof.ts"
import { needsSigning } from "./questions.ts"
import { openRecipes } from "./recipes.ts"
import { openRecord } from "./record.ts"
import { asRead, day, freeFile, openRecordings, safeName } from "./recordings.ts"
import { currencyOf, openSettings } from "./settings.ts"
import pack from "../../package.json" with { type: "json" }
import { repositoryOf } from "./newer.ts"
import { FROM_MAC, openUpdate } from "./update.ts"
import { macUpdate } from "./update-mac.ts"
import { get as askRelease, openNewer, type Get } from "./newer-ask.ts"
import { answered, asking, SYSTEM as FOR_PACT } from "./for-pact.ts"
import { openPicker } from "./picker.ts"
import { openSuggest } from "./suggest.ts"
import { followStore, openViews, storeViews } from "./views.ts"
import { openLive } from "./live.ts"
import { openShares } from "./shares.ts"
import { openFarTool } from "./far-tool.ts"
import { openMemberHands } from "./member-hands.ts"
import { clean, privateNames } from "./private-fields.ts"
import { shown } from "./tools.ts"
import { openMacs } from "./macs.ts"
import { openStamps } from "./stamps.ts"
import { KEPT, LISTS } from "./all-kept.ts"
import { farGot, farIn, farOf, hasOf, needsOf, openAllMacs, pickMac } from "./all-macs.ts"
import { NOT_A_MAC, NOT_YOURS, openOwnMacs, updateAsker } from "./own-macs.ts"
import { socketFrom } from "./mesh.ts"
import { openTill } from "./till.ts"
import { openSharedRecipes } from "./shared-recipes.ts"
import { newId } from "./keys.ts"
import { openSeveral } from "./several.ts"

const PORT = 4180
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

const OWN_CALL = "ownCall"

export async function start(o: {
  home: string; secret?: string; app?: number
  brains: Brain[]
  portal?: string
  update?: ReturnType<typeof macUpdate>
  newer?: Get
}): Promise<{ address: string; code: string; close(): Promise<void> }> {
  const now = Date.now
  // Its server keeps Pact running. A wait that is left when it quits must not.
  // Nor may it go on once all is closed, as there is nothing left to read or write.
  let ended = false
  const later = (ms: number, done: () => void) => { const timer = setTimeout(() => { if (!ended) done() }, ms).unref(); return () => clearTimeout(timer) }
  const home = o.home
  const folder = home === usual ? join(homedir(), "Movies", "Pact") : join(home, "recordings")
  const pages = fileURLToPath(new URL("../../pages/dist/", import.meta.url))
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
      making: job => recordings?.making(job),
      record, private: store, files, device: id => id === keys.person.device ? keys.person.name : undefined,
      guest: id => store.get("known", `second ${id}`)?.name,
    })

    let port = 0
    const server = createServer((request, response) => {
      response.setHeader("content-security-policy", "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; media-src 'self'; " +
        `connect-src 'self' ws://127.0.0.1:${port} ws://localhost:${port}; manifest-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`)
      response.setHeader("x-content-type-options", "nosniff")
      response.setHeader("referrer-policy", "no-referrer")
      response.setHeader("permissions-policy", "camera=(self), microphone=(self), geolocation=()")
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
    let newer: ReturnType<typeof openNewer> | undefined
    const settings = openSettings({
      record, private: store, hands, views, keys, now, later, macName, firstName,
      currency: () => currencyOf(ask("/usr/bin/defaults", ["read", "-g", "AppleLocale"])),
      second: () => browsers?.second.who(),
      resetKey: () => resetPact(home, keys),
      newer: () => newer?.newer(),
      updates: () => o.update?.able() === true,
    })

    let runs = (): number[] => []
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

    let aiChanged = () => {}
    const ais = openAis({ brains: o.brains, private: store, now, later, changed: () => { views.changed("ais"); aiChanged() } })
    closing.push(() => ais.close())
    views.provide("ais", () => ais.list())
    const notes = openAllNotes({
      private: store, later, macs: () => allMacs?.far.macs(), watch: mac => allMacs!.far.watch(mac, "notes"), value: mac => allMacs!.far.value(mac, "notes"),
      ask: (mac, id) => allMacs!.pass(mac, "note", { id }),
    })
    closing.push(() => notes.close())
    const suggest = openSuggest({ ais, private: store, views, now, later, others: notes.habits })
    closing.push(() => suggest.close())
    const picker = openPicker({ ais, later })
    closing.push(() => picker.close())
    let recordings: ReturnType<typeof openRecordings> | undefined
    let callsOf: ((job: string) => string[]) | undefined, callsFor: ((job: string) => CallKept[]) | undefined, calling: ((job: string) => boolean) | undefined, onCall: (() => "listening" | "speaking" | undefined) | undefined
    const recipes = openRecipes({ record, private: store, views, keys, now })
    closing.push(() => recipes.close())
    const month = () => { const from = new Date(now()); from.setDate(1); from.setHours(0, 0, 0, 0); return from.getTime() }
    let ownCircles: (() => void) | undefined
    let allMacs: ReturnType<typeof openAllMacs> | undefined, hops: Hops | undefined
    let stamps: ReturnType<typeof openStamps> | undefined
    let ledBy = store.get("main", "main")?.paired.meet
    let stirring = false
    const stirMacs = () => {
      if (stirring) return
      stirring = true
      later(0, () => { stirring = false; if (!ended) allMacs?.stir() })
    }
    closing.push(() => { ended = true }) // a line that closes with the rest stirs once more, when nothing can be read
    const macs = openMacs({
      at: o.portal, name: macName, now, later, socket: o.portal ? socketFrom(o.portal) : undefined,
      kept: { get: () => store.get("main", "main"), put: value => store.put("main", "main", value), remove: () => store.remove("main", "main") },
      limits: all => void settings.limits(all).catch(() => {}),
      line: () => { till.line(); ownCircles?.(); allMacs?.lineBack() },
      changed: () => { views.changed("macs"); stirMacs() },
      circles: () => ownCircles?.(),
      alone: () => till.alone(),
      was: { get: () => store.get("wasMain", "wasMain"), put: value => store.put("wasMain", "wasMain", value), remove: () => store.remove("wasMain", "wasMain") },
      both: { get: () => store.get("both", "both"), put: value => store.put("both", "both", value), remove: () => store.remove("both", "both") },
      async revoke(paired, tell) {
        if (!await browsers?.prove(paired, true)) throw new Error("away")
        await tell("stamp", { do: "off" })
      },
      settled: as => {
        const { off: _, chosen: _c, ...rest } = store.get("together", "together") ?? { id: "together" as const }
        store.put("together", "together", { ...rest, ...as === "off" ? { off: true as const } : as === "main" && { chosen: now() } })
        if (as === "second") stamps?.joined()
      },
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
    let fromOthers: ReturnType<typeof openSharedRecipes> | undefined
    let rooms: ReturnType<typeof openRooms> | undefined
    let held = () => 0
    let letIn: ReturnType<typeof openFriends> | undefined
    const jobs = openJobs({
      picker: picker.ask,
      held: () => held(),
      theirs: { firstRun: id => fromOthers?.firstRun(id) ?? false, quoted: id => fromOthers?.quoted(id) },
      till,
      second: { who: () => browsers?.second.who(), watch: listen => browsers?.second.watch(listen) ?? (() => {}) },
      friend: job => letIn?.holder(job),
      mayWork: room => rooms ? rooms.mayWork(room) : "Join that shared job first.",
      circleOf: room => rooms?.circleOf(room),
      group: room => rooms!.group(room),
      home, record, private: store, hands, views, keys, now, later, ais, recipes,
      looked: ais.look().catch(error => console.error(`Pact couldn't look for AIs: ${error instanceof Error ? error.name : "unknown"}`)),
      onPause: settings.onPause,
      limitsPutBack: settings.limitsPutBack,
      recording: job => recordings?.on(job) ?? false,
      call: () => onCall?.(),
      own: address => ownAddress(address, port, o.portal),
    })
    runs = jobs.pids
    let promiseOf: Pick<ReturnType<typeof openPromises>, "is" | "rest"> | undefined
    let stopJob: Handlers["stop"] | undefined
    const running = () => kept.now().jobs.filter(job => job.state !== "done" && job.state !== "stopped" && job.state !== "failed" && !job.promise?.asleep).map(job => job.id)
    const closingAsk = openClosing({
      running, stop: async job => promiseOf?.is(job) ? promiseOf.rest(job) : (stopJob ?? jobs.handlers.stop)({ job, leave: true }), update: () => updateWaits(home), now, changed: () => views.changed("closing"),
      putOff: () => { try { writeFileSync(join(home, UPDATE_LATER), "") } catch {} },
      every: (ms, look) => { const timer = setInterval(look, ms); timer.unref(); return () => clearInterval(timer) },
    })
    views.provide("closing", closingAsk.view)
    const macNews = openMacNews({ now, changed: () => views.changed("macNews") })
    views.provide("macNews", macNews.view)
    if (o.newer) {
      const asks = newer = openNewer({
        version: pack.version, repository: repositoryOf((pack as { repository?: unknown }).repository), get: o.newer, now, later,
        told: { get: () => store.get("newer", "newer")?.told, put: told => store.put("newer", "newer", { told }) },
        changed: () => { views.changed("me"); stirMacs() }, notify: macNews.newer,
      })
      closing.push(() => asks.close())
    }
    const repository = repositoryOf((pack as { repository?: unknown }).repository)
    const update = o.update && openUpdate({
      ...o.update, version: pack.version, repository,
      release: () => newer?.release(), ask: async () => newer?.ask(),
      write: step => void record.write(record.own, step.kind === "update.approved" ? "person" : "gate", step),
      entries: () => record.entries(record.own).map(entry => ({ at: entry.at, body: entry.event.body })),
      pending: { get: () => store.get("update", "update"), put: pending => pending ? store.put("update", "update", pending) : store.remove("update", "update") },
      changed: () => { views.changed("update"); stirMacs() },
    })
    const updateHere = async (details: Commands["update"][0], from?: string) => {
      if (!update) throw new Sorry("This Mac can't update Pact by itself. Download the newer Pact and open it.")
      return update.handler(details, from)
    }
    let onOther: (details: Commands["onOther"][0]) => Promise<unknown> = async () => { throw new Sorry("Pact is still starting. Try again.") }
    let updateOn: (details: Commands["update"][0], from?: string) => Promise<void> = async () => { throw new Sorry("Pact is still starting. Try again.") }
    views.provide("update", () => update?.view() ?? { lines: [] })
    if (update) {
      update.look()
      const looking = setInterval(update.look, 2000)
      looking.unref()
      closing.push(() => { clearInterval(looking); update.close() })
    }
    closing.push(views.watch("now", 0, (_, value) => macNews.asks(((value as Seen["now"] | undefined)?.asks ?? []).filter(ask => !ask.entry))))
    closing.push(views.watch("now", 0, () => closingAsk.look()), () => closingAsk.close())
    const films = recordings = openRecordings({ folder, private: store, record, hands, jobs, now, address: files.address, calls: job => callsFor?.(job) ?? [], calling: job => calling?.(job) ?? false,
      film: openFilmer({ program: voiceProgram, pages, later }), names: () => { const me = store.get("me", "me"); return { kind: me?.avatar ?? "fire", pact: me?.pact ?? "Pact", mac: macName() } } })
    const proof = openProof({
      home, folder, private: store, record, hands, now,
      copies: home === usual ? join(homedir(), "Documents", "Pact copies") : join(home, "copies"),
      settled: job => Promise.all([jobs.settled(job), films.settled(job)]),
      twoStories: room => rooms?.twoStories(room),
      calls: job => callsOf?.(job) ?? [], address: files.address,
      roomPart: job => {
        const room = store.get("job", job)?.room
        if (room === undefined) return
        return rooms?.part(room, record.entries(job).flatMap(({ event: { body } }) => body.kind === "action.asked" && body.action.step !== undefined ? [body.action.step] : []))
      },
    })

    const friends = letIn = openFriends({ record, jobs, hands, views, private: store, now, later })
    closing.push(() => friends.close())
    let circleOf: (circle: string, member: string) => string | undefined = () => undefined
    const opened = browsers = openBrowsers({
      friends,
      known: { list: () => store.list("friend"), put: one => store.put("friend", one.id, one), remove: id => store.remove("friend", id), newId, circle: (circle, member) => circleOf(circle, member), invites: { list: () => store.list("invited"), put: one => store.put("invited", one.id, one), remove: id => store.remove("invited", id) } },
      home, at: o.portal, now, later, views, hands,
      newest: async () => (await newer?.ask(), newer?.newer() ?? pack.version),
      together: {
        get: () => store.get("together", "together") ?? { id: "together" }, put: value => store.put("together", "together", value),
        setUp: () => record.entries(record.own)[0]?.at ?? now(), whole: macs.whole,
      },
      openDoor: () => void execFile("/usr/bin/open", [`${address}/#code=${door.code()}`], () => {}),
      mine: {
        person: keys.person.id,
        name: () => store.get("me", "me")!.name,
        currency: () => store.get("limits", "limits")!.currency,
        avatar: () => store.get("me", "me")?.avatar,
        macName,
        limits: settings.limits,
        wider: (what, from) => void record.write(record.own, "person", { kind: "wider.asked", what, from }),
        // Security: a friend, a second yes and a room never get here. Another Mac of the person is checked as one
        // each time it asks, so that one marked lost is refused.
        async update(details, from) {
          const by = updateAsker(from)
          if (!by) throw new Sorry(NOT_YOURS)
          if (by === "mac") {
            if (!ownMacs) throw new Sorry("Pact is still starting. Try again.")
            ownMacs.asks(from)
          }
          return updateOn(details, from.id)
        },
        mac: details => macs.handlers.mac!(details),
        async ownMac(details, from) {
          if (!ownMacs) throw new Sorry("Pact is still starting. Try again.")
          ownMacs.asks(from)
          const got = await circles.handlers.ownMac!(details)
          if ("circle" in details && got.start) ownMacs.came(details.circle, details.mac.id, from.id)
          return got
        },
        async onMac(details, from) {
          if (!ownMacs || !allMacs) throw new Sorry("Pact is still starting. Try again.")
          ownMacs.asks(from)
          return allMacs.onMac(from.id, details)
        },
        async macTells(details, from) {
          if (!ownMacs || !allMacs) throw new Sorry("Pact is still starting. Try again.")
          ownMacs.asks(from)
          allMacs.told(from.id, details)
        },
        ask: details => askOn(details, false),
        promise: details => promiseOn(details),
        voice: details => voices.handlers.voice(details),
        forMac: mac => forMac(mac),
        revoked: mac => stamps?.revoked(mac) === true,
        stamp: details => base.stamp!(details),
        stampOff: () => stamps!.replaced(),
        elsewhere: (what, details) => { const far = farIn(details, what); return far && allMacs!.pass(far.mac, what, far.details) },
        // A yes that this browser signs as spoken counts only if the call on it heard that yes. No window can claim one.
        answer: (details, from) => {
          const far = farIn(details, "answer")
          if (far) return allMacs!.pass<void>(far.mac, "answer", far.details)
          const aloud = (details?.signed?.body as { spoken?: unknown } | undefined)?.spoken === true
          if (aloud && !calls.signs(from.id, details.question)) throw new Sorry("Pact didn't hear a yes to that. Please press it instead.")
          try { jobs.answer(details, from, aloud || undefined) } catch (error) {
            if (aloud) calls.press(details.question)
            throw error
          }
        },
        signed: question => typeof question === "string" && needsSigning(store.get("question", question) as { kind?: string; sign?: unknown } | undefined),
      },
      second: {
        now: settings.second, set: settings.setSecond, watch: settings.onSecond, answer: jobs.seconded,
        called: { get: id => store.get("known", `second ${id}`)?.name, put: (id, name) => store.put("known", `second ${id}`, { name }) },
      },
    })
    closing.push(() => opened.close())
    let ownMacs: ReturnType<typeof openOwnMacs> | undefined
    let forMac: (mac: string) => Partial<Handlers> = () => ({})
    let askOn: (details: Commands["ask"][0], here: boolean) => Promise<Commands["ask"][1]> = async () => { throw new Sorry("Pact is still starting. Try again.") }
    let promiseOn: (details: Commands["promise"][0]) => Promise<Commands["promise"][1]> = async () => { throw new Sorry("Pact is still starting. Try again.") }
    const circles = openCircles({ home, at: o.portal, private: store, now, befriended: opened.befriend })
    closing.push(() => circles.close())
    circleOf = circles.memberIn
    circles.onChange(() => { views.changed("known"); views.changed("invites") })
    opened.circling(circles.invited)
    ownMacs = openOwnMacs({
      kept: { put: (id, value) => store.put("cameBy", id, value), remove: id => store.remove("cameBy", id), list: () => store.list("cameBy") },
      end: browser => void opened.handlers.browser!({ id: browser, end: true }).catch(() => {}),
      lose: (circle, mac) => void circles.handlers.circle!({ id: circle, lostMac: mac }).catch(() => {}),
      onCard: circles.ownMacOn,
    })
    ownCircles = () => circles.fromMain(macs.ask)
    ownCircles()
    let paired: Set<string> | undefined
    const pairedNow = (value: unknown) => {
      const list = (value as { list?: { id: string; what: string }[] } | null | undefined)?.list
      if (!list) return
      const now = new Set(list.filter(one => one.what === "mine").map(one => one.id))
      const others = (list as Browser[]).filter(one => one.what === "mine" && one.mac)
      stamps?.paired(others)
      allMacs?.present(others.filter(one => !stamps?.revoked(one.id)).map(one => ({ id: one.id, name: one.name, here: one.here, ...(one.paired !== undefined && { paired: one.paired }) })))
      const removed = [...paired ?? []].filter(id => !now.has(id))
      paired = now
      if (removed.length) {
        circles.unphone(removed)
      }
    }
    const repair = () => pairedNow(views.value("browsers"))
    closing.push(views.watch("browsers", 0, (_, value) => pairedNow(value)))
    const shared = rooms = openRooms({ circles, private: store, now, jobs: kept.jobsIn, keeps: copy => record.keepRoom(copy), currency: () => store.get("limits", "limits")!.currency })
    closing.push(() => shared.close())
    // Pact up to 0.1.34 had a real room for Practice, and could start real jobs from it.
    for (const job of store.list("job")) {
      if (job.circle !== PRACTICE && (job.room === undefined || shared.circleOf(job.room) !== PRACTICE)) continue
      store.put("job", job.id, { ...job, circle: PRACTICE }, job.id)
      const going = () => { const one = store.get("job", job.id); return one && !["done", "stopped", "failed"].includes(one.state) ? one : undefined }
      if (!going()) continue
      void jobs.handlers.stop({ job: job.id }).catch(() => {}).then(() => {
        const left = going() // it couldn't be taken up again, so there was nothing to stop
        if (left) store.put("job", left.id, { ...left, state: "stopped", line: "Stopped", ended: now() }, left.id)
      })
    }
    shared.forget(PRACTICE)
    rmSync(join(home, "practice"), { recursive: true, force: true })
    views.provide("room/", name => shared.list().find(room => `room/${room.id}` === name) ?? null)
    const displayNow = (): MacDisplay => {
      const chosen = store.get("settings", "settings")?.displayOn
      const promises = chosen === undefined && store.list("promise").some(promise => !promise.ended && !promise.paused)
      return { on: chosen === true || promises, ...(promises && { promises }) }
    }
    let stays = false, lit = ""
    const stay = (again = false) => {
      const on = shared.keepsOne()
      const { on: display, promises: mains = false } = displayNow(), asked = `${display} ${mains}`
      if (on === stays && asked === lit && !again) return
      stays = on
      lit = asked
      void hands.ask("stay", { on, display, ...(mains && { mains }) }).catch(() => {})
    }
    closing.push(shared.onChange(() => stay()), store.onChange(kind => { if (kind === "settings" || kind === "promise") stay() }), hands.onHere(here => { if (here) stay(true) }))
    stay()
    shared.onChange(id => {
      views.changed(`room/${id}`)
      jobs.roomChanged(id)
    })
    const chatPact = openChatPact({
      pick: () => ais.pick(), paused: () => store.get("me", "me")?.paused ?? false, later, heard: (id, news) => ais.heard(id, news),
      own: () => [store.get("me", "me")?.name ?? "", userInfo().username, homedir(), macName(), hostname()].filter(Boolean),
    })
    const chat = openChat({
      circles: { list: circles.list, of: id => circles.of(id), gone: circles.gone, onChange: circles.onChange },
      rooms: { list: () => shared.list(), onChange: shared.onChange },
      private: store, now, later,
      changed: id => { views.changed(`chat/${id}`); views.changed("circles"); views.changed(`circle/${id}`) },
      notify: notice => { opened.chatNotice(notice); macNews.room(notice) },
      answer: ask => chatPact.answer(ask),
    })
    closing.push(() => { chatPact.close(); chat.close() })
    const steerReader = openReader({ pick: () => ais.pick(), later })
    let roomPromises: ReturnType<typeof openRoomPromises> | undefined
    let eyesOf: ReturnType<typeof openEyes> | undefined
    const promises = openPromises({
      jobs, record, private: store, views, now, later,
      notify: notice => { opened.promiseNotice(notice); macNews.promise(notice) },
      room: { says: (circle, words) => chat.says(circle, words), here: circle => chat.here(circle) },
      onAwake: listen => hands.onTold(told => { if (told.told === "awake" && told.awake) listen() }),
      read: question => (store.get("me", "me")?.paused ? Promise.resolve(undefined) : steerReader.ask(question)),
      shared: {
        on: room => shared.mayWork(room) === undefined,
        async open(circle, words) {
          const c = circles.of(circle)
          const people = c.members.filter(member => member !== c.me && c.cards[member])
          if (!people.length) throw new Sorry("Nobody else is in that room, so there is nobody to ask.")
          return (await shared.handlers.openRoom({ circle, words, people, rule: ruleFor(c.rule, shared.rulesOf(circle), [c.me, ...people]), minutes: PURCHASE_MINUTES })).room
        },
      },
      roomChanged: circle => roomPromises?.tell(circle),
      sightings: {
        brief: id => eyesOf?.sightings.brief(id), looked: (id, n) => eyesOf?.sightings.looked(id, n),
        notes: (id, lookAt) => eyesOf?.sightings.notes(id, lookAt) ?? [],
      },
    })
    const eyes = eyesOf = openEyes({
      circles: { list: circles.list, of: id => circles.of(id), gone: circles.gone, onChange: circles.onChange },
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
    const promisesInRooms = roomPromises = openRoomPromises({
      circles: { list: circles.list, of: id => circles.of(id), gone: circles.gone, onChange: circles.onChange },
      mine: circle => promises.ofRoom(circle), private: store, now,
      changed: circle => views.changed(`roomPromises/${circle}`),
    })
    views.provide("roomPromises/", name => promisesInRooms.view(name.slice("roomPromises/".length)))
    closing.push(() => { steerReader.close(); promisesInRooms.close() })
    closing.push(() => promises.close())
    promiseOf = promises
    later(0, () => promises.beat())
    views.provide("chat/", name => chat.view(name.slice("chat/".length)))
    const offerReader = openReader({ pick: () => ais.pick(), later, system: OFFER_SYSTEM })
    const offers = openOffers({
      private: store, views, now,
      room: circle => { const line = chat.own(circle); return line && { id: line.id, at: line.at, words: line.words, before: line.before, about: line.room } },
      job(id) {
        const kept = store.get("job", id)
        if (!kept || kept.part || kept.apart || kept.promise) return
        const mine = store.list("message", id).filter(message => message.from === "you" && message.about !== "answer")
        const last = mine.at(-1)
        return last && { id: last.id, at: last.at, words: last.words, before: mine.slice(-4, -1).map(one => one.words), about: kept.wish.replace(/\s+/g, " ").trim().slice(0, 300) }
      },
      paused: () => store.get("me", "me")?.paused ?? false,
      habits: () => joined(habits({ jobs: store.list("job"), recipes: store.list("recipe"), picks: store.list("pick"), learn: store.get("learn", "learn") }), notes.habits()),
      ask: (question, signal) => offerReader.ask(question, signal),
      start: {
        job: async words => ({ job: (await jobs.handlers.ask({ words })).job }),
        promise: parts => promises.handlers.promise(parts),
        shared: (circle, room) => shared.list().some(one => one.id === room && one.circle === circle),
      },
    })
    closing.push(circles.onChange(id => { if (circles.gone(id)) offers.forget(id) }), () => { offers.close(); offerReader.close() })
    const everyCircle = () => {
      return circles.list().map(circle => { const mark = chat.mark(circle.id); return mark ? { ...circle, chat: mark } : circle })
    }
    views.provide("circles", everyCircle)
    views.provide("joining", () => circles.joining())
    views.provide("circle/", name => everyCircle().find(circle => `circle/${circle.id}` === name) ?? null)
    const circleChanged = (id: string) => { views.changed("joining"); views.changed("circles"); views.changed(`circle/${id}`) }
    circles.onChange(circleChanged)
    const sayAi = () => { try { circles.ai(aiName(ais.list())) } catch (error) { console.error(`Pact couldn't put its AI's name on a card: ${error instanceof Error ? error.name : "unknown"}`) } }
    aiChanged = sayAi
    circles.onChange(sayAi)
    closing.push(store.onChange(kind => { if (kind === "ai") sayAi() }))
    sayAi()
    closing.push(hands.onTold(told => { if (told.told === "awake" && told.awake) circles.check() }))
    const several = openSeveral({
      home, rooms: shared, circles, jobs, hands, ais, views, shown: kept, private: store, record, keys, macName, now, later,
      saveRecipe: recipes.handlers.saveRecipe!, saveProof: proof.handlers.saveProof, proofs: folder, till, month,
      toMain: () => macs.toMain() && (<T>(what: string, details: unknown) => macs.askMain<T>(what, details)!),
    })
    held = () => several.owe.held()
    closing.push(store.onChange(kind => { if (kind === "limits") several.owe.limitsChanged() }))
    closing.push(() => several.close())
    const voices = openVoices({
      private: store, views, voice: listener => openVoice({ program: voiceProgram(), samples: () => {}, packet: () => {}, ...listener }),
      spoken: {
        now: () => store.get("limits", "limits")!.spoken,
        set: spoken => macs.toMain() ? till.limits({ spoken } as Partial<Limits>) : settings.limits({ spoken }),
      },
    })
    closing.push(store.onChange(kind => { if (kind === "limits") voices.changed() }))
    closing.push(hands.onTold(told => { if (told.told === "awake" && !told.awake) calls.slept() }))
    const callFiles = openCallFiles({ private: store, views, files, record })
    callsOf = job => callFiles.forgotten(job)
    callsFor = callFiles.of
    const meshOf = (room: string) => {
      const circle = shared.circleOf(room)
      if (circle === undefined) return
      try { return circles.of(circle).mesh as ReturnType<typeof circles.of>["mesh"] | undefined } catch { return }
    }
    const listened = new WeakSet<object>()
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
        tell: (room, to, said) => meshOf(room)?.send(to, said),
        sound: (room, to, message) => meshOf(room)?.sound?.(to, message),
        cut: (room, member) => {
          const mesh = meshOf(room), circle = shared.circleOf(room)
          if (!mesh || circle === undefined) return
          for (const mac of circles.of(circle).cards[member]?.macs ?? []) mesh.cut?.({ member, mac: mac.id })
        },
      },
    })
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
    const spokenCovers = (question: Question | undefined) => !!question && question.kind === "yes" && !question.waiting && !!question.sign && !question.sign.over &&
      covers(store.get("limits", "limits")!.spoken, record.state(question.sign.log).deeds[question.sign.action], store.get("limits", "limits")!.currency)
    const forPact = openPicker({ ais, later, system: FOR_PACT })
    closing.push(() => forPact.close())
    const calls = openCalls({
      forPact: { warm: forPact.warm, ask: async (heard, signal) => answered(await forPact.ask(asking(heard), signal)) },
      jobs, views: { ...views, changed: name => { views.changed(name); if (name === "call") { views.changed("stage"); views.changed(OWN_CALL) } } }, now, later,
      voice: listener => openVoice({ program: voiceProgram(), ...listener }),
      model: fileURLToPath(new URL("../models/silero_vad.int8.onnx", import.meta.url)),
      record: { on: () => store.get("settings", "settings")?.record ?? false, folder, first: voices.firstRecorded, title: job => store.get("job", job)?.title },
      speed: voices.speed, rooms: roomCalls, recorded: callFiles.kept, over: jobs => films.called(jobs),
      spoken: {
        covers: spokenCovers,
        async yes(id) {
          const question = store.get("question", id)
          if (!question || question.answered || !spokenCovers(question)) throw new Sorry("Please press it instead.")
          jobs.answer({ question: id, yes: true }, undefined, true)
        },
      },
    })
    onCall = calls.stage
    calling = calls.about
    closing.push(() => void calls.close())
    const jobFloor = (jobs as unknown as { floor: Floor }).floor
    const memberHands = openMemberHands({
      record, now, newId,
      grant: job => jobFloor.job(job)?.grant,
      lend(job, on) {
        const going = jobFloor.job(job)
        if (!going || going.lent === on) return
        going.lent = on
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
      now, later, circles, rooms: shared,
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
    jobs.theirWindow(openFarTool({ room: job => store.get("job", job)?.room, givers: sharing.givers, line: sharing.pact, shown: sight => shown(sight) }))
    closing.push(store.onChange(kind => { if (kind === "job") sharing.look() }))
    views.provide("sharing/", name => sharing.view(name.slice("sharing/".length)))

    const theirs = openSharedRecipes({
      circles: { list: circles.list, of: id => circles.of(id), onChange: listen => circles.onChange(listen) },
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

    const keep = (commands: Partial<Handlers>) => onlyReal(commands, id => store.get("job", id)?.circle === PRACTICE)
    const base = keep({
      ...browsers.handlers,
      ...circles.handlers,
      ...shared.handlers,
      ...chat.handlers,
      ...promises.handlers,
      ...offers.handlers,
      ...eyes.handlers,
      async ownMac() { throw new Sorry(NOT_A_MAC) },
      async onMac() { throw new Sorry(NOT_A_MAC) },
      async letMac() { throw new Sorry(NOT_A_MAC) },
      async macTells() { throw new Sorry(NOT_A_MAC) },
      async newer() { newer?.opened() },
      update: details => updateOn(details),
      async stamp(details) {
        if (!stamps) throw new Sorry("Pact is still starting. Try again.")
        return stamps.handler(details)
      },
      onOther: details => onOther(details),
      async filePart({ file, part }) {
        const found = Number.isSafeInteger(part) && part >= 0 ? files.part(String(file), part) : undefined
        if (!found) throw new Sorry("That file isn't there any more.")
        return { total: found.total, type: found.type, stamp: found.stamp, data: Buffer.from(found.bytes).toString("base64") }
      },
      async circle(details) {
        if (details.lostMac !== undefined && macs.toMain()) {
          try { return void await macs.askMain("circle", { id: details.id, lostMac: details.lostMac }) } catch {}
        }
        await circles.handlers.circle!(details)
        if (details.lostMac !== undefined) ownMacs?.lost(details.lostMac)
      },
      ...settings.handlers,
      ...jobs.handlers,
      ...openFingers({ hands, jobs: {
        seen: job => job === YOUR_MAC ? macSeen(jobs, "you") : seenBy(jobs, "you", job),
        holds: job => job === YOUR_MAC || jobs.holds(job) && friends.holder(job) === undefined,
        used(job, how) {
          if (job === YOUR_MAC && how === "use") friends.ownerUsed()
          jobs.used(job, how)
        },
        note: jobs.note,
      } }),
      ...openUnlock({ hands, locked: jobs.locked, onLocked: jobs.onLocked, later }),
      ...ais.handlers,
      ...suggest.handlers,
      ...notes.handlers,
      ...recipes.handlers,
      ...proof.handlers,
      ...films.handlers,
      ...sharing.handlers,
      ...theirs.handlers,
      ...macs.handlers,
      till: said => till.take(said),
      limits: details => macs.toMain() ? till.limits(details as Partial<Limits>) : settings.handlers.limits!(details),
      keepRecipe: details => theirs.keep(details),
      ...voices.handlers,
      tidy: ({ what, ids }) => machine.tidy(what, ids),
      door: async () => ({ address: `${address}/#code=${door.code()}` }),
      ...friends.handlers, // after the jobs' own
      ...several.handlers, // after the others
      closing: closingAsk.handler,
    })

    const card = (): MacCard => {
      const now = kept.now()
      return {
        name: macName(), awake: jobs.awake(), locked: jobs.locked(), hands: hands.here, has: hasOf(store.list("recipe")),
        ...(opened.meet() !== undefined && { meet: opened.meet()! }), pact: pactOf(), stamp: settings.stamp(), ...(stamps && { pauses: stamps.pauses() }), display: displayNow(), ...(settings.login() !== undefined && { login: settings.login()! }), jobs: now.jobs, asks: now.asks,
      }
    }
    const pactOf = (): MacPact => {
      const found = newer?.newer(), going = update?.view()
      return { version: pack.version, ...(found && { newer: found }), ...(o.update?.able() && { updates: true as const }), ...(going?.at && { at: going.at }), ...(going?.said !== undefined && { said: going.said }) }
    }
    const ownKept = new Map(KEPT.map(kind => [kind, views.source(kind)!]))
    // The call of this Mac alone keeps a name of its own: "call" is the one call of all the Macs.
    const ownCall = views.source("call")!, ownJob = views.source("job/")! // with its list and its part, which are put over what is kept
    views.provide(OWN_CALL, ownCall.work)
    const kindOf = (name: string) => name.slice(0, name.indexOf("/") + 1) || name
    const ownView = (name: string): unknown => name === "call" ? ownCall.work(name) : name === "notes" ? notes.view() : ownKept.has(kindOf(name)) ? ownKept.get(kindOf(name))!.work(name) : name === "now" ? kept.now() : name.startsWith("history/") ? kept.history(name) : views.value(name)
    const liveOwn = (changed: () => void, name: string): () => void =>
      name === "notes" ? () => {} : Object.hasOwn(LISTS, kindOf(name)) ? ownKept.get(kindOf(name))!.live?.(changed, name) ?? (() => {}) : views.watch(name === "call" ? OWN_CALL : name, 0, changed)
    views.provide(MY, name => ownView(name.slice(MY.length)) ?? null, (changed, name) => liveOwn(changed, name.slice(MY.length)))
    const everywhere = allMacs = openAllMacs({
      later, main: () => !macs.toMain(), mainName: () => store.get("main", "main")?.name, card,
      own: ownView,
      async run(what, details) {
        if (what === "update") return updateHere(details as Commands["update"][0], FROM_MAC)
        return browsers!.letMac(String(details.of))
      },
      line: {
        ask: <T>(mac: string, what: keyof Commands, details: unknown): Promise<T> => hops ? hops.ask<T>(mac, what, details) : Promise.reject(new Sorry(`Pact can't reach ${everywhere.nameOf(mac)} right now.`)),
        watch: (mac, name, heard) => hops?.watch(mac, name, heard) ?? (() => {}),
      },
      toMain: { here: macs.here, ask: (what, details) => macs.ask(what, details) },
      changed: name => {
        if (name === "myMacs") {
          notes.stir()
          stamps?.look()
          views.changed("stamps")
          const main = store.get("main", "main")?.paired.meet, now = main === ledBy ? allMacs?.far.macs()?.map(one => one.id) : []
          ledBy = main
          if (now) { browsers.onlyMacs(now); hops?.only(now) }
          hops?.stir()
        }
        views.changed(name)
      },
      lend: (mac, url) => lend(mac, url),
      kept: mac => stamps?.kept(mac), paused: mac => stamps?.paused(mac) === true,
      pauses: said => stamps?.heard(said), off: (mac, said) => stamps?.told(mac, said),
    })
    const stamped = stamps = openStamps({
      private: store, now, later, main: () => !macs.toMain(), lines: everywhere.lines, known: () => everywhere.far.macs() !== undefined, meet: opened.meet, own: settings.stamp,
      pause: pause => settings.handlers.pause!(pause),
      async stop() {
        for (const job of store.list("job")) if (!["done", "stopped", "failed"].includes(job.state)) await several.handlers.stop!({ job: job.id }).catch(() => {})
      },
      renew: () => settings.handlers.resetPassport!({}),
      account: opened.account, onAccount: opened.onAccount,
      skipped: () => {
        const skip = store.get("together", "together")?.skip ?? []
        return ((views.value("account") as Seen["account"])?.macs ?? []).filter(one => skip.includes(one.meet)).map(({ meet, name }) => ({ meet, name }))
      },
      pass: (mac, what, details) => everywhere.pass(mac, what, details), toMain: said => macs.ask("macTells", said),
      offCards: mac => ownMacs?.offCards(mac), takeOff: opened.takeOff, bring: opened.bring,
      async leave() {
        await macs.handlers.mac({ leave: true })
        const { skip: _, ...rest } = store.get("together", "together") ?? { id: "together" as const }
        store.put("together", "together", rest)
        opened.letGo()
      },
      replace: macs.replace,
      changed: () => { if (ended) return; views.changed("stamps"); repair(); stirMacs() },
    })
    closing.push(() => stamped.close())
    views.provide("stamps", stamped.view)
    closing.push(views.watch("account", 0, () => { views.changed("stamps"); stirMacs() }))
    const farFiles = openFarFiles({ folder: join(home, "far"), part: (mac, file, part) => everywhere.pass(mac, "filePart", { file, part }) })
    closing.push(farFiles.close)
    const lend = (mac: string, url: string) => files.lend(() => farFiles.file(mac, url), `${mac} ${url}`)
    closing.push(macs.watch("myMacs", view => everywhere.heardMacs(view)), macs.watch("forMac", slice => { everywhere.heardForMac(slice); stamped.fromMain(slice) }))
    closing.push(store.onChange(kind => { if (kind === "job" || kind === "question" || kind === "recipe" || kind === "step" || kind === "message" || kind === "settings" || kind === "promise" || kind === "like" || kind === "learn" || kind === "pick") stirMacs() }), record.onWrite(stirMacs))
    closing.push(hands.onTold(told => { if (told.told === "awake") stirMacs() }), hands.onHere(stirMacs), jobs.onLocked(stirMacs))
    views.provide("myMacs", everywhere.views.myMacs)
    views.provide("allNow", everywhere.views.allNow)
    views.provide("allHistory/", everywhere.views.allHistory, everywhere.views.liveHistory)
    views.provide("job/", name => farOf(name.slice("job/".length)) ? everywhere.views.job(name) : ownJob.work(name), everywhere.views.liveJob)
    views.provide("on/", everywhere.views.on, everywhere.views.liveOn)
    for (const kind of KEPT) {
      const own = ownKept.get(kind)!
      if (Object.hasOwn(LISTS, kind)) views.provide(kind, name => everywhere.views.list(kind, name), everywhere.views.liveList)
      else views.provide(kind, name => everywhere.views.one(kind, name), (changed, name) => farOf(name.slice(kind.length)) ? everywhere.views.liveOne(kind, name) : own.live?.(changed, name) ?? (() => {}))
    }
    views.provide("call", everywhere.views.call, everywhere.views.liveCall)
    hops = o.portal ? openHops({
      at: o.portal, name: macName, socket: socketFrom(o.portal), later, nameOf: everywhere.nameOf,
      // Taken off its main Mac, this one is a main Mac itself: the name it knew the other by is its own now.
      code: async mac => {
        if (!everywhere.lines().some(one => one.id === mac && !one.here)) throw new Sorry("That Mac isn't one of yours any more.")
        return (await everywhere.byMain<Commands["letMac"][1]>(mac, "letMac", {})).code
      },
      signs: (mac, question) => everywhere.lines().find(one => one.id === mac)?.asks.find(one => one.id === question)?.sign,
      signedBy: (browser, event): event is Event => browsers.signedBy(browser, event),
      callAt: () => ownCall.work("call") ? undefined : everywhere.callThere()?.mac,
      self: everywhere.self,
      prove: paired => opened.prove(paired),
      there: mac => everywhere.lines().some(one => one.id === mac && !one.here && one.reach !== "away"),
    }) : undefined
    closing.push(() => hops?.close())
    repair() // the Macs that are paired already, which may all be off: nothing else says so then
    closing.push(views.watch("me", 0, stirMacs)) // whether Pact opens at login is on this Mac's card
    views.provide("forMac", () => stamped.forMac(everywhere.views.forMac()))

    // Pact picks the Mac for a new ask, unless the person named one for it. What follows another job, or is for a
    // shared job, stays on the Mac that holds that.
    askOn = async ({ mac, ...details }, here) => {
      const far = farIn(details, "ask")
      if (far) return farGot(await everywhere.pass(far.mac, "ask", far.details), far.mac) as Commands["ask"][1]
      const all = everywhere.lines()
      if (mac !== undefined && typeof mac !== "string") throw new Sorry("Pact didn't understand that.")
      if (all.length < 2 || details.room !== undefined || details.after !== undefined) return base.ask!(details)
      const recipe = typeof details.recipe === "string" ? store.get("recipe", details.recipe) : undefined
      const picked = pickMac(here ? all : all.map(({ here: _, ...one }) => one), needsOf(recipe), mac)
      if ("no" in picked) throw new Sorry(picked.no)
      if (picked.mac === everywhere.self()) return base.ask!(details)
      return farGot(await everywhere.pass(picked.mac, "ask", details), picked.mac) as Commands["ask"][1]
    }
    updateOn = async ({ mac, ...details }, from) => {
      if (mac === undefined || mac === everywhere.self()) return updateHere(details, from)
      if (typeof mac !== "string") throw new Sorry("Pact didn't understand that.")
      return everywhere.byMain<void>(mac, "update", details)
    }
    onOther = async ({ mac, do: what, with: details }) => {
      if (typeof mac !== "string" || mac === everywhere.self()) throw new Sorry("Pact didn't understand that.")
      return everywhere.pass(mac, what, details)
    }
    // As this Mac's own window does it, and never with what the person's other Macs have: another Mac goes on to no third.
    forMac = mac => Object.fromEntries(Object.entries({
      ...base,
      // It ends the line this was asked over, so the answer goes first.
      mac: async (details: Commands["mac"][0]) => { later(200, () => void base.mac!(details).catch(() => {})); return {} },
    }).map(([name, command]) => [name, async (...asked: unknown[]) => {
      ownMacs!.asks({ id: mac, what: "mine", mac: true })
      return await (command as (...all: unknown[]) => unknown)(...asked)
    }]))
    promiseOn = async ({ mac, ...details }) => {
      const far = farIn(details, "promise")
      if (far) return farGot(await everywhere.pass(far.mac, "promise", far.details), far.mac) as Commands["promise"][1]
      if (mac === undefined || mac === everywhere.self() || details.see) return base.promise!(details)
      const picked = pickMac(everywhere.lines(), undefined, String(mac))
      if ("no" in picked) throw new Sorry(picked.no)
      return farGot(await everywhere.pass(picked.mac, "promise", details), picked.mac) as Commands["promise"][1]
    }
    const passing = (commands: Partial<Handlers>): Partial<Handlers> => Object.fromEntries(Object.entries(commands).map(([name, command]) => [name, async (details: unknown, ...more: unknown[]) => {
      const far = farIn(details, name)
      // Whether Pact learns, and clearing what it learned, is one choice for all Macs of the person that can be reached.
      if (!far && name === "learn" && ("on" in Object(details) || "clear" in Object(details))) for (const mac of everywhere.lines()) if (!mac.here && mac.reach !== "away") void everywhere.pass(mac.id, "learn", details).catch(() => {})
      if (!far) return (command as (...all: unknown[]) => Promise<unknown>)(details, ...more)
      const { keep: saving, ...asked } = far.details
      const got = await everywhere.pass<unknown>(far.mac, name as keyof Commands, name === "joinFilm" ? asked : name === "saveProof" ? { ...asked, give: true } : far.details)
      const { url } = Object(got) as { url?: unknown }
      if (typeof url !== "string") return farGot(got, far.mac)
      // What is saved from another Mac is saved on this one.
      if (name !== "saveProof" && saving !== true) return { ...Object(got) as object, url: lend(far.mac, url) }
      const title = everywhere.views.job(`job/${String((details as { job: string }).job)}`)
      const into = name === "saveProof" ? join(folder, "Proofs") : folder
      mkdirSync(into, { recursive: true, mode: 0o700 })
      const to = freeFile(into, name === "saveProof" ? `Pact proof ${day(title?.started ?? now())}` : `${day(title?.started ?? now())} ${safeName(title?.title ?? "")} video`, name === "saveProof" ? ".json" : ".mp4")
      await copyFile(await farFiles.file(far.mac, url).whole(), to)
      await hands.ask("reveal", { file: to }, { ms: 5000 }).catch(() => {})
      return name === "saveProof" ? { file: asRead(to) } : {}
    }]))

    let address = ""
    const line = openLine({
      calls, keep, hops: () => hops,
      server, door, views, files,
      viewing: openViewing({ hands, jobs, off: { places: () => placesOff(store.get("limits", "limits")!), changed: listen => store.onChange(kind => { if (kind === "limits") listen() }) }, direct: { stun: [], bind: "127.0.0.1" }, far: sharing.watch }),
      seen: browsers.seen,
      came: browsers.came,
      commands: { ...passing(base), ask: details => askOn(details, true), promise: details => promiseOn(details) },
    })
    stopJob = several.handlers.stop
    browsers.join(line)
    jobs.onEnded(recipes.ended)
    server.on("upgrade", (request, socket) => { if (request.url !== "/line" && request.url !== "/hand") socket.destroy() })

    const listen = (at: number) => new Promise<void>((done, fail) => {
      server.once("error", fail)
      server.listen(at, "127.0.0.1", () => { server.off("error", fail); done() })
    })
    try {
      await listen(PORT)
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
        cleanup()
        jobs.close()
        await films.close() // while the hands can still be asked
        hands.close()
        // Every write under way is finished before the databases close.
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
      try { secret = (JSON.parse(await first) as { secret?: string }).secret } catch {}
      if (typeof secret !== "string" || secret.length < 16) throw new Error("The app didn't send its secret, so Pact can't start.")
    }
    const home = process.env.PACT_HOME || usual
    // A test that starts Pact as a program must not reach for the person's own AIs. Node's test runner sets this.
    const brains = process.env.NODE_TEST_CONTEXT ? [] : [claude({ home }), codex({ home }), local()]
    const service = await start({ home, secret, ...(!process.env.NODE_TEST_CONTEXT && { newer: askRelease }), ...(withApp && !process.env.NODE_TEST_CONTEXT && { update: macUpdate({ home, resources: fileURLToPath(new URL("../../", import.meta.url)).replace(/\/$/, "") }) }), app: withApp ? process.ppid : undefined, brains, portal: process.env.PACT_PORTAL ?? (withApp ? portalAddress() : undefined) })
    const running = withApp ? join(home, RUNNING) : undefined
    const stop = () => {
      if (running) rmSync(running, { force: true })
      void service.close().then(() => process.exit(0), () => process.exit(1))
    }
    process.on("SIGTERM", stop)
    process.on("SIGINT", stop)
    if (running) try { writeFileSync(running, `${process.pid} ${service.address}\n`) } catch {}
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
