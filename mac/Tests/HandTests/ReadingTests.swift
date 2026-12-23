import CoreGraphics
import Foundation
import Testing
@testable import Hand

/// The order a window is read in. The same cases are read by service/test/reading.test.ts.
struct ReadingTests {
  struct Case: Decodable, Sendable, CustomTestStringConvertible {
    let about: String, tree: [Branch], read: [String]
    var testDescription: String { about }
  }
  struct Branch: Decodable, Sendable {
    let kind: String, name: String, box: CGRect, inside: [Branch]
    init(from decoder: any Decoder) throws {
      var list = try decoder.unkeyedContainer()
      kind = try list.decode(String.self)
      func rect(_ n: [Double]) -> CGRect { CGRect(x: n[0], y: n[1], width: n[2], height: n[3]) }
      if kind == "group" {
        name = ""
        box = rect(try list.decode([Double].self))
        inside = try list.decode([Branch].self)
      } else {
        name = try list.decode(String.self)
        box = rect(try list.decode([Double].self))
        inside = []
      }
    }
  }

  static let cases: [Case] = {
    let file = URL(filePath: #filePath).appending(path: "../../../../service/test/reading-cases.json").standardized
    return try! JSONDecoder().decode([Case].self, from: Data(contentsOf: file))
  }()

  @Test(arguments: cases)
  func readInOrder(one: Case) {
    var page = Page()
    let web = page.web(Page.window.offsetBy(dx: -Page.window.minX, dy: -Page.window.minY))
    func add(_ branch: Branch, _ parent: Int) {
      let role = branch.kind == "group" ? "AXGroup" : branch.kind == "word" ? "AXStaticText" : "AXButton"
      let at = page.add(role, in: parent, at: branch.box) {
        if branch.kind == "control" { $0.title = branch.name }
        if branch.kind == "word" { $0.value = branch.name }
      }
      for child in branch.inside { add(child, at) }
    }
    for branch in one.tree { add(branch, web) }
    let read = Naming.read(page.nodes, in: Page.window)
    var list = read.words.map { "| \($0)" }
    for (i, named) in read.controls.enumerated() { list.insert(named.control.name, at: named.control.after + i) }
    #expect(list == one.read)
  }
}
