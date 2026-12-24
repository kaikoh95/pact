// The browser's end of the direct line, which the Mac offers once a live picture is on. What passes to set it up goes
// over the sealed line (kind 3), so the Mac's certificate can't be swapped on the way.
import type { Sealed } from "../../../sealed/src/seal.ts"
import type { Wire } from "../wire.ts"

/** cameDirect: something came over the direct line. */
export function openDirect(cameDirect: () => void = () => {}) {
  let peer: RTCPeerConnection | undefined, channel: RTCDataChannel | undefined, sound: RTCDataChannel | undefined, early: RTCIceCandidateInit[] = []

  function close() {
    peer?.close()
    peer = channel = sound = undefined
    early = []
  }

  async function heard(to: Wire, sealed: Sealed, text: string) {
    if (typeof RTCPeerConnection === "undefined") return
    try {
      const said = JSON.parse(text) as { offer?: string; candidate?: string; mid?: string }
      if (said.offer) {
        close()
        const made = (peer = new RTCPeerConnection())
        made.onicecandidate = (event) => event.candidate && sealed.send(3, JSON.stringify({ candidate: event.candidate.candidate, mid: event.candidate.sdpMid }))
        made.ondatachannel = ({ channel: open }) => {
          if (open.label === "sound") {
            sound = open
            open.binaryType = "arraybuffer"
            open.onmessage = (event) => {
              cameDirect()
              to.onsound?.(new Uint8Array(event.data as ArrayBuffer))
            }
            return
          }
          if (open.label !== "pact") return // the pictures' one
          channel = open
          open.binaryType = "arraybuffer"
          open.onmessage = (event) => {
            cameDirect()
            to.onpicture?.(new Uint8Array(event.data as ArrayBuffer), "direct")
          }
        }
        await made.setRemoteDescription({ type: "offer", sdp: said.offer })
        await made.setLocalDescription()
        sealed.send(3, JSON.stringify({ answer: made.localDescription!.sdp }))
        for (const one of early.splice(0)) await made.addIceCandidate(one)
      } else if (said.candidate) {
        const one = { candidate: said.candidate, sdpMid: said.mid ?? null }
        if (peer?.remoteDescription) await peer.addIceCandidate(one)
        else early.push(one)
      }
    } catch {
      close() // it doesn't open, and the pictures stay on the sealed line
    }
  }

  /** Sends a packet of sound over its own channel, while there is one. */
  const soundOver = () => (sound?.readyState === "open" ? (packet: Uint8Array) => sound!.send(packet as Uint8Array<ArrayBuffer>) : undefined)

  return { heard, close, soundOver, send: (message: Uint8Array) => void (channel?.readyState === "open" && channel.send(message as Uint8Array<ArrayBuffer>)) }
}
