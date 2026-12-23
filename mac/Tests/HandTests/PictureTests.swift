import CoreGraphics
import Foundation
import Testing
@testable import Hand

struct PictureTests {
  /// White, 400 by 200 pixels.
  func white() -> CGImage {
    let context = CGContext(data: nil, width: 400, height: 200, bitsPerComponent: 8, bytesPerRow: 0,
                            space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
    context.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
    context.fill(CGRect(x: 0, y: 0, width: 400, height: 200))
    return context.makeImage()!
  }

  /// Red, green and blue of a pixel, counted from the top left.
  func pixel(_ image: CGImage, _ x: Int, _ y: Int) -> [Int] {
    let context = CGContext(data: nil, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 4,
                            space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
    context.draw(image, in: CGRect(x: -x, y: y + 1 - image.height, width: image.width, height: image.height))
    let bytes = context.data!.assumingMemoryBound(to: UInt8.self)
    return [Int(bytes[0]), Int(bytes[1]), Int(bytes[2])]
  }
  let black = [0, 0, 0], blank = [255, 255, 255]

  @Test func places() {
    let image = Picture.draw(white(), scale: 2, tags: [], black: [Frame(x: 10, y: 20, w: 100, h: 30)])
    for (x, y) in [(14, 34), (225, 34), (14, 105), (225, 105), (120, 70)] { #expect(pixel(image, x, y) == black, "\(x), \(y)") }
    for (x, y) in [(13, 34), (14, 33), (226, 105), (225, 106)] { #expect(pixel(image, x, y) == blank, "\(x), \(y)") }
  }

  @Test func tags() {
    let image = Picture.draw(white(), scale: 2, tags: [
      ("1", Frame(x: 40, y: 30, w: 100, h: 30)), ("2", Frame(x: -5, y: -5, w: 20, h: 20)), ("3", Frame(x: 195, y: 95, w: 50, h: 20)), ("4", Frame(x: 40, y: 900, w: 50, h: 20)),
    ], black: [])
    #expect(image.width == 400 && image.height == 200)
    let coloured = { (x: Int, y: Int) in pixel(image, x, y) != [255, 255, 255] }
    #expect(coloured(81, 61)) // inside the number at the first one's corner
    #expect(!coloured(150, 90)) // and only its outline around the rest
    #expect(coloured(1, 1)) // the one beyond the corner stays in the picture
    #expect(coloured(398, 192) || coloured(392, 192))
  }

  /// The number drawn is the one it is given, not its place in the list.
  @Test func theNumberIsTheOneItIsGiven() {
    func width(_ number: String) -> Int {
      let image = Picture.draw(white(), scale: 2, tags: [(number, Frame(x: 40, y: 30, w: 100, h: 30))], black: [])
      return (80..<200).last { pixel(image, $0, 63) != [255, 255, 255] && pixel(image, $0, 68) != [255, 255, 255] } ?? 0
    }
    #expect(width("188") > width("1") + 8)
  }

  @Test func privateFieldsByNameAndWhatIsBeside() throws {
    let patterns = try Private([#"(?<![\p{L}])(?:card (?:number|no)|password)(?![\p{L}])"#, "비밀번호"])
    func hides(_ name: String, near: String? = nil, secret: Bool = false) -> Bool {
      var control = Control(mark: "", role: .field, name: name, at: Frame(x: 0, y: 0, w: 1, h: 1))
      control.near = near
      if secret { control.secret = true }
      return patterns.hides(Named(control: control, node: 0, beside: ""))
    }
    #expect(hides("Card number") && hides("CARD NO.") && hides("Ｃａｒｄ Number")) // full width, in NFKC
    #expect(hides("", near: "Password") && hides("card", near: "number") && hides("비밀번호".decomposedStringWithCanonicalMapping))
    #expect(hides("Anything", secret: true))
    #expect(!hides("Passwords manager") && !hides("Name"))
    #expect(try !Private([]).hides(Named(control: Control(mark: "", role: .field, name: "x", at: Frame(x: 0, y: 0, w: 1, h: 1)), node: 0, beside: "")))
  }

  @Test func aPatternThatCannotBeReadIsAPlainSentence() {
    #expect(throws: Sorry.self) { try Private(["card", "("]) }
  }

  @Test func aBoxThatMoved() {
    let at = [Frame(x: 10, y: 20, w: 100, h: 30), Frame(x: 10, y: 60, w: 100, h: 30)]
    #expect(!Picture.moved(at, at))
    #expect(!Picture.moved(at, [Frame(x: 11, y: 20, w: 100, h: 30), at[1]]))
    #expect(Picture.moved(at, [Frame(x: 11.5, y: 20, w: 100, h: 30), at[1]]))
    #expect(Picture.moved(at, [at[0]]))
    #expect(Picture.moved([at[0]], at)) // one that appeared
    #expect(Picture.moved([at[0]], [at[1]]))
  }
}

/// The patterns and the names are the service's own, read from its files.
struct PrivateNamesTests {
  let service = URL(fileURLWithPath: #filePath).appendingPathComponent("../../../../service").standardized

  func node(_ script: String) throws -> Data {
    let process = Process(), out = Pipe()
    process.executableURL = URL(fileURLWithPath: "/usr/bin/env")
    process.arguments = ["node", "--input-type=module", "-e", script]
    process.environment = ["PATH": "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin", "SERVICE": service.path]
    process.standardOutput = out
    try process.run()
    let data = out.fileHandleForReading.readDataToEndOfFile()
    process.waitUntilExit()
    try #require(process.terminationStatus == 0, "node couldn't read the service's files")
    return data
  }

  @Test func everyPatternIsReadAndFindsTheSameNames() throws {
    struct Both: Decodable { let patterns: [String]; let named: [[Entry]] }
    enum Entry: Decodable {
      case what(String), names([String])
      init(from decoder: any Decoder) throws {
        let value = try decoder.singleValueContainer()
        if let one = try? value.decode(String.self) { self = .what(one) } else { self = .names(try value.decode([String].self)) }
      }
    }
    let both = try JSONDecoder().decode(Both.self, from: node("""
      import { readFileSync } from "node:fs"
      const { privateNames } = await import(process.env.SERVICE + "/src/private-fields.ts")
      const test = readFileSync(process.env.SERVICE + "/test/private-fields.test.ts", "utf8")
      const named = eval(test.match(/const named[^=]*= (\\[\\n[\\s\\S]*?\\n\\])\\n/)[1])
      console.log(JSON.stringify({ patterns: privateNames, named }))
      """))
    #expect(both.patterns.count > 50)
    for pattern in both.patterns { #expect(throws: Never.self, "\(pattern)") { try Private([pattern]) } }
    let patterns = try Private(both.patterns)
    func hides(_ name: String) -> Bool {
      patterns.hides(Named(control: Control(mark: "", role: .field, name: name, at: Frame(x: 0, y: 0, w: 1, h: 1)), node: 0, beside: ""))
    }
    var checked = 0
    for entry in both.named {
      guard case .what(let what) = entry[0], case .names(let names) = entry[1], what != "check" else { continue }
      for name in names { #expect(hides(name), "\(name)"); checked += 1 }
    }
    #expect(checked > 40)
    for name in ["Search", "Pineapple", "Shopping basket", "Post code"] { #expect(!hides(name), "\(name)") }
  }
}
