// The switches, with a Mac that is made up. Nothing is asked of macOS and no settings are opened.
import Foundation
import os
import Testing
@testable import Hand

final class FakeSwitches: Sendable {
  struct Mac { var state = SwitchState(see: false, click: false, mic: false); var asked: [String] = []; var shown: [String] = []; var told: [Told] = [] }
  let mac = OSAllocatedUnfairLock(initialState: Mac())
  var now: Mac { mac.withLock { $0 } }
  func set(_ state: SwitchState) { mac.withLock { $0.state = state } }
  func switches() -> Switches {
    Switches(access: Switches.Access(
      check: { self.now.state },
      ask: { which in self.mac.withLock { $0.asked.append(which.rawValue) } },
      show: { url in self.mac.withLock { $0.shown.append(url.absoluteString) } }
    )) { news in self.mac.withLock { $0.told.append(news) } }
  }
}

struct SwitchesTests {
  @Test func saysHowTheyStand() async {
    let fake = FakeSwitches()
    fake.set(SwitchState(see: true, click: false, mic: true))
    let state = await fake.switches().state()
    #expect(state == SwitchState(see: true, click: false, mic: true))
    #expect(String(decoding: try! JSONEncoder.sorted.encode(state), as: UTF8.self) == #"{"click":false,"mic":true,"see":true}"#)
  }

  @Test func tellsOnlyWhatChanged() async {
    let fake = FakeSwitches(), switches = fake.switches()
    await switches.look()
    #expect(fake.now.told == [])
    fake.set(SwitchState(see: true, click: false, mic: false))
    await switches.look()
    await switches.look()
    #expect(fake.now.told == [.switches(see: true, click: false, mic: false)])
  }

  @Test func opensThePageAndAsksMacOSOnce() async {
    let fake = FakeSwitches(), switches = fake.switches()
    for which in [Ask.OpenSwitch.Which.see, .click, .mic, .see] { await switches.open(which) }
    #expect(fake.now.asked == ["see", "click", "mic"])
    let page = "x-apple.systempreferences:com.apple.preference.security?Privacy_"
    #expect(fake.now.shown == ["ScreenCapture", "Accessibility", "Microphone", "ScreenCapture"].map { page + $0 })
  }

  @Test func nothingIsAskedForASwitchThatIsOn() async {
    let fake = FakeSwitches()
    fake.set(SwitchState(see: true, click: true, mic: true))
    await fake.switches().open(.see)
    #expect(fake.now.asked == [] && fake.now.shown.count == 1)
  }
}

extension JSONEncoder {
  static var sorted: JSONEncoder {
    let encoder = JSONEncoder()
    encoder.outputFormatting = .sortedKeys
    return encoder
  }
}
