import { limits } from "../../engine/src/limits.ts"
import type { Ai } from "./contract.ts"

const MOST = limits.room.nameLetters

export function aiName(ais: Pick<Ai, "name" | "state">[]): string {
  const name = ais.find(ai => ai.state === "in use")?.name ?? ""
  return [...name.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu, " ").trim()].slice(0, MOST).join("").trim()
}
