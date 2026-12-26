/** Newest first. Of two at the same time the later written is first. n is its place as written, which stays when more come. */
export const newestFirst = <T extends { at: number }>(why: T[]): { why: T; n: number }[] => why.map((one, n) => ({ why: one, n })).sort((a, b) => b.why.at - a.why.at || b.n - a.n)
