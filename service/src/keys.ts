// The service's three keys, and who it lets in.
import { limits, seconds } from "../../engine/src/limits.ts"
import { createHash, randomBytes, timingSafeEqual } from "node:crypto"
import { chmodSync, closeSync, existsSync, fsyncSync, openSync, readFileSync, renameSync, writeSync } from "node:fs"
import type { IncomingMessage } from "node:http"
import { join } from "node:path"
import { newKeys } from "../../engine/src/crypto.ts"
import type { Hex, Id } from "../../engine/src/types.ts"
import { Sorry } from "./line.ts"

type Pair = { id: Id; key: Hex; secret: Hex }
export type Keyring = { person: Pair & { device: Id; name: string }; pact: Pair; gate: Pair } // name: of this device

export const newId = (): Id => randomBytes(16).toString("base64url")

/** Writes a file whole or not at all, for the owner only. */
export function writeSafe(path: string, text: string): void {
  const next = `${path}.new`
  const file = openSync(next, "w", 0o600)
  try {
    writeSync(file, text)
    fsyncSync(file)
  } finally {
    closeSync(file)
  }
  chmodSync(next, 0o600)
  renameSync(next, path)
}

export function openKeys(home: string, device: string): Keyring {
  const path = join(home, "keys.json")
  if (existsSync(path)) {
    chmodSync(path, 0o600)
    try {
      const keys = JSON.parse(readFileSync(path, "utf8")) as Keyring
      if (![keys.person, keys.pact, keys.gate].every(one => one?.id && one.key && one.secret) || !keys.person.device) throw new Error()
      return keys
    } catch {
      throw new Sorry("Pact's keys can't be read. Restore keys.json in Pact's folder from a backup.")
    }
  }
  // New keys over an old record would leave nothing that could vouch for it.
  if (existsSync(join(home, "record.sqlite"))) throw new Sorry("Pact's keys are missing, and there is already a record. Restore keys.json in Pact's folder from a backup.")
  const pair = (): Pair => ({ id: newId(), ...newKeys(randomBytes(32)) })
  const keys: Keyring = { person: { ...pair(), device: newId(), name: device }, pact: pair(), gate: pair() }
  writeSafe(path, JSON.stringify(keys))
  return keys
}

/** A new key for the person's Pact, under a new name: what the old one signed stays as it was signed. Written down
 *  before anything uses it. */
export function resetPact(home: string, keys: Keyring): void {
  const pact: Pair = { id: newId(), ...newKeys(randomBytes(32)) }
  writeSafe(join(home, "keys.json"), JSON.stringify({ ...keys, pact }))
  keys.pact = pact
}

/** A check for one secret that takes the same time however much of a guess is right. Too short a secret matches nothing. */
export function sameSecret(secret: string | undefined): (guess: string) => boolean {
  const right = secret && secret.length >= 16 ? createHash("sha256").update(secret).digest() : undefined
  return guess => !!right && timingSafeEqual(createHash("sha256").update(guess).digest(), right)
}

const LASTS = seconds(limits.app.codeSeconds) // how long a code works
const CODES = limits.app.codes
const WINDOWS = limits.app.windows

const fingerprint = (text: string) => createHash("sha256").update(text).digest("base64url")

export type Door = {
  code(): string // works once, for two minutes
  enter(hello: unknown): { key: string } | null
}

export function openDoor(home: string, o: { secret?: string; now: () => number }): Door {
  const path = join(home, "windows.json")
  let windows: string[] = []
  try {
    const kept: unknown = JSON.parse(readFileSync(path, "utf8"))
    if (Array.isArray(kept)) windows = kept.filter(item => typeof item === "string")
  } catch { /* None yet, or unreadable: each window then needs a new code, which is safe. */ }
  const codes = new Map<string, number>() // fingerprint → until when
  const isSecret = sameSecret(o.secret)

  function useCode(code: string) {
    const print = fingerprint(code)
    const until = codes.get(print)
    codes.delete(print)
    return until !== undefined && o.now() <= until
  }

  return {
    code() {
      const code = randomBytes(32).toString("base64url")
      codes.set(fingerprint(code), o.now() + LASTS)
      while (codes.size > CODES) codes.delete(codes.keys().next().value!)
      return code
    },
    enter(hello) {
      if (typeof hello !== "object" || hello === null) return null
      const { code, key } = hello as { code?: unknown; key?: unknown }
      if (typeof key === "string") return windows.includes(fingerprint(key)) ? { key } : null
      if (typeof code !== "string" || !(isSecret(code) || useCode(code))) return null
      const made = randomBytes(32).toString("base64url")
      windows = [...windows, fingerprint(made)].slice(-WINDOWS)
      try { writeSafe(path, JSON.stringify(windows)) } catch { /* A full disk: the window works until Pact restarts. */ }
      return { key: made }
    },
  }
}

/** No website can reach the service: it answers only to its own address, and only to its own pages. */
export function ours(request: IncomingMessage): boolean {
  const { host, origin } = request.headers
  const port = request.socket.localPort
  const names = [`127.0.0.1:${port}`, `localhost:${port}`]
  return names.includes(host ?? "") && (origin === undefined || names.some(name => origin === `http://${name}`))
}
