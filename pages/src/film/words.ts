/** An answer as the lines a picture can show: without its marks, its links' addresses and its tables' rules. */
export function plain(markdown: string): string[] {
  return markdown.split("\n").map((line) => line
    .replace(/^\s*\|?[\s:|-]+\|?\s*$/, "").replace(/^\s*```.*$/, "")
    .replace(/^\s*(#{1,6}|>)\s+/, "").replace(/^\s*[-*+]\s+/, "• ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/(\*\*|__|`)/g, "").replace(/(^|\s)[*_](\S[^*_]*)[*_](?=\W|$)/g, "$1$2")
    .replace(/^\s*\|\s*|\s*\|\s*$/g, "").replace(/\s*\|\s*/g, ", ").replace(/\s+/g, " ").trim()).filter(Boolean)
}

export function wrap(words: string, most: number, wide: (words: string) => number): string[] {
  const rows: string[] = []
  let row = ""
  for (let word of words.trim().split(/\s+/)) {
    if (row && wide(`${row} ${word}`) > most) { rows.push(row); row = "" }
    // An address, or a language that writes without spaces, is broken where the row ends.
    while (wide(word) > most) {
      const letters = Array.from(word)
      let n = letters.length - 1
      while (n > 1 && wide(letters.slice(0, n).join("")) > most) n--
      rows.push(letters.slice(0, n).join(""))
      word = letters.slice(n).join("")
    }
    row = row ? `${row} ${word}` : word
  }
  return row ? [...rows, row] : rows
}

export function tookWords(seconds: number): string {
  const s = Math.max(1, Math.round(seconds)), m = Math.floor(s / 60), h = Math.floor(m / 60)
  const many = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`
  return `in ${h ? `${many(h, "hour")}${m % 60 ? ` ${many(m % 60, "minute")}` : ""}` : m ? `${many(m, "minute")}${s % 60 && m < 10 ? ` ${many(s % 60, "second")}` : ""}` : many(s, "second")}`
}
