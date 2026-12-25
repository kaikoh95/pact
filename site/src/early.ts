// Runs before the first paint, so the plain version never flashes while the drawing loads.
document.documentElement.classList.add("js", "loading")
setTimeout(() => {
  const { classList, dataset } = document.documentElement
  if (!("started" in dataset)) classList.remove("js", "loading")
}, 8000)
