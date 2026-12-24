// The stand-in for the Mac's hands in tests: the same contract over the same line, with a headless Chromium in place of
// the screen and a page for each window. Where the contract leaves something open, it answers as mac/Sources/Hand does.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { ALL_FORMATS, FilePathSource, Input } from "mediabunny"
import type { Browser, BrowserContext, Download, Page } from "playwright"
import { WebSocket } from "ws"
import type { Do, Frame, Request, Told, Window } from "../src/hand.ts"
import { Sorry } from "../src/line.ts"
import * as acts from "./hand-acts.ts"
import { DENSITY, glance, HEIGHT, moved, openDarkroom, passwordBoxes, watchPicture, WIDTH } from "./hand-look.ts"
import { openMarks } from "./hand-marks.ts"
import { listed, readNames, readPage, shows, steady, type Box, type Named } from "./hand-read.ts"

const safari = { app: "Safari", bundle: "com.apple.Safari" }
const film = fileURLToPath(new URL("../../site/public/assets/pact-small.mp4", import.meta.url))
const closed = () => new Sorry("That window has closed.")

type Open = acts.Window & { picture: Awaited<ReturnType<typeof watchPicture>>; turn: Promise<unknown> }
type Sight = Do["see"][1]

export async function openHands(o: { line: string; secret: string; browser: Browser }) {
  const context = await o.browser.newContext({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: DENSITY })
  const darkroom = await openDarkroom(o.browser)
  const bin = mkdtempSync(join(tmpdir(), "pact-bin-"))
  const marks = openMarks()
  const windows = new Map<number, Open>()
  // A part's clean window: a context of its own, out through the doorway only, with nothing of the person's in it.
  const cleans = new Map<string, Promise<BrowserContext>>(), partOf = new WeakMap<BrowserContext, string>()
  const watched = new Set<number>()
  const switches = { see: true, click: true, mic: false }
  const recordings = new Map<string, { started: number; ended?: Do["recordEnd"][1] }>()
  const asked: { do: keyof Do; with: any }[] = []
  let ids = 0, front: number | undefined, toldFront: number | null = null, closing = false

  const address = new URL("/hand", o.line)
  address.protocol = "ws:"
  const socket = new WebSocket(address)
  socket.on("error", () => {})
  const send = (message: unknown) => { if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message)) }
  const tell = (news: Told) => { if (!closing) send(news) }

  // ---------- Windows ----------

  function cameForward(id: number | undefined) {
    front = id
    const now = id !== undefined && watched.has(id) ? id : null
    if (now !== toldFront) tell({ told: "front", window: toldFront = now })
  }

  async function cleanContext({ part, door, folder }: NonNullable<Do["open"][0]["clean"]>) {
    let made = cleans.get(part)
    if (!made) cleans.set(part, made = o.browser.newContext({
      viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: DENSITY, serviceWorkers: "block",
      // Chromium goes past a proxy to this Mac unless told not to.
      proxy: { server: `http://127.0.0.1:${door}`, bypass: "<-loopback>" },
    }).then(context => {
      partOf.set(context, part)
      context.on("page", page => page.on("download", download => void save(download, part, folder)))
      return context
    }))
    return made
  }

  async function save(download: Download, part: string, folder: string) {
    const name = basename(download.suggestedFilename()).replace(/^[. ]+/, "") || "file"
    const file = join(folder, name)
    try {
      await download.saveAs(file)
      if (statSync(file).size > 100 * 1024 * 1024) return rmSync(file, { force: true })
      tell({ told: "downloaded", part, file, from: download.url() })
    } catch { /* the part ended first */ }
  }

  async function adopt(page: Page): Promise<Open> {
    const id = ++ids
    const session = await page.context().newCDPSession(page)
    const picture = await watchPicture(session, () => { if (watched.has(id)) tell({ told: "changed", window: id }) })
    const one: Open = { id, page, session, picture, turn: Promise.resolve(), front: () => front === id }
    windows.set(id, one)
    page.on("close", () => {
      picture.stop()
      windows.delete(id)
      marks.forget(id)
      if (watched.has(id)) tell({ told: "gone", window: id })
      if (front === id) cameForward(undefined)
    })
    page.on("popup", async popup => {
      try {
        await popup.waitForLoadState("load", { timeout: 5000 }).catch(() => {})
        const made = await adopt(popup)
        cameForward(made.id)
        if (watched.has(id)) tell({ told: "opened", window: await describe(made) })
      } catch { /* it closed again at once */ }
    })
    return one
  }

  async function describe({ id, page }: Open): Promise<Window> {
    const url = page.url()
    const title = await page.title().catch(() => "")
    return { id, ...appOf(page), title, ...(url !== "about:blank" && { url }), frame: [0, 0, WIDTH, HEIGHT], front: front === id }
  }

  const appOf = (page: Page) => partOf.has(page.context()) ? { app: "Clean window", bundle: "pact.clean" } : safari

  function found(id: number): Open {
    const one = windows.get(id)
    if (!one) throw closed()
    return one
  }

  async function open({ url, bundle, window, clean }: Do["open"][0]): Promise<Do["open"][1]> {
    if (url !== undefined && !/^https?:\/\//i.test(url)) throw new Sorry("Pact can only open a web address.")
    if (url === undefined && bundle !== undefined && bundle !== safari.bundle) throw new Sorry("Pact can't find that app on this Mac.")
    if (clean) {
      const context = await cleanContext(clean)
      const one = window !== undefined ? found(window) : await adopt(await context.newPage())
      if (one.page.context() !== context) throw new Sorry("That window has closed.")
      // a file that comes down ends the going there, which is no failure
      if (url !== undefined) await one.page.goto(url, { timeout: 10_000 }).catch(() => {})
      cameForward(one.id)
      return { window: await describe(one) }
    }
    const known = window !== undefined ? found(window) : url === undefined ? windows.get(front ?? 0) ?? [...windows.values()][0] : undefined
    const one = known ?? await adopt(await context.newPage())
    // a page that can't be reached, or never finishes, is shown as far as it got
    if (url !== undefined) await one.page.goto(url, { timeout: 10_000 }).catch(() => {})
    cameForward(one.id)
    return { window: await describe(one) }
  }

  // ---------- Looking ----------

  function privacy(blank: string[]) {
    try {
      const patterns = blank.map(pattern => new RegExp(pattern, "iu"))
      return (one: Named) => one.secret || patterns.some(pattern => pattern.test(`${one.control.name} ${one.control.near ?? ""}`.normalize("NFKC")))
    } catch {
      throw new Sorry("Pact couldn't tell which fields are private, so it took no picture.")
    }
  }
  const mayLook = () => { if (!switches.see) throw new Sorry("Pact may not see the screen.") }

  async function read(one: Open) {
    const items = await readPage(one.session)
    return { items, ...readNames(items) }
  }
  type Read = Awaited<ReturnType<typeof read>>

  /** A picture whose private fields were in the same place before and after it was taken. Nothing after three tries. */
  async function blanked(one: Open, hides: (named: Named) => boolean) {
    const places = async (look: Read) => [
      ...look.controls.filter(named => hides(named) && shows(look.items[named.item]!)).map(named => look.items[named.item]!.box),
      ...await passwordBoxes(one.session),
    ]
    let before = await places(await read(one))
    for (let i = 0; i < 3; i++) {
      const data = await darkroom.shoot(one.session)
      const look = await read(one)
      const after = await places(look)
      if (!moved(before, after)) return { data, look, black: [...before, ...after] }
      before = after
    }
  }

  const picture = (taken: { data: string; black: Box[] }, longest: number, tags: ({ box: Box; number: string } | null)[]) => {
    const scale = Math.min(DENSITY, longest / Math.max(WIDTH, HEIGHT))
    return { scale, drawn: darkroom.draw({ data: taken.data, width: WIDTH, height: HEIGHT, scale, black: taken.black, tags }) }
  }

  async function see({ window, blank, settle, all = false, picture: wanted }: Do["see"][0]): Promise<Sight> {
    mayLook()
    const one = found(window)
    const hides = privacy(blank)
    if (settle > 0) await one.picture.settle(settle)
    const taken = wanted ? await blanked(one, hides) : undefined
    const look = taken?.look ?? await read(one)
    const view = listed(look.items, look, item => all || shows(item))
    // marks are kept of everything on the page, what is listed first
    const rest = look.controls.filter(named => !view.controls.some(one => one.item === named.item))
    const names = marks.keep(window, [...view.controls, ...rest], look.items, all)
    const list = view.controls.map((named, i) => ({ named, mark: names[i]!, item: look.items[named.item]! }))
    const made = taken && wanted && picture(taken, wanted.longest, list.map(({ item, mark }) => wanted.tags && shows(item) ? { box: item.box, number: mark } : null))
    const scrolled = await steady(() => one.page.evaluate(() => ({ up: scrollY > 1, down: scrollY + innerHeight < document.documentElement.scrollHeight - 1 })))
    const off = look.items.filter(item => item.reach && !shows(item))
    const figures = view.words.flatMap((words, line) => {
      const item = look.items[view.places[line]!]!
      return /\p{N}/u.test(words) && shows(item) ? [{ line, at: item.box.map(Math.round) as Frame }] : []
    }).sort((a, b) => a.at[1] - b.at[1] || a.at[0] - b.at[0]).slice(0, 300)
    return {
      window: await describe(one),
      ...(made && { picture: await made.drawn }),
      scale: made?.scale ?? 1,
      controls: list.map(({ named, mark }) => {
        const control = { mark, ...named.control, after: named.after }
        if (hides(named)) delete control.value
        return control
      }),
      words: view.words,
      ...(figures.length && { figures }),
      more: { up: scrolled.up || off.some(item => item.above), down: scrolled.down || off.some(item => item.below) },
    }
  }

  async function still({ window, longest, blank }: Do["still"][0]) {
    mayLook()
    const taken = await blanked(found(window), privacy(blank))
    if (!taken) throw new Sorry("What is private there kept moving, so Pact took no picture.")
    return { picture: await picture(taken, longest, []).drawn }
  }

  // ---------- Recording and files ----------

  function record({ file, window }: Do["record"][0]) {
    found(window)
    if (existsSync(file)) throw new Sorry("There is already a film with that name.")
    mkdirSync(dirname(file), { recursive: true })
    copyFileSync(film, file)
    recordings.set(file, { started: Date.now() })
    return { started: recordings.get(file)!.started }
  }
  const recording = (file: string) => {
    const one = recordings.get(file)
    if (!one) throw new Sorry("Pact isn't recording that.")
    return one
  }
  async function recordEnd({ file }: Do["recordEnd"][0]) {
    const one = recording(file)
    if (one.ended) return one.ended // asked again, it says the same, also when the film has been thrown away
    const length = new Input({ source: new FilePathSource(file), formats: ALL_FORMATS })
    return one.ended = { seconds: await length.computeDuration(), bytes: statSync(file).size }
  }
  function trash({ files }: Do["trash"][0]) {
    let bytes = 0
    for (const file of files.filter(file => existsSync(file))) {
      bytes += statSync(file).size
      renameSync(file, join(bin, `${++ids}-${basename(file)}`))
    }
    return { bytes }
  }

  // ---------- Answering ----------

  const acting = (window: number, act: (one: Open) => ReturnType<typeof acts.press>) => {
    if (!switches.click) return { did: false, why: "not allowed" }
    const one = windows.get(window)
    return one ? acts.answered(one, () => act(one)) : { did: false, why: "gone" }
  }

  const how: { [K in keyof Do]: (details: Do[K][0]) => unknown } = {
    windows: async ({ bundle }) => ({ windows: await Promise.all([...windows.values()].filter(one => !bundle || appOf(one.page).bundle === bundle).map(describe)) }),
    cleanEnd: async ({ part }) => {
      const made = cleans.get(part)
      cleans.delete(part)
      await (await made)?.close()
    },
    apps: () => ({ apps: [{ name: safari.app, bundle: safari.bundle, running: true }], browser: safari.bundle }),
    open,
    see,
    glance: async ({ window, at }) => { mayLook(); return { words: await glance(found(window).session, at) } },
    press: ({ window, mark }) => acting(window, one => acts.press(one, marks, mark)),
    choose: ({ window, mark, option }) => acting(window, one => acts.choose(one, marks, mark, option)),
    point: ({ window, mark, at, times, right, again }) => acting(window, one => acts.point(one, marks, at, times, right, mark, again)),
    type: ({ window, mark, words, clear, secret, blank }) => acting(window, one => secret ? acts.typeSecret(one, words, blank ?? []) : acts.type(one, marks, mark, words, clear)),
    keys: ({ window, keys }) => acting(window, one => acts.keys(one, keys)),
    scroll: ({ window, mark, by, at }) => acting(window, one => acts.scroll(one, marks, mark, by, at)),
    drag: ({ window, from, to }) => acting(window, one => acts.drag(one, from, to)),
    front: ({ window }) => acting(window, async one => {
      await one.page.bringToFront()
      cameForward(window)
      return { did: true, how: "press" }
    }),
    watch: ({ windows: list }) => {
      watched.clear()
      for (const id of list) watched.add(id)
      if (!list.length) marks.reset()
      cameForward(front)
    },
    stage: () => {},
    record,
    recordNext: ({ file, window }) => { recording(file); found(window) },
    recordEnd,
    switches: () => ({ ...switches }),
    openSwitch: () => {},
    still,
    icon: async () => ({ picture: await darkroom.icon() }),
    trash,
    reveal: () => {},
    live: () => {}, liveNext: () => {}, liveChange: () => {}, // no picture: making one takes an encoder
  }

  const theirs = new Set<number>() // windows whose app they are typing in elsewhere
  const needsKeyboard = new Set<keyof Do>(["type", "keys", "choose", "open"])
  const unseen = new Set<number>() // windows that are minimised or on another Space
  const actions = new Set<keyof Do>(["press", "choose", "point", "type", "keys", "scroll"])

  async function answer({ id, do: what, with: details }: Request) {
    asked.push({ do: what, with: details })
    const run = async () => {
      if ("window" in details && unseen.has(details.window!)) {
        if (actions.has(what)) return { did: false, why: "away" }
        if (what === "see" || what === "open" || what === "glance" || what === "still") throw new Sorry("away")
      }
      if (needsKeyboard.has(what) && "window" in details && theirs.has(details.window!) && !("borrow" in details && details.borrow)) {
        if (what === "open") throw new Sorry("busy")
        return { did: false, why: "busy" }
      }
      return (how[what] as (details: unknown) => unknown)(details)
    }
    // one at a time for each window
    const one = "window" in details ? windows.get(details.window!) : undefined
    const turn = one ? one.turn.then(run, run) : run()
    if (one) one.turn = turn.catch(() => {})
    try {
      send({ id, ok: true, got: await turn ?? null })
    } catch (error) {
      send({ id, ok: false, why: error instanceof Sorry ? error.message : one?.page.isClosed() ? closed().message : "Your Mac couldn't do that." })
      if (!(error instanceof Sorry) && !closing && !one?.page.isClosed()) console.error(error)
    }
  }
  socket.on("message", data => void answer(JSON.parse(String(data)) as Request))
  await new Promise<void>((open, fail) => { socket.once("open", () => open()); socket.once("error", fail) })
  send({ hello: { secret: o.secret, mac: "A Mac", system: "26.0" } })

  return {
    context, // their own browser
    page: (window: number) => found(window).page,
    /** The person touched it, with their own hand. */
    touch(window: number, how: Extract<Told, { told: "touched" }>["how"]) {
      found(window)
      if (!watched.has(window)) return
      if (how !== "scroll") cameForward(window)
      tell({ told: "touched", window, how })
    },
    /** A switch in the Mac's settings turned, to try what is said then. */
    allow(change: Partial<typeof switches>) {
      Object.assign(switches, change)
      tell({ told: "switches", ...switches })
    },
    /** The person types in another window of the app: until usable, what needs the keyboard here says busy. */
    busy(window: number) { theirs.add(window) },
    /** It is minimised or on another Space: nothing can be seen or done there until usable. */
    away(window: number) { unseen.add(window) },
    usable(window: number) {
      const was = [theirs.delete(window), unseen.delete(window)]
      if (was.includes(true)) tell({ told: "usable", window })
    },
    asked, // every request, in order
    bin, // where what was thrown away lies
    async close(): Promise<void> {
      closing = true
      socket.terminate()
      for (const one of windows.values()) one.picture.stop()
      for (const made of cleans.values()) await (await made).close()
      await context.close()
      await darkroom.close()
      rmSync(bin, { recursive: true, force: true })
    },
  }
}
