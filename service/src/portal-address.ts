// mac/pack.mjs writes portal.json beside the packed code, from PORTAL in relay/.env.
import { readFileSync } from "node:fs"

export const portalPages = (at: string) => `${at}/portal/`

export function portalAddress(packed = new URL("../../portal.json", import.meta.url)): string | undefined {
  try {
    const named = process.env.PACT_PORTAL || (JSON.parse(readFileSync(packed, "utf8")) as { portal?: unknown }).portal
    return typeof named === "string" && named ? new URL(named).origin : undefined
  } catch {
    return undefined
  }
}
