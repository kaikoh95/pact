import Foundation
import Testing
@testable import Hand

struct ContractTests {
  static let lines: [String] = [
    #"{"id":1,"do":"windows","with":{}}"#,
    #"{"id":2,"do":"apps","with":{}}"#,
    #"{"id":3,"do":"open","with":{"url":"http://127.0.0.1:1/","window":3}}"#,
    #"{"id":4,"do":"see","with":{"window":3,"picture":{"longest":1280,"tags":true},"blank":["card"],"settle":500,"all":true}}"#,
    #"{"id":5,"do":"glance","with":{"window":3,"at":[1,2,3,4]}}"#,
    #"{"id":6,"do":"press","with":{"window":3,"mark":"a"}}"#,
    #"{"id":7,"do":"point","with":{"window":3,"at":[10,20],"times":2,"mark":"4"}}"#,
    #"{"id":8,"do":"watch","with":{"windows":[3,4]}}"#,
    #"{"id":9,"do":"choose","with":{"window":3,"mark":"a","option":"Peru"}}"#,
    #"{"id":10,"do":"type","with":{"window":3,"words":"hi","clear":true}}"#,
    #"{"id":11,"do":"keys","with":{"window":3,"keys":"cmd+f"}}"#,
    #"{"id":12,"do":"scroll","with":{"window":3,"by":[0,1]}}"#,
    #"{"id":13,"do":"front","with":{"window":3}}"#,
    #"{"id":14,"do":"stage","with":{"window":null}}"#,
    #"{"id":15,"do":"record","with":{"window":3,"file":"/x.mp4"}}"#,
    #"{"id":16,"do":"recordNext","with":{"window":3,"file":"/x.mp4"}}"#,
    #"{"id":17,"do":"recordEnd","with":{"file":"/x.mp4"}}"#,
    #"{"id":18,"do":"switches","with":{}}"#,
    #"{"id":19,"do":"openSwitch","with":{"which":"mic"}}"#,
    #"{"id":20,"do":"still","with":{"window":3,"longest":400,"blank":[]}}"#,
    #"{"id":21,"do":"icon","with":{"bundle":"com.apple.Safari"}}"#,
    #"{"id":22,"do":"trash","with":{"files":["/x"]}}"#,
    #"{"id":23,"do":"reveal","with":{"file":"/x"}}"#,
    #"{"id":24,"do":"live","with":{"window":null,"longest":1280,"rate":1000000,"blank":[]}}"#,
    #"{"id":25,"do":"liveNext","with":{}}"#,
    #"{"id":26,"do":"liveChange","with":{"fresh":true}}"#,
    #"{"id":27,"do":"drag","with":{"window":3,"from":[1,2],"to":[3,4],"seen":5}}"#,
    #"{"id":28,"do":"cleanEnd","with":{"part":"one"}}"#,
    #"{"id":29,"do":"stay","with":{"on":true}}"#,
    #"{"id":30,"do":"open","with":{"url":"http://a.example/","clean":{"part":"one","door":5,"folder":"/x"}}}"#,
    #"{"id":31,"do":"live","with":{"window":0,"longest":1280,"rate":1000000,"blank":[],"whole":true}}"#,
    #"{"id":32,"do":"live","with":{"window":3,"longest":1280,"rate":1000000,"blank":[],"over":true}}"#,
    #"{"id":33,"do":"screen","with":{"at":[0.5,0.25],"right":true}}"#,
    #"{"id":34,"do":"screen","with":{"at":[0.5,0.25],"to":[0.6,0.3]}}"#,
    #"{"id":35,"do":"screen","with":{"words":"hi","keys":"cmd+v"}}"#,
    #"{"id":36,"do":"screenLook","with":{"longest":1568,"black":[4],"window":3,"blank":["card"]}}"#,
    #"{"id":37,"do":"clipGet","with":{}}"#,
    #"{"id":38,"do":"clipSet","with":{"text":"hi"}}"#,
    #"{"id":39,"do":"pick","with":{}}"#,
    #"{"id":40,"do":"textOf","with":{"file":"/x.pdf"}}"#,
    #"{"id":41,"do":"unlock","with":{"at":[0.5,0.5]}}"#,
    #"{"id":42,"do":"wake","with":{}}"#,
  ]

  @Test func everyRequest() throws {
    let read = try Self.lines.map { try Request.read(Data($0.utf8)) }
    #expect(read.map(\.id) == Array(1...42))
    guard case .screen(let screen) = read[32].1 else { return #expect(Bool(false), "not a screen") }
    #expect(screen.at == [0.5, 0.25] && screen.right == true && screen.to == nil)
    guard case .live(let live) = read[30].1 else { return #expect(Bool(false), "not a live") }
    #expect(live.window == 0 && live.whole == true && live.over == nil)
    guard case .point(let point) = read[6].1 else { return #expect(Bool(false), "not a point") }
    #expect(point.window == 3 && point.at == [10, 20] && point.times == 2 && point.right == nil && point.mark == "4")
    guard case .watch(let watch) = read[7].1 else { return #expect(Bool(false), "not a watch") }
    #expect(watch.windows == [3, 4])
    guard case .see(let see) = read[3].1 else { return #expect(Bool(false), "not a see") }
    #expect(see.picture?.longest == 1280 && see.all == true && see.settle == 500)
    #expect(read[6].1.window == 3 && read[7].1.window == nil)
  }

  @Test func unknownKeepsItsNumber() {
    #expect { try Request.read(Data(#"{"id":9,"do":"format","with":{}}"#.utf8)) } throws: { ($0 as? Unread)?.id == 9 }
    #expect { try Request.read(Data(#"{"id":10,"do":"press","with":{"window":"three"}}"#.utf8)) } throws: { ($0 as? Unread)?.id == 10 }
    #expect { try Request.read(Data("nonsense".utf8)) } throws: { ($0 as? Unread)?.id == nil }
  }

  func json(_ value: some Encodable) throws -> String {
    let encoder = JSONEncoder()
    encoder.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
    return String(decoding: try encoder.encode(value), as: UTF8.self)
  }

  @Test func exactly() throws {
    #expect(try json(Did.not(.notAllowed)) == #"{"did":false,"why":"not allowed"}"#)
    #expect(try json(Did.not(.gone, options: ["Peru"])) == #"{"did":false,"options":["Peru"],"why":"gone"}"#)
    #expect(try json(Did.did(.press)) == #"{"did":true,"how":"press"}"#)
    #expect(try json(Did.not(.busy)) == #"{"did":false,"why":"busy"}"#)
    #expect(try json(Did.not(.away)) == #"{"did":false,"why":"away"}"#)
    #expect(try json(Told.usable(window: 3)) == #"{"told":"usable","window":3}"#)
    #expect(try JSONDecoder().decode(Told.self, from: Data(#"{"told":"usable","window":3}"#.utf8)) == .usable(window: 3))
    for line in [#"{"id":1,"do":"type","with":{"window":3,"words":"a","borrow":true}}"#, #"{"id":2,"do":"keys","with":{"window":3,"keys":"Tab","borrow":true}}"#,
                 #"{"id":3,"do":"choose","with":{"window":3,"mark":"a","option":"b","borrow":true}}"#, #"{"id":4,"do":"open","with":{"url":"http://a/","window":3,"borrow":true}}"#] {
      let asked: Bool? = switch try Request.read(Data(line.utf8)).1 {
      case .type(let ask): ask.borrow
      case .keys(let ask): ask.borrow
      case .choose(let ask): ask.borrow
      case .open(let ask): ask.borrow
      default: nil
      }
      #expect(asked == true, "\(line)")
    }
    #expect(try json(Told.front(window: nil)) == #"{"told":"front","window":null}"#)
    #expect(try json(Told.touched(window: 3, how: .click)) == #"{"how":"click","told":"touched","window":3}"#)
    #expect(try json(Frame(x: 1, y: 2, w: 3, h: 4)) == "[1,2,3,4]")
    let control = Control(mark: "m", role: .button, name: "Buy", at: Frame(x: 1, y: 2, w: 3, h: 4))
    #expect(try json(control) == #"{"after":0,"at":[1,2,3,4],"mark":"m","name":"Buy","role":"button"}"#)
    let window = Window(id: 1, app: "A", bundle: "b", title: "t", frame: Frame(x: 0, y: 0, w: 1, h: 1), front: true)
    #expect(!(try json(window)).contains("url"))
  }

  @Test func comesBackAsItWent() throws {
    let all: [Told] = [.touched(window: 1, how: .type), .switches(see: true, click: false, mic: true), .changed(window: 2),
      .front(window: 4), .gone(window: 5), .downloaded(part: "one", file: "/x/a", from: "http://a.example/a"), .awake(awake: true, locked: false), .recordingEnded(file: "/x", why: .disk),
      .opened(window: Window(id: 1, app: "A", bundle: "b", title: "t", url: "u", frame: Frame(x: 0, y: 0, w: 1, h: 1), front: false))]
    for one in all { #expect(try JSONDecoder().decode(Told.self, from: Data(try json(one).utf8)) == one) }
    for did in [Did.did(.value), .not(.unsure), .not(.gone, options: ["a"])] {
      #expect(try JSONDecoder().decode(Did.self, from: Data(try json(did).utf8)) == did)
    }
  }

  /// And every field of every request: one that the service sends and the hands don't name is dropped without a word.
  @Test func sameFields() throws {
    let file = URL(fileURLWithPath: #filePath).appendingPathComponent("../../../../service/src/hand.ts").standardized
    let text = try String(contentsOf: file, encoding: .utf8)
    let block = try #require(text.split(separator: "export type Do = {\n").last?.components(separatedBy: "\n}").first)
    var declared: [String: Set<String>] = [:]
    for line in block.split(separator: "\n") {
      guard let found = line.firstMatch(of: /^  (\w+): \[(\{.*?\}|Record<string, never>),/) else { continue }
      var with = String(found.2)
      with = with.hasPrefix("{") ? String(with.dropFirst().dropLast()) : ""
      // Only the fields themselves, not what is inside one.
      var before = ""
      while before != with { before = with; with = with.replacing(/\{[^{}]*\}|\[[^\[\]]*\]/, with: "") }
      declared[String(found.1)] = Set(with.matches(of: /(\w+)\??:/).map { String($0.1) })
    }
    #expect(Set(declared.keys) == Set(Request.kinds))
    for line in Self.lines {
      let request = try Request.read(Data(line.utf8)).1
      let asked = Mirror(reflecting: request).children.first.map { Mirror(reflecting: $0.value).children.compactMap(\.label) } ?? []
      #expect(Set(asked) == declared[request.kind], "\(request.kind)")
    }
  }

  /// A change in the contract fails here.
  @Test func sameKeys() throws {
    let file = URL(fileURLWithPath: #filePath).appendingPathComponent("../../../../service/src/hand.ts").standardized
    let text = try String(contentsOf: file, encoding: .utf8)
    let block = try #require(text.split(separator: "export type Do = {\n").last?.components(separatedBy: "\n}").first)
    let keys = block.matches(of: /(?m)^  (\w+): \[/).map { String($0.1) }
    #expect(Set(keys) == Set(Request.kinds))
    #expect(keys.count == Request.kinds.count)
    let kinds = text.matches(of: /told: "(\w+)"/).map { String($0.1) }
    #expect(Set(kinds) == Set(Told.kinds))
    #expect(Set(Self.lines.map { try! Request.read(Data($0.utf8)).1.kind }) == Set(Request.kinds))
  }
}
