import CoreVideo
import Testing
@testable import Hand

struct StillnessTests {
  /// A picture of one brightness, with some patches another.
  func picture(_ base: UInt8 = 100, _ patched: [Int: UInt8] = [:]) -> Patches {
    var all = Patches(repeating: base, count: 64 * 40)
    for (place, value) in patched { all[place] = value }
    return all
  }
  func at(_ seconds: Double) -> Duration { .milliseconds(Int(seconds * 1000)) }

  /// Pictures every quarter second from 0, as the watching stream gives them. Returns when it told.
  func told(until: Double, every: Double = 0.25, _ shows: (Double) -> Patches) -> [Double] {
    var still = Stillness(quiet: .seconds(1)), told: [Double] = [], time = 0.0
    while time <= until + 0.001 {
      still.saw(shows(time), at: at(time))
      if still.tick(at(time)) { told.append(time) }
      time += every
    }
    return told
  }

  @Test func aStillPageTellsNothing() {
    #expect(told(until: 5) { _ in picture() } == [])
  }

  @Test func aChangeAndNothingAfterTellsOnceASecondLater() {
    var still = Stillness(quiet: .seconds(1))
    still.saw(picture(), at: at(-1)) // what was there before
    let new = still.saw(picture(200), at: at(0))
    #expect(new)
    var told = still.tick(at(0.9))
    #expect(!told)
    told = still.tick(at(1))
    #expect(told)
    told = still.tick(at(2))
    #expect(!told)
  }

  @Test func changesEveryHalfSecondForFiveTellOnceAtSix() {
    // Each half second shows something never seen: 0.5 s is new, up to 5 s.
    #expect(told(until: 8) { picture(100, [0: UInt8(min($0, 5) * 2) * 10]) } == [6])
  }

  @Test func aBlinkingCaretTellsAtMostOnce() {
    #expect(told(until: 10) { picture(100, [70: Int($0 / 0.5) % 2 == 0 ? 100 : 30]) } == [1.5])
    // As a recording's stream sees it, ten a second with half a second for each.
    let fast = told(until: 10, every: 0.1) { picture(100, [70: Int(($0 * 10).rounded()) / 5 % 2 == 0 ? 100 : 30]) }
    #expect(fast.count == 1)
  }

  @Test func whatCameAndWentAgainIsToldBothTimes() {
    // A dialog that is there from 1 s to 4 s: long enough that the page without it is no longer among the last eight.
    #expect(told(until: 8) { picture($0 >= 1 && $0 < 4 ? 40 : 100) } == [2, 5])
  }

  @Test func aPageThatNeverStopsNeverTells() {
    var number = 0
    #expect(told(until: 20) { _ in
      number += 1
      return picture(100, [0: UInt8(number % 20 * 10), 1: UInt8(number / 20 * 10)])
    } == [])
  }

  @Test func oneLetterCountsAndOneStepOfBrightnessDoesNot() {
    #expect(told(until: 4) { picture(100, [1290: $0 < 1 ? 100 : 102]) } == [2])
    #expect(told(until: 4) { picture(100, [1290: $0 < 1 ? 100 : 101]) } == [])
  }

  // MARK: - Patches of a picture

  func buffer(_ format: OSType, width: Int, height: Int, fill: (UnsafeMutablePointer<UInt8>, Int) -> Void) -> CVPixelBuffer {
    var made: CVPixelBuffer?
    CVPixelBufferCreate(nil, width, height, format, nil, &made)
    let buffer = made!
    CVPixelBufferLockBaseAddress(buffer, [])
    let planar = CVPixelBufferIsPlanar(buffer)
    let base = (planar ? CVPixelBufferGetBaseAddressOfPlane(buffer, 0) : CVPixelBufferGetBaseAddress(buffer))!
    fill(base.assumingMemoryBound(to: UInt8.self), planar ? CVPixelBufferGetBytesPerRowOfPlane(buffer, 0) : CVPixelBufferGetBytesPerRow(buffer))
    CVPixelBufferUnlockBaseAddress(buffer, [])
    return buffer
  }

  @Test func patchesOfAStreamsPictureAreItsBrightness() {
    // Left half dark, right half light, in the stream's format.
    let shown = buffer(kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange, width: 640, height: 400) { bytes, row in
      for y in 0..<400 { for x in 0..<640 { bytes[y * row + x] = x < 320 ? 30 : 220 } }
    }
    let patches = Stillness.patches(of: shown)
    #expect(patches.count == 2560)
    #expect(patches[0] == 30 && patches[31] == 30 && patches[32] == 220 && patches[2559] == 220)
  }

  @Test func patchesOfASinglePictureSeeItsColours() {
    // The top half red, the rest white, as a single picture comes.
    let shown = buffer(kCVPixelFormatType_32BGRA, width: 128, height: 80) { bytes, row in
      for y in 0..<80 {
        for x in 0..<128 {
          let colour: [UInt8] = y < 40 ? [0, 0, 255, 255] : [255, 255, 255, 255]
          for i in 0..<4 { bytes[y * row + x * 4 + i] = colour[i] }
        }
      }
    }
    let patches = Stillness.patches(of: shown)
    #expect(patches[0] > 40 && patches[0] < 120)
    #expect(patches[2559] == 255)
  }
}
