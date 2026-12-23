import Testing
@testable import Hand

struct TouchTests {
  /// A Chromium that is behind drops an event that carries more than one unit (measured), even half of a pair goes.
  @Test func oneUnitAtATimeWhereMoreIsDropped() {
    #expect(Touch.parts("ab😎", oneAtATime: true) == [[97], [98], [0xD83D], [0xDE0E]])
    #expect(Touch.parts("ab😎", oneAtATime: false) == [[97, 98, 0xD83D, 0xDE0E]])
  }

  @Test func chunks() {
    let family = "👨‍👩‍👧‍👦" // 11 units
    let parts = Touch.chunks(String(repeating: "a", count: 19) + family)
    #expect(parts.map(\.count) == [19, 11])
    #expect(parts.map { String(decoding: $0, as: UTF16.self) }.joined() == String(repeating: "a", count: 19) + family)
  }

  @Test func aCharacterLongerThanAPartGoesAloneBetweenSurrogatePairs() {
    let long = "e" + String(repeating: "\u{1D167}", count: 15) // one character of 31 units, all but one in pairs
    let parts = Touch.chunks("ab" + long + "c")
    #expect(parts.first?.count == 2 && parts.last?.count == 1)
    #expect(parts.allSatisfy { $0.count <= 20 })
    #expect(parts.allSatisfy { !UTF16.isTrailSurrogate($0.first!) && !UTF16.isLeadSurrogate($0.last!) })
    #expect(String(decoding: parts.flatMap { $0 }, as: UTF16.self) == "ab" + long + "c")
    #expect(Touch.chunks("") == [])
  }
}
