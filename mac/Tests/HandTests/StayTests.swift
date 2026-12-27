import Testing
@testable import Hand

struct StayTests {
  @Test func aPromiseKeepsTheDisplayOnOnlyWithMainsPowerAndItsPersonsOwnChoiceAlways() {
    #expect(Stay.lights(display: true, mains: true, plugged: true))
    #expect(!Stay.lights(display: true, mains: true, plugged: false))
    #expect(Stay.lights(display: true, mains: false, plugged: false))
    #expect(!Stay.lights(display: false, mains: true, plugged: true))
  }
}
