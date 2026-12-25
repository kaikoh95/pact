// Titles and names may be somebody else's: they are only shown as text.
import type { PartLine } from "../../../service/src/contract.ts"
import { receiptLines } from "./receipt-lines.ts"

export function Receipt({ part, asker, name, mac }: { part: PartLine; asker: string; name: (id: string) => string; mac: (part: PartLine) => string }) {
  return (
    <li className="receipt">
      <b>
        <span className="n">{part.n}</span> {part.title}
      </b>
      {receiptLines(part, asker, name, mac).map((line, i) => (
        <span key={i} className="note">
          {line}
        </span>
      ))}
    </li>
  )
}
