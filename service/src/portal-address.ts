// The portal that the app uses. PACT_PORTAL says one for a start. Otherwise it is the one the app was built for:
// mac/pack.mjs writes portal.json beside the packed code, from PORTAL in relay/.env. Without either there is no portal,
// and nothing is asked of any.
import { readFileSync } from "node:fs"

/** The portal's pages at a portal: every link for a browser goes there. "/" itself is the landing page, and where a sign-in comes back to. */
export const portalPages = (at: string) => `${at}/portal/`

export function portalAddress(packed = new URL("../../portal.json", import.meta.url)): string | undefined {
  try {
    const named = process.env.PACT_PORTAL || (JSON.parse(readFileSync(packed, "utf8")) as { portal?: unknown }).portal
    return typeof named === "string" && named ? new URL(named).origin : undefined
  } catch {
    return undefined
  }
}
