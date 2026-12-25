// Order: the picture stops, their line is dropped, the record says so, the meeting point is told last.
// A step that fails never keeps a later one from happening.

export function showOut(o: {
  stop(): (() => void) | void
  drop(): void
  tell(): void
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
