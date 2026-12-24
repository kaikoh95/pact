// What a friend's browser signs a touch with: which picture and where, or what the keyboard did. The page and the
// service both make it here, so that the signature is for exactly what was done.
import { hash } from "../../engine/src/crypto.ts"

export type Touched = { picture: number; finger: unknown } | { keys: { back: number; words: string } }
export const touchPrint = (what: Touched): string => hash(JSON.stringify(what))
