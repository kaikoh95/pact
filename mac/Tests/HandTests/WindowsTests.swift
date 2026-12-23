import CoreGraphics
import Foundation
import Testing
@testable import Hand

struct WindowsTests {
  func entry(_ id: CGWindowID, pid: pid_t = 10, layer: Int = 0, width: CGFloat = 500, height: CGFloat = 400, alpha: Double = 1) -> Windows.Entry {
    Windows.Entry(id: id, pid: pid, layer: layer, alpha: alpha, frame: CGRect(x: 0, y: 0, width: width, height: height), title: "t\(id)")
  }
  let apps: [pid_t: Windows.App] = [
    10: Windows.App(bundle: "com.apple.Safari", name: "Safari", regular: true),
    11: Windows.App(bundle: "com.example.agent", name: "Agent", regular: false),
    12: Windows.App(bundle: "io.kaikoh.pact", name: "Pact", regular: true),
    13: Windows.App(bundle: "com.apple.Notes", name: "Notes", regular: true),
    14: Windows.App(bundle: "com.apple.Terminal", name: "Terminal", regular: true),
  ]

  @Test func onlyNormalWindowsOfRegularApps() {
    let entries = [
      entry(1, layer: 25), entry(2, width: 79), entry(3, height: 79), entry(4, pid: 11), entry(5, pid: 12), entry(6, pid: 14),
      entry(7, alpha: 0), entry(8, pid: 99), entry(9, pid: 13), entry(20, width: 80, height: 80),
    ]
    #expect(Windows.listed(entries, apps: apps, own: 14, bundle: nil).map(\.id) == [9, 20]) // in their order
    #expect(Windows.listed(entries, apps: apps, own: 14, bundle: "com.apple.Safari").map(\.id) == [20])
  }

  /// Which window is in front comes from the window server alone: asking one window about itself never asks the others.
  @Test func describingOneWindowNeverListsThemAll() throws {
    let source = try String(contentsOf: URL(fileURLWithPath: #filePath).appendingPathComponent("../../../Sources/Hand/Windows.swift").standardized, encoding: .utf8)
    let describe = try #require(source.components(separatedBy: "public static func describe(_ id: Int)").last?.components(separatedBy: "\n  }").first)
    #expect(!describe.contains("list(bundle"))
    let entries = [entry(1, layer: 25), entry(2, pid: 11), entry(3, pid: 13), entry(4)]
    #expect(Windows.front(entries, apps: apps, own: 14) == 3)
  }

  @Test func orderIsNormalWindowsWithoutTheLayer() {
    let entries = [entry(1, layer: 25), entry(2), entry(3, width: 10), entry(4)]
    #expect(Windows.ordered(entries, without: [2]) == [3, 4])
  }

  @Test func anAddressNeverCarriesAPassword() {
    #expect(Windows.clean("https://kim:hunter2@example.com/a?b=1#c") == "https://example.com/a?b=1#c")
    #expect(Windows.clean("https://kim@example.com/") == "https://example.com/")
    #expect(Windows.clean("http://127.0.0.1:80/x%20y") == "http://127.0.0.1:80/x%20y")
    #expect(Windows.clean("about:blank") == "about:blank")
  }

  @Test func aBrowserIsAnAppThatOpensWebAddresses() {
    #expect(Windows.opensWeb(["CFBundleURLTypes": [["CFBundleURLSchemes": ["file"]], ["CFBundleURLSchemes": ["http", "https"]]]]))
    #expect(!Windows.opensWeb(["CFBundleURLTypes": [["CFBundleURLSchemes": ["slack"]]]]))
    #expect(!Windows.opensWeb([:]))
  }

  @Test func aWindowThatIsNotThereIsAPlainSentence() {
    #expect(throws: Sorry.self) { try Windows.find(-1) }
    #expect(throws: Sorry.self) { try Windows.find(Int(UInt32.max) + 5) }
    #expect(throws: Sorry.self) { try Windows.find(0) }
  }
}
