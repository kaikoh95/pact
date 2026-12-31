import { Sorry, type Handlers } from "./line.ts"
import { madeUp } from "./reach.ts"

export const ONLY_REAL = "Only in a real room. Practice is an example, so nothing real starts from it."

const NAMED = ["circle", "room", "job", "list", "question", "after", "from", "call", "id", "person", "step", "part", "remove", "starter", "uninvite", "use", "mine", "drop"]
// A job that Pact up to 0.1.34 started from Practice is stopped by now. It can still be cleared away.
const OLD_JOB = ["stop", "forget"]

/** Practice is only pictures in the pages, so a command that names any of it is refused. */
export const onlyReal = (handlers: Partial<Handlers>, oldJob: (id: string) => boolean): Partial<Handlers> =>
  Object.fromEntries(Object.entries(handlers).map(([name, command]) => [name, async (details: unknown, ...more: unknown[]) => {
    const given = Object(details) as Record<string, unknown>
    const old = [given.job, given.after].some(id => typeof id === "string" && oldJob(id))
    if (NAMED.some(key => madeUp(given[key])) || (old && !OLD_JOB.includes(name))) throw new Sorry(ONLY_REAL)
    return (command as (...all: unknown[]) => unknown)(details, ...more)
  }]))
