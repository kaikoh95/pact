const letters = new Intl.Segmenter()

/** A title: so many letters at most, as a reader counts them, never half of one, and short enough to name a recipe. */
export function title(words: string, most: number): string {
  let cut = "", count = 0
  for (const { segment } of letters.segment(words)) {
    if (count++ === most || cut.length + segment.length > 100) break
    cut += segment
  }
  return cut
}
