import CoreGraphics
import Foundation
import ImageIO
import Testing
@testable import Hand

/// Where the scratch pictures go, to be looked at.
let pictures = URL(fileURLWithPath: ProcessInfo.processInfo.environment["PACT_PICTURES"] ?? NSTemporaryDirectory())

struct Pixels {
  let width, height: Int
  private let bytes: [UInt8]
  init(_ base64: String) throws {
    let data = try #require(Data(base64Encoded: base64))
    let source = try #require(CGImageSourceCreateWithData(data as CFData, nil))
    let image = try #require(CGImageSourceCreateImageAtIndex(source, 0, nil))
    (width, height) = (image.width, image.height)
    var bytes = [UInt8](repeating: 0, count: image.width * image.height * 4)
    bytes.withUnsafeMutableBytes { buffer in
      CGContext(data: buffer.baseAddress, width: image.width, height: image.height, bitsPerComponent: 8, bytesPerRow: image.width * 4,
                space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
        .draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
    }
    self.bytes = bytes
  }
  subscript(x: Int, y: Int) -> (r: Int, g: Int, b: Int) {
    let at = (y * width + x) * 4
    return (Int(bytes[at]), Int(bytes[at + 1]), Int(bytes[at + 2]))
  }
  /// The box of the pixels that pass, within an area.
  func box(in area: CGRect, _ passes: ((r: Int, g: Int, b: Int)) -> Bool) -> CGRect {
    var found = CGRect.null
    for y in max(0, Int(area.minY))..<min(height, Int(area.maxY)) {
      for x in max(0, Int(area.minX))..<min(width, Int(area.maxX)) where passes(self[x, y]) {
        found = found.union(CGRect(x: x, y: y, width: 1, height: 1))
      }
    }
    return found
  }
}

extension OnScreen {
  struct PictureBenchTests {

    @Test(arguments: Engine.allCases)
    func covered(_ engine: Engine) async throws {
      try await Stage.with(engine) { stage in
        let hands = Hands(say: { _ in })
        func ask<T>(_ request: Request, as: T.Type) async throws -> T { try #require(try await hands.answer(request) as? T) }
        func see(tags: Bool, settle: Int = 0) async throws -> Sight {
          let json = #"{"id":1,"do":"see","with":{"window":\#(stage.id),"picture":{"longest":1280,"tags":\#(tags)},"blank":["(?<![\\p{L}])(?:password|card number)(?![\\p{L}])"],"settle":\#(settle)}}"#
          return try await ask(Request.read(Data(json.utf8)).1, as: Sight.self)
        }
        _ = try await see(tags: false) // wakes
        let cover = try await stage.cover()
        defer { cover.end() }

        let clock = ContinuousClock(), began = clock.now
        let sight = try await see(tags: false)
        print("\(engine): a sight with a picture took \(clock.now - began)")
        let picture = try #require(sight.picture)
        let pixels = try Pixels(picture)
        let bytes = Data(base64Encoded: picture)!.count
        print("\(engine): \(pixels.width)x\(pixels.height), scale \(sight.scale), \(bytes / 1024) KB")
        #expect(bytes < 400 * 1024)
        #expect(abs(Double(pixels.width) - sight.window.frame.w * sight.scale) <= 2)

        func control(_ name: String) throws -> Control { try #require(sight.controls.first { $0.name == name }) }
        func rect(_ at: Frame) -> CGRect { CGRect(x: at.x * sight.scale, y: at.y * sight.scale, width: at.w * sight.scale, height: at.h * sight.scale) }
        let pay = rect(try control("Pay $24.00").at)
        let red = pixels.box(in: pay.insetBy(dx: -30, dy: -30)) { $0.r > 180 && $0.g < 60 && $0.b < 60 }
        let off = [red.minX - pay.minX, red.minY - pay.minY, red.maxX - pay.maxX, red.maxY - pay.maxY].map { $0 / sight.scale }
        print("\(engine): the red button is off by \(off) points")
        #expect(off.allSatisfy { abs($0) <= 2 })

        for name in ["Password", "Card number"] {
          let box = rect(try control(name).at)
          for (x, y) in [(box.midX, box.midY), (box.minX + 1, box.minY + 1), (box.maxX - 2, box.maxY - 2)] {
            let colour = pixels[Int(x), Int(y)]
            #expect(max(colour.r, colour.g, colour.b) < 30, "\(name) shows at \(x), \(y)")
          }
        }
        #expect(try control("Password").value == nil && control("Card number").value == nil)

        let tagged = try await see(tags: true, settle: 1000)
        try Data(base64Encoded: try #require(tagged.picture))!.write(to: pictures.appending(path: "\(engine).jpg"))

        func glance(_ at: Frame) async throws -> String {
          let json = #"{"id":2,"do":"glance","with":{"window":\#(stage.id),"at":[\#(at.x),\#(at.y),\#(at.w),\#(at.h)]}}"#
          return try await ask(Request.read(Data(json.utf8)).1, as: [String: String].self)["words"]!
        }
        let shown = try await glance(try control("Show photos").at)
        print("\(engine): glance reads \(shown.debugDescription)")
        #expect(shown.contains("Buy now"))
        #expect(try await glance(try control("Password").at) == "")

        let still = try await ask(Request.read(Data(#"{"id":3,"do":"still","with":{"window":\#(stage.id),"longest":480,"blank":["(?<![\\p{L}])(?:password)(?![\\p{L}])"]}}"#.utf8)).1, as: [String: String].self)
        let small = try Pixels(try #require(still["picture"]))
        #expect(max(small.width, small.height) <= 480)
      }
    }
  }
}
