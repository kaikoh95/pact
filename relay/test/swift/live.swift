// A stand-in for the Mac's hands: a moving picture of its own making, as H.264 from this Mac's own encoder.
//   live <width> <height> <frames a second> <bits a second> [scroll|still|mixed]
// Out, on standard output, for each picture:  u32 length of the rest, u8 flags (1: can be shown by itself), f64 ms since 1970, then
// H.264 in Annex B, with SPS and PPS in front of every fresh picture. All numbers are big endian.
// In, on standard input, one a line:  key | rate <bits a second> | fps <n> | stop
//   next: from the first one on, a picture is only made when one is asked for this way. They add up to at most 8
// The picture carries its own clock: 40 squares of 24 px along the top, black or white, most significant first:
// the low 32 bits of the ms since 1970, then an 8-bit sum of its bytes. So a browser can read back when it was drawn.
import AppKit
import CoreMedia
import VideoToolbox

let arg = CommandLine.arguments
let W = Int(arg[1])!, H = Int(arg[2])!, mode = arg.count > 5 ? arg[5] : "mixed"
var fps = Double(arg[3])!, wantKey = true, stop = false, asked: Int? = nil
setvbuf(stdout, nil, _IOFBF, 1 << 20)
let lock = NSLock()

var session: VTCompressionSession?
let spec = [kVTVideoEncoderSpecification_EnableLowLatencyRateControl: true] as CFDictionary
guard VTCompressionSessionCreate(allocator: nil, width: Int32(W), height: Int32(H), codecType: kCMVideoCodecType_H264, encoderSpecification: spec, imageBufferAttributes: nil, compressedDataAllocator: nil, outputCallback: nil, refcon: nil, compressionSessionOut: &session) == noErr, let session else { fatalError("no encoder") }
func set(_ key: CFString, _ value: Any) { let r = VTSessionSetProperty(session, key: key, value: value as CFTypeRef); if r != noErr { fputs("\(key) \(r)\n", stderr) } }
set(kVTCompressionPropertyKey_RealTime, true)
set(kVTCompressionPropertyKey_ProfileLevel, kVTProfileLevel_H264_ConstrainedBaseline_AutoLevel)
set(kVTCompressionPropertyKey_AllowFrameReordering, false)
set(kVTCompressionPropertyKey_ExpectedFrameRate, fps)
set(kVTCompressionPropertyKey_AverageBitRate, Int(arg[4])!)
set(kVTCompressionPropertyKey_MaxKeyFrameInterval, 100_000) // only when asked

Thread.detachNewThread {
  while let line = readLine() {
    let p = line.split(separator: " ")
    lock.lock()
    switch p.first {
    case "key": wantKey = true
    case "rate": if let n = Int(p[1]) { set(kVTCompressionPropertyKey_AverageBitRate, n) }
    case "fps": if let n = Double(p[1]) { fps = n }
    case "next": asked = min((asked ?? 0) + 1, 8)
    case "stop": stop = true
    default: break
    }
    lock.unlock()
  }
  exit(0) // never outlives whoever started it
}

// A long page of words, drawn once, that scrolls by.
let tall = 6000
func canvas(_ w: Int, _ h: Int, _ data: UnsafeMutableRawPointer? = nil, _ row: Int = 0) -> CGContext {
  CGContext(data: data, width: w, height: h, bitsPerComponent: 8, bytesPerRow: row, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)!
}
let page = canvas(W, tall)
page.setFillColor(CGColor(gray: 0.98, alpha: 1)); page.fill(CGRect(x: 0, y: 0, width: W, height: tall))
let ns = NSGraphicsContext(cgContext: page, flipped: false); NSGraphicsContext.current = ns
var y = 0, n = 0
let some = "lamp desk brass linen warm shade cord oak price arrives Friday basket colour quiet corner reading light sturdy base switch compare three shops choose cheaper one".split(separator: " ")
while y < tall - 40 {
  if n % 9 == 4 {
    for i in 0..<4 { page.setFillColor(CGColor(red: Double((n * 37 + i * 61) % 255) / 255, green: Double((n * 91 + i * 23) % 255) / 255, blue: 0.6, alpha: 1)); page.fill(CGRect(x: 40 + i * 300, y: y, width: 270, height: 170)) }
    y += 190
  } else {
    let words = (0..<16).map { String(some[(n * 7 + $0 * 5) % some.count]) }.joined(separator: " ")
    (words as NSString).draw(at: NSPoint(x: 40, y: y), withAttributes: [.font: NSFont.systemFont(ofSize: n % 5 == 0 ? 24 : 14), .foregroundColor: NSColor(white: 0.15, alpha: 1)])
    y += n % 5 == 0 ? 36 : 24
  }
  n += 1
}
let pageImage = page.makeImage()!

var pool: CVPixelBufferPool?
CVPixelBufferPoolCreate(nil, nil, [kCVPixelBufferWidthKey: W, kCVPixelBufferHeightKey: H, kCVPixelBufferPixelFormatTypeKey: kCVPixelFormatType_32BGRA, kCVPixelBufferIOSurfacePropertiesKey: [:] as CFDictionary] as CFDictionary, &pool)

func be<T: FixedWidthInteger>(_ v: T) -> Data { withUnsafeBytes(of: v.bigEndian) { Data($0) } }
let mark = Data([0, 0, 0, 1])
func write(_ sample: CMSampleBuffer, _ ms: Double) {
  let info = CMSampleBufferGetSampleAttachmentsArray(sample, createIfNecessary: false) as? [[CFString: Any]]
  let fresh = !(info?.first?[kCMSampleAttachmentKey_NotSync] as? Bool ?? false)
  var out = Data()
  if fresh, let f = CMSampleBufferGetFormatDescription(sample) {
    for i in 0..<2 {
      var p: UnsafePointer<UInt8>?, size = 0
      CMVideoFormatDescriptionGetH264ParameterSetAtIndex(f, parameterSetIndex: i, parameterSetPointerOut: &p, parameterSetSizeOut: &size, parameterSetCountOut: nil, nalUnitHeaderLengthOut: nil)
      out += mark + Data(bytes: p!, count: size)
    }
  }
  let block = CMSampleBufferGetDataBuffer(sample)!, total = CMBlockBufferGetDataLength(block)
  var bytes = Data(count: total)
  bytes.withUnsafeMutableBytes { _ = CMBlockBufferCopyDataBytes(block, atOffset: 0, dataLength: total, destination: $0.baseAddress!) }
  var at = 0
  while at + 4 <= total {
    let size = bytes[at..<at + 4].reduce(0) { $0 << 8 | Int($1) }
    if bytes[at + 4] & 31 != 6 { out += mark + bytes[(at + 4)..<(at + 4 + size)] } // without SEI
    at += 4 + size
  }
  let head = be(UInt32(9 + out.count)) + Data([fresh ? 1 : 0]) + be(ms.bitPattern)
  (head + out).withUnsafeBytes { _ = fwrite($0.baseAddress!, 1, $0.count, stdout) }
  fflush(stdout)
}

let began = Date()
var i = 0, next = Date(), last = 0.0
while true {
  lock.lock()
  let rate = fps, end = stop, may = asked != 0
  let key = may && wantKey
  if may { wantKey = false; if let n = asked { asked = n - 1 } }
  lock.unlock()
  if end { break }
  let t = Date().timeIntervalSince(began)
  // mixed: three seconds still, three of scrolling, and a whole new page every twelve
  let moving = mode == "scroll" || (mode == "mixed" && Int(t) % 6 >= 3)
  if moving { i += 1 }
  if !may { Thread.sleep(forTimeInterval: 0.004); if moving { i -= 1 }; continue }
  let jump = mode == "mixed" ? Int(t / 12) * 1700 : 0
  let offset = (Int(Double(i) * 600 / rate) + jump) % (tall - H)
  var buffer: CVPixelBuffer?
  CVPixelBufferPoolCreatePixelBuffer(nil, pool!, &buffer)
  guard let buffer else { fatalError("no picture") }
  CVPixelBufferLockBaseAddress(buffer, [])
  let c = canvas(W, H, CVPixelBufferGetBaseAddress(buffer), CVPixelBufferGetBytesPerRow(buffer))
  c.draw(pageImage, in: CGRect(x: 0, y: -offset, width: W, height: tall))
  // Never the same as the one before: two asked for together can be drawn within one millisecond.
  let ms = max(last + 1, (Date().timeIntervalSince1970 * 1000).rounded())
  last = ms
  let low = UInt32(UInt64(ms) & 0xffff_ffff)
  let sum = (0..<4).reduce(UInt32(0)) { $0 + (low >> ($1 * 8) & 255) } & 255
  let code = UInt64(low) << 8 | UInt64(sum)
  for b in 0..<40 { c.setFillColor(CGColor(gray: code >> (39 - b) & 1 == 1 ? 1 : 0, alpha: 1)); c.fill(CGRect(x: b * 24, y: H - 24, width: 24, height: 24)) }
  CVPixelBufferUnlockBaseAddress(buffer, [])
  VTCompressionSessionEncodeFrame(session, imageBuffer: buffer, presentationTimeStamp: CMTime(value: Int64(ms), timescale: 1000), duration: .invalid, frameProperties: key ? [kVTEncodeFrameOptionKey_ForceKeyFrame: true] as CFDictionary : nil, infoFlagsOut: nil) { status, _, sample in
    if status == noErr, let sample { write(sample, ms) } else { lock.lock(); if let n = asked { asked = n + 1 }; if key { wantKey = true }; lock.unlock() } // the encoder left it out to keep to its rate: what was asked for still has to come
  }
  next = max(next.addingTimeInterval(1 / rate), Date().addingTimeInterval(-0.1))
  let wait = next.timeIntervalSinceNow
  if wait > 0 { Thread.sleep(forTimeInterval: wait) }
}
VTCompressionSessionCompleteFrames(session, untilPresentationTimeStamp: .invalid)
