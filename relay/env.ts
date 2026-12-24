// A deployment's own settings: relay/.env, which is never committed. relay/.env.example says what goes in it.
import { existsSync, readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

export const SETTINGS = ["PORTAL", "SUPABASE_URL", "SUPABASE_KEY", "PASSPORT_CLIENT", "SIGN_IN_NAME"] as const
export const envFile = fileURLToPath(new URL(".env", import.meta.url))

/** The settings that have a value, or nothing if there is no file. Lines are NAME=value. A line that starts with # is a comment. */
export function readSettings(path = envFile): Partial<Record<(typeof SETTINGS)[number], string>> | undefined {
  if (!existsSync(path)) return
  const found = Object.fromEntries([...readFileSync(path, "utf8").matchAll(/^[ \t]*([A-Z_]+)[ \t]*=[ \t]*(.*?)[ \t]*$/gm)].map(([, name, value]) => [name!, value!.replace(/^(["'])(.*)\1$/, "$2")]))
  return Object.fromEntries(SETTINGS.flatMap(name => (found[name] ? [[name, found[name]]] : [])))
}
