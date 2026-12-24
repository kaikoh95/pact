// Gathers what the microphone hears into stretches of 20 ms, which is what one packet holds. It gives nothing out.
registerProcessor("pact-ear", class extends AudioWorkletProcessor {
  held = new Float32Array(960)
  at = 0
  process([input]) {
    const sound = input[0]
    // with no microphone behind it there is silence, and the numbers of the packets go on
    for (let i = 0; i < 128; i++) {
      this.held[this.at++] = sound ? sound[i] : 0
      if (this.at < 960) continue
      this.port.postMessage(this.held, [this.held.buffer])
      this.held = new Float32Array(960)
      this.at = 0
    }
    return true
  }
})
