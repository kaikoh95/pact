// What goes to the loudspeaker: each voice's stretches of 20 ms in the order of their numbers, mixed, with a little held
// back so that a late one isn't missed. It holds 2 to begin with, one more after each gap, at most 12, and one less after
// 2 quiet seconds. It also measures each voice, and makes the soft tone that says "I heard you".
const SIZE = 960 // samples in a stretch of 20 ms at 48,000 a second
const MOST = 12
const TONE = 2880 // 60 ms

registerProcessor("pact-mouth", class extends AudioWorkletProcessor {
  voices = new Map()
  tone = 0 // samples of it still to play

  constructor() {
    super()
    this.port.onmessage = ({ data }) => {
      if (data.tone) return void (this.speaking() || (this.tone = TONE))
      const voice = this.voice(data.voice)
      if (data.hush !== undefined) {
        voice.floor = data.hush
        voice.have.clear()
        voice.now = voice.next = voice.ran = undefined
        return void this.port.postMessage({ voice: data.voice, level: 0 })
      }
      const { number, samples } = data
      if (number <= voice.floor || voice.next !== undefined && number < voice.next) return
      // it ran dry and then went on where it was: that was a gap, not the end of what was said
      if (voice.ran !== undefined && number >= voice.ran && number < voice.ran + 25) voice.want = Math.min(MOST, voice.want + 1)
      voice.ran = undefined
      voice.have.set(number, samples)
    }
  }

  voice(id) {
    let voice = this.voices.get(id)
    if (!voice) this.voices.set(id, voice = { have: new Map(), want: 2, floor: -1, next: undefined, now: undefined, at: 0, waited: 0, calm: 0, low: 99, sum: 0, count: 0, ran: undefined })
    return voice
  }

  speaking() {
    return [...this.voices.values()].some(voice => voice.now || voice.next !== undefined || voice.have.size)
  }

  /** The next stretch of a voice, silence for one that is missing, or nothing if there is nothing to play. */
  following(voice) {
    if (voice.next === undefined) {
      // a few are waited for, though not for ever: what is left of a sentence may be fewer
      if (!voice.have.size) return
      if (voice.have.size < voice.want && ++voice.waited * 128 < (voice.want + 2) * SIZE) return
      voice.next = Math.min(...voice.have.keys())
      voice.waited = 0
    }
    if (!voice.have.size) {
      voice.ran = voice.next
      voice.next = undefined
      return
    }
    const first = Math.min(...voice.have.keys()), depth = Math.max(...voice.have.keys()) - voice.next
    if (first > voice.next + 50) voice.next = first // far ahead: there is no point in waiting through the gap
    voice.low = Math.min(voice.low, depth)
    let samples = voice.have.get(voice.next)
    voice.have.delete(voice.next++)
    if (!samples) {
      voice.want = Math.min(MOST, voice.want + 1)
      voice.calm = 0
      samples = new Float32Array(SIZE)
    }
    if (++voice.calm >= 100) {
      // two seconds without a gap, and always some to spare: one is dropped, and everything after it comes sooner
      if (voice.low >= 2) {
        voice.have.delete(voice.next++)
        voice.want = Math.max(1, voice.want - 1)
      }
      voice.calm = 0
      voice.low = 99
    }
    return samples
  }

  process(_, [[out]]) {
    for (const [id, voice] of this.voices) {
      for (let i = 0; i < 128; i++) {
        if (!voice.now) {
          voice.now = this.following(voice)
          voice.at = 0
          if (!voice.now) {
            if (voice.count) this.port.postMessage({ voice: id, level: voice.sum = voice.count = 0 })
            break
          }
        }
        const sample = voice.now[voice.at++]
        out[i] += sample
        voice.sum += sample * sample
        if (++voice.count === SIZE) {
          this.port.postMessage({ voice: id, level: Math.sqrt(voice.sum / SIZE) })
          voice.sum = voice.count = 0
        }
        if (voice.at === SIZE) voice.now = undefined
      }
    }
    for (let i = 0; i < 128 && this.tone; i++, this.tone--) {
      const fade = Math.min(1, this.tone / 240, (TONE - this.tone) / 240)
      out[i] += 0.07 * fade * Math.sin(this.tone * 2 * Math.PI * 660 / 48_000)
    }
    return true
  }
})
