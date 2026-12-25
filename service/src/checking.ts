// Checking a part that somebody else did, without an AI where the pages can decide: each row's page is opened again and
// looked through for the words the row was read from.
import type { Brain, Got } from "./brains/brain.ts"
import { checkBrief, type CleanWindow, type PartAsk, type PartResult, type Row } from "./parts.ts"
export { form } from "./join.ts"

const flat = (text: string) => text.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase()

/** Whether these words are on that page, however its lines break. */
export const onPage = (page: string, words: string): boolean => flat(words) !== "" && flat(page).includes(flat(words))

/** Which rows' words aren't on their pages any more, by their place. A page that doesn't open has none of them. */
export async function lookAgain(rows: Row[], o: { open(address: string): Promise<string | null> }): Promise<{ missing: number[] }> {
  const pages = new Map<string, Promise<string | null>>()
  const missing: number[] = []
  for (const [i, row] of rows.entries()) {
    if (!pages.has(row.from)) pages.set(row.from, o.open(row.from).catch(() => null))
    const page = await pages.get(row.from)!
    if (page === null || !row.seen.length || !row.seen.every(words => onPage(page, words))) missing.push(i)
  }
  return { missing }
}

const host = (address: string): string | undefined => URL.parse(address)?.hostname.toLowerCase()

/** The sites a result's rows come from that the part never named: looking alone doesn't settle those. */
export function unnamed(ask: PartAsk, result: PartResult): string[] {
  const words = [ask.title, ask.words, ...(ask.rows ?? [])].join("\n").toLowerCase()
  const hosts = new Set((result.rows ?? []).map(row => host(row.from) ?? row.from))
  return [...hosts].filter(name => !words.includes(name.replace(/^www\./, "")))
}

// ---------- Read by an AI, where looking can't decide ----------

/** This Mac's AI reads the part, what was handed in and its pages, and says right or wrong and why. null: it didn't say. */
export function readAgain(o: { brain: Brain; model?: string; window: CleanWindow; later(ms: number, done: () => void): () => void }, ask: PartAsk, result: PartResult): Promise<{ right: boolean; why: string } | null> {
  const quoted = (text: string) => text.split("\n").map(line => `| ${line}`).join("\n")
  const handed = result.text ?? (result.rows ?? []).map(row => `${row.cells.join(" | ")}  (from ${row.from})`).join("\n")
  const wish = `The part as it was asked for:\n${quoted(`${ask.title}\n${ask.words}`)}\n\nWhat was handed in:\n${quoted(handed)}\n\nIts pages:\n${quoted(result.pages.join("\n"))}`
  return new Promise(done => {
    let over = false
    const end = (found: { right: boolean; why: string } | null) => {
      if (over) return
      over = true
      off()
      o.window.end()
      void run.stop().catch(() => {})
      done(found)
    }
    const off = o.later(10 * 60_000, () => end(null))
    const use = async (tool: string, details: unknown): Promise<Got> => {
      const d = (typeof details === "object" && details !== null ? details : {}) as Record<string, unknown>
      if (over) return { words: "This check has ended.", ended: true }
      if (tool === "open" && typeof d.address === "string" && /^https?:/i.test(d.address)) {
        const page = await o.window.open(d.address).catch(() => null)
        return page === null ? { words: "That page isn't there." } : { words: "", window: quoted(page).slice(0, 60_000) }
      }
      if (tool === "checked" && typeof d.right === "boolean") {
        end({ right: d.right, why: typeof d.why === "string" ? d.why.trim().slice(0, 2000) : "" })
        return { words: "Thank you.", ended: true }
      }
      return { words: "Only open and checked can be used here." }
    }
    const run = o.brain.run({ job: "check", brief: checkBrief, wish, ...(o.model && { model: o.model }), use: (tool, details) => use(tool, details).catch((): Got => ({ words: "That didn't work." })), news: n => { if (n.is !== "used" && n.is !== "plan" && n.is !== "alive") end(null) } })
  })
}
