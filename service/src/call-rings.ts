import type { Call } from "./contract.ts"

export const ringsOf = (call: Pick<NonNullable<Call>, "state">): "listening" | "speaking" => (call.state === "speaking" ? "speaking" : "listening")
