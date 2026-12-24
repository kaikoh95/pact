// What the service and PactVoice say over PactVoice's standard input and output: a length of 4 bytes, a kind, and
// bytes. Numbers are big endian. The kinds and what is in them are written down in service/src/voice.ts.
import Foundation

public struct Frame: Equatable, Sendable {
  public static let said: UInt8 = 0, packet: UInt8 = 1, samples: UInt8 = 2

  public var kind: UInt8
  public var body: Data

  public init(kind: UInt8, body: Data) { (self.kind, self.body) = (kind, body) }

  public var bytes: Data {
    var all = Data()
    all.append(number: UInt32(body.count + 1))
    all.append(kind)
    all.append(body)
    return all
  }
}

public struct FrameReader {
  public struct Broken: Error {}
  private var kept = Data()

  public init() {}

  /// The frames that are whole now. Throws where a length can't be, after which nothing can be told apart.
  public mutating func take(_ bytes: Data) throws -> [Frame] {
    kept.append(bytes)
    var got: [Frame] = [], at = kept.startIndex
    while kept.endIndex - at >= 4 {
      let length = Int(kept.number(at: at))
      guard length > 0, length <= 1 << 24 else { throw Broken() }
      guard kept.endIndex - at - 4 >= length else { break }
      got.append(Frame(kind: kept[at + 4], body: Data(kept[(at + 5)..<(at + 4 + length)])))
      at += 4 + length
    }
    kept = Data(kept[at...])
    return got
  }
}

extension Data {
  public mutating func append(number: UInt32) { Swift.withUnsafeBytes(of: number.bigEndian) { append(contentsOf: $0) } }
  public func number(at: Index) -> UInt32 { self[at..<(at + 4)].reduce(0) { $0 << 8 | UInt32($1) } }

  /// 16 bit samples, as they go over the line to and from the service: in the Mac's own order, which is little endian.
  public var samples: [Int16] {
    var all = [Int16](repeating: 0, count: count / 2)
    _ = all.withUnsafeMutableBytes { copyBytes(to: $0) }
    return all
  }
  public init(samples: [Int16]) { self = samples.withUnsafeBytes { Data($0) } }
}
