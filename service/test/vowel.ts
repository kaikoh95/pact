/** A voice without words: a buzz at 120 Hz through the three formants of an "a", which the detector takes for speech. */
export const vowel = (() => {
  const out = new Int16Array(16_000), formants = [[700, 110], [1220, 120], [2600, 160]] as const
  const kept = formants.map(() => [0, 0])
  for (let i = 0; i < out.length; i++) {
    const t = i / 16_000, pitch = 120 + 12 * Math.sin(2 * Math.PI * 3 * t)
    let sound = i % Math.round(16_000 / pitch) === 0 ? 1 : 0
    formants.forEach(([at, wide], f) => {
      const r = Math.exp(-Math.PI * wide / 16_000), [one, two] = kept[f]! as [number, number]
      const next = sound * (1 - r) + 2 * r * Math.cos(2 * Math.PI * at / 16_000) * one - r * r * two
      kept[f] = [next, one]
      sound = next * 4
    })
    out[i] = Math.max(-1, Math.min(1, sound * 3 * (0.7 + 0.3 * Math.sin(2 * Math.PI * 4 * t)))) * 20_000
  }
  return out
})()
