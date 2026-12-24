// Runs before the first paint, so the plain version never flashes while the drawing loads.
document.documentElement.classList.add("js", "loading")
// If main.js never arrives, the page goes back to how it is without scripts. Once it has started, it decides.
setTimeout(() => {
  const { classList, dataset } = document.documentElement
  if (!("started" in dataset)) classList.remove("js", "loading")
}, 8000)
