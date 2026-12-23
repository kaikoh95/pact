// Made-up trees for the pure parts: a window of 800 by 600 at (100, 100) with a page from 80 down.
import ApplicationServices
@testable import Hand

struct Page {
  static let window = CGRect(x: 100, y: 100, width: 800, height: 600)
  var nodes: [Node] = []

  init() {
    _ = add("AXWindow", in: nil, at: CGRect(x: 0, y: 0, width: 800, height: 600))
  }

  /// `at` is from the window's top left.
  @discardableResult
  mutating func add(_ role: String, in parent: Int?, at: CGRect = CGRect(x: 0, y: 100, width: 50, height: 20), _ change: (inout Node) -> Void = { _ in }) -> Int {
    var node = Node(element: Element(AXUIElementCreateApplication(pid_t(nodes.count + 1))))
    node.role = role
    node.frame = at.offsetBy(dx: Self.window.minX, dy: Self.window.minY)
    node.parent = parent
    node.depth = parent.map { nodes[$0].depth + 1 } ?? 0
    change(&node)
    nodes.append(node)
    return nodes.count - 1
  }

  /// A scroll area with a page in it, as both engines have.
  mutating func web(_ area: CGRect = CGRect(x: 0, y: 80, width: 800, height: 520)) -> Int {
    let scroll = add("AXScrollArea", in: 0, at: area)
    return add("AXWebArea", in: scroll, at: area)
  }

  var controls: [Named] { Naming.controls(nodes, in: Self.window) }
  var names: [String] { controls.map(\.control.name) }
}
