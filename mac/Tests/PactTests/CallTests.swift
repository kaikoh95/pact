import Foundation
import Testing
@testable import Pact

/// A call in the Mac app: who may have the microphone, what the menu bar says, and what the app's own line reads.
@MainActor struct CallTests {
  static let ours = URL(string: "http://127.0.0.1:4180")!

  @Test func onlyPactsOwnWindowAtItsOwnAddressMayHear() {
    #expect(Page.mayHear(.window, host: "127.0.0.1", port: 4180, mainFrame: true, microphone: true, ours: Self.ours))
    #expect(!Page.mayHear(.window, host: "example.com", port: 4180, mainFrame: true, microphone: true, ours: Self.ours), "another address")
    #expect(!Page.mayHear(.window, host: "127.0.0.1", port: 4181, mainFrame: true, microphone: true, ours: Self.ours), "another port")
    #expect(!Page.mayHear(.window, host: "127.0.0.1", port: 4180, mainFrame: false, microphone: true, ours: Self.ours), "a frame inside a page")
    #expect(!Page.mayHear(.window, host: "127.0.0.1", port: 4180, mainFrame: true, microphone: false, ours: Self.ours), "the camera")
    #expect(!Page.mayHear(.stage, host: "127.0.0.1", port: 4180, mainFrame: true, microphone: true, ours: Self.ours), "the layer over other apps")
  }

  @Test func theMenuBarSaysOnACallWithMuteAndEnd() {
    #expect(Menus.titles(muted: false) == ["On a call", "Mute", "End"])
    #expect(Menus.titles(muted: true) == ["On a call, muted", "Unmute", "End"])
    let plain = Menus.bar(target: nil, open: #selector(App.openPact), stop: #selector(App.stopEverything))
    let onCall = Menus.bar(target: nil, open: #selector(App.openPact), stop: #selector(App.stopEverything), call: (false, #selector(App.muteCall), #selector(App.endCall)))
    #expect(plain.items.map(\.title) == ["Open Pact", "Stop everything", "", "Quit Pact"])
    #expect(onCall.items.map(\.title) == ["On a call", "Mute", "End", "", "Open Pact", "Stop everything", "", "Quit Pact"])
    #expect(FromApp.call(.mute).detail["call"] as? String == "mute")
    #expect(FromApp.call(.end).detail["call"] as? String == "end")
  }

  @Test func theAppsOwnLineReadsTheCallWholeAndAsItChanges() {
    var muted = OwnLine.muted(in: ["view": "call", "v": 1, "all": NSNull()], was: nil)
    #expect(muted == nil)
    muted = OwnLine.muted(in: ["view": "call", "v": 1, "set": [[["muted"], true]]], was: muted)
    #expect(muted == nil, "no call: nothing to mute")
    muted = OwnLine.muted(in: ["view": "call", "v": 2, "all": ["id": "c1", "muted": false]], was: muted)
    #expect(muted == false)
    muted = OwnLine.muted(in: ["view": "call", "v": 3, "set": [[["muted"], true], [["state"], "speaking"]]], was: muted)
    #expect(muted == true)
    muted = OwnLine.muted(in: ["view": "call", "v": 4, "set": [[["state"], "listening"]]], was: muted)
    #expect(muted == true, "it stays")
    muted = OwnLine.muted(in: ["view": "call", "v": 5, "set": [[[] as [Any], NSNull()]]], was: muted)
    #expect(muted == nil, "hung up")
  }
}
