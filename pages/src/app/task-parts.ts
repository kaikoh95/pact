import type { TaskAsk, TaskOption, TaskPart, TaskPick } from "../../../service/src/contract.ts"

export const PAUSE = 450 // ms
export const WORDS = 3

export type Tag = TaskOption & { part: TaskPart; label: string; options: TaskAsk["options"] }

export type Box = {
  words: string
  tags: Tag[]
  open: TaskAsk[]
  editing?: TaskPart
  waiting: boolean
  asking: TaskPart | null
  /** The place for suggestions is there from the first question on, whatever comes, until the box is empty: so it moves the page once. */
  place: boolean
}

type Asked = { words: string; tags: { part: TaskPart; say: string }[]; skipped: TaskPart[]; id: string }
const ORDER: TaskPart[] = ["when", "often", "how", "budget"]
export const LABELS: Record<TaskPart, string> = { when: "When to run task", often: "How often", how: "How", budget: "Budget" }
const inOrder = <T extends { part: TaskPart }>(all: T[]) => all.toSorted((a, b) => ORDER.indexOf(a.part) - ORDER.indexOf(b.part))
const flat = (words: string) => words.replace(/\s+/g, " ").trim()
const tagOf = (ask: TaskAsk, option: TaskOption): Tag => ({ ...option, part: ask.part, label: ask.label, options: ask.options })

export function current(box: Box): TaskAsk | undefined {
  const tag = box.editing === undefined ? undefined : box.tags.find(one => one.part === box.editing)
  return tag ? { part: tag.part, label: tag.label, options: tag.options } : box.open[0]
}
export const ghost = (box: Box): string | undefined => (box.waiting || box.editing !== undefined || !flat(box.words) ? undefined : box.open[0]?.options[0].say)

export const sentence = (words: string, tags: Tag[]) => [flat(words).replace(/[.,;]+$/, ""), ...inOrder(tags).map(tag => tag.say).filter(say => !flat(words).toLowerCase().includes(say.toLowerCase()))].filter(Boolean).join(", ")

export function openTaskBox(o: {
  ask(details: Asked): Promise<{ parts: TaskAsk[] } | null>
  name?: string
  stop(): void
  later(ms: number, done: () => void): () => void
  changed(): void
  /** What is typed goes to something under way, so nothing is suggested for it. */
  plain?(): boolean
}) {
  let box: Box = { words: "", tags: [], open: [], waiting: false, asking: null, place: false }
  let skipped: TaskPart[] = []
  let removed: TaskPart[] = []
  let picks: TaskPick[] = []
  let basis = ""
  let cancel: (() => void) | undefined
  let flight = 0
  let asking = false
  const id = () => `${o.name ?? ""}:${flight}`
  const coming = (tags: Tag[]) => ORDER.find(part => !skipped.includes(part) && !tags.some(tag => tag.part === part)) ?? null

  const set = (next: Partial<Box>) => { box = { ...box, ...next }; o.changed() }
  const note = (ask: TaskAsk, more: { took: string } | { skipped: true }) => { picks = [...picks.filter(pick => pick.part !== ask.part), { part: ask.part, label: ask.label, shown: ask.options.map(option => option.say), ...more }] }

  function cut() {
    cancel?.()
    cancel = undefined
    flight++
    if (asking) { asking = false; o.stop() }
  }

  function soon() {
    cut()
    cancel = o.later(PAUSE, () => {
      cancel = undefined
      const mine = ++flight
      asking = true
      basis = flat(box.words)
      set({ asking: coming(box.tags), place: true })
      o.ask({ words: basis, tags: box.tags.map(({ part, say }) => ({ part, say })), skipped, id: id() }).then(got => {
        if (mine !== flight) return
        asking = false
        answered(got?.parts ?? [])
      }, () => {
        if (mine !== flight) return
        asking = false
        set({ open: [], waiting: false, asking: null })
      })
    })
  }

  function answered(parts: TaskAsk[]) {
    const tags = [...box.tags]
    const open: TaskAsk[] = []
    for (const ask of inOrder(parts)) {
      if (tags.some(tag => tag.part === ask.part) || skipped.includes(ask.part)) continue
      if (ask.filled && !removed.includes(ask.part)) tags.push(tagOf(ask, ask.options[0]))
      else open.push({ part: ask.part, label: ask.label, options: ask.options })
    }
    const more = asking && !open.length
    set({ tags: inOrder(tags), open, waiting: more, asking: more ? coming(tags) : null })
  }

  return {
    state: () => box,
    picks: () => picks,

    type(words: string) {
      if (o.plain?.()) {
        cut()
        return set({ words, open: [], waiting: false, asking: null, place: false })
      }
      if (flat(words) === flat(box.words)) return set({ words })
      if (flat(words).split(" ").length < WORDS) {
        cut()
        basis = ""
        return set({ words, open: [], waiting: false, asking: null, place: box.place && (flat(words) !== "" || box.tags.length > 0) })
      }
      if (flat(words) === basis && !asking && !cancel) return set({ words })
      set({ words, waiting: true, asking: null })
      soon()
    },

    landed(of: string, parts: TaskAsk[]) {
      if (asking && of === id() && parts.length) answered(parts)
    },

    take(index: number) {
      const ask = current(box)
      const option = ask?.options[index]
      if (!ask || !option) return
      note(ask, { took: option.say })
      const { editing: _, ...rest } = box
      box = rest
      const tags = inOrder([...box.tags.filter(tag => tag.part !== ask.part), tagOf(ask, option)]), open = box.open.filter(one => one.part !== ask.part)
      set({ tags, open, asking: asking && !open.length ? coming(tags) : null })
    },

    skip() {
      const ask = current(box)
      if (!ask) return
      note(ask, { skipped: true })
      skipped = [...skipped, ask.part]
      const { editing: _, ...rest } = box
      box = rest
      set({ tags: box.tags.filter(tag => tag.part !== ask.part), open: box.open.filter(one => one.part !== ask.part), waiting: true, asking: null })
      soon()
    },

    remove(part: TaskPart) {
      const tag = box.tags.find(one => one.part === part)
      if (!tag) return
      removed = [...removed, part]
      picks = picks.filter(pick => pick.part !== part)
      const { editing: _, ...rest } = box
      box = rest
      set({ tags: box.tags.filter(one => one.part !== part), open: inOrder([...box.open, { part, label: tag.label, options: tag.options }]) })
    },

    reopen(part: TaskPart) {
      const { editing, ...rest } = box
      box = rest
      set(editing === part || !box.tags.some(tag => tag.part === part) ? {} : { editing: part })
    },

    clear() {
      cut()
      skipped = []
      removed = []
      picks = []
      basis = ""
      box = { words: "", tags: [], open: [], waiting: false, asking: null, place: false }
      o.changed()
    },
    close: cut,
  }
}

export type TaskBox = ReturnType<typeof openTaskBox>
