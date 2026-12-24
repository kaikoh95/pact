import { describe, test } from "node:test"
import assert from "node:assert/strict"
import { button, calls, open, pick, site } from "./helpers.js"
const SLOW = { tick: 60000 }
const lit = page => page.evaluate(() => [...document.querySelectorAll(".lit")].map(el => el.id || el.className.split(" ")[0]))
const at = (page, name) => page.waitForFunction(name => (document.querySelector(".lit")?.matches(name) ?? name === "home"), name)
const landed = page => page.waitForFunction(() => !document.querySelector("#flyer").hidden && !document.querySelector("#flyer").classList.contains("flying"))
const inside = page => page.waitForFunction(() => document.querySelector("#flyer").hidden)
const menu = async (page, name) => { await button(page, "Menu").click(); await page.getByRole("menuitem", { name: new RegExp(`^${name}`) }).click() }
const still = page => page.evaluate(() => new Promise(done => { let y = scrollY, n = 0; const f = () => { n = scrollY === y ? n + 1 : 0; y = scrollY; n < 20 ? requestAnimationFrame(f) : done() }; f() }))
const past = async (page, name = "Ember") => { await pick(page, name); await page.evaluate(() => scrollTo({ top: document.querySelector("#after").offsetTop + 2, behavior: "instant" })); await button(page, "Menu").waitFor() }
const gap = page => page.evaluate(() => { const a = document.querySelector("#flyer").getBoundingClientRect(), b = document.querySelector(".lit").getBoundingClientRect(); return [a.left - b.left, a.top - b.top, a.width].map(v => +v.toFixed(1)) })
describe("flight", { concurrency: 4 }, () => {
  site()
  for (const [w, h, want] of [[1440, 900, { Journey: [-21.6, -73.4, 72], FAQs: [-21.6, -73.4, 72], "Sign up": [-19.2, -51, 64] }], [440, 956, { Journey: [-14, -43, 48], FAQs: [-14, -50.6, 48], "Sign up": [-14.4, -35, 48] }]])
    test(`menu ${w}`, async t => {
      const page = await open(t, { standIn: SLOW, width: w, height: h })
      await past(page); await landed(page)
      for (const [name, where, box] of [["FAQs", "#answers", "answers"], ["Sign up", "#email", "email"], ["Journey", ".frame", "frame"]]) {
        await menu(page, name); await at(page, where); await still(page); await landed(page)
        assert.deepEqual(await lit(page), [box]); const got = await gap(page); console.log(w, name, got)
        got.forEach((v, i) => assert.ok(Math.abs(v - want[name][i]) <= 2, `${name} ${got}`))
      }
      assert.deepEqual(await calls(page, "out"), [true])
      await menu(page, "Home"); await inside(page)
      assert.deepEqual(await calls(page, "out"), [true, false]); assert.deepEqual(await lit(page), [])
    })
  test("mid-flight", async t => {
    const page = await open(t, { standIn: SLOW, width: 1440, height: 2000 })
    await pick(page); await page.evaluate(() => scrollTo({ top: 1e6, behavior: "instant" })); await landed(page); await still(page)
    const steps = await page.evaluate(() => new Promise(done => {
      const go = name => document.querySelector(`[data-to=${name}]`).click(), f = document.querySelector("#flyer"), spots = [], y = scrollY
      go("journey"); let n = 0
      const look = () => { const r = f.getBoundingClientRect(); spots.push([r.left + r.width / 2, r.top + r.height / 2]); if (++n === 8) go("faqs"); if (n === 14) go("signup"); if (n > 14 && !f.classList.contains("flying")) done({ spots, moved: scrollY - y }); else requestAnimationFrame(look) }
      requestAnimationFrame(look)
    }))
    const by = steps.spots.slice(1).map((s, i) => Math.hypot(s[0] - steps.spots[i][0], s[1] - steps.spots[i][1]))
    console.log("mid", steps.moved, by.length, Math.max(...by).toFixed(1), by.map(v => v.toFixed(0)).join(" "))
  })
  test("sits", async t => {
    const page = await open(t, { standIn: SLOW }); await past(page); await landed(page); await menu(page, "Journey"); await still(page); await landed(page)
    const before = await gap(page)
    await page.evaluate(() => { window.wrote = 0; new MutationObserver(all => { wrote += all.length }).observe(document.querySelector("#flyer"), { attributes: true }) })
    await page.mouse.move(100, 500); await page.mouse.wheel(0, 137); await still(page)
    assert.deepEqual(await gap(page), before); assert.equal(await page.evaluate(() => wrote), 0)
  })
  test("rest", async t => {
    const page = await open(t, { standIn: SLOW, before: () => { window.asked = 0; const r = requestAnimationFrame; window.raw = r.bind(window); window.requestAnimationFrame = f => { asked++; return r(f) } } })
    await past(page); await landed(page); await menu(page, "FAQs"); await landed(page); await page.waitForFunction(() => !document.querySelector(".gliding"))
    await page.evaluate(() => new Promise(raw)); const n = await page.evaluate(() => { asked = 0 }); await page.waitForTimeout(1000)
    assert.equal(await page.evaluate(() => asked), 0)
  })
  test("sent", async t => {
    const page = await open(t, { standIn: SLOW }); await past(page); await landed(page); await menu(page, "Sign up"); await still(page); await landed(page)
    await page.locator("#email").fill("mum@example.com"); await page.evaluate(() => { const f = document.querySelector("#flyer"); let p; window.tr = []; window.most = 0; const look = () => { if (f.hidden) return; const r = f.getBoundingClientRect(), q = [r.left + r.width / 2, r.top + r.height / 2]; if (p) most = Math.max(most, Math.hypot(q[0] - p[0], q[1] - p[1])); p = q; tr.push([f.className, Math.round(q[0]), Math.round(q[1]), Math.round(scrollY)].join(" ")); requestAnimationFrame(look) }; look() }); await page.keyboard.press("Enter"); await inside(page); console.log("sent, largest step", await page.evaluate(() => most + "\n" + tr.join("\nsent "))); assert.deepEqual(await lit(page), []); await page.waitForTimeout(500); assert.deepEqual(await lit(page), [])
    assert.deepEqual(page.problems, [])
  })
  test("gone in flight", async t => {
    const page = await open(t, { standIn: SLOW }); await past(page); await landed(page); await menu(page, "FAQs"); await still(page); await landed(page)
    await page.evaluate(async () => { document.querySelector("[data-to=signup]").click(); for (let i = 0; i < 5; i++) await new Promise(requestAnimationFrame); if (!document.querySelector(".flying")) throw 1; document.querySelector("#interest").hidden = true })
    await inside(page); assert.deepEqual(page.problems, [])
  })
  test("reduced", async t => {
    const page = await open(t, { standIn: SLOW, reducedMotion: "reduce" }); await past(page); await at(page, ".frame"); await menu(page, "FAQs"); await at(page, "#answers")
    assert.deepEqual(await calls(page, "out"), []); assert.equal(await page.locator("#line").isVisible(), false)
    await page.emulateMedia({ reducedMotion: "no-preference" }); await landed(page); assert.deepEqual(await calls(page, "out"), [true])
    await page.emulateMedia({ reducedMotion: "reduce" }); await inside(page); assert.deepEqual(await calls(page, "out"), [true, false]); assert.deepEqual(await lit(page), ["answers"])
  })
  test("tall", async t => {
    const page = await open(t, { standIn: SLOW, height: 1400 }); await past(page); await landed(page); await menu(page, "FAQs"); await still(page); await landed(page)
    assert.deepEqual(await lit(page), ["answers"]); assert.ok(await page.evaluate(() => document.querySelector("#email").getBoundingClientRect().bottom < innerHeight))
    await page.locator("summary").first().click(); await page.waitForTimeout(400); assert.deepEqual(await lit(page), ["answers"])
    await page.mouse.move(100, 500); await page.mouse.wheel(0, 2000); await at(page, "#email"); await landed(page)
  })
  test("one look a frame", async t => {
    const page = await open(t, { standIn: SLOW, before: () => { window.looks = 0; const r = Element.prototype.getBoundingClientRect; Element.prototype.getBoundingClientRect = function () { if (this.id === "answers") looks++; return r.call(this) } } }); await past(page); await landed(page)
    console.log("looks", await page.evaluate(async () => { const f = () => new Promise(requestAnimationFrame); await f(); looks = 0; for (let i = 0; i < 5; i++) dispatchEvent(new Event("scroll")); await f(); await f(); return looks }))
  })
  test("paused and startled", async t => {
    const page = await open(t, { standIn: SLOW }); await pick(page); await button(page, "Pause").click(); await page.evaluate(() => scrollTo({ top: document.querySelector("#after").offsetTop + 2, behavior: "instant" })); await landed(page); assert.deepEqual(await calls(page, "out"), [true])
  })
  test("line", async t => {
    const page = await open(t, { standIn: SLOW }); await past(page); await landed(page); await menu(page, "FAQs"); await still(page); await landed(page)
    const ink = () => page.evaluate(() => { const c = document.querySelector("#line"), r = c.getBoundingClientRect(), k = c.width / r.width, mid = el => { const b = document.querySelector(el).getBoundingClientRect(); return [b.left + b.width / 2 - r.left, b.top + b.height / 2 - r.top] }, most = ([x, y]) => Math.max(...c.getContext("2d").getImageData(Math.round(x * k) - 4, Math.round(y * k) - 4, 9, 9).data.filter((_, i) => i % 4 === 3)); return [most(mid("#circle")), most(mid("#flyer"))] })
    console.log("ink", await ink()); await page.mouse.move(100, 500); await page.mouse.wheel(0, 137); await still(page); console.log("ink", await ink(), await lit(page))
  })
  test("run", async t => {
    const page = await open(t, { standIn: SLOW }); await past(page); await landed(page)
    const got = await page.evaluate(async () => { document.querySelector("[data-to=home]").click(); for (let i = 0; i < 6; i++) await new Promise(requestAnimationFrame); const f = document.querySelector("#flyer"), a = f.getBoundingClientRect().top; document.body.style.setProperty("--run", "3000px"); return [f.className, a, f.getBoundingClientRect().top] })
    assert.equal(got[0], "flying"); assert.equal(got[1], got[2])
  })
  test("scroll bar", async t => {
    const page = await open(t, { standIn: SLOW }); await past(page); await landed(page); await menu(page, "FAQs"); await still(page); await landed(page)
    assert.equal(await page.evaluate(async () => { Object.defineProperty(window, "innerWidth", { value: 1455 }); dispatchEvent(new Event("resize")); for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame); return document.querySelector("#line").width }), 1440)
  })
})
