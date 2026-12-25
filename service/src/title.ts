const letters = new Intl.Segmenter()

export function title(words: string, most: number): string {
  let cut = "", count = 0
  for (const { segment } of letters.segment(words)) {
    if (count++ === most || cut.length + segment.length > 100) break
    cut += segment
  }
  return cut
}
