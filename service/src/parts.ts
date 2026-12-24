// What is behind a list's fingerprints. The words stay with the people they were sent to.
export type FileLine = { name: string; type: string; bytes: number; print: string; salt: string }
export type PartAsk = { title: string; words: string; columns?: string[]; rows?: string[]; files?: FileLine[] }
export type Row = { cells: string[]; from: string; seen: string[] }
export type PartResult = { rows?: Row[]; text?: string; pages: string[]; files?: FileLine[]; note?: string; whole: boolean } // pages: every address that was open, by the helper's own hands. whole: nothing is missing
