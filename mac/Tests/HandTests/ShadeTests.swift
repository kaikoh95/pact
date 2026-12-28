import ApplicationServices
import Testing
@testable import Hand

struct ShadeTests {
  private typealias Entry = Windows.Entry
  private let screen = CGRect(x: 0, y: 0, width: 1000, height: 800)
  private let safari = Windows.App(bundle: "com.apple.Safari", name: "Safari", regular: true)
  private func entry(_ id: CGWindowID, _ pid: pid_t, layer: Int = 0, alpha: Double = 1, _ frame: CGRect = CGRect(x: 0, y: 0, width: 400, height: 300),
                     owner: String = "") -> Entry {
    Entry(id: id, pid: pid, layer: layer, alpha: alpha, frame: frame, title: "", owner: owner)
  }
  private func area(_ rects: [CGRect]) -> Double { rects.reduce(0) { $0 + $1.width * $1.height } }

  @Test func whatBecomesOfEachWindow() {
    func kind(_ entry: Entry, _ app: Windows.App?, listed: Bool = false, black: Set<CGWindowID> = []) -> Shade.Kind {
      Shade.kind(entry, app: app, listed: listed, own: 1, layers: [9], black: black, on: screen)
    }
    #expect(kind(entry(9, 1), nil) == .skip)
    #expect(kind(entry(2, 5, alpha: 0), safari, listed: true) == .skip)
    #expect(kind(entry(2, 5, CGRect(x: 2000, y: 0, width: 400, height: 300)), safari, listed: true) == .skip)
    #expect(kind(entry(2, 1), nil) == .black)
    #expect(kind(entry(2, 5), .init(bundle: "io.kaikoh.pact", name: "Pact", regular: true), listed: true) == .black)
    #expect(kind(entry(2, 5), safari, listed: true, black: [2]) == .black)
    #expect(kind(entry(2, 5), safari, listed: true) == .read)
    #expect(kind(entry(2, 5, layer: 101), safari) == .part)
    #expect(kind(entry(2, 6), .init(bundle: "com.apple.SecurityAgent", name: "", regular: false)) == .black)
    #expect(kind(entry(2, 6, owner: "coreautha"), nil) == .black)
    #expect(kind(entry(2, 7, layer: 20), .init(bundle: "com.apple.dock", name: "Dock", regular: false)) == .shown)
    #expect(kind(entry(2, 8, layer: 8), .init(bundle: "com.apple.coreservices.uiagent", name: "", regular: false)) == .prompt)
    #expect(kind(entry(2, 8, owner: "UserNotificationCenter"), nil) == .prompt)
    #expect(kind(entry(2, 8), .init(bundle: "com.apple.LocalAuthentication.UIAgent", name: "", regular: false)) == .black)
  }

  @Test func nothingIsKeptFromThePersonThemselves() async throws {
    let seen = Seen(id: CGWindowID(Lock.window), pid: 0, bundle: "", frame: CGDisplayBounds(CGMainDisplayID()))
    #expect(try await Live.places(seen, Private(["password"]), Off(["example.com"]), true).isEmpty)
  }

  @Test func aWindowThatCouldNotBeReadIsBlackAndSoAreItsAppsMenus() {
    let window = entry(2, 5), menu = entry(3, 5, layer: 101, CGRect(x: 500, y: 0, width: 100, height: 100))
    #expect(Shade.black([(menu, .part), (window, .read)], fields: [:]) == [menu.frame, window.frame])
    #expect(Shade.black([(menu, .part), (window, .read)], fields: [2: []]) == [])
  }

  @Test func aPromptOfTheMacIsShownOnlyWhenItWasReadAndAsksForNothingPrivate() throws {
    let frame = CGRect(x: 0, y: 0, width: 400, height: 300), hidden = try Private(["password", "verification code"])
    func node(_ role: String, _ words: String, subrole: String? = nil) -> Node {
      var node = Node(element: Element(AXUIElementCreateSystemWide()))
      node.role = role
      node.subrole = subrole
      if role == "AXStaticText" { node.value = words } else { node.title = words }
      node.frame = CGRect(x: 20, y: 20, width: 100, height: 20)
      return node
    }
    let asks = [node("AXStaticText", "Are you sure you want to open it?"), node("AXButton", "Open")]
    #expect(hidden.clears(asks, in: frame))
    #expect(!hidden.clears(asks + [node("AXTextField", "", subrole: "AXSecureTextField")], in: frame))
    #expect(!hidden.clears(asks + [node("AXTextField", "Password")], in: frame))
    #expect(!hidden.clears([node("AXButton", "Open")], in: frame))
    #expect(!hidden.clears([], in: frame))
    func says(_ texts: [String], _ button: String = "OK") -> Bool { hidden.clears(texts.map { node("AXStaticText", $0) } + [node("AXButton", button)], in: frame) }
    #expect(!says(["Your verification code is 123456"], "Done"))
    #expect(!says(["Your code is 4821"], "Done"))
    #expect(!says(["Enter the password to continue"]))
    #expect(!says(["Enter the verification", "code to continue"]))
    #expect(!says(["Type this on your phone:", "4821"]))
    #expect(!says(["Type 482 193 on your phone."]))
    #expect(!says([String(repeating: "a ", count: 150)]))
    #expect(says(["Sign in"]) && says(["Version 4.2.1 from 2026 is ready."]))

    let prompt = entry(2, 6, layer: 8, frame), behind = entry(3, 7, frame)
    #expect(Shade.black([(prompt, .prompt)], fields: [:]) == [prompt.frame])
    #expect(Shade.black([(prompt, .prompt)], fields: [2: []]) == [])
    let black = Shade.black([(prompt, .prompt), (behind, .black)], fields: [2: []])
    #expect(black.allSatisfy { !$0.intersects(prompt.frame.insetBy(dx: Shade.corner, dy: Shade.corner)) })
  }

  @Test func aPrivateFieldIsBlackWithItsMargin() {
    let field = CGRect(x: 50, y: 60, width: 100, height: 20)
    #expect(Shade.black([(entry(2, 5), .read)], fields: [2: [field]]) == [field.insetBy(dx: -4, dy: -4)])
  }

  @Test func whatAReadWindowInFrontCoversStaysShown() {
    let front = entry(2, 5, CGRect(x: 0, y: 0, width: 400, height: 300)), behind = entry(3, 6, CGRect(x: 200, y: 0, width: 400, height: 300))
    let black = Shade.black([(front, .read), (behind, .black)], fields: [2: []])
    let covered = front.frame.insetBy(dx: Shade.corner, dy: Shade.corner).intersection(behind.frame)
    #expect(abs(area(black) - (area([behind.frame]) - area([covered]))) < 0.001)
    #expect(black.allSatisfy { !$0.intersects(covered) && behind.frame.contains($0) })
    #expect(Shade.black([(behind, .black), (front, .read)], fields: [2: []]) == [behind.frame])
  }

  @Test func piecesLeftOfARectangle() {
    let rect = CGRect(x: 0, y: 0, width: 100, height: 100)
    #expect(Shade.pieces(of: rect, without: []) == [rect])
    #expect(Shade.pieces(of: rect, without: [CGRect(x: 200, y: 200, width: 10, height: 10)]) == [rect])
    #expect(Shade.pieces(of: rect, without: [rect.insetBy(dx: -1, dy: -1)]) == [])
    let hole = Shade.pieces(of: rect, without: [CGRect(x: 40, y: 40, width: 20, height: 20)])
    #expect(hole.count == 4 && area(hole) == 9600)
    let two = Shade.pieces(of: rect, without: [CGRect(x: 0, y: 0, width: 50, height: 100), CGRect(x: 50, y: 0, width: 50, height: 50)])
    #expect(two == [CGRect(x: 50, y: 50, width: 50, height: 50)])
  }

  @Test func aPlaceSwitchedOffIsKnownByItsNameAsTheGateKnowsIt() {
    let off = Off(["https://www.Bank.example/login", "com.apple.mail", " "])
    let rows: [(String, String?, Bool)] = [
      ("com.apple.Safari", "bank.example", true), ("com.apple.Safari", "www.bank.example", true), ("com.apple.Safari", "my.bank.example", true),
      ("com.apple.Safari", "notbank.example", false), ("com.apple.Safari", nil, false), ("com.apple.Mail", nil, true), ("", nil, false),
    ]
    for (app, site, known) in rows { #expect(off.has(app: app, site: site) == known, "\(app) \(site ?? "")") }
  }
}
