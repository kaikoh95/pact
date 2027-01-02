import Foundation
import Testing
@testable import Pact

@MainActor struct CallTests {
  static let ours = URL(string: "http://127.0.0.1:4180")!

  @Test func onlyPactsOwnWindowAtItsOwnAddressMayHear() {
    #expect(Page.mayUse(.window, host: "127.0.0.1", port: 4180, mainFrame: true, both: false, ours: Self.ours))
    #expect(!Page.mayUse(.window, host: "example.com", port: 4180, mainFrame: true, both: false, ours: Self.ours), "another address")
    #expect(!Page.mayUse(.window, host: "127.0.0.1", port: 4181, mainFrame: true, both: false, ours: Self.ours), "another port")
    #expect(!Page.mayUse(.window, host: "127.0.0.1", port: 4180, mainFrame: false, both: false, ours: Self.ours), "a frame inside a page")
    #expect(!Page.mayUse(.window, host: "127.0.0.1", port: 4180, mainFrame: true, both: true, ours: Self.ours), "the camera and the microphone together")
    #expect(!Page.mayUse(.stage, host: "127.0.0.1", port: 4180, mainFrame: true, both: false, ours: Self.ours), "the layer over other apps")
  }

  @Test func theMenuBarSaysOnACallWithMuteAndEnd() {
    #expect(Menus.titles(muted: false) == ["On a call", "Mute", "End"])
    #expect(Menus.titles(muted: true) == ["On a call, muted", "Unmute", "End"])
    let plain = Menus.bar(target: nil, open: #selector(App.openPact), pause: (false, #selector(App.turnPause)))
    let onCall = Menus.bar(target: nil, open: #selector(App.openPact), floating: (true, #selector(App.turnFloating)), pause: (true, #selector(App.turnPause)), call: (false, #selector(App.muteCall), #selector(App.endCall)))
    #expect(plain.items.map(\.title) == ["Open Pact", "Pause Pact", "", "Quit Pact"])
    #expect(onCall.items.map(\.title) == ["On a call", "Mute", "End", "", "Open Pact", "Hide Floating Pact", "Resume Pact", "", "Quit Pact"])
    #expect(FromApp.call(.mute).detail["call"] as? String == "mute")
    #expect(FromApp.call(.end).detail["call"] as? String == "end")
    #expect(FromApp.call(.start, job: "j1").detail["job"] as? String == "j1")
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
