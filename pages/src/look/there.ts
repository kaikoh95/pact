import { farId, farOf } from "../../../service/src/mac-id.ts"
import type { Views } from "../../../service/src/contract.ts"
import { useView } from "../line.ts"
import { away } from "../wire.ts"

/** Whether what a job shows is on a screen that isn't the one in front of the person. */
export const afar = (job: string): boolean => away() || farOf(job) !== undefined

/** A view of the Mac with that id, or of this one when none is named. */
export function useViewOf<K extends keyof Views>(mac: string | undefined, name: K | undefined): Views[K] | null | undefined {
  return useView(mac === undefined || name === undefined ? name : `on/${mac}/${name as string}`) as Views[K] | null | undefined
}

/** The same, of the Mac that holds a job, a recipe or a promise. */
export const useViewAt = <K extends keyof Views>(id: string | undefined, name: K | undefined) => useViewOf(farOf(id)?.mac, name)

export const useStage = (job: string) => useViewAt(job, "stage")
export const useMeAt = (job: string | undefined) => useViewAt(job, "me")

/** What stays on the same Mac as a job, called as the job is. */
export const beside = (job: string, id: string): string => {
  const far = farOf(job)
  return far ? farId(far.mac, id) : id
}
