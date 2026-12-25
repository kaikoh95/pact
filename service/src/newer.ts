// Whether a newer Pact is out, worked out from what is given: versions compared, the release list's answer read, and
// what the version spots say. Nothing here asks anybody anything, so the pages use it too. newer-ask.ts does the asking.

/** A version's parts as numbers, with or without a "v" in front. Anything else is no version. */
export function parts(version: unknown): number[] | undefined {
  if (typeof version !== "string" || !/^v?\d{1,9}(\.\d{1,9}){0,3}$/.test(version)) return
  return version.replace(/^v/, "").split(".").map(Number)
}

/** Whether one version comes before another, part by part as numbers: 0.1.9 is older than 0.1.10. Never, if either is no version. */
export function older(one: string, than: string): boolean {
  const a = parts(one), b = parts(than)
  if (!a || !b) return false
  for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) < (b[i] ?? 0)
  return false
}

/** "owner/name" from package.json's repository, as a short name ("github:owner/name") or an address. A fork names its own. */
export function repositoryOf(field: unknown): string | undefined {
  const said = typeof field === "string" ? field : typeof field === "object" && field !== null ? (field as { url?: unknown }).url : undefined
  if (typeof said !== "string") return
  return /^(?:github:|(?:git\+)?https:\/\/github\.com\/|git@github\.com:)?([A-Za-z0-9-]+\/[A-Za-z0-9._-]+?)(?:\.git)?\/?$/.exec(said)?.[1]
}

/** Where the newest release is asked for, and the page a person downloads it from. */
export const releaseAnswer = (repository: string) => `https://api.github.com/repos/${repository}/releases/latest`
export const releasePage = (repository: string) => `https://github.com/${repository}/releases/latest`

/** The newest release, if it is newer than `have`. Read from the answer: its tag_name and its .dmg's address, and
 *  nothing else of it. Nothing for a draft or a prerelease, a tag that is no version, a release with no .dmg (it has
 *  nothing for a Mac yet), or one that isn't newer. */
export function newerIn(answer: unknown, have: string): { version: string; dmg: string } | undefined {
  if (typeof answer !== "object" || answer === null) return
  const { tag_name: tag, assets, draft, prerelease } = answer as Record<string, unknown>
  const found = parts(tag)
  if (!found || draft === true || prerelease === true || !Array.isArray(assets)) return
  const dmg = assets.map(asset => (asset as { browser_download_url?: unknown } | null)?.browser_download_url)
    .find((address): address is string => typeof address === "string" && address.startsWith("https://") && address.endsWith(".dmg"))
  const version = found.join(".")
  return dmg !== undefined && older(have, version) ? { version, dmg } : undefined
}

/** What the version spots say: the dot on the side bar's version, and the one line at the bottom of Settings.
 *  page: the pages' own version. away: a browser away from the Mac, whose pages are built apart from the Mac's app.
 *  mac: the Mac's version, where it is away and the Mac says it. newer: the release the Mac found.
 *  "mac older": the Mac's Pact is older than this page. "newer": a newer Pact is out. When both hold it is one line,
 *  the first: its download is the newest release either way. */
export function versionNews(o: { page: string; away: boolean; mac?: string | undefined; newer?: string | undefined }): "mac older" | "newer" | undefined {
  const have = o.away ? o.mac : o.page // the Mac's own window shows the Mac's own pages
  if (have === undefined) return
  if (o.away && older(have, o.page)) return "mac older"
  if (o.newer !== undefined && older(have, o.newer)) return "newer"
  return
}
