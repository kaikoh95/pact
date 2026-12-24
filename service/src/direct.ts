// The direct line to one browser. What it takes to trust it, the certificate's fingerprint, travels only over the sealed
// line, so nobody in between can put a certificate of their own there.
import * as native from "node-datachannel"

// What mattered in the trial: with the usual 10 tries the line didn't come back after 3 seconds of nothing.
native.setSctpSettings({ minRetransmitTimeout: 60, maxRetransmitTimeout: 400, initialRetransmitTimeout: 200, initialCongestionWindow: 32, delayedSackTime: 5, maxRetransmitAttempts: 100 })

export type Told = { offer: string } | { candidate: string; mid: string } // for the browser, over the sealed line

export function openDirect(o: {
  stun: string[]; bind?: string
  tell(message: Told): void
  open(send: (bytes: Uint8Array) => void): void
  heard(bytes: Buffer): void
  closed(): void // once, however it ends, also if it never opened
  sound?: { open(send: (packet: Uint8Array) => void): void; heard(packet: Buffer): void } // the second channel
}) {
  const peer = new native.PeerConnection("pact", { iceServers: o.stun, ...(o.bind && { bindAddress: o.bind }), disableAutoNegotiation: true })
  let over = false
  function close() {
    if (over) return
    over = true
    try { peer.close() } catch { /* closed already */ }
    o.closed()
  }
  peer.onLocalDescription(sdp => { if (!over) o.tell({ offer: sdp }) })
  peer.onLocalCandidate((candidate, mid) => { if (!over) o.tell({ candidate, mid }) })
  peer.onStateChange(state => { if (state === "failed" || state === "closed" || state === "disconnected") close() })

  // The pictures' channel: in order, and sent again until it arrives. Another, without either, can be made beside it.
  const pictures = peer.createDataChannel("pact")
  pictures.onOpen(() => o.open(bytes => { if (!over && pictures.isOpen()) pictures.sendMessageBinary(bytes) }))
  pictures.onMessage(message => o.heard(Buffer.from(message as ArrayBuffer)))
  pictures.onClosed(close)
  // Sound has a channel of its own beside it, without order and never sent again: what comes late is of no use.
  if (o.sound) {
    const { open, heard } = o.sound
    const sound = peer.createDataChannel("sound", { unordered: true, maxRetransmits: 0 })
    sound.onOpen(() => open(packet => { if (!over && sound.isOpen()) sound.sendMessageBinary(packet) }))
    sound.onMessage(message => heard(Buffer.from(message as ArrayBuffer)))
    sound.onClosed(() => {}) // without one the library keeps the channel, and with it the program, for ever
  }
  peer.setLocalDescription("offer")

  // What the browser says comes from outside: a fault in it ends this line, and nothing else.
  return {
    answer(sdp: string) { try { peer.setRemoteDescription(sdp, "answer") } catch { close() } },
    candidate(candidate: string, mid: string) { try { peer.addRemoteCandidate(candidate, mid) } catch { /* one that can't be used */ } },
    close,
  }
}

/** Lets go of the library's own threads, which would otherwise keep the program running after its last line closed. */
export const cleanup = () => native.cleanup()
