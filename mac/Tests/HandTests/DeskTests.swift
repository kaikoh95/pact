import CoreGraphics
import Testing
@testable import Hand

struct DeskTests {
  private typealias Entry = Windows.Entry
  private static let safari: pid_t = 10, notes: pid_t = 11, pact: pid_t = 1, agent: pid_t = 20, dock: pid_t = 30, asker: pid_t = 21
  private static let apps: [pid_t: Windows.App] = [
    safari: .init(bundle: "com.apple.Safari", name: "Safari", regular: true), notes: .init(bundle: "com.apple.Notes", name: "Notes", regular: true),
    pact: .init(bundle: "io.kaikoh.pact", name: "Pact", regular: true),
    agent: .init(bundle: "com.apple.SecurityAgent", name: "SecurityAgent", regular: false), dock: .init(bundle: "com.apple.dock", name: "Dock", regular: false),
    asker: .init(bundle: "com.apple.coreservices.uiagent", name: "CoreServicesUIAgent", regular: false),
  ]
  private static func entry(_ id: CGWindowID, _ pid: pid_t, layer: Int = 0, _ frame: CGRect = CGRect(x: 0, y: 0, width: 800, height: 600)) -> Entry {
    Entry(id: id, pid: pid, layer: layer, alpha: 1, frame: frame, title: "")
  }
  // Front to back: Pact's layer, a prompt, a menu of Safari, a sheet of Safari, Safari's window, Pact's window, Notes, the Dock.
  private static let entries = [
    entry(90, pact, layer: 3), entry(85, asker, layer: 8), entry(80, agent, layer: 8), entry(70, safari, layer: 101, CGRect(x: 10, y: 10, width: 200, height: 300)),
    entry(60, safari, CGRect(x: 100, y: 50, width: 400, height: 200)), entry(50, safari), entry(40, pact), entry(30, notes),
    entry(20, dock, layer: 20, CGRect(x: 0, y: 700, width: 1000, height: 60)),
  ]
  private func under(_ hit: CGWindowID?, standard: Set<CGWindowID>? = [50, 30]) -> Under {
    Desk.under(hit: hit, in: Self.entries, apps: Self.apps, own: 999, layers: [90]) { _ in standard }
  }

  @Test func whichWindowAPointBelongsTo() {
    let table: [(CGWindowID?, Under)] = [
      (nil, Under(window: nil)), (12345, Under(window: nil)),
      (50, Under(window: 50)), (30, Under(window: 30)),
      (60, Under(window: 50)), (70, Under(window: 50)),
      (90, Under(window: nil, own: true)), (40, Under(window: nil, own: true)),
      (80, Under(window: nil, system: true)), (85, Under(window: 85, system: true)), (20, Under(window: nil, system: true)),
    ]
    for (hit, expected) in table { #expect(under(hit) == expected, "\(String(describing: hit))") }
  }

  @Test func anAppThatCannotSayWhichWindowsAreOrdinaryIsTakenAtTheList() {
    #expect(under(60, standard: nil) == Under(window: 60))
    #expect(under(70, standard: nil) == Under(window: 60))
  }

  @Test func aWindowWithNoOrdinaryOneBehindItStandsForItself() {
    #expect(under(60, standard: []) == Under(window: 60))
  }

  @Test func pactsOwnPlacesForTheTap() {
    func own(_ x: Double, _ y: Double, areas: [CGRect] = []) -> Bool {
      Desk.own(at: CGPoint(x: x, y: y), in: [Self.entry(90, Self.pact, layer: 3), Self.entry(50, Self.safari, CGRect(x: 0, y: 0, width: 400, height: 400)),
                                             Self.entry(40, Self.pact)], apps: Self.apps, own: 999, layers: [90], areas: areas)
    }
    #expect(!own(100, 100))
    #expect(own(100, 100, areas: [CGRect(x: 90, y: 90, width: 20, height: 20)]))
    #expect(own(500, 500))
    #expect(!own(900, 900))
  }

  @Test func thePointerReachesTheWindowNamedOrWhatLiesOverIt() {
    typealias Over = [(id: CGWindowID, system: Bool)]
    let table: [(CGWindowID?, Over, Under, Desk.Reach)] = [
      (50, [], Under(window: 50), .reaches),
      (60, [(60, false)], Under(window: 50), .reaches),
      (80, [(80, true)], Under(window: nil, system: true), .prompt),
      (70, [], Under(window: 50), .reaches),
      (30, [], Under(window: 30), .other),
      (90, [], Under(window: nil, own: true), .other),
      (20, [], Under(window: nil, system: true), .other),
      (nil, [], Under(window: nil), .other),
    ]
    for (hit, over, under, expected) in table {
      #expect(Desk.pointer(named: 50, hit: hit, over: over, under: under) == expected, "\(String(describing: hit))")
    }
  }

  @Test func keysReachTheWindowNamedOnlyInFrontAndFocused() {
    #expect(Desk.keys(front: 10, pid: 10, focused: true, layerHasKeyboard: false))
    #expect(!Desk.keys(front: 11, pid: 10, focused: true, layerHasKeyboard: false))
    #expect(!Desk.keys(front: 10, pid: 10, focused: false, layerHasKeyboard: false))
    #expect(!Desk.keys(front: 10, pid: 10, focused: true, layerHasKeyboard: true))
  }
}
