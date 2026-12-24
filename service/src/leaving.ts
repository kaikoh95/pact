// The order in which somebody is shown out. A friend's visit ends like this, and so does a browser that is removed:
// the picture stops, their line is dropped, the record says so, and the meeting point is told last. A step that fails
// never keeps a later one from happening: whoever is on their way out must not stay in because a disk was full.

export function showOut(o: {
  stop(): (() => void) | void // from here on no picture is theirs. What it gives back writes that it ended
  drop(): void // their line
  tell(): void // the meeting point
}): void {
  let write: (() => void) | void = undefined
  try {
    write = o.stop()
  } finally {
    try {
      o.drop()
    } finally {
      try {
        write?.()
      } finally {
        o.tell()
      }
    }
  }
}
