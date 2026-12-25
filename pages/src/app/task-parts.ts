// The task box's own rules, with no page in them: what is shown, and when the person's AI is asked. It is asked once for
// all the parts, after a pause in typing, and each part shows as soon as it lands, while the later ones are still on
// their way. Taking an option asks nothing, because the next part is already known or coming.
import type { TaskAsk, TaskOption, TaskPart, TaskPick } from "../../../service/src/contract.ts"

export const PAUSE = 450 // ms without a key before the AI is asked
export const WORDS = 3 // fewer words than this say too little to suggest from

/** An accepted part, shown in the box. options: the three it was taken from, for when it is tapped. */
export type Tag = TaskOption & { part: TaskPart; label: string; options: TaskAsk["options"] }

export type Box = {
  words: string
  tags: Tag[]
  open: TaskAsk[] // the parts still to ask, the next one first
  editing?: TaskPart // a tag was tapped: its three options show
  waiting: boolean // the AI is asked, or about to be: what shows is dimmed
  asking: TaskPart | null // the AI is being asked and the next part hasn't landed: the part its placeholder row stands for
}

type Asked = { words: string; tags: { part: TaskPart; say: string }[]; skipped: TaskPart[]; id: string }
const ORDER: TaskPart[] = ["when", "often", "how", "budget"]
/** What each part is called before its AI has said. */
export const LABELS: Record<TaskPart, string> = { when: "When", often: "How often", how: "How", budget: "Budget" }
const inOrder = <T extends { part: TaskPart }>(all: T[]) => all.toSorted((a, b) => ORDER.indexOf(a.part) - ORDER.indexOf(b.part))
const flat = (words: string) => words.replace(/\s+/g, " ").trim()
const tagOf = (ask: TaskAsk, option: TaskOption): Tag => ({ ...option, part: ask.part, label: ask.label, options: ask.options })

/** The row of chips that shows now, if any: a tapped tag's options, or the next open part. */
export function current(box: Box): TaskAsk | undefined {
  const tag = box.editing === undefined ? undefined : box.tags.find(one => one.part === box.editing)
  return tag ? { part: tag.part, label: tag.label, options: tag.options } : box.open[0]
}
/** The text after the caret: the first option of the next open part. Nothing while the AI is asked. */
export const ghost = (box: Box): string | undefined => (box.waiting || box.editing !== undefined || !flat(box.words) ? undefined : box.open[0]?.options[0].say)

/** All of it as one sentence, as an ordinary job is asked. A part that the words already say is not said twice. */
export const sentence = (words: string, tags: Tag[]) => [flat(words).replace(/[.,;]+$/, ""), ...inOrder(tags).map(tag => tag.say).filter(say => !flat(words).toLowerCase().includes(say.toLowerCase()))].filter(Boolean).join(", ")

export function openTaskBox(o: {
  ask(details: Asked): Promise<{ parts: TaskAsk[] } | null> // null: it was cut off. Its parts so far come through landed, under details.id
  name?: string // this window's own, so that its questions are told from another window's
  stop(): void // cuts the one under way
  later(ms: number, done: () => void): () => void
  changed(): void
}) {
  let box: Box = { words: "", tags: [], open: [], waiting: false, asking: null }
  let skipped: TaskPart[] = []
  let removed: TaskPart[] = [] // taken out again by the person: never filled in for them a second time
  let picks: TaskPick[] = []
  let basis = "" // the words the last question was about
  let cancel: (() => void) | undefined
  let flight = 0 // counts the questions, so that an answer to an old one is dropped
  let asking = false
  const id = () => `${o.name ?? ""}:${flight}`
  /** The part that would come next: the first that is neither answered nor skipped. */
  const coming = (tags: Tag[]) => ORDER.find(part => !skipped.includes(part) && !tags.some(tag => tag.part === part)) ?? null

  const set = (next: Partial<Box>) => { box = { ...box, ...next }; o.changed() }
  const note = (ask: TaskAsk, more: { took: string } | { skipped: true }) => { picks = [...picks.filter(pick => pick.part !== ask.part), { part: ask.part, label: ask.label, shown: ask.options.map(option => option.say), ...more }] }

  function cut() {
    cancel?.()
    cancel = undefined
    flight++
    if (asking) { asking = false; o.stop() }
  }

  /** One question after the pause, for what is in the box then. */
  function soon() {
    cut()
    cancel = o.later(PAUSE, () => {
      cancel = undefined
      const mine = ++flight
      asking = true
      basis = flat(box.words)
      set({ asking: coming(box.tags) })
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

  /** All the parts of the answer, or those that have landed so far while the rest is on its way. */
  function answered(parts: TaskAsk[]) {
    const tags = [...box.tags]
    const open: TaskAsk[] = []
    for (const ask of inOrder(parts)) {
      if (tags.some(tag => tag.part === ask.part) || skipped.includes(ask.part)) continue
      // a plain answer is filled in unasked, once
      if (ask.filled && !removed.includes(ask.part)) tags.push(tagOf(ask, ask.options[0]))
      else open.push({ part: ask.part, label: ask.label, options: ask.options })
    }
    // while more may come and nothing is open, the placeholder row stays, for the part after those that are here
    const more = asking && !open.length
    set({ tags: inOrder(tags), open, waiting: more, asking: more ? coming(tags) : null })
  }

  return {
    state: () => box,
    /** What was chosen and skipped, for what Pact learns once the task is started. */
    picks: () => picks,

    type(words: string) {
      if (flat(words) === flat(box.words)) return set({ words }) // a space more or less asks nothing
      if (flat(words).split(" ").length < WORDS) {
        cut()
        basis = ""
        return set({ words, open: [], waiting: false, asking: null })
      }
      if (flat(words) === basis && !asking && !cancel) return set({ words }) // back to what was asked about
      set({ words, waiting: true, asking: null })
      soon()
    },

    /** Parts of the question under way that are whole, ahead of its answer. Those of another question are not taken. */
    landed(of: string, parts: TaskAsk[]) {
      if (asking && of === id() && parts.length) answered(parts)
    },

    /** Takes one of the three. Nothing is asked: the next part is already here. */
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

    /** Leaves the part out. What is left is asked for again, after the pause. */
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

    /** The × on a tag: the part is open again, with the options it had. Nothing is asked. */
    remove(part: TaskPart) {
      const tag = box.tags.find(one => one.part === part)
      if (!tag) return
      removed = [...removed, part]
      picks = picks.filter(pick => pick.part !== part)
      const { editing: _, ...rest } = box
      box = rest
      set({ tags: box.tags.filter(one => one.part !== part), open: inOrder([...box.open, { part, label: tag.label, options: tag.options }]) })
    },

    /** A tag was tapped: its three options show, or are put away again. */
    reopen(part: TaskPart) {
      const { editing, ...rest } = box
      box = rest
      set(editing === part || !box.tags.some(tag => tag.part === part) ? {} : { editing: part })
    },

    /** After the task was started, or the box was left. */
    clear() {
      cut()
      skipped = []
      removed = []
      picks = []
      basis = ""
      box = { words: "", tags: [], open: [], waiting: false, asking: null }
      o.changed()
    },
    close: cut,
  }
}

export type TaskBox = ReturnType<typeof openTaskBox>
