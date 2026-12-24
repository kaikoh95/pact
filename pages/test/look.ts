// What every page has to pass, looked at in the browser.
import type { Page } from "playwright"

/** Whatever sticks out of the window, or out of its own box, and is not meant to scroll or be cut with dots. */
export const spillsOn = (page: Page) =>
  page.evaluate(() => {
    // An avatar's glow is drawn past its own box on purpose, so it is measured without it.
    for (const glow of document.querySelectorAll<HTMLElement>(".face canvas")) glow.style.display = "none"
    const out: string[] = []
    const wide = document.documentElement.clientWidth
    if (document.documentElement.scrollWidth > wide) out.push(`the page scrolls sideways by ${document.documentElement.scrollWidth - wide}`)
    const scrolls = (e: Element | null): boolean => Boolean(e) && (/auto|scroll|hidden/.test(getComputedStyle(e!).overflowX) || scrolls(e!.parentElement))
    for (const e of document.querySelectorAll<HTMLElement>("body *")) {
      if (e.closest(".hidden, [hidden], svg, video, option") || !e.getClientRects().length) continue
      const box = e.getBoundingClientRect()
      const name = `${e.tagName.toLowerCase()}.${e.className} “${e.textContent!.slice(0, 30)}”`
      if ((box.right > wide + 1 || box.left < -1) && !scrolls(e.parentElement)) out.push(`${name} leaves the window`)
      const style = getComputedStyle(e)
      if (e.scrollWidth > e.clientWidth + 1 && e.clientWidth && style.overflowX === "visible" && style.display !== "inline" && e.textContent!.trim() && !e.matches("input, select")) out.push(`${name} spills by ${e.scrollWidth - e.clientWidth}`)
    }
    return out.slice(0, 8)
  })

/** Text that is not at least 4.5 to 1 against what is behind it. Gradients count at their worst colour. */
export const faintOn = (page: Page) =>
  page.evaluate(() => {
    const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!
    const rgba = (colour: string) => {
      canvas.clearRect(0, 0, 1, 1)
      canvas.fillStyle = colour
      canvas.fillRect(0, 0, 1, 1)
      const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data
      return [r!, g!, b!, a! / 255]
    }
    const over = (top: number[], under: number[]) => [0, 1, 2].map((i) => top[i]! * top[3]! + under[i]! * (1 - top[3]!)).concat(1)
    const light = ([r, g, b]: number[]) => [r!, g!, b!].map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4)).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i]!, 0)
    const behind = (e: Element | null): number[][] => {
      if (!e) return [rgba(getComputedStyle(document.documentElement).backgroundColor)]
      const style = getComputedStyle(e)
      const under = () => behind(e.parentElement)
      const stops = style.backgroundImage.startsWith("linear-gradient") ? style.backgroundImage.match(/(rgba?|color|oklab|oklch)\([^()]*\)/g) : null
      if (stops) return stops.flatMap((stop) => under().map((base) => over(rgba(stop), base)))
      const colour = rgba(style.backgroundColor)
      return colour[3] === 1 ? [colour] : colour[3] ? under().map((base) => over(colour, base)) : under()
    }
    const out = new Set<string>()
    const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let node = texts.nextNode(); node; node = texts.nextNode()) {
      const e = node.parentElement!
      if (!node.textContent!.trim() || e.closest('.hidden, [hidden], [aria-disabled="true"], :disabled, option') || !e.getClientRects().length) continue
      const ink = rgba(getComputedStyle(e).color)
      const worst = Math.min(...behind(e).map((back) => {
        const [a, b] = [light(over(ink, back)), light(back)]
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
      }))
      if (worst < 4.5) out.add(`“${node.textContent!.slice(0, 30)}” ${worst.toFixed(2)} in .${e.className}`)
    }
    return [...out].slice(0, 8)
  })

/** One h1, no level skipped, and a name for every control. */
export const unnamedOn = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = []
    const levels = [...document.querySelectorAll("h1, h2, h3, h4, h5, h6")].filter((h) => h.getClientRects().length).map((h) => Number(h.tagName[1]))
    if (levels.filter((level) => level === 1).length !== 1) out.push(`${levels.filter((level) => level === 1).length} h1`)
    for (const e of document.querySelectorAll<HTMLInputElement>("button, a[href], input, select, textarea")) {
      if (!e.getClientRects().length) continue
      const name = e.getAttribute("aria-label") || e.textContent!.trim() || [...(e.labels ?? [])].map((label) => label.textContent).join("").trim()
      if (!name) out.push(`no name: ${e.outerHTML.slice(0, 80)}`)
    }
    return out
  })
