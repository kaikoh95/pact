// The Noise Protocol Framework (salty-crypto) over noble's X25519, ChaCha20-Poly1305 and BLAKE2s, for Node and browsers.
// salty-crypto's own ciphers are never used. The published test cases in sealed/test run through exactly this.
import { chacha20poly1305 } from "@noble/ciphers/chacha.js"
import { x25519 } from "@noble/curves/ed25519.js"
import { blake2s } from "@noble/hashes/blake2.js"
import { hmac } from "@noble/hashes/hmac.js"
import { Handshake, type Algorithms, type DHKeyPair, type Nonce } from "salty-crypto"

export { Handshake }
export type Keys = DHKeyPair

const bytes = (v: DataView) => new Uint8Array(v.buffer, v.byteOffset, v.byteLength)

function nonce(n: Nonce) {
  const b = new Uint8Array(12), v = new DataView(b.buffer)
  v.setUint32(0, n.extra >>> 0, true)
  v.setUint32(4, n.lo >>> 0, true)
  v.setUint32(8, n.hi >>> 0, true)
  return b
}

const unused = () => { throw new Error("not used") }

export const noble: Algorithms = {
  dh: {
    NAME: "25519",
    DHLEN: 32,
    generateKeypair: () => {
      const secret = x25519.utils.randomSecretKey()
      return { secret, public: x25519.getPublicKey(secret) }
    },
    dh: (pair, key) => x25519.getSharedSecret(pair.secret, key),
  },
  aead: {
    NAME: "ChaChaPoly",
    KEYBYTES: 32,
    NONCEBYTES: 12,
    TAGBYTES: 16,
    encrypt: (plain, key, n, more) => chacha20poly1305(bytes(key), nonce(n), more).encrypt(plain),
    decrypt: (sealed, key, n, more) => chacha20poly1305(bytes(key), nonce(n), more).decrypt(sealed),
    encrypt_detached: unused,
    decrypt_detached: unused,
  },
  hash: { NAME: "BLAKE2s", KEYBYTES: 32, OUTBYTES: 32, BLOCKLEN: 64, digest: (input: Uint8Array) => blake2s(input), new: unused } as unknown as Algorithms["hash"],
  hmac: ((key: Uint8Array, data: Uint8Array) => hmac(blake2s, key, data)) as Algorithms["hmac"],
}

export const newKeys = (): Keys => noble.dh.generateKeypair()
