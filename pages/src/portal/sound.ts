// Which line a call's sound leaves a browser by. It goes the way the Mac's last sound and pictures came: the Mac knows
// best when the direct line has stopped answering.
import { soundWay, TOGETHER, unbundle } from "../../../service/src/sound.ts"

export function openSoundBack(o: {
  direct(): ((packet: Uint8Array) => void) | undefined // the direct line's sound channel, while it is open
  sealed(message: Uint8Array): void
}) {
  let gaveUp = false
  const way = soundWay({ send: o.sealed, together: TOGETHER })
  return {
    send(packet: Uint8Array): void {
      way.over(gaveUp ? undefined : o.direct())
      way.send(packet)
    },
    cameDirect: () => void (gaveUp = false),
    cameSealed: () => void (gaveUp = true),
    /** A message of sound off the sealed line: its packets. */
    sealedSound(message: Uint8Array): Uint8Array[] {
      gaveUp = true
      return unbundle(message)
    },
  }
}
