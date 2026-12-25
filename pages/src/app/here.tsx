import type { Commands } from "../../../service/src/contract.ts"
import { reachOf } from "../../../service/src/reach.ts"
import { away } from "../wire.ts"

export const offered = (command: keyof Commands) => !away() || reachOf("mine").may(command, {})

export const AT_THE_MAC = "Change this on your Mac."
