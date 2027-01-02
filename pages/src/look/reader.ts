import type Read from "jsqr"

type Detector = { detect(from: HTMLVideoElement): Promise<{ rawValue: string }[]> }
const Detects = (globalThis as unknown as { BarcodeDetector?: { new (o: { formats: string[] }): Detector; getSupportedFormats(): Promise<string[]> } }).BarcodeDetector
const WIDE = 640

/** What reads a code in a camera's picture: the browser's own where it has one, and else one that comes with the page. */
export async function openReader(): Promise<(video: HTMLVideoElement) => Promise<string | undefined>> {
  if (Detects && (await Detects.getSupportedFormats().catch((): string[] => [])).includes("qr_code")) {
    const detector = new Detects({ formats: ["qr_code"] })
    return async (video) => (await detector.detect(video))[0]?.rawValue
  }
  const module = (await import("jsqr")).default as unknown as typeof Read & { default?: typeof Read }
  const read = module.default ?? module
  const canvas = document.createElement("canvas"), g = canvas.getContext("2d", { willReadFrequently: true })!
  return async (video) => {
    canvas.width = WIDE
    canvas.height = Math.round((WIDE * video.videoHeight) / video.videoWidth)
    g.drawImage(video, 0, 0, canvas.width, canvas.height)
    const { data, width, height } = g.getImageData(0, 0, canvas.width, canvas.height)
    return read(data, width, height, { inversionAttempts: "dontInvert" })?.data
  }
}
