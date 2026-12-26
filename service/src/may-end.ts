/** A results page of one of these, or of a site under it, counts as having looked it up. */
export const SEARCH_HOSTS = [
  "google.com", "google.co.nz", "google.com.au", "google.co.uk", "bing.com", "duckduckgo.com", "search.brave.com", "yahoo.com",
  "ecosia.org", "startpage.com", "kagi.com", "qwant.com", "yandex.com", "baidu.com", "perplexity.ai",
]
const ASKED = ["q", "query", "p", "text", "wd"]

export function searchPage(address: string): boolean {
  const written = /^[a-z][a-z0-9+.-]*:\/\//i.test(address.trim()) ? address.trim() : `https://${address.trim()}`
  if (!URL.canParse(written)) return false
  const url = new URL(written)
  if (url.protocol !== "https:" && url.protocol !== "http:") return false
  const host = url.hostname.toLowerCase()
  return SEARCH_HOSTS.some(one => host === one || host.endsWith(`.${one}`)) && ASKED.some(name => !!url.searchParams.get(name)?.trim())
}

/** What a job has tried since its goal was set. told: how much they had said when Pact first said to ask them. */
export type Effort = { ways: string[]; failed?: true; searched?: true; blocked?: true; told?: number; asked?: true }

/** way: the kind of act, what it was done to and where. no: a no of theirs, a limit or a place switched off stopped it. */
export type Tried = { way: string; worked: boolean; no?: boolean; addresses: string[] }

export const ENOUGH_WAYS = 2

/** Ways are counted from the first act that didn't work, or from the goal while all of them worked. Looking it up is not a way. */
export function noted(effort: Effort, tried: Tried): Effort {
  const next: Effort = { ...effort, ways: [...effort.ways] }
  const looked = tried.addresses.some(searchPage)
  if (looked) next.searched = true
  if (tried.no) next.blocked = true
  if (tried.no || looked) return next
  if (!tried.worked && !next.failed) {
    next.failed = true
    next.ways = [tried.way]
  } else if (!next.ways.includes(tried.way) && next.ways.length < ENOUGH_WAYS) next.ways.push(tried.way)
  return next
}

export const endWords = {
  noGoal: "This job has no goal yet, so Pact can't tell that it is done. Call plan again with goal: one line of what will be true or on screen when it is done. Then go on, or finish with what shows it.",
  noShows: "Not ended. Call finish again with shows: what on the screen or in the result shows that the goal was reached. If nothing shows it yet, the job isn't done, so go on.",
  another: "Not ended: one way that didn't work is not the end of the job. Try another way: another control, a menu, the keyboard, another page or app. Read the page's own help.",
  search: "Not ended: you haven't looked up how it is done. Open a search page and look up how this site, app or game is operated, and read the page's own help. Then try what you find.",
  ask: "Not ended. You have tried and looked it up, so now use ask: say in a line what you tried, and ask them what to try next or to show you how. Their answer goes on with this job.",
}

/** own: their own job, not a part of somebody else's, a promise's look, a shared job or a recipe replayed. */
export type Facts = { own: boolean; done: boolean; goal?: string; shows?: string; ways: number; searched: boolean; blocked: boolean; asked: boolean }

export function mayEnd(facts: Facts): { ok: true } | { ok: false; say: string; ask?: true } {
  if (!facts.own) return { ok: true }
  if (facts.done) {
    if (!facts.goal?.trim()) return { ok: false, say: endWords.noGoal }
    return facts.shows?.trim() ? { ok: true } : { ok: false, say: endWords.noShows }
  }
  if (facts.blocked || facts.asked) return { ok: true }
  if (facts.ways < ENOUGH_WAYS) return { ok: false, say: endWords.another }
  if (!facts.searched) return { ok: false, say: endWords.search }
  return { ok: false, say: endWords.ask, ask: true }
}
