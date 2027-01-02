import Foundation
import Hand
import Testing
@testable import Pact

struct BridgeTests {
  func read(_ json: String) -> ToApp? { ToApp(try! JSONSerialization.jsonObject(with: Data(json.utf8), options: .fragmentsAllowed)) }

  @Test func readsWhatAPageSays() {
    #expect(read(#"{"areas":[[1,2,3,4],[0,0,10.5,2]]}"#) == .areas([Frame(x: 1, y: 2, w: 3, h: 4), Frame(x: 0, y: 0, w: 10.5, h: 2)]))
    #expect(read(#"{"areas":[]}"#) == .areas([]))
    #expect(read(#"{"drag":true}"#) == .drag)
    #expect(read(#"{"go":"/job/abc"}"#) == .go("/job/abc"))
    #expect(read(#"{"typing":true}"#) == .typing(true))
    #expect(read(#"{"typing":false}"#) == .typing(false))
    #expect(read(#"{"open":true}"#) == .open(true))
    #expect(read(#"{"call":true}"#) == .call(nil))
    #expect(read(#"{"call":"j1"}"#) == .call("j1"))
    #expect(read(#"{"call":""}"#) == nil && read(#"{"call":false}"#) == nil)
  }
  @Test func leavesAloneWhatItCannotRead() {
    for odd in [#"{}"#, #""drag""#, #"{"areas":[[1,2,3]]}"#, #"{"areas":[["a",2,3,4]]}"#, #"{"areas":4}"#, #"{"drag":false}"#, #"{"go":4}"#, #"{"typing":"yes"}"#] {
      #expect(read(odd) == nil, "\(odd)")
    }
  }
  @Test func onlyAnAddressThatStartsWithOneSlashCounts() {
    for good in ["/", "/job/abc", "/settings?at=limits"] { #expect(read(#"{"go":"\#(good)"}"#) == .go(good)) }
    for bad in ["", "job", "//evil.example", "/\\\\evil.example", "https://evil.example/", "javascript:alert(1)", "/a\\nb"] {
      #expect(read(#"{"go":"\#(bad)"}"#) == nil, "\(bad)")
    }
  }
  @Test func theWindowSaysWhichPageItShows() {
    #expect(read(#"{"at":"/circles/abc"}"#) == .at("/circles/abc"))
    #expect(read(#"{"at":"//evil.example"}"#) == nil)
    #expect(ToApp.at("/").allowed(from: .window) && !ToApp.at("/").allowed(from: .stage))
  }
  @Test func eachPageMaySayOnlyWhatIsItsOwn() {
    #expect(ToApp.drag.allowed(from: .window) && !ToApp.drag.allowed(from: .stage))
    for one in [ToApp.areas([]), .go("/"), .typing(true), .open(true), .call(nil)] { #expect(one.allowed(from: .stage) && !one.allowed(from: .window)) }
  }
  @Test func writesWhatTheAppSays() throws {
    func text(_ one: FromApp) throws -> String {
      String(decoding: try JSONSerialization.data(withJSONObject: one.detail, options: [.sortedKeys, .withoutEscapingSlashes]), as: UTF8.self)
    }
    #expect(try text(.pointer(CGPoint(x: 3, y: 4.5))) == #"{"pointer":[3,4.5]}"#)
    #expect(try text(.pointer(nil)) == #"{"pointer":null}"#)
    #expect(try text(.clicked(.page)) == #"{"clicked":"page"}"#)
    #expect(try text(.clicked(.outside)) == #"{"clicked":"outside"}"#)
    #expect(try text(.summon(true)) == #"{"summon":true}"#)
    #expect(try text(.go("/job/1")) == #"{"go":"/job/1"}"#)
  }
}

struct VisitTests {
  let ours = URL(string: "http://127.0.0.1:4180")!
  func visit(_ address: String, clicked: Bool = true) -> Visit {
    Visit.to(URL(string: address), ours: ours, secret: "s3cret-s3cret-s3cret", clicked: clicked)
  }
  @Test func ourOwnAddressLoads() {
    for one in ["http://127.0.0.1:4180/", "http://127.0.0.1:4180/#code=abc", "http://127.0.0.1:4180/job/1"] { #expect(visit(one, clicked: false) == .load) }
  }
  @Test func aLinkToElsewhereOpensInTheBrowser() {
    for one in ["https://example.com/", "http://example.com", "http://127.0.0.1:4200/", "mailto:a@example.com"] { #expect(visit(one) == .outside, "\(one)") }
  }
  @Test func nothingElseGoesAnywhere() {
    for one in ["https://example.com/", "about:blank"] { #expect(visit(one, clicked: false) == .refuse, "\(one)") }
    for one in ["file:///etc/passwd", "javascript:1", "x-apple.systempreferences:x", "data:text/html,hi"] { #expect(visit(one) == .refuse, "\(one)") }
    #expect(Visit.to(nil, ours: ours, secret: "s3cret-s3cret-s3cret", clicked: true) == .refuse)
  }
  @Test func theSecretNeverLeavesForTheBrowser() {
    #expect(visit("https://example.com/#code=s3cret-s3cret-s3cret") == .refuse)
    #expect(visit("http://localhost:4180/#code=x") == .refuse)
    #expect(visit("http://127.0.0.1@example.com/") == .outside)
  }
}
