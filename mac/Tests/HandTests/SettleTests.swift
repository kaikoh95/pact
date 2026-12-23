import Testing
@testable import Hand

struct SettleTests {
  /// Pictures that are each one shade, taken on a clock that only sleeping moves. Returns when it gave up waiting.
  func settled(_ limit: Int, _ shade: @escaping @Sendable (Int) -> UInt8) async throws -> Int {
    let clock = Box(0)
    try await See.settle(limit: .milliseconds(limit), now: { .milliseconds(clock.value) }, sleep: { clock.value += Int($0 / .milliseconds(1)) }) {
      Patches(repeating: shade(clock.value), count: 4)
    }
    return clock.value
  }
  final class Box: @unchecked Sendable { var value: Int; init(_ value: Int) { self.value = value } }

  @Test func untilNothingNewForAThirdOfASecond() async throws {
    #expect(try await settled(5000) { _ in 10 } == 300)
    #expect(try await settled(5000) { UInt8(min($0, 600) / 10) } == 900) // the last new one came at 600
  }

  @Test func orTheTimeIsUp() async throws {
    #expect(try await settled(1000) { UInt8($0 / 10) } == 1000)
    #expect(try await settled(0) { _ in 1 } == 0)
  }
}
