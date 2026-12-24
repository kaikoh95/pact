// What comes back, as plain code sees it: whether its form is right, and all of it put together in the list's order.
// Nothing here knows who did a part or when: the same parts always give the same bytes.
import type { PartAsk, PartResult, Row } from "./parts.ts"

export const SIZES = { text: 1_000_000, rows: 2000, columns: 20, cell: 500, files: 10, bytes: 100 * 1024 * 1024 }
export const NOT_SHOWN = "not shown"

/** What is wrong with a result's form, or null. Checked on the asker's Mac before anybody else is bothered. */
export function form(ask: PartAsk, result: PartResult): string | null {
  if ((result.text?.length ?? 0) > SIZES.text) return "The text is too long."
  if ((result.files?.length ?? 0) > SIZES.files || (result.files ?? []).reduce((sum, file) => sum + file.bytes, 0) > SIZES.bytes) return "There are too many files, or they are too big."
  if (!ask.columns) return result.text?.trim() || !result.whole ? null : "The text is missing."
  const rows = result.rows ?? []
  if (ask.columns.length > SIZES.columns || rows.length > SIZES.rows) return "The table is too big."
  if (!rows.length && result.whole) return "The table is empty."
  const seen = new Set<string>()
  for (const row of rows) {
    if (row.cells.length !== ask.columns.length) return "A row doesn't have a cell for each column."
    if (row.cells.some(cell => cell.length > SIZES.cell)) return "A cell is too long."
    const same = JSON.stringify(row.cells.map(tidy))
    if (seen.has(same)) return "A row is there twice."
    seen.add(same)
  }
  // one row for each that was asked for, by its first cell
  for (const name of ask.rows ?? []) {
    const found = rows.filter(row => tidy(row.cells[0] ?? "").toLowerCase() === tidy(name).toLowerCase()).length
    if (found > 1) return `“${name}” is there twice.`
    if (found < 1 && result.whole) return `“${name}” is missing.`
  }
  return null
}

/** Letters in one form, lines that end alike, nothing at the end of a line. */
const lines = (text: string) => text.normalize("NFC").replace(/\r\n?/g, "\n").split("\n").map(line => line.replace(/[ \t]+$/, ""))
const tidy = (text: string) => lines(text).join(" ").trim()
const cell = (text: string) => tidy(text).replaceAll("\\", "\\\\").replaceAll("|", "\\|")
const line = (cells: string[]) => `| ${cells.map(cell).join(" | ")} |`

/** Everything, in the order of the list, whatever order it came in. Neighbours with the same columns are one table. */
export function join(parts: { ask: PartAsk; result: PartResult }[]): string {
  const out: string[] = []
  let table: string | undefined // the columns of the table that is open
  for (const { ask, result } of parts) {
    if (ask.columns) {
      const columns = JSON.stringify(ask.columns.map(tidy))
      if (table !== columns) {
        if (out.length) out.push("")
        out.push(line(ask.columns), line(ask.columns.map(() => "---")))
        table = columns
      }
      for (const row of result.rows ?? []) out.push(line(row.cells))
      continue
    }
    table = undefined
    if (out.length) out.push("")
    out.push(`## ${tidy(ask.title)}`, "", ...lines(result.text ?? "").join("\n").trim().split("\n"))
  }
  return out.join("\n") + "\n"
}

/** For the asker's AI: Pact's own line first, then what came back as a window is given, every line of it after "|". */
export function forAi(own: string, parts: { title: string; result: PartResult; ask: PartAsk }[], most = 60_000): string {
  const quoted = (text: string) => lines(text).map(one => `| ${one}`)
  const out = [own.replace(/\s+/g, " ")]
  let length = out[0]!.length
  for (const { title, ask, result } of parts) {
    const part = [...quoted(`Part: ${title}`), ...quoted(join([{ ask: { ...ask, title }, result }]).trimEnd()), ...(result.note ? quoted(`Note: ${result.note}`) : [])]
    const size = part.reduce((sum, one) => sum + one.length + 1, 0)
    if (length + size > most) { out.push("| More came back than fits here. The rest is in what they see."); break }
    out.push(...part)
    length += size
  }
  return out.join("\n")
}

/** What a helper's person reads of what went, as it went. */
export const asRead = (ask: PartAsk, result: PartResult): string => join([{ ask, result }]) + (result.note ? `\n${tidy(result.note)}\n` : "")
export type { Row }
