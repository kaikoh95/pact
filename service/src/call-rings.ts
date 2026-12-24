// What the layer over the work window shows of a call, from the call's view alone.
import type { Call } from "./contract.ts"

/** The rings on the avatar: two while Pact speaks, one while it listens. */
export const ringsOf = (call: Pick<NonNullable<Call>, "state">): "listening" | "speaking" => (call.state === "speaking" ? "speaking" : "listening")
