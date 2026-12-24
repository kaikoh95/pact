import { describe, test } from "node:test"
import assert from "node:assert/strict"
import { button, open, pick, site } from "./helpers.js"
const SLOW = { tick: 60000 }
const menu = async (page, name) => { await button(page, "Menu").click(); await page.getByRole("menuitem", { name: new RegExp(`^${name}`) }).click() }
const ready = (page, where) => page.waitForFunction(where => document.querySelector(".lit")?.matches(where) && !document.querySelector("#round").classList.contains("gliding") && !document.querySelector("#flyer").hidden && !document.querySelector("#flyer").classList.contains("flying"), where)
describe("covers", { concurrency: 4 }, () => {
  site()
  for (const [w, h, big, zoom] of [[1440, 900, 72], [1280, 800, 72], [768, 1024, 72], [440, 956, 48], [390, 844, 48], [844, 390, 48], [768, 1024, 34.7, 200], [1280, 800, 52, 200]]) for (const who of ["Ember", "Dew", "Fern"])
    test(`${w} ${h} ${zoom ?? 100} ${who}`, async t => {
      const page = await open(t, { standIn: SLOW, width: w, height: h })
      if (zoom) await page.evaluate(() => { document.documentElement.style.fontSize = "200%" })
      await pick(page, who); await page.evaluate(() => scrollTo({ top: document.querySelector("#after").offsetTop + 2, behavior: "instant" })); await button(page, "Menu").waitFor()
      const wrong = []
      for (const [name, where] of [["Journey", ".frame"], ["FAQs", "#answers"], ["Sign up", "#email"]]) {
        await menu(page, name); await ready(page, where)
        const got = await page.evaluate(() => { const f = document.querySelector("#flyer").getBoundingClientRect(), b = document.querySelector(".lit").getBoundingClientRect(), hits = []
          const hit = r => r.width > 1 && r.height > 1 && r.right > f.left + .5 && r.left < f.right - .5 && r.bottom > f.top + .5 && r.top < f.bottom - .5
          for (const root of [document.querySelector("#after"), document.querySelector("header")]) { const k = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); while (k.nextNode()) { const t = k.currentNode; if (!t.data.trim() || !t.parentElement.checkVisibility({ visibilityProperty: true }) || t.parentElement.closest(".hidden")) continue; const g = document.createRange(); g.selectNodeContents(t); for (const r of g.getClientRects()) if (hit(r)) hits.push(t.data.trim().slice(0, 20)) } }
          for (const e of document.querySelectorAll("button, a")) if (e.checkVisibility({ visibilityProperty: true }) && hit(e.getBoundingClientRect())) hits.push("BTN " + e.textContent.trim())
          return { hits, deep: f.bottom - b.top, size: f.width } })
        if (got.hits.length) wrong.push(name + " covers " + got.hits)
        if (name === "Journey" && got.deep > 5.5) wrong.push(`film: ${got.deep.toFixed(1)} px deep`)
        if (name === "Journey" && Math.abs(got.size - big) > .5) wrong.push(`film: ${got.size} wide`)
      }
      assert.deepEqual(wrong, []); assert.deepEqual(page.problems, [])
    })
})
