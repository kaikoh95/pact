// A result's blocks on the video's canvas, as rows from top to bottom. The video has no buttons and nothing to open.
import type { Block, Found } from "../../../service/src/contract.ts"
import { figure, named, scale } from "../look/found-words.ts"
import { plain, wrap } from "./words.ts"

const INK = "#f6eeec", SOFT = "#bdb0b5", GOLD = "#ffc95c", WATER = "#2f8bff", LINE = "rgba(255, 235, 225, .14)", TILE = "#211a1f"

export type Paint = {
  g: OffscreenCanvasRenderingContext2D
  write(words: string, x: number, y: number, size: number, o?: { weight?: number; color?: string; align?: CanvasTextAlign }): number
  measure(size: number, weight: number): (words: string) => number
  tick(x: number, y: number, r: number): void
}
/** keep: a heading, which never stands without what is under it. extra: dropped without saying so. grow: from 0 to 1, for what draws itself. */
export type Row = { high: number; gap: number; keep?: true; extra?: true; draw(x: number, y: number, grow: number): void }

const THREE = 3

/** One line, cut to its width. */
function fit(words: string, wide: number, measure: (words: string) => number): string {
  if (measure(words) <= wide) return words
  const letters = Array.from(words)
  while (letters.length && measure(`${letters.join("")}…`) > wide) letters.pop()
  return `${letters.join("").trimEnd()}…`
}
function lines(words: string, wide: number, most: number, measure: (words: string) => number): string[] {
  const all = wrap(words, wide, measure)
  return all.length > most ? [...all.slice(0, most - 1), fit(`${all[most - 1]} …`, wide, measure)] : all
}

export function rows(found: Found, went: string | undefined, wide: number, p: Paint): { rows: Row[]; cut: boolean } {
  const out: Row[] = []
  let cut = false
  const text = (words: string, size: number, o: { weight?: number; color?: string; most?: number; gap?: number; keep?: true; extra?: true } = {}) => {
    const weight = o.weight ?? 550, all = lines(words, wide, o.most ?? 99, p.measure(size, weight))
    all.forEach((line, i) => out.push({
      high: Math.round(size * 1.38), gap: i ? 0 : o.gap ?? 14, ...(o.keep && { keep: o.keep }), ...(o.extra && { extra: o.extra }),
      draw: (x, y) => void p.write(line, x, y + size, size, { weight, align: "left", ...(o.color && { color: o.color }) }),
    }))
  }
  const heading = (words: string | undefined) => words && text(words, 23, { weight: 700, most: 2, gap: 20, keep: true })
  const rule = (x: number, y: number) => { p.g.fillStyle = LINE; p.g.fillRect(x, y, wide, 1) }
  const tile = (x: number, y: number, w: number, h: number, best?: boolean) => {
    p.g.beginPath()
    p.g.roundRect(x, y, w, h, 18)
    p.g.fillStyle = TILE
    p.g.fill()
    p.g.strokeStyle = best ? GOLD : LINE
    p.g.lineWidth = best ? 2.5 : 1.5
    p.g.stroke()
  }

  function choices(block: Extract<Block, { is: "choices" }>) {
    heading(block.title)
    const shown = block.options.slice(0, THREE), across = Math.max(shown.length, 1)
    const each = (wide - 12 * (across - 1)) / across, inside = each - 28
    const cards = shown.map((option) => {
      const price = option.price ? fit(option.price, inside, p.measure(22, 700)) : ""
      const parts: { words: string; size: number; weight: number; color: string; chip?: true }[] = []
      const add = (words: string | undefined, most: number, size: number, weight: number, color: string) => words && parts.push(...lines(words, inside, most, p.measure(size, weight)).map((one) => ({ words: one, size, weight, color })))
      add(option.name, 2, 20, 700, INK)
      if (price) parts.push({ words: price, size: 22, weight: 700, color: INK })
      add(option.about, 3, 16, 550, SOFT)
      for (const more of option.more?.slice(0, 2) ?? []) add(more, 2, 16, 550, SOFT)
      if (option.best) parts.push({ words: fit(option.best, inside - 20, p.measure(15, 650)), size: 15, weight: 650, color: "#ffdc9e", chip: true })
      return { parts, best: !!option.best, high: 24 + parts.reduce((sum, one) => sum + (one.chip ? 34 : one.size * 1.4), 0) }
    })
    const high = Math.max(...cards.map((card) => card.high))
    out.push({ high, gap: 12, draw: (x, y) => cards.forEach((card, i) => {
      const left = x + i * (each + 12)
      tile(left, y, each, high, card.best)
      let top = y + 12
      for (const one of card.parts) {
        if (one.chip) {
          p.g.beginPath()
          p.g.roundRect(left + 14, top + 6, p.measure(15, 650)(one.words) + 20, 26, 13)
          p.g.fillStyle = "#4a3516"
          p.g.fill()
          p.write(one.words, left + 24, top + 24, one.size, { weight: one.weight, color: one.color, align: "left" })
        } else p.write(one.words, left + 14, top + one.size, one.size, { weight: one.weight, color: one.color, align: "left" })
        top += one.size * 1.4
      }
    }) })
    const rest = block.options.length - shown.length
    if (rest > 0) text(`and ${rest} more`, 18, { color: SOFT, gap: 8 })
  }

  function compare(block: Extract<Block, { is: "compare" }>) {
    heading(block.title)
    const pad = 14, least = 100
    const columns = block.columns.slice(0, Math.max(2, Math.floor(wide / least)))
    if (columns.length < block.columns.length) cut = true
    const want = columns.map((column, c) => Math.max(p.measure(16, 600)(column.name), ...block.rows.map((row) => p.measure(19, c ? 550 : 700)(c || !row.best ? row.cells[c]! : `★ ${row.cells[c]}`))) + pad * 2)
    // The narrow columns get what they ask for, and the wide ones share what is left.
    const got = [...want]
    let left = wide, open = columns.map((_, i) => i)
    for (;;) {
      const share = left / open.length, small = open.filter((i) => want[i]! <= share)
      if (!small.length || small.length === open.length) {
        if (!small.length) for (const i of open) got[i] = share
        else for (const i of open) got[i] = want[i]! + (left - open.reduce((sum, one) => sum + want[one]!, 0)) / open.length
        break
      }
      for (const i of small) left -= want[i]!
      open = open.filter((i) => !small.includes(i))
    }
    const line = (x: number, y: number, cells: string[], size: number, weight: (c: number) => number, color?: string) => {
      let at = x
      columns.forEach((column, c) => {
        const number = column.number, words = fit(cells[c]!, got[c]! - pad * 2, p.measure(size, weight(c)))
        p.write(words, number ? at + got[c]! - pad : at + pad, y, size, { weight: weight(c), align: number ? "right" : "left", ...(color && { color }) })
        at += got[c]!
      })
    }
    out.push({ high: 34, gap: 10, keep: true, draw: (x, y) => { line(x, y + 22, columns.map((one) => one.name), 16, () => 600, SOFT); rule(x, y + 33) } })
    for (const row of block.rows) {
      const why = row.best && fit(row.best, wide - pad * 2, p.measure(15, 550))
      out.push({ high: why ? 60 : 42, gap: 0, draw: (x, y) => {
        if (row.best) {
          p.g.fillStyle = "rgba(255, 201, 92, .16)"
          p.g.fillRect(x, y, wide, why ? 59 : 41)
        }
        line(x, y + 27, columns.map((_, c) => (c || !row.best ? row.cells[c]! : `★ ${row.cells[c]}`)), 19, (c) => (c ? 550 : 700))
        if (why) p.write(why, x + pad, y + 50, 15, { weight: 550, color: SOFT, align: "left" })
        rule(x, y + (why ? 59 : 41))
      } })
    }
  }

  function chart(block: Extract<Block, { is: "chart" }>) {
    heading(block.title)
    const { points } = block, { low, high, ticks } = scale(block), bars = block.as === "bars"
    const tall = 230, top = 14, foot = 30, small = p.measure(16, 550), last = points.at(-1)!
    out.push({ high: tall, gap: 10, draw: (x, y, grow) => {
      const left = x + Math.max(...ticks.map((tick) => small(figure(tick, block)))) + 12
      const end = bars ? 4 : p.measure(19, 700)(figure(last.value, block)) + 18
      const room = x + wide - left - end, slot = room / points.length
      const px = (i: number) => left + (bars ? slot * (i + 0.5) : 8 + (i * (room - 14)) / (points.length - 1))
      const py = (value: number) => y + top + ((high - value) / (high - low)) * (tall - top - foot)
      for (const tick of ticks) {
        p.g.fillStyle = LINE
        p.g.fillRect(left, py(tick), room, 1)
        p.write(figure(tick, block), x, py(tick) + 5, 16, { weight: 550, color: SOFT, align: "left" })
      }
      if (bars) {
        const across = Math.max(1, Math.min(56, slot - 2))
        points.forEach((point, i) => {
          const nought = py(0), reach = (py(point.value) - nought) * grow
          p.g.beginPath()
          p.g.roundRect(px(i) - across / 2, Math.min(nought, nought + reach), across, Math.abs(reach), reach <= 0 ? [4, 4, 0, 0] : [0, 0, 4, 4])
          p.g.fillStyle = WATER
          p.g.fill()
        })
      } else {
        const drawn = grow * (points.length - 1), whole = Math.floor(drawn)
        let at: [number, number] = [px(0), py(points[0]!.value)]
        p.g.beginPath()
        p.g.moveTo(...at)
        for (let i = 1; i <= Math.min(whole + 1, points.length - 1); i++) {
          const k = Math.min(1, drawn - (i - 1))
          at = [px(i - 1) + (px(i) - px(i - 1)) * k, py(points[i - 1]!.value) + (py(points[i]!.value) - py(points[i - 1]!.value)) * k]
          p.g.lineTo(...at)
        }
        p.g.strokeStyle = WATER
        p.g.lineWidth = 3
        p.g.lineJoin = p.g.lineCap = "round"
        p.g.stroke()
        p.g.beginPath()
        p.g.arc(...at, 6, 0, 7)
        p.g.fillStyle = WATER
        p.g.fill()
        if (grow > 0.99) p.write(figure(last.value, block), px(points.length - 1) + 14, py(last.value) + 6, 19, { weight: 700, align: "left" })
      }
      const shows = named(points.length, room, Math.min(140, Math.max(...points.map((point) => small(point.at)))))
      points.forEach((point, i) => {
        if (shows(i)) p.write(fit(point.at, 140, small), px(i), y + tall - 4, 16, { weight: 550, color: SOFT, align: !bars && i === 0 ? "left" : "center" })
      })
    } })
    if (block.more) text(block.more, 19, { most: 2, gap: 8 })
  }

  if (went) text(went, 20, { weight: 650, color: "#ffdc9e", most: 3, gap: 16 })
  for (const block of found.blocks) {
    if (block.is === "choices") choices(block)
    else if (block.is === "compare") compare(block)
    else if (block.is === "chart") chart(block)
    else if (block.is === "answer") {
      if (block.of) text(block.of, 20, { color: SOFT, most: 2, gap: 20, keep: true })
      let size = 72
      while (size > 34 && wrap(block.value, wide, p.measure(size, 700)).length > 2) size -= 4
      text(block.value, size, { weight: 700, most: 3, gap: block.of ? 0 : 20 })
      if (block.more) for (const one of plain(block.more)) text(one, 21, { gap: 6 })
    } else if (block.is === "receipt") {
      const state = fit(block.state, wide - 44, p.measure(23, 700))
      out.push({ high: 32, gap: 20, ...(block.rows.length && { keep: true as const }), draw: (x, y) => { p.tick(x + 15, y + 16, 15); p.write(state, x + 40, y + 24, 23, { weight: 700, align: "left" }) } })
      block.rows.forEach((row, i) => {
        const name = fit(row.name, wide * 0.4, p.measure(20, 550)), value = fit(row.value, wide * 0.6 - 20, p.measure(20, 650))
        out.push({ high: 34, gap: i ? 0 : 10, draw: (x, y) => { p.write(name, x, y + 23, 20, { weight: 550, color: SOFT, align: "left" }); p.write(value, x + wide, y + 23, 20, { weight: 650, align: "right" }) } })
      })
    } else if (block.is === "list") {
      heading(block.title)
      block.items.forEach((item, i) => {
        const name = fit(item.title, wide, p.measure(21, 700)), about = [item.about, item.from].filter(Boolean).join(" · ")
        const under = about && fit(about, wide, p.measure(17, 550))
        out.push({ high: under ? 60 : 38, gap: i ? 0 : 10, draw: (x, y) => {
          p.write(name, x, y + 27, 21, { weight: 700, align: "left" })
          if (under) p.write(under, x, y + 50, 17, { weight: 550, color: SOFT, align: "left" })
          if (i < block.items.length - 1) rule(x, y + (under ? 59 : 37))
        } })
      })
    } else if (block.is === "words") plain(block.words).forEach((one, i) => text(one, 21, { gap: i ? 6 : 16 }))
  }
  // Only buttons: there is nothing to lay out, and the words are shown as they always were.
  if (out.length && found.from) text(`From ${found.from.map((one) => one.name).join(", ")}`, 17, { color: SOFT, most: 1, gap: 18, extra: true })
  return { rows: out, cut }
}

/** What fits a card of this height, and whether something that matters was left off. */
export function fitted({ rows, cut }: { rows: Row[]; cut: boolean }, room: number): { shown: Row[]; high: number; cut: boolean } {
  const shown: Row[] = []
  let high = 0
  for (const row of rows) {
    const next = high + (shown.length ? row.gap : 0) + row.high
    if (next > room) break
    shown.push(row)
    high = next
  }
  const left = rows.slice(shown.length).some((row) => !row.extra)
  if (left) while (shown.length > 1 && shown.at(-1)!.keep) { const gone = shown.pop()!; high -= gone.gap + gone.high }
  return { shown, high, cut: cut || left }
}

/** Whether the card has to be wider than a few lines of words need. */
export const broad = ({ blocks }: Found) => blocks.some((block) => block.is === "choices" || block.is === "compare" || block.is === "chart")
