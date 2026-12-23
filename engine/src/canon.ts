// RFC 8785 for the things we sign. It refuses whatever two programs could write down differently.

export class NotCanonical extends Error {
  override name = "NotCanonical"
}

const loneSurrogate = /\p{Surrogate}/u
const deepest = 100 // nothing we sign is near this, and a value that holds itself stops here

export function canon(value: unknown): string {
  return write(value, 0)
}

function write(value: unknown, depth: number): string {
  if (depth > deepest) throw new NotCanonical("nested too deeply")
  if (value === null || typeof value === "boolean") return String(value)
  if (typeof value === "string") return text(value)
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) throw new NotCanonical("not a safe whole number")
    return String(value) // -0 is written as 0, as the RFC says
  }
  if (Array.isArray(value)) return `[${Array.from(value, item => write(item, depth + 1)).join(",")}]`
  if (typeof value !== "object") throw new NotCanonical(`a ${typeof value} can't be signed`)
  const proto = Object.getPrototypeOf(value)
  if (proto !== Object.prototype && proto !== null) throw new NotCanonical("not a plain object")
  if (Object.getOwnPropertySymbols(value).length) throw new NotCanonical("a symbol key can't be signed")
  const fields = value as Record<string, unknown>
  return `{${Object.keys(fields).sort().map(key => `${text(key)}:${write(fields[key], depth + 1)}`).join(",")}}`
}

function text(value: string): string {
  if (loneSurrogate.test(value)) throw new NotCanonical("half of a character")
  return JSON.stringify(value)
}
