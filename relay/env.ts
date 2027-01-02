import { existsSync, readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

const SETTINGS = ["PORTAL", "SUPABASE_URL", "SUPABASE_KEY", "PASSPORT_CLIENT", "SIGN_IN_NAME", "SIGN_IN_ACCOUNT", "INVITE_URL", "INVITE_KEY"] as const
export const envFile = fileURLToPath(new URL(".env", import.meta.url))

export function readEnv(path = envFile): Record<string, string> | undefined {
  if (!existsSync(path)) return
  return Object.fromEntries([...readFileSync(path, "utf8").matchAll(/^[ \t]*([A-Z_]+)[ \t]*=[ \t]*(.*?)[ \t]*$/gm)].map(([, name, value]) => [name!, value!.replace(/^(["'])(.*)\1$/, "$2")]))
}

export function readSettings(path = envFile): Partial<Record<(typeof SETTINGS)[number], string>> | undefined {
  const found = readEnv(path)
  if (!found) return
  return Object.fromEntries(SETTINGS.flatMap(name => (found[name] ? [[name, found[name]]] : [])))
}
