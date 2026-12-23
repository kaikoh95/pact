import { menu } from "./menu.js"

const LIMIT = 8000

const $ = selector => document.querySelector(selector)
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
const steps = [...$("#steps").children].map(item => ({
  title: item.querySelector("b").textContent,
  line: item.querySelector("span").textContent,
  asks: "ask" in item.dataset,
}))
const last = steps.length - 1
const askAt = steps.findIndex(step => step.asks)

const stillWanted = matchMedia("(prefers-reduced-motion: reduce)")
const darkWanted = matchMedia("(prefers-color-scheme: dark)")

let journey = null
let kind = null
let index = 0
let agreed = false
let paused = false
let theme = "system"
let lastFit = ""

const isDark = () => theme === "dark" || (theme === "system" && darkWanted.matches)
const pickButton = name => $(`#picks [data-kind="${name}"]`)

function show(state) {
  stage.dataset.state = state
  keepFocus()
  fit()
}

const focusWords = () => (words.checkVisibility() ? words : $("#plain")).focus({ preventScroll: true })

// A button that has just gone would drop the keyboard user back to the top of the page.
// The browser may have let go of it already, so the page remembers which one had the focus.
const usable = element => !element.disabled && element.checkVisibility({ visibilityProperty: true })
let held = null

stage.addEventListener("focusin", event => { held = event.target })
stage.addEventListener("focusout", event => { if (event.relatedTarget || usable(event.target)) held = null })

function keepFocus() {
  if (held && !usable(held)) focusWords()
}

// ---------- Captions and steps ----------

function buildSteps() {
  // Every caption sits unseen in the same place, so the longest one sets its height and nothing jumps.
  for (const { title, line } of steps) {
    const sizer = now.cloneNode(true)
    sizer.removeAttribute("id")
    sizer.className = "sizer"
    sizer.setAttribute("aria-hidden", "true")
    sizer.querySelector("h2").textContent = title
    sizer.querySelector("p").textContent = line
    $("#caption").append(sizer)
  }
  steps.forEach(({ title }, i) => {
    const button = document.createElement("button")
    button.type = "button"
    button.append(document.createElement("i"))
    button.setAttribute("aria-label", dots.dataset.name.replace("{n}", i + 1).replace("{all}", steps.length).replace("{title}", title))
    button.addEventListener("click", () => journey.goTo(i))
    dots.append(button)
  })
}

function setStep(next) {
  const { title, line } = steps[next]
  const heading = now.querySelector("h2")
  if (heading.textContent !== title) {
    heading.textContent = title
    now.querySelector("p").textContent = line
    now.animate([{ opacity: 0 }, { opacity: 1 }], 200)
  }
  index = next
  back.disabled = index === 0
  ;[...dots.children].forEach((dot, i) => {
    if (i === index) dot.setAttribute("aria-current", "step")
    else dot.removeAttribute("aria-current")
    dot.style.setProperty("--k", i < index ? 1 : 0)
  })
  keepFocus()
}

const setProgress = k => dots.children[index].style.setProperty("--k", k)

function lockSteps() {
  ;[...dots.children].forEach((dot, i) => { dot.disabled = i > askAt && !agreed })
}

// ---------- The drawing ----------

// How much of the stage's top and bottom the words cover right now.
function safe() {
  const box = stage.getBoundingClientRect()
  const picking = stage.dataset.state === "intro"
  const above = picking ? intro.querySelector("p") : header
  const below = picking ? bar : [...words.children].find(child => child.checkVisibility()) ?? bar
  return {
    top: Math.round(above.getBoundingClientRect().bottom - box.top),
    right: 0,
    bottom: Math.round(box.bottom - below.getBoundingClientRect().top),
    left: 0,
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

const events = {
  onStep: setStep,
  onProgress: setProgress,
  onAsk(open) {
    if (open) show("asking")
    else if (stage.dataset.state === "asking") show("telling")
  },
  onEnd: show,
  onFail(error) {
    console.warn("The drawing stopped.", error)
    journey = kind = null
    leave()
    show("plain")
  },
}

async function load(canvas) {
  const { createJourney } = await import("./journey/journey.js")
  const slots = () => Object.fromEntries(["water", "fire", "grass"].map(name => [name, pickButton(name).getBoundingClientRect()]))
  return createJourney(canvas, { circle: home.firstElementChild, slots, safe, dark: isDark(), still: stillWanted.matches, ...events })
}

// A drawing that arrives after the limit is thrown away.
function within(limit, promise) {
  return new Promise((resolve, reject) => {
    let late = false
    const timer = setTimeout(() => {
      late = true
      reject(new Error("too slow"))
    }, limit)
    promise.then(value => (late ? value.destroy() : resolve(value)), reject).finally(() => clearTimeout(timer))
  })
}

async function open() {
  root.classList.add("loading")
  stage.dataset.state = "intro"
  try {
    journey = await within(LIMIT, load($("#stage canvas")))
    fit()
  } catch (error) {
    console.warn("The drawing could not start.", error)
    show("plain")
  }
  root.classList.remove("loading")
}

// ---------- What the visitor does ----------

function setPaused(value) {
  paused = value
  stage.classList.toggle("paused", paused)
}

function resume() {
  if (!paused) return
  setPaused(false)
  journey.play()
}

function begin(picked) {
  kind = picked
  agreed = false
  lockSteps()
  setStep(0)
  // The drawing measures the pick boxes as it starts, so it starts before the page changes.
  journey.start(kind, pickButton(kind).textContent.trim())
  resume()
  show("telling")
  focusWords()
}

function answer(yes) {
  agreed = yes
  lockSteps()
  resume()
  journey.answer(yes)
  focusWords()
}

function pickAnother() {
  setPaused(false)
  journey.intro()
  show("intro")
  pickButton(kind).focus()
}

for (const button of document.querySelectorAll("#picks button")) {
  const name = button.dataset.kind
  const look = value => journey?.look(value)
  button.addEventListener("click", () => begin(name))
  button.addEventListener("pointerenter", () => look(name))
  button.addEventListener("focus", () => look(name))
  button.addEventListener("pointerleave", () => look(null))
  button.addEventListener("blur", () => look(null))
}

$("#yes").addEventListener("click", () => answer(true))
$("#no").addEventListener("click", () => answer(false))
$("#again").addEventListener("click", () => begin(kind))
$("#other").addEventListener("click", pickAnother)
$("#restart").addEventListener("click", pickAnother)
back.addEventListener("click", () => journey.goTo(index - 1))
$("#next").addEventListener("click", () => (index === last ? show("done") : journey.goTo(index + 1)))

pauseButton.addEventListener("click", () => {
  setPaused(!paused)
  if (paused) journey.pause()
  else journey.play()
  const said = $("#said")
  said.textContent = paused ? said.dataset.paused : said.dataset.playing
})

stillWanted.addEventListener("change", () => {
  journey?.setStill(stillWanted.matches)
  if (!stillWanted.matches && !paused) journey?.play()
  keepFocus()
  fit()
})

// ---------- The avatar's round window ----------

// Once the journey's last line has gone past the top, the picked avatar rests there and leads back.
// The drawing fills it, and is told how it feels: null when it is out of sight.
const home = $("#home")
const passed = () => $(".preview").getBoundingClientRect().bottom <= 0
let feeling = null
let pointed = false
let climbing = false
let calming = 0
let leaving = 0
let watching = 0

function feel(what) {
  if (what !== feeling) journey?.mood(feeling = what)
}

function startle() {
  clearTimeout(calming)
  feel("surprised")
}

// It takes a moment to get over it.
function settle() {
  clearTimeout(calming)
  calming = setTimeout(() => {
    if (!home.hidden && !climbing && !pointed && !home.matches(":focus-visible")) feel("calm")
  }, 900)
}

function stopClimbing() {
  climbing = false
  home.classList.remove("climbing")
  clearTimeout(leaving)
  cancelAnimationFrame(watching)
}

function appear() {
  home.hidden = false
  if (!pointed && !climbing) feel("calm")
}

async function leave() {
  stopClimbing()
  clearTimeout(calming)
  pointed = false
  home.hidden = true
  // The drawing carries on until the shrink and fade are over.
  await Promise.allSettled(home.getAnimations().map(animation => animation.finished))
  if (home.hidden) feel(null)
}

// The page has stopped scrolling. Half way it stays, and at the top it holds its face before it goes.
function arrived() {
  if (passed()) {
    stopClimbing()
    settle()
  } else leaving = setTimeout(() => {
    if (!passed()) return leave()
    stopClimbing()
    settle()
  }, 700)
}

// It has stopped once it stays in one place for twelve frames. Not every browser says so itself.
function whenStill(then) {
  let y = scrollY
  let frames = 0
  const look = () => {
    frames = scrollY === y ? frames + 1 : 0
    y = scrollY
    if (frames < 12) watching = requestAnimationFrame(look)
    else then()
  }
  watching = requestAnimationFrame(look)
}

new IntersectionObserver(([entry]) => {
  if (climbing) return
  if (kind && entry.intersectionRatio >= 1) appear()
  else if (!home.hidden) leave()
}, { rootMargin: "99999px 0px -100% 0px", threshold: 1 }).observe($(".preview"))

home.addEventListener("pointerenter", () => { pointed = true; startle() })
home.addEventListener("pointerleave", () => { pointed = false; settle() })
home.addEventListener("focus", () => { if (home.matches(":focus-visible")) startle() })
home.addEventListener("blur", settle)

home.addEventListener("click", () => {
  stopClimbing()
  climbing = true
  home.classList.add("climbing")
  startle()
  scrollTo({ top: 0, behavior: stillWanted.matches ? "auto" : "smooth" })
  if (stage.dataset.state === "intro") pickButton(kind).focus({ preventScroll: true })
  else focusWords()
  whenStill(arrived)
})

// ---------- Theme, kept for this visit only ----------

const picker = $(".appearance")
const trigger = picker.querySelector(".appearance-trigger")
const choices = [...picker.querySelectorAll("[data-mode]")]

function applyTheme() {
  if (theme === "system") delete root.dataset.theme
  else root.dataset.theme = theme
  journey?.setDark(isDark())
  // The button shows what is on screen, so its name says what was chosen.
  const chosen = choices.find(choice => choice.dataset.mode === theme).textContent.trim()
  trigger.title = theme === "system" ? `Appearance: ${chosen}, ${isDark() ? "dark" : "light"} now` : `Appearance: ${chosen}`
  trigger.setAttribute("aria-label", trigger.title)
}

function choose(mode) {
  theme = mode
  for (const choice of choices) choice.setAttribute("aria-checked", String(choice.dataset.mode === mode))
  applyTheme()
}

menu(picker, () => choices.findIndex(choice => choice.dataset.mode === theme))
for (const choice of choices) choice.addEventListener("click", () => choose(choice.dataset.mode))
darkWanted.addEventListener("change", applyTheme)
applyTheme()

// ---------- Film ----------

const video = $("#film video")
const roll = $("#roll")
const news = $("#film [role=status]")

roll.addEventListener("click", () => {
  const large = video.clientWidth * devicePixelRatio > 1400
  news.textContent = ""
  video.src = large ? "assets/pact.mp4" : "assets/pact-small.mp4"
  video.controls = true
  video.focus()
  roll.hidden = true
  video.play().catch(error => console.warn("The film did not start by itself.", error))
})

// Back to the still picture and the play button, so it can be tried again.
video.addEventListener("error", () => {
  const held = document.activeElement === video
  video.controls = false
  video.removeAttribute("src")
  video.load()
  roll.hidden = false
  news.textContent = news.dataset.failed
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
    video.play().catch(error => console.warn("The film did not carry on by itself.", error))
  }
}

new IntersectionObserver(([entry]) => {
  inView = entry.isIntersecting
  watched()
}).observe(video)
document.addEventListener("visibilitychange", watched)
// Closing the small window stops the film just after it says it has left.
video.addEventListener("leavepictureinpicture", () => setTimeout(watched))

// ---------- Email ----------

const form = $("#interest")
const email = $("#email")
const said = form.querySelector("[role=status]")
const thanks = $("#thanks")
let sending = false

form.addEventListener("submit", async event => {
  event.preventDefault()
  if (sending) return
  sending = true
  said.textContent = ""
  let status = 0
  try {
    status = (await fetch(form.action, { method: "POST", body: new URLSearchParams(new FormData(form)), signal: AbortSignal.timeout(15000) })).status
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
    said.textContent = said.dataset.wrong
  } else said.textContent = said.dataset.failed
})

email.addEventListener("input", () => {
  email.removeAttribute("aria-invalid")
  said.textContent = ""
})

root.dataset.started = ""
root.classList.add("js")
buildSteps()
setStep(0)
new ResizeObserver(fit).observe(stage)
new ResizeObserver(fit).observe(words)
new ResizeObserver(fit).observe(intro.querySelector("p"))
open()
