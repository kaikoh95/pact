// What means something only at the Mac isn't offered in a browser that is elsewhere. The service's own table says
// which that is, so that a page can't offer what would be refused.
import type { Commands } from "../../../service/src/contract.ts"
import { reachOf } from "../../../service/src/reach.ts"
import { away } from "../wire.ts"

export const offered = (command: keyof Commands) => !away() || reachOf("mine").may(command, {})

export const AT_THE_MAC = "Change this on your Mac."
