// Has what a window shows changed, and has it stopped changing? Fed with pictures and a clock; it asks for neither.
import CoreVideo

/// 64 by 40 patches of brightness, row by row from the top.
typealias Patches = [UInt8]

struct Stillness {
  static let across = 64, down = 40

  private let quiet: Duration
  /// The last eight pictures seen. One that equals any of them isn't new, so a blinking caret settles.
  private var lately: [Patches] = []
  /// When something new last came, while that hasn't been told.
  private var changed: Duration?

  init(quiet: Duration) { self.quiet = quiet }

  /// True if this picture is new. The first one is only what is there to begin with.
  @discardableResult mutating func saw(_ now: Patches, at: Duration) -> Bool {
    let new = !lately.isEmpty && !lately.contains { !Self.differ($0, now) }
    lately.append(now)
    if lately.count > 8 { lately.removeFirst() }
    if new { changed = at }
    return new
  }

  /// True once: it changed and is still.
  mutating func tick(_ at: Duration) -> Bool {
    guard let changed, at - changed >= quiet else { return false }
    self.changed = nil
    return true
  }

  /// A step of one is noise. A letter moves its patch by more.
  static func differ(_ a: Patches, _ b: Patches) -> Bool {
    a.count != b.count || zip(a, b).contains { abs(Int($0) - Int($1)) > 1 }
  }

  /// The patches of a picture: a stream's (its brightness plane) or a single one (32 bit BGRA).
  static func patches(of buffer: CVPixelBuffer) -> Patches {
    CVPixelBufferLockBaseAddress(buffer, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }
    let planar = CVPixelBufferIsPlanar(buffer)
    let width = planar ? CVPixelBufferGetWidthOfPlane(buffer, 0) : CVPixelBufferGetWidth(buffer)
    let height = planar ? CVPixelBufferGetHeightOfPlane(buffer, 0) : CVPixelBufferGetHeight(buffer)
    let row = planar ? CVPixelBufferGetBytesPerRowOfPlane(buffer, 0) : CVPixelBufferGetBytesPerRow(buffer)
    var out = Patches(repeating: 0, count: across * down)
    guard let base = planar ? CVPixelBufferGetBaseAddressOfPlane(buffer, 0) : CVPixelBufferGetBaseAddress(buffer) else { return out }
    let bytes = base.assumingMemoryBound(to: UInt8.self)
    for y in 0..<down {
      for x in 0..<across {
        var sum = 0, count = 0
        // Every second pixel each way is enough to see a letter, at a quarter of the work.
        for j in stride(from: y * height / down, to: (y + 1) * height / down, by: 2) {
          for i in stride(from: x * width / across, to: (x + 1) * width / across, by: 2) {
            if planar {
              sum += Int(bytes[j * row + i])
            } else {
              let pixel = j * row + i * 4
              sum += (Int(bytes[pixel]) * 29 + Int(bytes[pixel + 1]) * 150 + Int(bytes[pixel + 2]) * 77) >> 8
            }
            count += 1
          }
        }
        out[y * across + x] = UInt8(sum / max(1, count))
      }
    }
    return out
  }
}
