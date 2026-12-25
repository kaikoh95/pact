import { menu } from "./menu.ts"
import { tuck } from "./header.ts"
import { KINDS, another, arrives, atTop, rests, starts } from "./pact.ts"
import type { Mine, State } from "./pact.ts"
import { createPlaces } from "./places.ts"
import {
  EACH,
  REST,
  SLIP,
  fresh,
  movedOn,
  pressed,
  reached,
  rested,
  restStep,
  restores,
  scrolled,
  seated,
  startedOver,
  stretched,
} from "./scroll.ts"
import type { Act, Told, Track, World } from "./scroll.ts"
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
  // The way into Pact is in their Pact's colour: Ember's until they have one.
  if (mine.kind) root.dataset.mine = mine.kind
  else delete root.dataset.mine
  // At rest only their own Pact stands there. Before fit(), so that the drawing measures what is there.
  for (const button of document.querySelectorAll<HTMLElement>("#picks button"))
    button.hidden = state === "chosen" && button.dataset.kind !== mine.kind
  nameRound()
  if (state !== "asking") unpress()
  keepFocus()
  fit()
  keep(reached(track, told(), world()))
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
      beforeMove()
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
    keep(seated(track, told(), world()))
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
    const lost = round.contains(document.activeElement) // asked before it goes
    round.hidden = true
    show("plain")
    if (lost) $("#plain").focus({ preventScroll: true })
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
  keep(stretched(track, told(), world()))
  try {
    journey = await within(LIMIT, load($<HTMLCanvasElement>("#stage canvas")))
    fit()
    gone()
    if (track.owed > SLIP) begin(starts("scroll", stateNow(), mine, Math.random)!)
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
  track = { ...track, owed: 0 }
  setStep(0)
  // The drawing measures the pick boxes as it starts, so it starts before the page changes.
  journey!.start(picked, pickButton(picked).textContent.trim())
  if (!round.hidden) feel(feeling)
  show("telling")
}

function press(picked: Avatar) {
  resume()
  begin(picked)
  holdFirstScreen()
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
  beforeMove()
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
  // Only a focus that can be seen: going home gives their Pact the focus, and after a tap it would hop without end.
  button.addEventListener("focus", () => {
    if (button.matches(":focus-visible")) look(name)
  })
  button.addEventListener("pointerleave", () => look(null))
  button.addEventListener("blur", () => look(null))
}

yesButton.addEventListener("click", answer)
$("#other").addEventListener("click", pickAnother)
back.addEventListener("click", () => {
  beforeMove()
  journey!.goTo(index - 1)
})
$("#next").addEventListener("click", () => {
  beforeMove()
  if (index === last) show("done")
  else journey!.goTo(index + 1)
})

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
// The rules are in scroll.ts. This reads the page for them, and does what they say.
let track = fresh(Math.max(0, scrollY))
let stopping: ReturnType<typeof setTimeout> | number = 0

// Enlarged text, or the plain version: the first screen has to move to be read.
const tooTall = () => stage.offsetHeight > parseFloat(getComputedStyle(stage).minHeight) + 1

const told = (): Told => ({
  state: stateNow(),
  index,
  agreed,
  // Paused, or with reduced motion, it goes from one still picture to the next.
  stepwise: paused || stillWanted.matches,
  tall: tooTall(),
  left: journey ? journey.left() : 0,
})
const world = (): World => ({
  now: performance.now(),
  h: innerHeight,
  gliding,
  drawing: !!journey,
  fingers,
})

// followed: the page is there already. Otherwise a new place is one to go to.
function keep(next: Track, followed = false) {
  const was = track
  track = next
  if (next.run !== was.run) document.body.style.setProperty("--run", `${next.run}px`)
  if (!followed && next.at !== was.at) scrollTo({ top: next.at, behavior: "instant" })
  const wanted = restores(next, tooTall())
  if (wanted && history.scrollRestoration !== wanted) history.scrollRestoration = wanted
}

let fingers = 0

function startRest() {
  clearTimeout(stopping)
  stopping = setTimeout(rest, REST)
}

function rest() {
  const wait = restStep(track, "due", told(), world())
  if (wait.do !== "rest") return keep(wait.track)
  // Up at the very top is home. Asked first, because the page would be moved back down.
  // Not during a glide, which going home would end.
  const top = !gliding && atTop(track.at, track.rising, tooTall(), SLIP * EACH)
  const whose = top ? rests("top", stateNow(), mine, Math.random) : null
  if (whose) homeWith(whose)
  else keep(rested(track, told(), world()))
}

// A press that moves the story along, told of before it does.
function beforeMove() {
  clearTimeout(stopping)
  keep(movedOn(track, told(), world()))
}

// A press that begins a story. What was on its way, a rest or a glide, would undo it.
function holdFirstScreen() {
  clearTimeout(stopping)
  const before = world()
  if (before.gliding) endGlide()
  keep(pressed(track, told(), before))
  if (!before.gliding) return
  // The page's own jump ends a glide, also where keep() saw no reason to move.
  scrollTo({ top: track.at, behavior: "instant" })
  finder.arrived()
}

// The way that was scrolled while the first screen stayed put is taken back.
function startOver() {
  clearTimeout(stopping)
  unpress()
  keep(startedOver(track))
}

function carryOut(act: Act) {
  switch (act.do) {
    case "begin":
      return begin(starts("scroll", stateNow(), mine, Math.random)!)
    case "yes":
      return pressYes()
    case "push":
      return journey!.push(act.by)
    case "step":
      if (act.leave) show("telling")
      if (act.to !== null) journey!.goTo(act.to)
      if (act.end) show("done")
  }
}

addEventListener(
  "scroll",
  () => {
    const { track: next, act, settle, up } = scrolled(track, Math.max(0, scrollY), told(), world())
    if (next === track) return // less than a pixel, and not onto the very top
    // Kept before anything is done: the drawing calls straight back, and finds the page as it is now.
    keep(next, true)
    if (settle) startRest()
    if (up) unpress()
    carryOut(act)
  },
  { passive: true },
)

// Without touch events there are never any fingers, and a rest comes when its time is up.
function countFingers(down: number) {
  fingers = down
  if (restStep(track, "lifted", told(), world()).do === "start") startRest()
}
for (const type of ["touchstart", "touchend", "touchcancel"] as const)
  addEventListener(type, event => countFingers(event.touches.length), { passive: true })
// A touch whose end never came would hold the rest back for good. The wheel or a mouse says that no finger is there.
const noFinger = () => {
  if (fingers) countFingers(0)
}
addEventListener("wheel", noFinger, { passive: true })
addEventListener("pointerdown", event => {
  if (event.pointerType === "mouse") noFinger()
})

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
  // With enlarged text too: a scroll to the top doesn't go home then, because the story is read there.
  const whose = rests("key", stateNow(), mine, Math.random)
  if (!whose) return
  event.preventDefault()
  homeWith(whose)
  scrollTo({ top: 0, behavior: "instant" })
  track = { ...track, at: 0 }
  keep(stretched(track, told(), world())) // from further down the page, the first screen is held only once the page is at the top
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
  // The outline doesn't wait for the flight, and works alone if it can't be fetched.
  finder.open()
  void wings().then(
    made => {
      flight = made
      finder.again()
    },
    error => console.warn("The flight didn’t load.", error),
  )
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
const boxes = {
  film: $("#film .frame"),
  faqs: $("#answers"),
  install: $("#setup"),
  signup: document.querySelector<HTMLElement>("#email") ?? $("#soon > p"),
}
let flight: Flight | null = null
// The avatar's flight is fetched when the circle arrives: nothing before that needs it.
async function wings() {
  const { createFlight } = await import("./flight.ts")
  return createFlight({
    circle,
    flyer: $<HTMLCanvasElement>("#flyer"),
    line: $<HTMLCanvasElement>("#line"),
    after: $("#after"),
    above: {
      film: $("#film > p"),
      faqs: $("#facts h2"),
      install: $("#install h2"),
      signup: $("#soon > p"),
    },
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

// The glide is over, or cut short.
function endGlide() {
  cancelAnimationFrame(watching)
  gliding = false
  round.classList.remove("gliding")
  settle()
}

function glide(target: HTMLElement) {
  const behavior: ScrollBehavior = stillWanted.matches ? "auto" : "smooth"
  gliding = true
  round.classList.add("gliding")
  startle()
  // It sets off at once, however much of the journey was still to be scrolled through.
  if (target === stage) startOver()
  else if (track.at < track.run) keep({ ...track, run: track.at })
  if (target === stage) scrollTo({ top: 0, behavior })
  else target.scrollIntoView({ block: "start", behavior })
  whenStill(() => {
    endGlide()
    rest() // whether it arrived or the visitor took over, a way up to the top counts
    finder.arrived()
  })
}

// The page's five places. The focus goes along, but it never makes the page jump.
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
  install() {
    finder.choose("install")
    glide($("#install h2"))
    $("#setup a").focus(quietly)
  },
  signup() {
    finder.choose("signup")
    // A touch keyboard would cover what they came to see.
    const field = (!matchMedia("(hover: none)").matches && email) || $("#soon")
    glide($("#soon h2"))
    ;(form?.hidden ? $("#thanks") : field).focus(quietly)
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
// A link in the page to one of its places goes there as the menu does.
$('#facts a[href="#install"]').addEventListener("click", event => {
  event.preventDefault()
  places.install!()
})

// ---------- The header tucks away on a scroll down and comes back on a scroll up ----------

let headed = { tucked: false, anchor: Math.max(0, scrollY) }
let navigating = !!location.hash
let measuring = 0

function measure() {
  measuring = 0
  // Kept within the page, so a rubber-band scroll at either end isn't a scroll.
  const y = Math.max(0, Math.min(scrollY, root.scrollHeight - innerHeight))
  headed = tuck(headed, y, navigating)
  root.classList.toggle("tucked", headed.tucked)
  // Past the first screen it lies over the page's words, and needs its own ground.
  root.classList.toggle("raised", stage.getBoundingClientRect().bottom < header.offsetHeight)
}
function navigate() {
  navigating = true
  root.classList.remove("tucked")
}
const letGo = () => (navigating = false)
addEventListener(
  "scroll",
  () => {
    measuring ||= requestAnimationFrame(measure)
  },
  { passive: true },
)
addEventListener("wheel", letGo, { passive: true })
addEventListener("pointerdown", letGo, { passive: true })
addEventListener("keydown", event => (event.key === "Tab" ? navigate() : letGo()))
addEventListener("hashchange", navigate)
header.addEventListener("focusin", navigate)
measure()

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

// ---------- The clip beside the last step ----------

// It loops without sound while it is in view, and is fetched only then. With reduced motion it is a still picture until
// they press Play.
const clip = $<HTMLVideoElement>("#install video")
const hold = $("#hold")
let clipSeen = false
let clipWanted = !stillWanted.matches

function showClip() {
  hold.parentElement!.classList.toggle("paused", !clipWanted)
  const says = clipWanted ? hold.dataset.playing! : hold.dataset.paused!
  hold.setAttribute("aria-label", says)
  hold.title = says
  if (!clipWanted || !clipSeen || document.hidden) return clip.pause()
  if (!clip.getAttribute("src")) clip.src = "assets/install.mp4"
  clip.play().catch(error => console.warn("The clip did not start by itself.", error))
}

hold.hidden = false
hold.addEventListener("click", () => {
  clipWanted = !clipWanted
  showClip()
})
new IntersectionObserver(([entry]) => {
  clipSeen = entry!.isIntersecting
  showClip()
}).observe(clip)
document.addEventListener("visibilitychange", showClip)
showClip()

// ---------- Email ----------

// The form is in the page only when the site was built with a list to send to.
const form = document.querySelector<HTMLFormElement>("#interest")
const email = document.querySelector<HTMLElement>("#email")
if (form && email) {
  const WHOLE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
  const said = form.querySelector<HTMLElement>("[role=status]")!
  const thanks = $("#thanks")
  let sending = false

  form.addEventListener("submit", async event => {
    event.preventDefault()
    if (sending) return
    const sent = new FormData(form)
    const typed = sent.get("email")
    const address = typeof typed === "string" ? typed.trim() : ""
    said.textContent = ""
    if (!WHOLE.test(address)) {
      email.setAttribute("aria-invalid", "true")
      said.textContent = said.dataset.wrong!
      return
    }
    sending = true
    let status = 0
    try {
      // Nobody can see the website box, so only a robot fills it in. It is thanked and nothing is sent.
      status = sent.get("website")
        ? 204
        : (
            await fetch(form.dataset.url!, {
              method: "POST",
              headers: {
                apikey: form.dataset.key!,
                "content-type": "application/json",
                "content-profile": "pact",
              },
              body: JSON.stringify({ p_email: address }),
              signal: AbortSignal.timeout(15000),
            })
          ).status
    } catch (error) {
      console.warn("The email could not be sent.", error)
    }
    sending = false
    if (status >= 200 && status < 300) {
      form.hidden = true
      thanks.classList.add("shown")
      thanks.focus()
    } else if (status === 400) {
      email.setAttribute("aria-invalid", "true")
      said.textContent = said.dataset.wrong!
    } else said.textContent = said.dataset.failed!
  })

  // The field being typed in is the current place. Nothing glides: the browser brings the field into view itself.
  email.addEventListener("focus", () => finder.typing("signup"))
  email.addEventListener("blur", () => finder.typing(null))

  email.addEventListener("input", () => {
    email.removeAttribute("aria-invalid")
    said.textContent = ""
  })
}

root.dataset.started = ""
root.classList.add("js")
buildSteps()
setStep(0)
new ResizeObserver(() => {
  fit()
  if (!track.moving) keep(stretched(track, told(), world()))
}).observe(stage)
new ResizeObserver(fit).observe(words)
new ResizeObserver(fit).observe(intro.querySelector("p")!)
void open()
