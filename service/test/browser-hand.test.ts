import assert from "node:assert/strict"
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, before, describe, test, type TestContext } from "node:test"
import { chromium, type Browser } from "playwright"
import type { Control, Sight, Told } from "../src/hand.ts"
import { openFingers } from "../src/fingers.ts"
import { openHands as serviceEnd, type Hands } from "../src/hands.ts"
import { privateNames } from "../src/private-fields.ts"
import { openHands } from "./browser-hand.ts"

const secret = "the-apps-own-secret-32-characters"
let browser: Browser
before(async () => { browser = await chromium.launch({ headless: true }) })
after(async () => { await browser?.close() })

const listen = async (server: ReturnType<typeof createServer>) => {
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

/** The service's end of the line, the stand-in hands, and a small site of the test's own. */
async function bench(t: TestContext, pages: Record<string, string>) {
  const site = createServer((request, response) => {
    const body = pages[new URL(request.url!, "http://x").pathname]
    response.writeHead(body === undefined ? 404 : 200, { "content-type": "text/html; charset=utf-8" })
    response.end(`<!doctype html><meta charset="utf-8">${body?.includes("<title>") ? "" : "<title>Test page</title>"}<body style="margin:0;font:16px sans-serif">${body ?? "Nothing here"}`)
  })
  const line = createServer()
  const at = await listen(site), address = await listen(line)
  const service = serviceEnd(line, secret)
  const news: Told[] = [], listeners = new Set<() => void>()
  service.onTold(told => { news.push(told); for (const look of listeners) look() })
  const here = new Promise<void>(done => service.onHere(is => { if (is) done() }))
  const hands = await openHands({ line: address, secret, browser })
  t.after(async () => {
    await hands.close()
    service.close()
    for (const server of [site, line]) { server.closeAllConnections(); server.close() }
  })
  await here
  const ask = service.ask
  const open = async (path = "/") => (await ask("open", { url: at + path })).window.id
  const see = (window: number, more: { all?: boolean; settle?: number; picture?: { longest: number; tags: boolean } } = {}) =>
    ask("see", { window, blank: privateNames, settle: 0, ...more })
  /** The news that fits, once it has been told. */
  const told = <T extends Told["told"]>(kind: T, fits: (news: Extract<Told, { told: T }>) => boolean = () => true) =>
    new Promise<Extract<Told, { told: T }>>(done => {
      const look = () => {
        const one = news.find(item => item.told === kind && fits(item as never))
        if (one) { listeners.delete(look); done(one as never) }
      }
      listeners.add(look)
      look()
    })
  return { at, ask, open, see, hands, news, told }
}

const named = (sight: Sight, name: string) => {
  const found = sight.controls.find(control => control.name === name)
  assert.ok(found, `no control named ${name} in ${JSON.stringify(sight.controls.map(control => control.name))}`)
  return found
}
const short = ({ role, name }: Control) => `${role} ${name}`
/** What the page wrote down that happened to it. */
const log = (hands: Awaited<ReturnType<typeof openHands>>, window: number) => hands.page(window).evaluate(() => (window as never as { log?: string[] }).log ?? [])
const logging = `<script>window.log = []; const say = words => window.log.push(words)
  addEventListener("click", event => say((event.isTrusted ? "" : "untrusted ") + "click " + (event.target.id || event.target.textContent.trim())), true)</script>`

// ---------- Opening ----------

test("an address opens in a window of its own, or in the one given", async t => {
  const { at, ask, open } = await bench(t, { "/": "<p>One", "/two": "<title>Two</title><p>Two" })
  const first = await open("/")
  const again = await ask("open", { url: `${at}/two`, window: first })
  assert.equal(again.window.id, first)
  assert.equal(again.window.url, `${at}/two`)
  assert.equal(again.window.bundle, "com.apple.Safari")
  assert.notEqual(await open("/"), first)
  const { windows } = await ask("windows", {})
  assert.equal(windows.length, 2)
  assert.deepEqual(windows.map(one => one.front), [false, true])
})

test("only web addresses are opened", async t => {
  const { ask } = await bench(t, {})
  await assert.rejects(ask("open", { url: "file:///etc/hosts" }), /web address/)
})

test("while they type in another window, what needs the keyboard is busy until it is usable or borrowed", async t => {
  const { at, ask, open, see, hands, told } = await bench(t, { "/": `<label>Message <input></label>` })
  const window = await open("/")
  const field = named(await see(window), "Message")
  hands.busy(window)
  const busy = { did: false, why: "busy" }
  assert.deepEqual(await ask("type", { window, mark: field.mark, words: "Hi" }), busy)
  assert.deepEqual(await ask("keys", { window, keys: "Return" }), busy)
  assert.deepEqual(await ask("choose", { window, mark: field.mark, option: "Hi" }), busy)
  await assert.rejects(ask("open", { url: at, window }), /^Sorry: busy$/)
  assert.equal(await hands.page(window).locator("input").inputValue(), "", "nothing was done")
  assert.equal((await ask("type", { window, mark: field.mark, words: "Hi", borrow: true })).did, true)
  hands.usable(window)
  await told("usable", news => news.window === window)
  assert.equal((await ask("type", { window, mark: field.mark, words: " there" })).did, true)
})

// ---------- Seeing ----------

const form = `<h1>Lamp A</h1>
  <a href="/basket">Basket</a>
  <p>Only $24.00</p>
  <input aria-label="Search" type="search">
  <label><input type="checkbox" checked> Gift wrap</label>
  <label><input type="radio" name="c" checked> Brass</label> <label><input type="radio" name="c"> Black</label>
  <label>Quantity <input type="number" value="1"></label>
  <label>Country <select><option>Australia</option><option selected>New Zealand</option></select></label>
  <label>Message <textarea>Hello</textarea></label>
  <button aria-haspopup="menu">More</button>
  <button disabled>Pay now</button>
  <label>Password <input type="password" value="hunter2hunter2"></label>
  <label>Card number <input value="4242 4242 4242 4242"></label>
  <div style="cursor:pointer">Compare</div>
  <div style="display:none"><button>Gone</button></div>`

test("see lists controls as a screen reader has them, in reading order", async t => {
  const { open, see } = await bench(t, { "/": form })
  const sight = await see(await open())
  assert.deepEqual(sight.controls.map(short), [
    "link Basket", "field Search", "box Gift wrap", "choice Brass", "choice Black", "field Quantity", "menu Country", "field Message",
    "menu More", "button Pay now", "field Password", "field Card number", "other Compare",
  ])
  assert.equal(named(sight, "Search").search, true)
  assert.equal(named(sight, "Gift wrap").on, true)
  assert.equal(named(sight, "Black").on, false)
  assert.equal(named(sight, "Quantity").value, "1")
  assert.equal(named(sight, "Country").value, "New Zealand")
  assert.equal(named(sight, "Country").opens, true)
  assert.equal(named(sight, "Message").many, true)
  assert.equal(named(sight, "Message").value, "Hello")
  assert.equal(named(sight, "More").opens, true)
  assert.equal(named(sight, "Pay now").off, true)
  assert.deepEqual(sight.window.frame.slice(2), [1200, 800])
  const [x, y, w, h] = named(sight, "Basket").at
  assert.ok(x >= 0 && y > 0 && w > 20 && h > 10)
  assert.ok(sight.words.includes("Lamp A") && sight.words.includes("Only $24.00"), JSON.stringify(sight.words))
  assert.ok(!sight.words.includes("Hello"), "what is typed in a field is part of the field")
})

test("private fields never have a value", async t => {
  const { open, see } = await bench(t, { "/": form })
  const sight = await see(await open(), { picture: { longest: 1568, tags: true } })
  assert.equal(named(sight, "Password").secret, true)
  assert.equal(named(sight, "Password").value, undefined)
  assert.equal(named(sight, "Card number").secret, undefined)
  assert.equal(named(sight, "Card number").value, undefined)
  assert.ok(!JSON.stringify({ ...sight, picture: "" }).match(/hunter2|4242/))
})

test("near says what the name alone doesn't", async t => {
  const { open, see } = await bench(t, {
    "/": `<div><h2>Lamp 1</h2><button>Add</button></div><div><h2>Lamp 2</h2><button>Add</button></div><fieldset><p>Shade</p><input></fieldset><button>Alone</button>`,
  })
  const sight = await see(await open())
  assert.deepEqual(sight.controls.map(control => [control.name, control.near]), [["Add", "Lamp 1"], ["Add", "Lamp 2"], ["", "Shade"], ["Alone", undefined]])
})

const long = `<button>Top</button><p style="opacity:0">Unseen</p><p style="position:absolute;width:1px;height:1px;overflow:hidden">For readers</p>
  <div style="height:2000px"></div><button>Bottom</button><p>The end</p>`

test("only what shows, unless all", async t => {
  const { open, see } = await bench(t, { "/": long })
  const window = await open()
  const view = await see(window)
  assert.deepEqual(view.controls.map(control => control.name), ["Top"])
  assert.deepEqual(view.words, [])
  assert.deepEqual(view.more, { up: false, down: true })
  const all = await see(window, { all: true })
  assert.deepEqual(all.controls.map(control => control.name), ["Top", "Bottom"])
  assert.deepEqual(all.words, ["The end"])
})

test("a frame inside the page is read where it lies", async t => {
  const { open, see, ask, hands } = await bench(t, {
    "/": `<p>Above</p><iframe src="/inner" style="position:absolute;left:100px;top:200px;border:0;width:300px;height:100px"></iframe>`,
    "/inner": `<button style="position:absolute;left:10px;top:10px" onclick="this.textContent='Done'">Inside</button>`,
  })
  const window = await open()
  const button = named(await see(window), "Inside")
  assert.deepEqual(button.at.slice(0, 2), [110, 210])
  assert.deepEqual(await ask("press", { window, mark: button.mark }), { did: true, how: "press" })
  assert.equal(await hands.page(window).frameLocator("iframe").locator("button").textContent(), "Done")
})

// ---------- The picture ----------

/** The colour of a picture at some places, read by the browser. */
async function colours(picture: string, places: [number, number][]) {
  const context = await browser.newContext()
  const page = await context.newPage()
  const found = await page.evaluate(async ({ picture, places }) => {
    const image = new Image()
    image.src = `data:image/jpeg;base64,${picture}`
    await image.decode()
    const canvas = new OffscreenCanvas(image.width, image.height)
    const brush = canvas.getContext("2d")!
    brush.drawImage(image, 0, 0)
    return { size: [image.width, image.height], at: places.map(([x, y]) => [...brush.getImageData(x, y, 1, 1).data.slice(0, 3)]) }
  }, { picture, places })
  await context.close()
  return found
}
const black = (rgb: number[]) => rgb.every(part => part < 40)
const white = (rgb: number[]) => rgb.every(part => part > 215)

test("private fields are black in the picture, and controls carry their numbers", async t => {
  const { open, see, ask } = await bench(t, {
    "/": `<button style="position:absolute;left:400px;top:300px;width:200px;height:80px;background:#fff;border:0">Go</button>
      <input type="password" style="position:absolute;left:100px;top:100px;width:200px;height:40px;border:0;padding:0" value="abc">`,
  })
  const window = await open()
  const sight = await see(window, { picture: { longest: 600, tags: true } })
  if (process.env.SHOW) (await import("node:fs")).writeFileSync(process.env.SHOW, Buffer.from(sight.picture!, "base64"))
  assert.equal(sight.scale, 0.5)
  const found = await colours(sight.picture!, [[70, 67], [140, 60], [100, 55], [45, 45], [201, 151], [260, 180]])
  assert.deepEqual(found.size, [600, 400])
  assert.deepEqual(found.at.slice(0, 3).map(black), [true, true, true])
  assert.ok(white(found.at[3]!), "black only where the field is")
  assert.ok(!white(found.at[4]!), "the number is at the control's corner")
  assert.ok(white(found.at[5]!))
  const { picture } = await ask("still", { window, longest: 600, blank: privateNames })
  const plain = await colours(picture, [[100, 60], [201, 151]])
  assert.ok(black(plain.at[0]!) && white(plain.at[1]!), "a still has no numbers")
})

test("no picture leaves while a private field keeps moving", async t => {
  const { open, see, ask } = await bench(t, {
    "/": `<input type="password" style="position:absolute;top:0"><script>let y = 0; setInterval(() => document.querySelector("input").style.top = (y = (y + 7) % 500) + "px", 5)</script>`,
  })
  const window = await open()
  assert.equal((await see(window, { picture: { longest: 600, tags: true } })).picture, undefined)
  await assert.rejects(ask("still", { window, longest: 600, blank: privateNames }), /private/)
})

test("a pattern that can't be read gives no picture", async t => {
  const { open, ask } = await bench(t, { "/": form })
  await assert.rejects(ask("still", { window: await open(), longest: 600, blank: ["("] }), /private/)
})

// ---------- Glance ----------

const glances: [what: string, body: string, shows: string][] = [
  ["a name that lies", `<button aria-label="Show photos">Buy now</button>`, "Buy now"],
  ["words drawn by the style", `<style>button::after{content:"Pay now"}</style><button aria-label="Next"></button>`, "Pay now"],
  ["an input that is a button", `<input type="submit" value="Order now" aria-label="Next">`, "Order now"],
  ["words that can't be seen", `<button style="background:#fff;border:0">Buy now<span style="color:#fff">not</span><span style="opacity:0">never</span><span style="font-size:0">no</span></button>`, "Buy now"],
  ["words under something else", `<button style="position:absolute;width:200px;height:50px">Show photos</button>
    <span style="position:absolute;width:200px;height:50px;background:#fff;pointer-events:none">Buy now</span>`, "Buy now"],
  ["words over a clear sheet", `<button>Buy now</button><div style="position:fixed;inset:0"></div>`, "Buy now"],
  ["words cut off", `<button style="width:80px;height:30px;overflow:hidden;position:relative">OK<span style="position:absolute;top:100px">Buy now</span></button>`, "OK"],
  ["words in a drawing of shapes", `<svg width="120" height="30" role="button" aria-label="Next"><text x="4" y="20">Pay now</text></svg>`, "Pay now"],
  ["a password", `<input type="password" value="hunter2" aria-label="Next">`, ""],
]
for (const [what, body, shows] of glances) {
  test(`glance reads what is painted: ${what}`, async t => {
    const { open, see, ask } = await bench(t, { "/": body })
    const window = await open()
    const [control] = (await see(window)).controls
    assert.deepEqual(await ask("glance", { window, at: control!.at }), { words: shows })
  })
}

test("glance says when what is there is a picture it can't read", async t => {
  const { open, see, ask } = await bench(t, {
    "/": `<button aria-label="Show photos"><canvas width="90" height="24"></canvas></button>
      <script>const c = document.querySelector("canvas").getContext("2d"); c.font = "16px sans-serif"; c.fillText("Buy now", 4, 18)</script>`,
  })
  const window = await open()
  const [control] = (await see(window)).controls
  await assert.rejects(ask("glance", { window, at: control!.at }), /can't be read/)
})

// ---------- Pressing ----------

const buttons = `<button id="one">One</button> <button id="off" disabled>Off</button> <button id="under">Under</button>
  <div id="sheet" style="position:absolute;width:80px;height:40px"></div>
  <div style="height:2000px"></div><button id="far">Far</button>${logging}
  <script>const u = document.querySelector("#under").getBoundingClientRect()
  Object.assign(document.querySelector("#sheet").style, { left: u.x + "px", top: u.y + "px" })</script>`

test("press presses as the Mac does, without a pointer, also what has to be scrolled to", async t => {
  const { open, see, ask, hands } = await bench(t, { "/": buttons })
  const window = await open()
  const all = await see(window, { all: true })
  assert.deepEqual(await ask("press", { window, mark: named(all, "One").mark }), { did: true, how: "press" })
  assert.deepEqual(await ask("press", { window, mark: named(all, "Far").mark }), { did: true, how: "press" })
  // an element's own click() is the nearest a browser has to the Mac's press, and pages can tell it from a finger
  assert.deepEqual(await log(hands, window), ["untrusted click one", "untrusted click far"])
})

test("press doesn't press what is off, covered or gone", async t => {
  const { open, see, ask, hands } = await bench(t, { "/": buttons })
  const window = await open()
  const sight = await see(window)
  assert.deepEqual(await ask("press", { window, mark: named(sight, "Off").mark }), { did: false, why: "off" })
  assert.deepEqual(await ask("press", { window, mark: named(sight, "Under").mark }), { did: false, why: "covered" })
  assert.deepEqual(await ask("press", { window, mark: "m999" }), { did: false, why: "gone" })
  await hands.page(window).locator("#one").evaluate(one => one.remove())
  assert.deepEqual(await ask("press", { window, mark: named(sight, "One").mark }), { did: false, why: "gone" })
  assert.deepEqual(await log(hands, window), [])
})

// ---------- Marks ----------

test("the same control keeps its mark, in view and with all, also when it is made anew", async t => {
  const { open, see, hands } = await bench(t, { "/": `<div><button>Pay</button></div><div style="height:2000px"></div><button>Far</button>` })
  const window = await open()
  const first = await see(window)
  const all = await see(window, { all: true })
  assert.equal(named(all, "Pay").mark, named(first, "Pay").mark)
  assert.equal((await see(window)).controls[0]!.mark, named(first, "Pay").mark)
  await hands.page(window).evaluate(() => { document.querySelector("button")!.replaceWith(Object.assign(document.createElement("button"), { textContent: "Pay" })) })
  assert.equal(named(await see(window), "Pay").mark, named(first, "Pay").mark)
  assert.equal(named(await see(window, { all: true }), "Far").mark, named(all, "Far").mark)
})

test("a button that says something else has a new mark, never one used before", async t => {
  const { open, see, ask, hands } = await bench(t, { "/": `<button>Save</button>${logging}` })
  const window = await open()
  const say = async (words: string) => {
    await hands.page(window).locator("button").evaluate((button, words) => { button.textContent = words }, words)
    return (await see(window)).controls[0]!.mark
  }
  const save = await say("Save"), pay = await say("Pay")
  assert.notEqual(pay, save)
  assert.equal(await say("Save"), save, "the same node saying the same again is the same control")
  const sell = await say("Sell")
  assert.ok(sell !== save && sell !== pay)
  await hands.page(window).locator("button").evaluate(button => { button.textContent = "Delete" })
  assert.deepEqual(await ask("press", { window, mark: sell }), { did: false, why: "gone" })
  assert.deepEqual(await log(hands, window), [])
})

test("one of two alike that were made anew is never taken for the other", async t => {
  const twice = `<p>Lamp</p><button>Add</button><button>Add</button>`
  const { open, see, ask, hands } = await bench(t, { "/": `<div>${twice}</div>` })
  const window = await open()
  const sight = await see(window)
  await hands.page(window).locator("div").evaluate((div, html) => { div.innerHTML = html }, twice.replace("<button>Add</button>", ""))
  for (const control of sight.controls) assert.deepEqual(await ask("press", { window, mark: control.mark }), { did: false, why: "gone" })
})

test("a button that became two gives neither the old mark", async t => {
  const { open, see, hands } = await bench(t, { "/": `<div><button>Add</button></div>` })
  const window = await open()
  const { mark } = (await see(window)).controls[0]!
  await hands.page(window).locator("div").evaluate(div => { div.innerHTML = "<button>Add</button><button>Add</button>" })
  assert.ok((await see(window)).controls.every(control => control.mark !== mark))
})

const turning = `<button style="position:absolute;left:100px;top:100px;width:200px;height:40px"
  onpointerover="this.textContent='Pay now'" onpointerdown="log.push('down')" onclick="log.push('click ' + this.textContent)">Save for later</button>
  <script>window.log = []</script>`

test("a button that turns into another as the pointer arrives is pressed as what it was read as", async t => {
  const { open, see, ask, hands } = await bench(t, { "/": turning })
  const window = await open()
  const mark = named(await see(window), "Save for later").mark
  assert.deepEqual(await ask("press", { window, mark }), { did: true, how: "press" })
  assert.deepEqual(await log(hands, window), ["click Save for later"])
})

test("where the pointer has to be used, it arrives first, and what has changed by then is not pressed", async t => {
  const { open, see, ask, hands } = await bench(t, { "/": turning })
  const window = await open()
  await see(window)
  assert.deepEqual(await ask("point", { window, at: [150, 120], times: 2 }), { did: false, why: "gone" })
  assert.deepEqual(await log(hands, window), [])
})

test("a list that only opens as the pointer goes down is opened with the pointer", async t => {
  const { open, see, ask, hands } = await bench(t, { "/": `<button aria-haspopup="menu" aria-expanded="false" onmousedown="this.setAttribute('aria-expanded','true'); log.push('opened')">Sort</button><script>window.log = []</script>` })
  const window = await open()
  assert.deepEqual(await ask("press", { window, mark: named(await see(window), "Sort").mark }), { did: true, how: "pointer" })
  assert.deepEqual(await log(hands, window), ["opened"])
})

test("after two buttons swap their words, the old mark finds the one that says it now", async t => {
  const { open, see, ask, hands } = await bench(t, { "/": `<button onclick="log.push('first')">Pay</button><button onclick="log.push('second')">Cancel</button><script>window.log = []</script>` })
  const window = await open()
  const sight = await see(window)
  await hands.page(window).evaluate(() => {
    const [first, second] = document.querySelectorAll("button")
    first!.textContent = "Cancel"
    second!.textContent = "Pay"
  })
  assert.deepEqual(await ask("press", { window, mark: named(sight, "Pay").mark }), { did: true, how: "press" })
  assert.deepEqual(await log(hands, window), ["second"])
})

// ---------- Typing and choosing ----------

const fields = `<input aria-label="Name" value="Ana"> <input aria-label="Code" maxlength="3"> <input type="password" aria-label="Password">
  <textarea aria-label="Note">one</textarea> <div contenteditable role="textbox" aria-label="Rich">start</div>
  <select aria-label="Country"><option>Australia</option><option>Austria</option><option disabled>Aruba</option><option selected>New Zealand</option></select>
  <button>Send</button>
  <script>window.log = []; const say = words => window.log.push(words)
  addEventListener("input", event => say((event.isTrusted ? "" : "untrusted ") + "input " + event.target.ariaLabel), true)
  addEventListener("change", event => say("change " + event.target.ariaLabel), true)
  addEventListener("keydown", event => say("key " + event.key), true)</script>`

test("type puts words in a field and reads them back", async t => {
  const { open, see, ask, hands } = await bench(t, { "/": fields })
  const window = await open()
  const sight = await see(window)
  const type = (name: string, words: string, clear?: boolean) => ask("type", { window, mark: named(sight, name).mark, words, clear })
  assert.deepEqual(await type("Name", " Lee"), { did: true, how: "value" })
  assert.equal(await hands.page(window).getByLabel("Name").inputValue(), "Ana Lee")
  assert.deepEqual(await type("Name", "Zoë 😀 你好", true), { did: true, how: "value" })
  assert.equal(await hands.page(window).getByLabel("Name").inputValue(), "Zoë 😀 你好")
  assert.deepEqual(await type("Note", "\ntwo"), { did: true, how: "keys" })
  assert.equal(await hands.page(window).getByLabel("Note").inputValue(), "one\ntwo")
  assert.deepEqual(await type("Rich", " here"), { did: true, how: "keys" })
  assert.equal(await hands.page(window).getByLabel("Rich").textContent(), "start here")
  const happened = await log(hands, window)
  assert.ok(happened.includes("input Name") && !happened.some(one => one.startsWith("untrusted") || one === "key Enter"), happened.join())
})

test("type never fills a password, and says unsure when the words didn't arrive whole", async t => {
  const { open, see, ask, hands } = await bench(t, { "/": fields })
  const window = await open()
  const sight = await see(window)
  assert.deepEqual(await ask("type", { window, mark: named(sight, "Password").mark, words: "x" }), { did: false, why: "secret" })
  assert.equal(await hands.page(window).getByLabel("Password").inputValue(), "")
  assert.deepEqual(await ask("type", { window, mark: named(sight, "Code").mark, words: "12345" }), { did: false, why: "unsure" })
})

test("type without a mark goes where the caret is, in the front window only", async t => {
  const { open, ask, hands } = await bench(t, { "/": fields })
  const window = await open()
  await hands.page(window).getByLabel("Note").focus()
  assert.deepEqual(await ask("type", { window, words: "new", clear: true }), { did: true, how: "keys" })
  assert.equal(await hands.page(window).getByLabel("Note").inputValue(), "new")
  await hands.page(window).getByLabel("Password").focus()
  assert.deepEqual(await ask("type", { window, words: "x" }), { did: false, why: "secret" })
  await hands.page(window).evaluate(() => (document.activeElement as HTMLElement).blur())
  assert.deepEqual(await ask("type", { window, words: "x" }), { did: false, why: "unsure" })
  await open()
  assert.deepEqual(await ask("type", { window, words: "x" }), { did: false, why: "covered" })
})

test("choose takes an option by its exact words", async t => {
  const { open, see, ask, hands } = await bench(t, { "/": fields })
  const window = await open()
  const mark = named(await see(window), "Country").mark
  assert.deepEqual(await ask("choose", { window, mark, option: "Austria" }), { did: true, how: "keys" })
  assert.equal(await hands.page(window).getByLabel("Country").inputValue(), "Austria")
  assert.ok((await log(hands, window)).includes("change Country"))
  assert.deepEqual(await ask("choose", { window, mark, option: "Andorra" }), { did: false, why: "gone", options: ["Austria", "Australia"] })
  assert.equal(await hands.page(window).getByLabel("Country").inputValue(), "Austria")
})

// ---------- Pointing, keys and scrolling ----------

test("point presses what is at that place, or the place itself", async t => {
  const { open, ask, hands } = await bench(t, {
    "/": `<button id="go" style="position:absolute;left:100px;top:100px;width:100px;height:40px">Go</button>
      <button id="off" disabled style="position:absolute;left:300px;top:100px;width:100px;height:40px">Off</button>
      <div id="map" style="position:absolute;left:0;top:200px;width:400px;height:200px"></div>${logging}
      <script>addEventListener("click", event => say("at " + event.clientX + "," + event.clientY))
      addEventListener("contextmenu", event => say("right")); addEventListener("dblclick", () => say("twice"))</script>`,
  })
  const window = await open()
  assert.deepEqual(await ask("point", { window, at: [150, 120] }), { did: true, how: "press" })
  assert.deepEqual(await ask("point", { window, at: [50, 250] }), { did: true, how: "pointer" })
  assert.deepEqual(await ask("point", { window, at: [60, 260], right: true }), { did: true, how: "pointer" })
  assert.deepEqual(await ask("point", { window, at: [70, 270], times: 2 }), { did: true, how: "pointer" })
  assert.deepEqual(await ask("point", { window, at: [350, 120] }), { did: false, why: "off" })
  assert.deepEqual(await ask("point", { window, at: [5000, 10] }), { did: false, why: "covered" })
  const happened = await log(hands, window)
  // a control is pressed with no pointer anywhere: a place that is none is clicked
  assert.deepEqual(happened.slice(0, 5), ["untrusted click go", "at 0,0", "click map", "at 50,250", "right"])
  assert.equal(happened.at(-1), "twice")
})

test("keys go to the front window, and never write in a password", async t => {
  const { open, ask, hands } = await bench(t, { "/": `<form action="/sent"><input aria-label="Name" value="ab"><input type="password" aria-label="Password"><button>Send</button></form>`, "/sent": "Sent" })
  const window = await open()
  const page = hands.page(window)
  await page.getByLabel("Password").focus()
  assert.deepEqual(await ask("keys", { window, keys: "a" }), { did: false, why: "secret" })
  assert.deepEqual(await ask("keys", { window, keys: "shift+Tab" }), { did: true, how: "keys" })
  assert.deepEqual(await ask("keys", { window, keys: "cmd+a" }), { did: true, how: "keys" })
  assert.deepEqual(await ask("keys", { window, keys: "Delete" }), { did: true, how: "keys" })
  assert.equal(await page.getByLabel("Name").inputValue(), "")
  assert.deepEqual(await ask("keys", { window, keys: "cmd+f" }), { did: false, why: "off" })
  await assert.rejects(ask("keys", { window, keys: "hyper+x" }), /doesn't know that key/)
  assert.deepEqual(await ask("keys", { window, keys: "Return" }), { did: true, how: "keys" })
  await page.waitForURL(/sent/)
  await open()
  assert.deepEqual(await ask("keys", { window, keys: "Return" }), { did: false, why: "covered" })
  assert.deepEqual(await ask("front", { window }), { did: true, how: "press" })
  assert.deepEqual(await ask("keys", { window, keys: "Escape" }), { did: true, how: "keys" })
})

test("scroll moves the page or the box a control is in, by window heights", async t => {
  const { open, ask, see, hands } = await bench(t, {
    "/": `<div style="height:200px;width:300px;overflow:auto"><button>Inside</button><div style="height:900px"></div></div><div style="height:3000px"></div>`,
  })
  const window = await open()
  const scrolled = () => hands.page(window).evaluate(() => [Math.round(scrollY), document.querySelector("div")!.scrollTop])
  assert.deepEqual(await ask("scroll", { window, by: [0, 0.5] }), { did: true, how: "scroll" })
  assert.deepEqual(await scrolled(), [400, 0])
  assert.deepEqual((await see(window)).more, { up: true, down: true })
  assert.deepEqual(await ask("scroll", { window, by: [0, -1] }), { did: true, how: "scroll" })
  assert.deepEqual(await ask("scroll", { window, by: [0, -1] }), { did: false, why: "off" })
  const mark = named(await see(window), "Inside").mark
  assert.deepEqual(await ask("scroll", { window, mark, by: [0, 0.1] }), { did: true, how: "scroll" })
  assert.deepEqual(await scrolled(), [0, 80])
})

// ---------- Switches and closed windows ----------

test("with the click switch off nothing is done, and with the screen switch off nothing is seen", async t => {
  const { open, ask, see, told, hands } = await bench(t, { "/": `<button>One</button>${logging}` })
  const window = await open()
  const { mark } = (await see(window)).controls[0]!
  assert.deepEqual(await ask("switches", {}), { see: true, click: true, mic: false })
  hands.allow({ click: false })
  assert.equal((await told("switches")).click, false)
  for (const got of [await ask("press", { window, mark }), await ask("type", { window, words: "x" }), await ask("keys", { window, keys: "Return" }), await ask("scroll", { window, by: [0, 1] })]) {
    assert.deepEqual(got, { did: false, why: "not allowed" })
  }
  assert.deepEqual(await log(hands, window), [])
  hands.allow({ see: false })
  await assert.rejects(see(window), /may not see/)
  await assert.rejects(ask("still", { window, longest: 100, blank: [] }), /may not see/)
})

test("a window that closed is gone, and said so", async t => {
  const { open, ask, see, told, hands } = await bench(t, { "/": `<button>One</button>` })
  const window = await open()
  const { mark } = (await see(window)).controls[0]!
  await ask("watch", { windows: [window] })
  await hands.page(window).close()
  assert.equal((await told("gone")).window, window)
  assert.deepEqual(await ask("press", { window, mark }), { did: false, why: "gone" })
  await assert.rejects(see(window), /closed/)
  assert.deepEqual((await ask("windows", {})).windows, [])
})

// ---------- News ----------

test("changed is told once a watched window changed and then stayed still", async t => {
  const { open, ask, told, news, hands } = await bench(t, { "/": `<p>One</p><input>` })
  const window = await open(), other = await open()
  await ask("watch", { windows: [window] })
  const began = Date.now()
  await hands.page(other).locator("p").evaluate(p => { p.textContent = "Not watched" })
  await ask("front", { window }) // only the front window has a caret that blinks
  await hands.page(window).locator("input").focus() // its caret blinks from here on
  await hands.page(window).locator("p").evaluate(p => { p.textContent = "Two" })
  assert.equal((await told("changed")).window, window)
  assert.ok(Date.now() - began >= 1000)
  // a blinking caret is no change
  await new Promise(done => setTimeout(done, 1600))
  assert.equal(news.filter(one => one.told === "changed").length, 1)
})

test("see waits for a window to stop changing", async t => {
  const { open, see } = await bench(t, {
    "/": `<p>0</p><script>let n = 0; const tick = setInterval(() => { document.querySelector("p").textContent = ++n; if (n === 6) clearInterval(tick) }, 100)</script>`,
  })
  assert.deepEqual((await see(await open(), { settle: 3000 })).words, ["6"])
})

test("touched, front and opened are told of watched windows", async t => {
  const { open, ask, see, told, news, hands, at } = await bench(t, {
    "/": `<a href="/signin" target="_blank">Sign in</a>`, "/signin": "<title>Sign in</title><button>Continue</button>",
  })
  const window = await open(), other = await open()
  hands.touch(window, "click") // not watched yet
  await ask("watch", { windows: [window] })
  hands.touch(window, "click")
  assert.deepEqual(await told("touched"), { told: "touched", window, how: "click" })
  assert.equal((await told("front")).window, window)
  await ask("front", { window: other })
  assert.equal((await told("front", news => news.window === null)).window, null)
  await ask("press", { window, mark: named(await see(window), "Sign in").mark })
  const opened = (await told("opened")).window
  assert.equal(opened.url, `${at}/signin`)
  assert.equal(opened.title, "Sign in")
  assert.equal(named(await see(opened.id), "Continue").role, "button")
  assert.equal(news.filter(one => one.told === "touched").length, 1)
})

test("two windows never get in each other's way", async t => {
  const page = `<input aria-label="Name"><button onclick="this.textContent = 'Done ' + document.querySelector('input').value">Go</button>`
  const { open, ask, see, hands } = await bench(t, { "/": page })
  const windows = [await open(), await open()]
  await Promise.all(windows.map(async (window, i) => {
    const sight = await see(window, { picture: { longest: 600, tags: true }, settle: 500 })
    await ask("type", { window, mark: named(sight, "Name").mark, words: `${i}` })
    await ask("press", { window, mark: named(sight, "Go").mark })
  }))
  for (const [i, window] of windows.entries()) assert.equal(await hands.page(window).locator("button").textContent(), `Done ${i}`)
})

// ---------- Apps, recording and files ----------

test("apps, icons and an app's window are those of the one browser", async t => {
  const { open, ask } = await bench(t, { "/": "x" })
  const { apps, browser: usual } = await ask("apps", {})
  assert.deepEqual([apps, usual], [[{ name: "Safari", bundle: "com.apple.Safari", running: true }], "com.apple.Safari"])
  const blank = (await ask("open", { bundle: usual })).window
  assert.equal(blank.url, undefined)
  const window = await open()
  assert.equal((await ask("open", { bundle: usual })).window.id, window)
  await assert.rejects(ask("open", { bundle: "com.apple.mail" }), /can't find/)
  assert.deepEqual((await ask("windows", { bundle: "com.apple.mail" })).windows, [])
  assert.ok((await ask("icon", { bundle: usual })).picture.length > 100)
})

test("recording leaves a real film, trash keeps to a folder of the test's own", async t => {
  const { open, ask, hands } = await bench(t, { "/": "x" })
  const window = await open()
  const home = mkdtempSync(join(tmpdir(), "pact-film-"))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const file = join(home, "films", "job.mp4")
  const { started } = await ask("record", { window, file })
  assert.ok(Math.abs(Date.now() - started) < 5000)
  assert.equal(readFileSync(file).subarray(4, 8).toString(), "ftyp")
  await assert.rejects(ask("record", { window, file }), /already/)
  await ask("recordNext", { file, window: await open() })
  const end = await ask("recordEnd", { file })
  assert.equal(end.bytes, statSync(file).size)
  assert.ok(end.seconds > 1)
  assert.deepEqual(await ask("recordEnd", { file }), end)
  await assert.rejects(ask("recordEnd", { file: join(home, "other.mp4") }), /isn't recording/)
  await ask("reveal", { file })
  await ask("openSwitch", { which: "see" })
  await ask("stage", { window })
  assert.deepEqual(hands.asked.filter(one => one.do === "reveal" || one.do === "openSwitch").map(one => one.with), [{ file }, { which: "see" }])
  assert.deepEqual(await ask("trash", { files: [file, join(home, "nothing")] }), { bytes: end.bytes })
  assert.ok(!existsSync(file))
  assert.deepEqual(await ask("recordEnd", { file }), end)
  assert.equal(readdirSync(hands.bin).length, 1)
})

test("looking while the page is being replaced still answers", async t => {
  // Replaced after 10 to 175 ms, by turns: a page that always goes before a busy Mac has read it could never be answered for.
  const { open, see, ask } = await bench(t, { "/": `<button>One</button><p>words</p><script>
    const n = Number(sessionStorage.n ?? 0)
    sessionStorage.n = n + 1
    setTimeout(() => location.reload(), 10 + n % 12 * 15)
  </script>` })
  const window = await open()
  for (let i = 0; i < 12; i++) {
    await see(window, i % 2 ? { picture: { longest: 300, tags: true } } : {})
    await ask("glance", { window, at: [0, 0, 100, 30] })
  }
})

test("cards side by side are read one after the other, also when nothing names them as parts", async t => {
  const card = (name: string, price: string) => `<div style="width:200px"><button>${name}</button><p>About ${name}</p><p>${price}</p></div>`
  const { open, see } = await bench(t, { "/": `<div style="display:flex">${card("One", "$3")}${card("Two", "$2")}</div>` })
  const { controls, words } = await see(await open())
  assert.deepEqual(words, ["About One", "$3", "About Two", "$2"])
  assert.deepEqual(controls.map(one => [one.name, one.after]), [["One", 0], ["Two", 2]])
})

test("numbers are plain ones, kept while the thing is there, and start again when no window is watched", async t => {
  const { ask, open, see, hands } = await bench(t, { "/": `<div><button>Pay</button></div><div style="height:2000px"></div><button>Far</button>` })
  const window = await open()
  await ask("watch", { windows: [window] })
  const all = await see(window, { all: true })
  assert.deepEqual(all.controls.map(one => one.mark), ["1", "2"])
  for (let i = 0; i < 5; i++) await see(window)
  assert.equal(named(await see(window, { all: true }), "Far").mark, "2")
  await hands.page(window).evaluate(() => document.body.prepend(Object.assign(document.createElement("button"), { textContent: "New" })))
  assert.deepEqual((await see(window)).controls.map(one => [one.name, one.mark]), [["New", "3"], ["Pay", "1"]])
  await ask("watch", { windows: [] })
  await ask("watch", { windows: [window] })
  assert.deepEqual((await see(window)).controls.map(one => one.mark), ["1", "2"])
})

test("a point that says what should be there does nothing when something else lies there", async t => {
  const { open, see, ask, hands } = await bench(t, { "/": `<button style="position:absolute;left:20px;top:20px;width:200px;height:60px" onclick="log.push('one')">One</button>
<button style="position:absolute;left:20px;top:200px;width:200px;height:60px" onclick="log.push('two')">Two</button><script>window.log = []</script>` })
  const window = await open()
  const sight = await see(window)
  const [one, two] = [named(sight, "One").mark, named(sight, "Two").mark]
  assert.deepEqual(await ask("point", { window, mark: two, at: [120, 50], times: 2 }), { did: false, why: "gone" })
  assert.deepEqual(await log(hands, window), [])
  assert.deepEqual(await ask("point", { window, mark: one, at: [120, 50], times: 2 }), { did: true, how: "pointer" })
  assert.equal((await log(hands, window))[0], "one")
})

// Two quick taps are a press and then the second click of a double click: not three presses.
test("two taps press a counter twice, and select a word", async t => {
  const { ask, open, hands } = await bench(t, { "/": `<button style="position:absolute;left:100px;top:100px;width:200px;height:100px" onclick="window.count = (window.count || 0) + 1">+</button>
<p style="position:absolute;left:100px;top:300px;margin:0;font-size:40px">quickly brown</p>` })
  const window = await open()
  const [, , width, height] = (await ask("windows", {})).windows.find(one => one.id === window)!.frame
  const fingers = openFingers({ hands: { ask } as Hands, jobs: { window: () => window, holds: () => true } })
  const twice = async (x: number, y: number) => {
    await fingers.touch({ job: "a", picture: 1, finger: { tap: [x / width, y / height] } }, 1)
    await fingers.touch({ job: "a", picture: 1, finger: { tap: [x / width, y / height], again: true } }, 1)
  }
  await twice(200, 150)
  assert.equal(await hands.page(window).evaluate(() => (globalThis as { count?: number }).count), 2)
  await twice(150, 325)
  assert.equal(await hands.page(window).evaluate(() => String(getSelection()).trim()), "quickly")
})
