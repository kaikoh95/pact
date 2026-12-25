export function parts(version: unknown): number[] | undefined {
  if (typeof version !== "string" || !/^v?\d{1,9}(\.\d{1,9}){0,3}$/.test(version)) return
  return version.replace(/^v/, "").split(".").map(Number)
}

export function older(one: string, than: string): boolean {
  const a = parts(one), b = parts(than)
  if (!a || !b) return false
  for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) < (b[i] ?? 0)
  return false
}

export function repositoryOf(field: unknown): string | undefined {
  const said = typeof field === "string" ? field : typeof field === "object" && field !== null ? (field as { url?: unknown }).url : undefined
  if (typeof said !== "string") return
  return /^(?:github:|(?:git\+)?https:\/\/github\.com\/|git@github\.com:)?([A-Za-z0-9-]+\/[A-Za-z0-9._-]+?)(?:\.git)?\/?$/.exec(said)?.[1]
}

export const releaseAnswer = (repository: string) => `https://api.github.com/repos/${repository}/releases/latest`
export const releasePage = (repository: string) => `https://github.com/${repository}/releases/latest`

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

export function versionNews(o: { page: string; away: boolean; mac?: string | undefined; newer?: string | undefined }): "mac older" | "newer" | undefined {
  const have = o.away ? o.mac : o.page
  if (have === undefined) return
  if (o.away && older(have, o.page)) return "mac older"
  if (o.newer !== undefined && older(have, o.newer)) return "newer"
  return
}
