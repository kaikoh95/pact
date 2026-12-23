// Finds the same control again. An element alone proves nothing, and neither does a name: a mark is the kept element
// and what it was, and both must agree.
import CoreGraphics

struct Was: Hashable, Sendable {
  let role: String, subrole, name, link, id: String?
  let beside: String
  init(role: String, subrole: String?, name: String, link: String?, id: String?, beside: String) {
    (self.role, self.subrole, self.name, self.link, self.id, self.beside) = (role, subrole, name, link, id, beside)
  }
  init(_ node: Node, _ named: Named) {
    self.init(role: node.role ?? "", subrole: node.subrole, name: named.control.name, link: node.link, id: node.id, beside: named.beside)
  }
}

enum Found: Equatable { case kept, other(Int), gone }

/// `kept`: what the kept element is now. `then`: how many were like it when it was kept.
func same(_ was: Was, kept: Was?, now: [Was], then: Int) -> Found {
  if kept == was { return .kept }
  let like = now.indices.filter { now[$0] == was }
  return like.count == 1 && then == 1 ? .other(like[0]) : .gone
}

/// A mark is a plain number: the one the AI reads, types and sees in the picture.
actor Marks {
  struct Kept: Sendable { let element: Element, was: Was, then: Int, all: Bool; var seen = 0 }
  private var known: [Int: [String: Kept]] = [:] // of each window, as the newest look that had each says
  private var last = 0, looks = 0
  private let most: Int // of one window; the ones seen longest ago are forgotten first

  init(most: Int = 2000) { self.most = most }

  /// Numbers start at 1 again, so that they stay short. Only when no window is watched: nobody is using one then.
  func reset() { (known, last, looks) = ([:], 0, 0) }

  /// The same control keeps its mark for as long as it is there: the service looks again right before anything that
  /// counts, and finds the control by its mark there. It keeps it by the rule by which `find` works, and anything else
  /// gets a mark never used before.
  func keep(_ named: [Named], nodes: [Node], window: Int, all: Bool = false, alive: @Sendable (Element) -> Bool = { $0.isAlive }) -> [String] {
    let earlier = known[window, default: [:]]
    looks += 1
    let was = named.map { Was(nodes[$0.node], $0) }
    let elements = named.map { nodes[$0.node].element }
    let like = Dictionary(was.map { ($0, 1) }, uniquingKeysWith: +)

    var names = [String?](repeating: nil, count: named.count)
    var taken = Set<String>()
    var byElement: [Element: [String]] = [:]
    for (mark, kept) in earlier { byElement[kept.element, default: []].append(mark) }
    for index in named.indices {
      let still = byElement[elements[index]]?.filter { earlier[$0]!.was == was[index] && !taken.contains($0) }
      if let mark = still?.max(by: Self.older) { names[index] = mark; taken.insert(mark) }
    }
    // Made anew: the one kept is dead, and there is one like it now as there was one then.
    var remade: [Was: [String]] = [:]
    for (mark, kept) in earlier where !taken.contains(mark) && kept.then == 1 { remade[kept.was, default: []].append(mark) }
    for index in named.indices where names[index] == nil && like[was[index]] == 1 {
      let dead = remade[was[index]]?.filter { !alive(earlier[$0]!.element) }
      if let mark = dead?.max(by: Self.older) { names[index] = mark; taken.insert(mark) }
    }

    var marks = earlier
    let result = named.indices.map { index in
      let mark: String
      if let kept = names[index] { mark = kept } else { last += 1; mark = "\(last)" }
      marks[mark] = Kept(element: elements[index], was: was[index], then: like[was[index]]!, all: all, seen: looks)
      return mark
    }
    if marks.count > most {
      let old = marks.sorted { ($0.value.seen, Int($0.key) ?? 0) < ($1.value.seen, Int($1.key) ?? 0) }.prefix(marks.count - most)
      for one in old { marks[one.key] = nil }
    }
    known[window] = marks
    return result
  }

  private static func older(_ a: String, _ b: String) -> Bool { (Int(a) ?? 0) < (Int(b) ?? 0) }

  func kept(_ mark: String, window: Int) -> Kept? {
    known[window]?[mark]
  }

  /// The node that is this mark's control now, or nil. Never a second best.
  func find(_ mark: String, window: Seen) async throws -> Node? {
    guard let kept = kept(mark, window: Int(window.id)) else { return nil }
    // Quick: the kept element, still what it was, among what shows.
    if !kept.all {
      let (nodes, named, was) = try await look(window, all: false)
      if let at = named.firstIndex(where: { nodes[$0.node].element == kept.element }), same(kept.was, kept: was[at], now: [], then: kept.then) == .kept {
        return nodes[named[at].node]
      }
    }
    let (nodes, named, was) = try await look(window, all: true)
    let at = named.firstIndex { nodes[$0.node].element == kept.element }
    switch same(kept.was, kept: at.map { was[$0] }, now: was, then: kept.then) {
    case .kept: return nodes[named[at!].node]
    case .other(let index):
      let node = nodes[named[index].node]
      // A look at what showed counted only that, so another may only take its place where it shows: one further off
      // may have been there all along.
      if !kept.all {
        let shown = try await look(window, all: false)
        guard shown.1.contains(where: { shown.0[$0.node].element == node.element }) else { return nil }
      }
      return node
    case .gone: return nil
    }
  }

  private func look(_ window: Seen, all: Bool) async throws -> ([Node], [Named], [Was]) {
    let nodes = try await Tree.read(window, all: all)
    let named = Naming.controls(nodes, in: window.frame, all: all)
    return (nodes, named, named.map { Was(nodes[$0.node], $0) })
  }
}
