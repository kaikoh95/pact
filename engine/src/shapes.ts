// What a value has to look like before the rules read it. It imports nothing, so anything may use it while loading.

export type Check = (value: any) => boolean
export const str: Check = v => typeof v === "string"
export const id: Check = v => typeof v === "string" && v !== "" && !(v in {})
export const whole: Check = v => Number.isSafeInteger(v) && v >= 0
export const bool: Check = v => typeof v === "boolean"
export const one = (...values: string[]): Check => v => values.includes(v)
export const maybe = (check: Check): Check => v => v === undefined || check(v)
export const each = (check: Check): Check => v => Array.isArray(v) && v.every(check)
export const fields = (shape: Record<string, Check>): Check => v =>
  typeof v === "object" && v !== null && !Array.isArray(v) && Object.entries(shape).every(([key, check]) => check(v[key]))
