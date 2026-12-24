// Results come as Markdown written by an AI. This shows headings, lists, tables, links, bold, code and
// quotes as React elements. It never sets HTML, so nothing in a result can run or load.
import { createContext, Fragment, useContext, type ReactNode } from "react"

const SAFE = /^(https?:|mailto:)/i
const INLINE = /\\([\\`*_[\]()#|>-])|`([^`]+)`|\*\*(.+?)\*\*|__(.+?)__|\*([^*\s][^*]*?)\*|(?<![\w])_([^_\s][^_]*?)_(?![\w])|\[((?:[^[\]]|\[[^\]]*\])*)\]\(\s*((?:[^()\s]|\([^()\s]*\))+)[^)]*\)|(https?:\/\/[^\s<>()]*[^\s<>().,;:!?'"])/

/** Somebody else's words: a link's own words stay words, and what can be pressed is the address it really goes to. */
const Theirs = createContext(false)

function Anchor({ words, address }: { words: string; address: string }) {
  const theirs = useContext(Theirs)
  const open = (href: string, text: ReactNode) => (
    <a href={href} target="_blank" rel="noreferrer">
      {text}
    </a>
  )
  if (!theirs) return open(address, words === address ? words : inline(words))
  let real: string
  try {
    real = new URL(address).href
  } catch {
    return <>{words}</>
  }
  return (
    <>
      {words !== address && `${words} `}
      {open(real, real)}
    </>
  )
}

function link(words: string, address: string, key: number) {
  if (!SAFE.test(address)) return <Fragment key={key}>{inline(words)}</Fragment>
  return <Anchor key={key} words={words} address={address} />
}

export function inline(text: string): ReactNode[] {
  const out: ReactNode[] = []
  let rest = text
  for (let key = 0; rest; key++) {
    const found = INLINE.exec(rest)
    if (!found) {
      out.push(rest)
      break
    }
    if (found.index) out.push(rest.slice(0, found.index))
    const [all, escaped, code, bold, strong, italic, slanted, words, address, bare] = found
    if (escaped !== undefined) out.push(escaped)
    else if (code !== undefined) out.push(<code key={key}>{code}</code>)
    else if (bold !== undefined || strong !== undefined) out.push(<strong key={key}>{inline((bold ?? strong)!)}</strong>)
    else if (italic !== undefined || slanted !== undefined) out.push(<em key={key}>{inline((italic ?? slanted)!)}</em>)
    else if (words !== undefined) out.push(link(words, address!, key))
    else out.push(link(bare!, bare!, key))
    rest = rest.slice(found.index + all.length)
  }
  return out
}

const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/
const HEADING = /^(#{1,6})\s+(.*?)\s*#*$/
const FENCE = /^\s*(```|~~~)/
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/
const DIVIDER = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/
const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim())

/** Lines into blocks. top is the heading level that the result's biggest heading becomes. */
function blocks(lines: string[], shift: number, depth = 0): ReactNode[] {
  const out: ReactNode[] = []
  let i = 0
  const startsBlock = (line: string) => HEADING.test(line) || FENCE.test(line) || RULE.test(line) || ITEM.test(line) || line.startsWith(">")
  while (i < lines.length) {
    const line = lines[i]!
    const key = out.length
    if (!line.trim()) i++
    else if (FENCE.test(line)) {
      const mark = FENCE.exec(line)![1]!
      const code: string[] = []
      for (i++; i < lines.length && !lines[i]!.trim().startsWith(mark); i++) code.push(lines[i]!)
      i++
      out.push(
        <pre key={key} tabIndex={0}>
          <code>{code.join("\n")}</code>
        </pre>,
      )
    } else if (HEADING.test(line)) {
      const [, marks, words] = HEADING.exec(line)!
      const Level = `h${Math.min(6, marks!.length + shift)}` as "h3"
      out.push(<Level key={key}>{inline(words!)}</Level>)
      i++
    } else if (RULE.test(line)) {
      out.push(<hr key={key} />)
      i++
    } else if (line.startsWith(">")) {
      const quoted: string[] = []
      for (; i < lines.length && lines[i]!.startsWith(">"); i++) quoted.push(lines[i]!.replace(/^> ?/, ""))
      out.push(<blockquote key={key}>{depth < 5 ? blocks(quoted, shift, depth + 1) : quoted.join(" ")}</blockquote>)
    } else if (line.includes("|") && DIVIDER.test(lines[i + 1] ?? "") && lines[i + 1]!.includes("-")) {
      const head = cells(line)
      const align = cells(lines[i + 1]!).map((cell) => (cell.endsWith(":") ? (cell.startsWith(":") ? "center" : "right") : undefined) as "right" | "center" | undefined)
      const rows: string[][] = []
      for (i += 2; i < lines.length && lines[i]!.includes("|"); i++) rows.push(cells(lines[i]!))
      out.push(
        <div key={key} className="table" tabIndex={0} role="group" aria-label="Table">
          <table>
            <thead>
              <tr>
                {head.map((cell, c) => (
                  <th key={c} style={{ textAlign: align[c] }}>
                    {inline(cell)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, r) => (
                <tr key={r}>
                  {head.map((_, c) => (
                    <td key={c} style={{ textAlign: align[c] }}>
                      {inline(row[c] ?? "")}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      )
    } else if (ITEM.test(line)) {
      const [, indent, mark] = ITEM.exec(line)!
      const ordered = /\d/.test(mark!)
      const items: string[][] = []
      for (; i < lines.length; i++) {
        const item = ITEM.exec(lines[i]!)
        if (item && item[1]!.length <= indent!.length) {
          if (/\d/.test(item[2]!) !== ordered) break
          items.push([item[3]!])
        } else if (lines[i]!.trim() && /^\s/.test(lines[i]!)) items.at(-1)!.push(lines[i]!.slice(indent!.length + 2))
        else break
      }
      const List = ordered ? "ol" : "ul"
      out.push(
        <List key={key} {...(ordered ? { start: parseInt(mark!) } : {})}>
          {items.map(([first, ...more], n) => (
            <li key={n}>
              {inline(first!)}
              {more.length > 0 && depth < 5 && blocks(more, shift, depth + 1)}
            </li>
          ))}
        </List>,
      )
    } else {
      const words = [line]
      for (i++; i < lines.length && lines[i]!.trim() && !startsBlock(lines[i]!); i++) words.push(lines[i]!)
      out.push(<p key={key}>{inline(words.join(" "))}</p>)
    }
  }
  return out
}

/** level: what the result's biggest heading becomes, so it sits under the page's own headings. */
export function Markdown({ text, level = 3, theirs = false }: { text: string; level?: number; theirs?: boolean }) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n")
  const marks = lines.map((line) => HEADING.exec(line)?.[1]!.length).filter((n): n is number => Boolean(n))
  return (
    <Theirs value={theirs}>
      <div className="markdown">{blocks(lines, level - (marks.length ? Math.min(...marks) : 1))}</div>
    </Theirs>
  )
}
