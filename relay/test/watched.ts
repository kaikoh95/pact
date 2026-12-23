// The meeting point, saying when it wakes. Only for the test of its sleep.
import meeting, { Meeting as Real } from "../worker.ts"

export class Meeting extends Real {
  constructor(...all: ConstructorParameters<typeof Real>) {
    super(...all)
    console.log(`woke ${Date.now()}`)
  }
}
export default meeting
