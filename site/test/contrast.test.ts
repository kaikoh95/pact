import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

const css = readFileSync(new URL("../src/style.css", import.meta.url), "utf8")
// A sign that carries meaning needs this much against what is behind it.
const MARK = 3

type Colour = [red: number, green: number, blue: number]

const found = (source: string, pattern: RegExp): string => {
  const match = source.match(pattern)
  assert.ok(match, `style.css has no ${pattern}`)
  return match[1]!
}

// "#f8ece8", "rgb(255 92 56)" or the three numbers alone.
function colour(text: string): Colour {
  const hex = text.match(/^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/)
  if (hex) return [1, 2, 3].map(i => parseInt(hex[i]!, 16)) as Colour
  const numbers = text.match(/^(?:rgb\()?(\d+) (\d+) (\d+)\)?$/)
  assert.ok(numbers, `not a colour this test reads: ${text}`)
  return [1, 2, 3].map(i => Number(numbers[i])) as Colour
}

// The two sides of light-dark(), or one colour for both themes.
function pair(value: string): [light: Colour, dark: Colour] {
  const both = value.match(/^light-dark\(\s*(#\w+|rgb\([^)]*\))\s*,\s*(#\w+|rgb\([^)]*\))\s*\)$/)
  return both ? [colour(both[1]!), colour(both[2]!)] : [colour(value), colour(value)]
}

// Relative luminance and contrast, as WCAG 2 has them.
const light = (channel: number) =>
  channel <= 0.04045 * 255 ? channel / 255 / 12.92 : ((channel / 255 + 0.055) / 1.055) ** 2.4
const luminance = ([r, g, b]: Colour) => 0.2126 * light(r) + 0.7152 * light(g) + 0.0722 * light(b)
const contrast = (a: Colour, b: Colour) => {
  const [more, less] = [luminance(a), luminance(b)].toSorted((x, y) => y - x) as [number, number]
  return (more + 0.05) / (less + 0.05)
}

test("the outline stands out in both themes", () => {
  const behind = pair(found(css, /--bottom:\s*([^;]+);/))
  // The outline, and the ring that stands in for it around the email field while the keyboard's own ring is there.
  const drawn = {
    outline: found(css, /\n\.lit \{[^}]*?\boutline:\s*2px solid ([^;]+);/),
    "email ring": found(css, /#email\.lit:focus-visible \{[^}]*?0 0 0 10px ([^,]+),/),
  }
  const short: string[] = []
  for (const pact of ["fire", "water", "grass"]) {
    const own = found(css, new RegExp(`:root\\[data-pact="${pact}"\\] \\{([^}]*)\\}`))
    for (const [what, colour] of Object.entries(drawn)) {
      // A variable's value, also where it stands inside rgb().
      const value = colour.replace(/var\((--[\w-]+)\)/, (_, name: string) =>
        found(own, new RegExp(`${name}:\\s*([^;]+);`)),
      )
      pair(value).forEach((outline, i) => {
        const ratio = contrast(outline, behind[i]!)
        if (ratio < MARK)
          short.push(`${pact}, ${what}, ${["light", "dark"][i]}: ${ratio.toFixed(2)}`)
      })
    }
  }
  assert.deepEqual(short, [], "outlines under 3 to 1 against the page")
})
