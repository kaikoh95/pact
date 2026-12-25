// What a value has to look like before the rules read it. It imports only the platform's limits, which import no code,
// so anything may use it while loading.
import { limits } from "./limits.ts"

export type Check = (value: any) => boolean
export const str: Check = v => typeof v === "string"
export const id: Check = v => typeof v === "string" && v !== "" && !(v in {})
export const whole: Check = v => Number.isSafeInteger(v) && v >= 0
export const bool: Check = v => typeof v === "boolean"
export const one = (...values: string[]): Check => v => values.includes(v)
export const maybe = (check: Check): Check => v => v === undefined || check(v)
export const each = (check: Check): Check => v => Array.isArray(v) && v.every(check)
export const few = (max: number, item: Check): Check => v => each(item)(v) && v.length <= max
export const people = limits.people
const object: Check = v => typeof v === "object" && v !== null && !Array.isArray(v)
export const fields = (shape: Record<string, Check>): Check => v =>
  object(v) && Object.keys(v).every(key => Object.hasOwn(shape, key)) && Object.entries(shape).every(([key, check]) => check(v[key]))

export const upTo = (max: number): Check => v => typeof v === "string" && v.length <= max
export const hex = (length: number): Check => v => typeof v === "string" && v.length === length && /^[0-9a-f]+$/.test(v)

export const signer = (named: Check): Check => v => {
  if (!object(v)) return false
  if (v.as === "person") return fields({ as: str, id: named, device: named })(v)
  if (v.as === "guest") return fields({ as: str, id: named, pact: maybe(p => p === true) })(v)
  return (v.as === "pact" || v.as === "gate") && fields({ as: str, id: named })(v)
}

export const entryShape: Check = fields({ n: whole, prev: hex(64), at: whole, event: object, hash: hex(64), sig: hex(128) })
