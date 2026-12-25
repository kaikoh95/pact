import { soundWay, TOGETHER, unbundle } from "../../../service/src/sound.ts"

export function openSoundBack(o: {
  direct(): ((packet: Uint8Array) => void) | undefined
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
    sealedSound(message: Uint8Array): Uint8Array[] {
      gaveUp = true
      return unbundle(message)
    },
  }
}
