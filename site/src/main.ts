import { menu } from "./menu.ts"
import { KINDS, another, arrives, atTop, rests, starts } from "./pact.ts"
import type { Mine, State } from "./pact.ts"
import { createPlaces } from "./places.ts"
import type { Flight } from "./flight.ts"
import type { Journey, JourneyOptions } from "./journey/journey.ts"
import type { Avatar } from "./journey/light.ts"

type Theme = "system" | "light" | "dark"
// The browser writes a number given as text, where the types only name text.
type Template = string & { replace(search: string, value: string | number): Template }
type Numbered = CSSStyleDeclaration & { setProperty(name: string, value: number): void }

const LIMIT = 8000

// Everything asked for by name is in index.html.
// oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- the caller names the element it expects
const $ = <E extends Element = HTMLElement>(selector: string) =>
  document.querySelector<E>(selector)!
const root = document.documentElement
const stage = $("#stage")
const words = $("#words")
const intro = $("#intro")
const header = $("header")
const bar = $("#bar")
const dots = $("#dots")
const now = $("#now")
const back = $("#back")
const pauseButton = $("#pause")
const round = $("#round")
const circle = $("#circle")
const yesButton = $("#yes")
const steps = [...($("#steps").children as HTMLCollectionOf<HTMLElement>)].map(item => ({
  title: item.querySelector("b")!.textContent,
  line: item.querySelector("span")!.textContent,
  asks: "ask" in item.dataset,
}))
const last = steps.length - 1
const askAt = steps.findIndex(step => step.asks)

const stillWanted = matchMedia("(prefers-reduced-motion: reduce)")
const darkWanted = matchMedia("(prefers-color-scheme: dark)")

let journey: Journey | null = null
let mine: Mine = { kind: null, had: null } // the Pact: picked, or given by a scroll down
let index = 0
let agreed = false
let paused = false
let theme: Theme = "system"
let lastFit = ""

const isDark = () => theme === "dark" || (theme === "system" && darkWanted.matches)
const pickButton = (name: Avatar) => $(`#picks [data-kind="${name}"]`)
const stateNow = () => stage.dataset.state as State

// On the resting screen nothing plays, so the round button is Play there.
function nameRound() {
  const play = paused || stateNow() === "chosen"
  pauseButton.title = play ? pauseButton.dataset.paused! : pauseButton.dataset.playing!
  pauseButton.setAttribute("aria-label", pauseButton.title)
}

function show(state: State) {
  if (state === "plain") startOver()
  stage.dataset.state = state
  // At rest only their own Pact stands there. Before fit(), so that the drawing measures what is there.
  for (const button of document.querySelectorAll<HTMLElement>("#picks button"))
    button.hidden = state === "chosen" && button.dataset.kind !== mine.kind
  nameRound()
  if (state !== "asking") unpress()
  keepFocus()
  fit()
  reach(state)
  if (state === "done") appear()
}

const focusWords = () =>
  (words.checkVisibility() ? words : $("#plain")).focus({ preventScroll: true })

// A button that has just gone would drop the keyboard user back to the top of the page.
// The browser may have let go of it already, so the page remembers which one had the focus.
const usable = (element: HTMLElement & { disabled?: boolean }) =>
  !element.disabled && element.checkVisibility({ visibilityProperty: true })
let held: HTMLElement | null = null

stage.addEventListener("focusin", event => {
  held = event.target as HTMLElement
})
stage.addEventListener("focusout", event => {
  if (event.relatedTarget || usable(event.target as HTMLElement)) held = null
})

function keepFocus() {
  if (!held || usable(held)) return
  // At rest there are no words to go to, so it is their Pact.
  if (stateNow() === "chosen") pickButton(mine.kind!).focus({ preventScroll: true })
  else focusWords()
}

// ---------- Captions and steps ----------

function buildSteps() {
  // Every caption sits unseen in the same place, so the longest one sets its height and nothing jumps.
  for (const { title, line } of steps) {
    const sizer = now.cloneNode(true) as HTMLElement
    sizer.removeAttribute("id")
    sizer.className = "sizer"
    sizer.setAttribute("aria-hidden", "true")
    sizer.querySelector("h2")!.textContent = title
    sizer.querySelector("p")!.textContent = line
    $("#caption").append(sizer)
  }
  steps.forEach(({ title }, i) => {
    const button = document.createElement("button")
    button.type = "button"
    button.append(document.createElement("i"))
    button.setAttribute(
      "aria-label",
      (dots.dataset.name as Template)
        .replace("{n}", i + 1)
        .replace("{all}", steps.length)
        .replace("{title}", title),
    )
    button.addEventListener("click", () => {
      unpress()
      agreed = i > askAt // a step after the question counts as the yes
      journey!.goTo(i)
    })
    dots.append(button)
  })
}

function setStep(next: number) {
  const { title, line } = steps[next]!
  const heading = now.querySelector("h2")!
  if (heading.textContent !== title) {
    heading.textContent = title
    now.querySelector("p")!.textContent = line
    now.animate([{ opacity: 0 }, { opacity: 1 }], 200)
  }
  index = next
  if (next <= askAt) agreed = false // gone back past the question, so it asks again
  ;(back as HTMLButtonElement).disabled = index === 0
  ;[...(dots.children as HTMLCollectionOf<HTMLElement>)].forEach((dot, i) => {
    if (i === index) dot.setAttribute("aria-current", "step")
    else dot.removeAttribute("aria-current")
    ;(dot.style as Numbered).setProperty("--k", i < index ? 1 : 0)
  })
  keepFocus()
}

const setProgress = (k: number) =>
  ((dots.children[index] as HTMLElement).style as Numbered).setProperty("--k", k)

// ---------- The drawing ----------

// How much of the stage the words cover right now, from each side. On a short, wide screen they stand left of the drawing.
function safe() {
  const box = stage.getBoundingClientRect()
  const picking = stateNow() === "intro" || stateNow() === "chosen"
  const aside = words.getBoundingClientRect().right - box.left
  const beside = !picking && aside < box.width / 2
  const below =
    picking || beside ? bar : ([...words.children].find(child => child.checkVisibility()) ?? bar)
  const above = round.hidden ? header.offsetHeight : round.offsetTop + circle.offsetHeight
  return {
    top: Math.round(
      picking ? intro.querySelector("p")!.getBoundingClientRect().bottom - box.top : above,
    ),
    right: 0,
    bottom: Math.round(box.bottom - below.getBoundingClientRect().top),
    left: beside ? Math.round(aside) : 0,
  }
}

// Tells the drawing when its space has changed.
function fit() {
  if (!journey || stage.dataset.state === "plain") return
  const next = JSON.stringify([safe(), stage.clientWidth, stage.clientHeight])
  if (next === lastFit) return
  lastFit = next
  journey.resize()
}

const events: Pick<JourneyOptions, "onStep" | "onProgress" | "onAsk" | "onEnd" | "onFail"> = {
  onStep(next) {
    setStep(next)
    seat()
  },
  onProgress: setProgress,
  onAsk(open) {
    if (open) show("asking")
    else if (stage.dataset.state === "asking") show("telling")
  },
  onEnd: state => show(state ?? "telling"),
  onFail(error) {
    console.warn("The drawing stopped.", error)
    finder.close()
    flight?.stop()
    journey = null
    mine = { kind: null, had: null }
    round.hidden = true
    show("plain")
  },
}

async function load(canvas: HTMLCanvasElement) {
  const { createJourney } = await import("./journey/journey.ts")
  const slots = () =>
    Object.fromEntries(KINDS.map(name => [name, pickButton(name).getBoundingClientRect()]))
  return createJourney(canvas, {
    circle: circle.firstElementChild as HTMLCanvasElement,
    flyer: $<HTMLCanvasElement>("#flyer"),
    slots,
    safe,
    dark: isDark(),
    still: stillWanted.matches,
    ...events,
  })
}

// A drawing that arrives after the limit is thrown away.
function within<T extends { destroy(): void }>(limit: number, promise: Promise<T>) {
  return new Promise<T>((resolve, reject) => {
    let late = false
    const timer = setTimeout(() => {
      late = true
      reject(new Error("too slow"))
    }, limit)
    promise
      .then(value => (late ? value.destroy() : resolve(value)), reject)
      .finally(() => clearTimeout(timer))
  })
}

async function open() {
  root.classList.add("loading")
  stage.dataset.state = "intro"
  stretch()
  try {
    journey = await within(LIMIT, load($<HTMLCanvasElement>("#stage canvas")))
    fit()
    gone()
    if (owed > SLIP) begin(starts("scroll", stateNow(), mine, Math.random)!)
  } catch (error) {
    console.warn("The drawing could not start.", error)
    show("plain")
  }
  root.classList.remove("loading")
}

// ---------- What the visitor does ----------

function setPaused(value: boolean) {
  paused = value
  stage.classList.toggle("paused", paused)
  nameRound()
}

function resume() {
  if (!paused) return
  setPaused(false)
  journey!.play()
}

function begin(picked: Avatar) {
  mine = { ...mine, kind: picked }
  agreed = false
  owed = 0
  setStep(0)
  // The drawing measures the pick boxes as it starts, so it starts before the page changes.
  journey!.start(picked, pickButton(picked).textContent.trim())
  if (!round.hidden) feel(feeling)
  show("telling")
}

function press(picked: Avatar) {
  resume()
  begin(picked)
  focusWords()
}

// The one answer there is. The button says it, and so does a scroll down at the question.
function agree() {
  agreed = true
  journey!.answer()
}

function answer() {
  unpress()
  resume()
  agree()
  focusWords()
}

// A scroll presses the button where it can be seen: down for a moment, then the yes. It takes no focus and doesn't un-pause.
const PRESS = 300
let pressing: ReturnType<typeof setTimeout> | number = 0

function pressYes() {
  if (pressing) return
  yesButton.classList.add("pressed")
  pressing = setTimeout(() => {
    unpress()
    agree()
  }, PRESS)
}

function unpress() {
  clearTimeout(pressing)
  pressing = 0
  yesButton.classList.remove("pressed")
}

function pickAnother() {
  mine = another(mine) // until one is picked, a scroll down gives one by chance
  startOver()
  setPaused(false)
  journey!.intro()
  show("intro")
  pickButton(mine.had!).focus()
}

// Puts the first screen to rest: the headline, and their one Pact where the three stood. Nothing plays.
// takeBack is false where the page is somewhere further down, and its position mustn't be touched.
function homeWith(whose: Avatar, takeBack = true) {
  mine = { ...mine, kind: whose }
  if (takeBack) startOver()
  setPaused(false)
  journey!.intro()
  show("chosen")
}

// Home: to the top, where their Pact waits: the one they have, or had before they asked for another.
function home() {
  finder.choose("home")
  const whose = journey ? rests("home", stateNow(), mine, Math.random) : null
  if (whose) homeWith(whose)
  glide(stage)
  if (stateNow() === "chosen") pickButton(mine.kind!).focus({ preventScroll: true })
}

for (const button of document.querySelectorAll<HTMLElement>("#picks button")) {
  const name = button.dataset.kind as Avatar
  const look = (value: Avatar | null) => journey?.look(value)
  button.addEventListener("click", () => press(name))
  button.addEventListener("pointerenter", () => look(name))
  button.addEventListener("focus", () => look(name))
  button.addEventListener("pointerleave", () => look(null))
  button.addEventListener("blur", () => look(null))
}

yesButton.addEventListener("click", answer)
$("#other").addEventListener("click", pickAnother)
back.addEventListener("click", () => journey!.goTo(index - 1))
$("#next").addEventListener("click", () =>
  index === last ? show("done") : journey!.goTo(index + 1),
)

pauseButton.addEventListener("click", () => {
  const whose = starts("play", stateNow(), mine, Math.random)
  if (whose) return press(whose)
  setPaused(!paused)
  if (paused) journey!.pause()
  else journey!.play()
  const said = $("#said")
  said.textContent = paused ? said.dataset.paused! : said.dataset.playing!
})

stillWanted.addEventListener("change", () => {
  journey?.setStill(stillWanted.matches)
  flight?.again()
  if (!stillWanted.matches && !paused) journey?.play()
  keepFocus()
  fit()
})

// ---------- Scrolling through the journey ----------

// A scroll moves the journey along, or back. The first screen stays where it is while there is anything left to scroll through.
// The browser scrolls as it always does. The page is only longer, and this follows along.
const EACH = 360 // pixels for each step, on every screen, because a flick is as long on a small one
const WAIT = 900 // pixels to spare for what is left of a flick that is let go
const SLIP = 0.08 // of a step: less than this isn't a scroll yet
const REST = 150 // milliseconds without scrolling: it has stopped
const LONG = 1200 // milliseconds: a scroll that goes on for longer than this counts again
let at = Math.max(0, scrollY)
let run = 0 // how far down the page the first screen stays where it is
let owed = 0 // steps scrolled that haven't moved anything yet
let stopping: ReturnType<typeof setTimeout> | number = 0
let landed = 0
let down = true // which way the last scroll went
let rising = false // whether the page's last movement was upward
let heading = 1 // which way the scroll that has arrived was going
let against = 0 // pixels scrolled the other way since

// Paused, or with reduced motion, it goes from one still picture to the next.
const stepwise = () => paused || stillWanted.matches
const left = () => (stepwise() ? (agreed ? steps.length : askAt) - index - owed : journey!.left())
// Enlarged text, or the plain version: the first screen has to move to be read.
const tooTall = () => stage.offsetHeight > parseFloat(getComputedStyle(stage).minHeight) + 1

// How much further it can be scrolled before the first screen goes along: all that is left of the story, the question included.
function ahead() {
  if (tooTall()) return 0
  const after = (last - askAt) * EACH + WAIT // the steps after the question
  switch (stage.dataset.state) {
    case "intro":
    case "chosen":
      return (steps.length + 1) * EACH + WAIT
    case "telling":
      return Math.max(0, left()) * EACH + (agreed ? WAIT : after)
    case "asking":
      return after
    default:
      return 0
  }
}

function hold(until: number) {
  run = until
  document.body.style.setProperty("--run", `${run}px`)
  remember()
}

// A place where the first screen is held belongs to a story that a reload won't have, so the browser isn't to go back there. Further down it may.
// At the very top nothing is said, or this would undo the browser's own going back before it has happened.
function remember() {
  if (!at) return
  const wanted = at <= run && !tooTall() ? "manual" : "auto"
  if (history.scrollRestoration !== wanted) history.scrollRestoration = wanted
}

// Nothing ever moves under someone who is reading further down.
function stretch() {
  if (!gliding && at <= run) hold(at + ahead())
}

// What has played by itself needn't be scrolled through on the way down, but it can be scrolled back through.
// So there is always as much page above as there is story behind, and one step more, which leads up to home.
// Moving along it while the first screen stays put can't be seen.
function seat() {
  if (stopping || gliding || at > run || !journey || tooTall()) return
  const state = stage.dataset.state
  if (state !== "telling" && state !== "asking" && state !== "done") return
  const behind = state === "done" && index === last ? steps.length : index
  // On the way up from the first step the page stays where it is, or a slow scroll would be put back each time and never reach home.
  if (!behind && rising && at > SLIP * EACH) return
  const above = (behind + 1) * EACH
  if (at >= above) return
  hold(above + ahead())
  scrollTo({ top: (at = above), behavior: "instant" })
  remember()
}

// A scroll that gets down to the question or to the end stops there, and what is left of it is let go.
function reach(state: State) {
  if (state !== "telling") owed = 0
  if (!stopping) {
    stretch()
    seat()
  } else if (state !== "telling" && down) land()
}

function rest() {
  clearTimeout(stopping)
  stopping = landed = 0
  // Up at the very top is home. Asked first, because seat() would move the page back down.
  // Not during a glide, which going home would end.
  if (!gliding && atTop(at, rising, tooTall(), SLIP * EACH)) {
    const whose = rests("top", stateNow(), mine, Math.random)
    if (whose) return homeWith(whose)
  }
  stretch()
  seat()
}

// A scroll has arrived, going down (1) or up (-1). What is left of it that way is let go.
function land(way = 1) {
  landed = performance.now()
  heading = way
  against = 0
}

// The way that was scrolled while the first screen stayed put is taken back. That can't be seen.
function startOver() {
  clearTimeout(stopping)
  stopping = landed = owed = 0
  unpress()
  const top = at - Math.min(at, run)
  hold(0)
  if (top !== at) scrollTo({ top: (at = top), behavior: "instant" })
  remember()
}

function go(by: number) {
  const state = stage.dataset.state
  if (by < 0) unpress()
  if (state === "done" && by > 0) return
  if (state === "asking") {
    owed = by > 0 ? Math.max(0, owed) + by : Math.min(0, owed)
    if (by > 0) {
      if (owed <= SLIP) return
      owed = 0
      land() // the rest of this flick mustn't run on through the next steps
      return pressYes()
    }
  }
  if (!stepwise()) {
    journey!.push(by)
    // It has asked for all that is left. The drawing takes a moment to get there, but the scroll has arrived.
    if (by > 0 && journey!.left() < 0.001) land()
    return
  }
  const from = state === "done" ? steps.length : index
  owed = from ? owed + by : Math.max(0, owed + by)
  const whole = Math.trunc(owed)
  // Paused on the way to the question, a scroll down shows the question.
  if (state === "telling" && from === askAt && !agreed && whole > 0) {
    owed = 0
    return journey!.goTo(askAt)
  }
  const to = Math.min(Math.max(from + whole, 0), agreed ? steps.length : Math.max(from, askAt))
  owed = to === from + whole ? owed - whole : 0
  if (to === from) return
  if (from > index) show("telling")
  if (index !== Math.min(to, last) || from > index) journey!.goTo(Math.min(to, last))
  if (to > last) show("done")
}

addEventListener(
  "scroll",
  () => {
    const to = Math.max(0, scrollY)
    if (Math.abs(to - at) < 1) return
    rising = to < at
    // A leap to somewhere else on the page isn't scrolling through it.
    if (gliding || Math.abs(to - at) > innerHeight) {
      // One that comes up from below into where the first screen is held has arrived there, like a scroll that does:
      // what is left of it, such as the browser's own glide to the top slowing down, is let go.
      if (!gliding) {
        if (at > run && to <= run) {
          land(-1)
          down = false
        }
        // It has come to rest only once these leaps have stopped too, and then the page is brought into step with the story.
        // So has a leap to the very top, which is home.
        if ((landed && heading < 0 && to < at) || to <= SLIP * EACH) {
          clearTimeout(stopping)
          stopping = setTimeout(rest, REST)
        }
      }
      at = to
      remember()
      return
    }
    if (!stopping) stretch()
    const by = (Math.min(to, run) - Math.min(at, run)) / EACH
    if (at > run && to <= run) land(-1)
    const onward = (to - at) * heading
    at = to
    remember()
    clearTimeout(stopping)
    stopping = setTimeout(rest, REST)
    if (landed) {
      // The first screen holds still for the rest of the flick, however far that goes. A scroll the other way is a new one.
      against = onward < 0 ? against - onward : 0
      if (against <= SLIP * EACH && performance.now() - landed < LONG)
        return at <= run && hold(Math.max(run, at + WAIT))
      landed = 0
      stretch()
    }
    if (!by) return
    down = by > 0
    const state = stateNow()
    if (state !== "intro" && state !== "chosen") return go(by)
    // At rest, only a scroll while the first screen is held starts the story. From half-way off the page it just scrolls.
    if (state === "chosen" && at > run) return
    owed = Math.max(0, owed + by)
    if (owed <= SLIP || !journey) return
    begin(starts("scroll", state, mine, Math.random)!)
    land()
  },
  { passive: true },
)

// The Home key does what the menu's Home does, at once: to the top, where their Pact waits.
// It is answered here because the browser's own glide up covers more than a window in one frame, which reads as a leap.
addEventListener("keydown", event => {
  if (
    event.key !== "Home" ||
    event.defaultPrevented ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey
  )
    return
  if ((event.target as Element).closest("input, textarea, video, [role=menu]")) return
  if (!journey || !["telling", "asking", "done"].includes(stage.dataset.state!) || tooTall()) return
  const whose = rests("home", stateNow(), mine, Math.random)
  if (!whose) return
  event.preventDefault()
  homeWith(whose)
  scrollTo({ top: (at = 0), behavior: "instant" })
  stretch() // from further down the page, the first screen is held only once the page is at the top
  pickButton(whose).focus({ preventScroll: true })
})

// ---------- The avatar's round window ----------

// It arrives when the story ends, or once the first screen has gone past the top, and from then on it stays, as the way around the page.
// The drawing fills it, and is told who is in there and how they feel.
const FIRST_LOOK = 1500
let feeling: string | null = null
let pointed = false
let gliding = false
let calming: ReturnType<typeof setTimeout> | number = 0
let arrived = 0

let face: Avatar | null = null // who is in the window: the last one stays while another is being picked

function feel(what: string | null) {
  face = mine.kind ?? face
  if (!face) return
  root.dataset.pact = face // the page's outline is in the same colour
  journey?.mood((feeling = what), face)
}

function startle() {
  clearTimeout(calming)
  feel("surprised")
}

// It takes a moment to get over it.
function settle() {
  clearTimeout(calming)
  calming = setTimeout(() => {
    if (!gliding && !pointed && !circle.matches(":focus-visible")) feel("calm")
  }, 900)
}

// Whatever is being used is in front. Once that is the page, the window turns see-through.
const use = (target: EventTarget | null) =>
  round.classList.toggle("behind", !round.contains(target as Node | null))

function appear() {
  const barBottom = bar.getBoundingClientRect().bottom
  if (!arrives({ drawing: !!journey, shown: !round.hidden, state: stateNow(), barBottom })) return
  round.hidden = false
  arrived = performance.now()
  use(circle)
  feel("calm")
  fit()
  // The outline works alone if the flight can't be fetched.
  void wings()
    .then(
      made => {
        flight = made
      },
      error => console.warn("The flight didn’t load.", error),
    )
    .then(() => journey && finder.open())
}

// The first screen's last line has gone past the top. Whoever comes back up finds their Pact there, never the three:
// those show only until one is picked. Without one they get one by chance, and after asking for another, the one they had.
function gone() {
  if (!journey || bar.getBoundingClientRect().bottom > 0) return
  const whose = rests("past", stateNow(), mine, Math.random)
  if (whose) homeWith(whose, false)
  appear()
}

// The three places the page can point at, each with the box that is outlined.
const boxes = { film: $("#film .frame"), faqs: $("#answers"), signup: $("#email") }
let flight: Flight | null = null
// The avatar's flight is fetched when the circle arrives: nothing before that needs it.
async function wings() {
  const { createFlight } = await import("./flight.ts")
  return createFlight({
    circle,
    flyer: $<HTMLCanvasElement>("#flyer"),
    line: $<HTMLCanvasElement>("#line"),
    after: $("#after"),
    above: { film: $("#film > p"), faqs: $("#facts h2"), signup: $("#soon > p") },
    still: () => stillWanted.matches,
    kind: () => face!,
    out: yes => journey?.out(yes),
  })
}
const finder = createPlaces({
  stage,
  after: $("#after"),
  boxes,
  gliding: () => gliding,
  onPlace: (name, box) => flight?.to(name, box),
})

new IntersectionObserver(gone, { rootMargin: "99999px 0px -100% 0px", threshold: 1 }).observe(bar)

circle.addEventListener("pointerenter", () => {
  pointed = true
  startle()
})
circle.addEventListener("pointerleave", () => {
  pointed = false
  settle()
})
circle.addEventListener("focus", () => {
  if (circle.matches(":focus-visible")) startle()
})
circle.addEventListener("blur", settle)

addEventListener("focusin", event => use(event.target))
addEventListener("click", event => use(event.target), true)
addEventListener("pointermove", event => {
  // A finger only scrolls, and a page that scrolls under a resting pointer isn't being pointed at.
  if (event.pointerType === "touch" || !(event.movementX || event.movementY)) return
  if (round.contains(event.target as Node | null) || performance.now() - arrived > FIRST_LOOK)
    use(event.target)
})

// The page has stopped once it stays in one place for twelve frames. Not every browser says so itself.
let watching = 0

function whenStill(then: () => void) {
  let y = scrollY
  let frames = 0
  const look = () => {
    frames = scrollY === y ? frames + 1 : 0
    y = scrollY
    if (frames < 12) watching = requestAnimationFrame(look)
    else then()
  }
  cancelAnimationFrame(watching)
  watching = requestAnimationFrame(look)
}

function glide(target: HTMLElement) {
  const behavior: ScrollBehavior = stillWanted.matches ? "auto" : "smooth"
  gliding = true
  round.classList.add("gliding")
  startle()
  // It sets off at once, however much of the journey was still to be scrolled through.
  if (target === stage) startOver()
  else if (at < run) hold(at)
  if (target === stage) scrollTo({ top: 0, behavior })
  else target.scrollIntoView({ block: "start", behavior })
  whenStill(() => {
    gliding = false
    round.classList.remove("gliding")
    settle()
    stretch()
    finder.arrived()
  })
}

// The page's four places. The focus goes along, but it never makes the page jump.
const quietly = { preventScroll: true }
const places: Record<string, () => void> = {
  home,
  journey() {
    finder.choose("film")
    // Along with its heading where both fit on the screen.
    const frame = $(".frame")
    const title = $("#film h2")
    const tall = frame.getBoundingClientRect().bottom - title.getBoundingClientRect().top
    glide(tall < innerHeight - circle.offsetHeight - 40 ? title : frame)
    playFilm()
  },
  faqs() {
    finder.choose("faqs")
    glide($("#facts h2"))
    $("#facts summary").focus(quietly)
  },
  signup() {
    finder.choose("signup")
    const field = matchMedia("(hover: none)").matches ? $("#soon") : email // a touch keyboard would cover what they came to see
    glide($("#soon h2"))
    ;(form.hidden ? thanks : field).focus(quietly)
  },
}

// The logo does the same as the menu's Home. A press that asks for a new tab or window still gets one.
$("header .brand").addEventListener("click", (event: MouseEvent) => {
  if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  event.preventDefault()
  home()
})

menu(round, () => 0)
for (const place of document.querySelectorAll<HTMLElement>("#places button"))
  place.addEventListener("click", places[place.dataset.to!]!)

// ---------- Theme, kept for this visit only ----------

const picker = $(".appearance")
const trigger = picker.querySelector<HTMLElement>(".appearance-trigger")!
const choices = [...picker.querySelectorAll<HTMLElement>("[data-mode]")]
const bars = document.querySelectorAll<HTMLMetaElement>("meta[name=theme-color]")
const wanted = new Map([...bars].map(bar => [bar, bar.media]))

function applyTheme() {
  if (theme === "system") delete root.dataset.theme
  else root.dataset.theme = theme
  journey?.setDark(isDark())
  // The bars of a phone's browser take the page's colour, so they follow the choice too.
  for (const bar of bars)
    bar.media =
      theme === "system" ? wanted.get(bar)! : wanted.get(bar)!.includes(theme) ? "all" : "not all"
  // The button shows what is on screen, so its name says what was chosen.
  const chosen = choices.find(choice => choice.dataset.mode === theme)!.textContent.trim()
  trigger.title =
    theme === "system"
      ? `Appearance: ${chosen}, ${isDark() ? "dark" : "light"} now`
      : `Appearance: ${chosen}`
  trigger.setAttribute("aria-label", trigger.title)
}

function choose(mode: Theme) {
  theme = mode
  for (const choice of choices)
    choice.setAttribute("aria-checked", String(choice.dataset.mode === mode))
  applyTheme()
}

menu(picker, () => choices.findIndex(choice => choice.dataset.mode === theme))
for (const choice of choices)
  choice.addEventListener("click", () => choose(choice.dataset.mode as Theme))
darkWanted.addEventListener("change", applyTheme)
applyTheme()

// ---------- Film ----------

const video = $<HTMLVideoElement>("#film video")
const roll = $("#roll")
const news = $("#film [role=status]")

// It starts as soon as it is in view, so nothing is missed on the way there.
function playFilm() {
  if (!roll.hidden) {
    const large = video.clientWidth * devicePixelRatio > 1400
    news.textContent = ""
    video.src = large ? "assets/pact.mp4" : "assets/pact-small.mp4"
    video.controls = true
    roll.hidden = true
  }
  video.focus({ preventScroll: true })
  resting = true
  watched()
}

roll.addEventListener("click", playFilm)

// Back to the still picture and the play button, so it can be tried again.
video.addEventListener("error", () => {
  const held = document.activeElement === video
  resting = false
  video.controls = false
  video.removeAttribute("src")
  video.load()
  roll.hidden = false
  news.textContent = news.dataset.failed!
  if (held) roll.focus()
})

// The film rests while nobody can see it, unless it has a window of its own.
let inView = true
let resting = false

function watched() {
  const seen = document.pictureInPictureElement === video || (inView && !document.hidden)
  if (!seen && !video.paused) {
    resting = true
    video.pause()
  } else if (seen && resting) {
    resting = false
    video.play().catch(error => console.warn("The film did not start by itself.", error))
  }
}

new IntersectionObserver(([entry]) => {
  inView = entry!.isIntersecting
  watched()
}).observe(video)
document.addEventListener("visibilitychange", watched)
// Closing the small window stops the film just after it says it has left.
video.addEventListener("leavepictureinpicture", () => setTimeout(watched))

// ---------- Email ----------

const form = $<HTMLFormElement>("#interest")
const email = $("#email")
const said = form.querySelector<HTMLElement>("[role=status]")!
const thanks = $("#thanks")
let sending = false

form.addEventListener("submit", async event => {
  event.preventDefault()
  if (sending) return
  sending = true
  said.textContent = ""
  let status = 0
  try {
    // Every field in the form is text, so there is no file for the encoding to trip on.
    status = (
      await fetch(form.action, {
        method: "POST",
        body: new URLSearchParams(new FormData(form) as FormData & Record<string, string>),
        signal: AbortSignal.timeout(15000),
      })
    ).status
  } catch (error) {
    console.warn("The email could not be sent.", error)
  }
  sending = false
  if (status === 204) {
    form.hidden = true
    thanks.classList.add("shown")
    thanks.focus()
  } else if (status === 400) {
    email.setAttribute("aria-invalid", "true")
    said.textContent = said.dataset.wrong!
  } else said.textContent = said.dataset.failed!
})

email.addEventListener("input", () => {
  email.removeAttribute("aria-invalid")
  said.textContent = ""
})

root.dataset.started = ""
root.classList.add("js")
buildSteps()
setStep(0)
new ResizeObserver(() => {
  fit()
  if (!stopping) stretch()
}).observe(stage)
new ResizeObserver(fit).observe(words)
new ResizeObserver(fit).observe(intro.querySelector("p")!)
void open()
