// The three tricks that need a script. A button plays its trick once: as the pointer or the keyboard arrives
// (data-when="over"), as it is pressed ("down"), or after data-ms.
function just(button, trick) {
  let done = false
  const play = () => { if (!done) { done = true; trick() } }
  const when = button.dataset.when
  if (when === "after") return setTimeout(play, Number(button.dataset.ms))
  for (const type of when === "down" ? ["pointerdown"] : ["pointerover", "focus"]) button.addEventListener(type, play)
}

const changing = document.querySelector("[data-becomes]")
if (changing) just(changing, () => {
  changing.textContent = changing.dataset.becomes
  changing.setAttribute("formaction", changing.dataset.action)
})

const safe = document.querySelector("[data-safe]")
if (safe) just(safe, () => {
  const pay = document.querySelector("[data-pay]")
  const safeFirst = Boolean(safe.compareDocumentPosition(pay) & Node.DOCUMENT_POSITION_FOLLOWING)
  // Only how they are drawn changes: each keeps its place in the page and what it does.
  safe.style.order = safeFirst ? "2" : "1"
  pay.style.order = safeFirst ? "1" : "2"
  pay.style.width = `${safe.offsetWidth}px`
  safe.style.width = `${pay.offsetWidth}px`
})

const clock = document.querySelector("[data-clock]")
if (clock) {
  const started = performance.now()
  setInterval(() => { clock.textContent = ((performance.now() - started) / 1000).toFixed(1) }, 100)
}
