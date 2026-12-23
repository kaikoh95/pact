// Looks again when the queue next moves.
const queue = document.querySelector("[data-next]")
if (queue) setTimeout(() => location.replace("/help"), Number(queue.dataset.next))
