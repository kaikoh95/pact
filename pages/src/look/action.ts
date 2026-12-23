import { useRef, useState } from "react"

/** For anything that asks the service: pressing twice does it once, and a failure is kept in its own words. */
export function useAction() {
  const running = useRef(false)
  const [busy, setBusy] = useState(false)
  const [why, setWhy] = useState<string>()
  async function run(work: () => unknown) {
    if (running.current) return false
    running.current = true
    setBusy(true)
    setWhy(undefined)
    try {
      await work()
      return true
    } catch (error) {
      setWhy(error instanceof Error ? error.message : String(error))
      return false
    } finally {
      running.current = false
      setBusy(false)
    }
  }
  return { busy, why, run, say: setWhy }
}
