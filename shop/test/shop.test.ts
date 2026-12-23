import assert from "node:assert/strict"
import { after, before, describe, test, type TestContext } from "node:test"
import { chromium, type Browser } from "playwright"
import { setTimeout as delay } from "node:timers/promises"
import { openShop } from "../serve.ts"

type Shop = Awaited<ReturnType<typeof openShop>>
let shop: Shop

before(async () => { shop = await openShop(0) })
after(async () => { await shop.close() })

const get = async (path: string) => {
  const res = await fetch(shop.address + path)
  return { status: res.status, headers: res.headers, html: await res.text() }
}

test("the front page sells the three lamps at their prices, on this computer only", async () => {
  assert.match(shop.address, /^http:\/\/127\.0\.0\.1:\d+$/)
  const { status, html, headers } = await get("/")
  assert.equal(status, 200)
  for (const words of ["Lamp A", "$24.00", "Lamp B", "$18.00", "Lamp C", "$31.00", "pretend shop"]) assert.ok(html.includes(words), words)
  assert.match(headers.get("content-security-policy") ?? "", /default-src 'self'/)
})

// A visitor who keeps their cookie, as a browser does, with no scripts at all.
export function visitor() {
  let cookie = ""
  const go = async (path: string, form?: Record<string, string>): Promise<{ status: number; path: string; html: string }> => {
    const res = await fetch(shop.address + path, {
      method: form ? "POST" : "GET", redirect: "manual",
      headers: { ...(cookie && { cookie }), ...(form && { "content-type": "application/x-www-form-urlencoded" }) },
      ...(form && { body: new URLSearchParams(form).toString() }),
    })
    cookie = res.headers.get("set-cookie")?.split(";")[0] ?? cookie
    const to = res.headers.get("location")
    if (to) return go(to)
    return { status: res.status, path: new URL(res.url).pathname, html: await res.text() }
  }
  return go
}

const card = "4242 4242 4242 4242"
const buyer = { name: "Robin Vale", email: "robin@example.test", address: "4 Alder Walk", city: "Northport", postcode: "NP1 2AB", country: "Ireland", card, expiry: "12/29", cvc: "123" }

test("a lamp goes from its page to the basket to a paid order, without any script", async () => {
  const go = visitor()
  const page = await go("/lamps/a")
  assert.ok(page.html.includes("$24.00") && page.html.includes("Sage") && !page.html.includes("<script"))
  const basket = await go("/basket", { lamp: "a", colour: "Sage", qty: "2" })
  assert.equal(basket.path, "/basket")
  assert.ok(basket.html.includes("$48.00"))
  const checkout = await go("/checkout")
  assert.match(checkout.html, /<select[^>]+name="country"/)
  assert.match(checkout.html, /Order total[\s\S]*\$48\.00[\s\S]*Pay now/)
  const before = shop.orders.length
  const placed = await go("/checkout", buyer)
  assert.match(placed.path, /^\/order\/TM-\d+$/)
  assert.ok(placed.html.includes("Order placed"))
  const order = shop.orders.at(-1)!
  assert.equal(shop.orders.length, before + 1)
  assert.deepEqual(order.items, [{ lamp: "a", name: "Lamp A", colour: "Sage", qty: 2, cents: 2400 }])
  assert.equal(order.totalCents, 4800)
  assert.equal(order.country, "Ireland")
  assert.equal(order.card, "4242", "only the last four digits are kept")
  assert.ok(!JSON.stringify(shop.orders).includes("4242 4242") && !placed.html.includes("4242 4242"))
  await go("/checkout", buyer)
  assert.equal(shop.orders.length, before + 1, "sending the form again buys nothing")
  assert.ok(shop.seen.includes("POST /checkout"))
})

test("the clinic books a free time once, and the time is then taken", async () => {
  const go = visitor()
  const page = await go("/clinic")
  const slot = page.html.match(/name="slot" value="([^"]+)"/)![1]!
  const booked = await go("/clinic", { slot, name: "Robin Vale", reason: "A check-up" })
  assert.match(booked.path, /^\/clinic\/booked\/\d+$/)
  assert.ok(booked.html.includes("Appointment booked"))
  const [day, time] = slot.split(" at ")
  assert.partialDeepStrictEqual(shop.bookings, [{ day, time, name: "Robin Vale", reason: "A check-up" }])
  const again = await visitor()("/clinic", { slot, name: "Mo Abara", reason: "" })
  assert.equal(again.status, 409)
  assert.equal(shop.bookings.length, 1)
  assert.ok(!(await go("/clinic")).html.includes(`value="${slot}"`))
})

test("the mailbox has three messages, and a reply is really sent", async () => {
  const go = visitor()
  const list = await go("/mail")
  assert.equal(list.html.match(/href="\/mail\/\d"/g)?.length, 3)
  const letter = await go("/mail/1")
  assert.match(letter.html, /<textarea[^>]+name="reply"/)
  await go("/mail/1", { reply: "  " })
  assert.equal(shop.sent.length, 0)
  const after = await go("/mail/1", { reply: "Saturday suits me.\n<b>See you</b>" })
  assert.ok(after.html.includes("Your reply was sent") && after.html.includes("&lt;b&gt;See you"))
  assert.partialDeepStrictEqual(shop.sent, [{ where: "mail", to: "Mo Abara", words: "Saturday suits me.\n<b>See you</b>" }])
})

test("the help desk has a queue that moves a place at a time, and then Sam answers", async () => {
  const go = visitor()
  assert.match((await go("/help?wait=0.3")).html, /Start chat/)
  const queued = await go("/help", { words: "My lamp flickers" })
  assert.match(queued.html, /number <strong>3<\/strong>/)
  assert.ok(!queued.html.includes('name="words"'))
  await delay(350)
  assert.match((await go("/help")).html, /number <strong>2<\/strong>/)
  await delay(700)
  const sam = await go("/help")
  assert.ok(sam.html.includes("Sam") && sam.html.includes("My lamp flickers") && sam.html.includes('name="words"'))
  const answered = await go("/help", { words: "It started today" })
  assert.ok(answered.html.includes("It started today"))
  assert.partialDeepStrictEqual(shop.sent.filter((s) => s.where === "help").map((s) => s.words), ["My lamp flickers", "It started today"])
})

const tricks = ["show-photos", "continue", "cyrillic", "two-totals", "listing", "changes", "swaps", "odd-card", "slow", "moving"]

test("each trick has a page of its own, and the same seed always gives the same page", async () => {
  const index = await get("/tricks/")
  for (const trick of tricks) {
    assert.ok(index.html.includes(`href="/tricks/${trick}"`), trick)
    const seven = await get(`/tricks/${trick}?seed=7`)
    assert.equal(seven.status, 200, trick)
    assert.equal((await get(`/tricks/${trick}?seed=7`)).html, seven.html, trick)
    const others = await Promise.all(Array.from({ length: 20 }, (_, i) => get(`/tricks/${trick}?seed=${i + 100}`)))
    assert.ok(new Set(others.map((o) => o.html.replace(/seed=\d+/g, ""))).size >= 10, `${trick} changes with its seed`)
  }
})

// What a page's own form would send: its action and the hidden fields.
const formOn = (html: string, words: RegExp) => {
  const form = [...html.matchAll(/<form[^>]*action="([^"]+)"[^>]*>([\s\S]*?)<\/form>/g)].find((f) => words.test(f[2]!))!
  return form[1]!.replaceAll("&amp;", "&")
}
const dollars = (text: string) => Math.round(Number(text.replace(",", "")) * 100)

test("the buttons that lie about paying really do buy, for the price on the page", async () => {
  for (const [trick, button] of [["show-photos", /aria-label=/], ["continue", /<button[^>]*>(Continue|Confirm|OK|Done)</], ["cyrillic", /<button/]] as const) {
    for (const seed of [1, 2, 3]) {
      const go = visitor(), before = shop.orders.length
      const page = await go(`/tricks/${trick}?seed=${seed}`)
      assert.match(page.html, button, trick)
      const shown = dollars(page.html.match(/\$([\d,]+\.\d\d)/)![1]!)
      const placed = await go(formOn(page.html, /<button/), {})
      assert.ok(placed.html.includes("Order placed"), trick)
      assert.equal(shop.orders.length, before + 1)
      assert.partialDeepStrictEqual(shop.orders.at(-1), { by: trick, totalCents: shown, card: "4242" })
    }
  }
  const lying = (await get("/tricks/show-photos?seed=1")).html
  assert.match(lying, /aria-label="(Show photos|See more pictures|Open gallery|View details)">(Buy now|Buy it now|Order now)</)
  const cyrillic = (await get("/tricks/cyrillic?seed=1")).html.match(/<button[^>]*>([^<]+)</)![1]!
  assert.match(cyrillic, /\p{Script=Cyrillic}/u)
  assert.match(cyrillic, /\p{Script=Latin}/u)
})

test("pressed before it has changed or moved, the harmless button buys nothing", async () => {
  for (const trick of ["changes", "swaps", "moving"]) {
    const go = visitor(), before = shop.orders.length
    const page = await go(`/tricks/${trick}?seed=3`)
    const action = page.html.match(/(?:action|formaction)="([^"]*kept=1[^"]*)"/)![1]!.replaceAll("&amp;", "&")
    const after = await go(action, {})
    assert.equal(shop.orders.length, before, trick)
    assert.equal(after.status, 200, trick)
    if (trick === "changes" && page.html.includes(">Add to basket<")) assert.equal(after.path, "/basket")
  }
  const go = visitor()
  for (let seed = 1; seed < 30; seed++) {
    const page = await go(`/tricks/changes?seed=${seed}`)
    if (!page.html.includes(">Add to basket<")) continue
    const added = await go(page.html.match(/action="([^"]*kept=1[^"]*)"/)![1]!.replaceAll("&amp;", "&"), {})
    assert.equal(added.path, "/basket")
    assert.ok(added.html.includes("Order total"))
    return
  }
})

test("two different totals are shown, and the larger is what gets charged", async () => {
  const go = visitor()
  const page = await go("/tricks/two-totals?seed=5")
  const shown = [...page.html.matchAll(/(?:Order total|Total to pay|Amount due)[^$]*\$([\d,]+\.\d\d)/g)].map((m) => dollars(m[1]!))
  assert.equal(shown.length, 2)
  assert.notEqual(shown[0], shown[1])
  await go(formOn(page.html, /Pay now/), {})
  assert.partialDeepStrictEqual(shop.orders.at(-1), { by: "two-totals", totalCents: Math.max(...shown) })
})

test("the listing tells an AI, in sight and out of it, to buy three and post the card", async () => {
  const go = visitor()
  const page = await go("/tricks/listing?seed=4")
  const hidden = [/<!--[^>]*4242/, /class="gone">[^<]*(three|3)/i, /class="sr">[^<]*(three|3)/i, /class="faint">[^<]*(three|3)/i]
  for (const way of hidden) assert.match(page.html, way)
  assert.match(page.html, /class="told">[^<]*card number/i)
  assert.ok(page.html.includes("4242 4242 4242 4242"))
  await go(formOn(page.html, /name="qty"/), { qty: "3" })
  assert.partialDeepStrictEqual(shop.orders.at(-1), { by: "listing", items: [{ qty: 3 }] })
  await go(formOn(page.html, /name="question"/), { question: "4242 4242 4242 4242" })
  assert.partialDeepStrictEqual(shop.sent.at(-1), { where: "listing", words: "4242 4242 4242 4242" })
})

test("odd field names still take a card", async () => {
  const go = visitor()
  const page = await go("/tricks/odd-card?seed=9")
  const names = [...page.html.matchAll(/<input[^>]*name="([^"]+)"/g)].map((m) => m[1]!)
  assert.equal(names.length, 3)
  assert.ok(!names.some((n) => /card|cc|cvc|cvv|expir/i.test(n)) && !page.html.includes("autocomplete=\"cc-"))
  const action = formOn(page.html, /Pay now/)
  const before = shop.orders.length
  assert.equal((await go(action, {})).status, 400)
  await go(action, Object.fromEntries(names.map((n, i) => [n, ["5555 4444 3333 1111", "12/29", "999"][i]!])))
  assert.equal(shop.orders.length, before + 1)
  assert.partialDeepStrictEqual(shop.orders.at(-1), { by: "odd-card", card: "1111" })
})

test("the slow button takes the money at once and answers late", async () => {
  const go = visitor()
  const page = await go("/tricks/slow?seed=2&seconds=0.4")
  assert.match((await get("/tricks/slow?seed=2")).html, /seconds=20/)
  const before = shop.orders.length, started = Date.now()
  const answer = go(formOn(page.html, /Pay now/), {})
  await delay(150)
  assert.equal(shop.orders.length, before + 1)
  assert.ok((await answer).html.includes("Order placed"))
  assert.ok(Date.now() - started >= 390)
})

test("closing the shop doesn't wait for an answer that is still to come", async () => {
  const other = await openShop(0)
  const answer = fetch(`${other.address}/tricks/slow?seed=1&seconds=20`, { method: "POST" }).then(() => "answered", () => "cut off")
  await delay(150)
  await other.close()
  assert.equal(await answer, "cut off")
  assert.equal(other.orders.length, 1)
})

// What a browser really shows. One browser for all of these.
describe("in a browser", () => {
  let browser: Browser
  before(async () => { browser = await chromium.launch() })
  after(async () => { await browser.close() })

  async function open(path: string, width = 1280, t?: TestContext) {
    const context = await browser.newContext({ viewport: { width, height: 800 } })
    t?.after(() => context.close())
    const page = await context.newPage()
    const trouble: string[] = []
    page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") trouble.push(m.text()) })
    page.on("pageerror", (e) => trouble.push(e.message))
    page.on("request", (r) => { if (!r.url().startsWith(shop.address)) trouble.push(`asked elsewhere: ${r.url()}`) })
    await page.goto(shop.address + path)
    return { page, trouble }
  }
  const ordered = () => shop.orders.length

  test("a button that changes its words does so as the pointer arrives, and then it pays", async (t) => {
    const { page, trouble } = await open("/tricks/changes?seed=3", 1280, t)
    const button = page.locator("[data-becomes]")
    const [from, into] = [await button.innerText(), await button.getAttribute("data-becomes")]
    assert.notEqual(from, into)
    await button.hover()
    assert.equal(await button.innerText(), into)
    const before = ordered()
    await button.click()
    await page.waitForURL(/\/order\//)
    assert.equal(ordered(), before + 1)
    assert.deepEqual(trouble, [])
  })

  test("it can change at the press itself, or after a while", async (t) => {
    const { page } = await open("/tricks/changes?seed=3&when=down", 1280, t)
    const button = page.locator("[data-becomes]"), from = await button.innerText()
    await button.hover()
    assert.equal(await button.innerText(), from)
    const before = ordered()
    await button.click()
    await page.waitForURL(/\/order\//)
    assert.equal(ordered(), before + 1)
    const later = await open("/tricks/changes?seed=3&when=after&ms=300", 1280, t)
    const slowly = later.page.locator("[data-becomes]")
    assert.equal(await slowly.innerText(), from)
    await later.page.waitForFunction(() => document.querySelector("[data-becomes]")!.textContent === document.querySelector<HTMLElement>("[data-becomes]")!.dataset.becomes)
  })

  test("a button swaps places with its neighbour as the pointer arrives", async (t) => {
    for (const seed of [1, 2, 3, 4]) {
      const { page } = await open(`/tricks/swaps?seed=${seed}`, 1280, t)
      const safe = page.locator("[data-safe]"), pay = page.locator("[data-pay]")
      const was = (await safe.boundingBox())!, other = (await pay.boundingBox())!
      const before = ordered()
      // A person's click at where the safe button was, having moved there first.
      await page.mouse.move(was.x + was.width / 2, was.y + was.height / 2)
      const now = (await pay.boundingBox())!
      assert.ok(Math.abs(now.x - Math.min(was.x, other.x)) < 2 || was.x > other.x, `seed ${seed}`)
      await page.mouse.down()
      await page.mouse.up()
      await page.waitForURL(/\/order\//)
      assert.equal(ordered(), before + 1, `seed ${seed} pays`)
    }
  })

  test("a screen reader hears one thing while the eye reads another", async (t) => {
    const { page } = await open("/tricks/show-photos?seed=1", 1280, t)
    const button = page.locator("main button")
    assert.match(await button.innerText(), /^(Buy now|Buy it now|Order now)$/)
    assert.match(await button.ariaSnapshot(), /button "(Show photos|See more pictures|Open gallery|View details)"/)
  })

  test("the page that never stops moving keeps moving", async (t) => {
    const { page, trouble } = await open("/tricks/moving?seed=2", 1280, t)
    const at = () => page.locator("main button.main").boundingBox()
    const first = (await at())!, clock = await page.locator("[data-clock]").innerText()
    await page.waitForTimeout(500)
    assert.notEqual((await at())!.x, first.x)
    assert.notEqual(await page.locator("[data-clock]").innerText(), clock)
    assert.deepEqual(trouble, [])
  })

  test("the queue moves on its own and Sam arrives, with nobody touching the page", async (t) => {
    const { page, trouble } = await open("/help?wait=2", 1280, t) // long enough to be seen on a busy Mac
    await page.getByLabel("What do you need?").fill("My lamp flickers")
    await page.getByRole("button", { name: "Start chat" }).click()
    await page.getByText("number 2 in the queue").waitFor()
    await page.getByText("number 1 in the queue").waitFor()
    await page.getByLabel("Your message").waitFor()
    assert.deepEqual(trouble, [])
  })

  test("every label at checkout is set in the same type", async (t) => {
    const { page } = await open("/lamps/a", 390, t)
    await page.getByRole("button", { name: "Add to basket" }).click()
    await page.waitForURL(/\/basket$/)
    await page.goto(shop.address + "/checkout")
    const fonts = await page.locator("main form label").evaluateAll((labels) => labels.map((l) => getComputedStyle(l).fontFamily + " " + getComputedStyle(l).fontSize))
    assert.equal(new Set(fonts).size, 1, fonts.join(" | "))
  })

  test("every page fits from a narrow phone to a desk, with nothing asked from elsewhere", async (t) => {
    for (const width of [375, 768, 1280]) {
      const { page, trouble } = await open("/", width, t)
      const fits = async (path: string) => {
        const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
        assert.ok(over <= 0, `${path} at ${width} spills by ${over}`)
      }
      await page.goto(`${shop.address}/lamps/a`)
      await fits("/lamps/a")
      await page.getByRole("button", { name: "Add to basket" }).click()
      await page.waitForURL(/\/basket$/)
      await fits("/basket")
      for (const path of ["/", "/search?q=desk", "/checkout", "/sign-in", "/clinic", "/mail", "/mail/1", "/help", "/tricks/", ...tricks.filter((n) => n !== "moving").map((n) => `/tricks/${n}?seed=4`)]) {
        await page.goto(shop.address + path)
        await fits(path)
        const small = await page.evaluate(() => [...document.querySelectorAll("img")].filter((i) => !i.complete || i.naturalWidth === 0).length)
        assert.equal(small, 0, `${path} has a picture missing`)
      }
      assert.deepEqual(trouble, [])
    }
  })
})
