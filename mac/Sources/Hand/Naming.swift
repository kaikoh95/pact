// Turns a tree's nodes into the controls and words a person would see. Pure.
import CoreGraphics
import Foundation

struct Named: Sendable {
  var control: Control // its mark is given when it is kept
  let node: Int
  let beside: String // the words near it, worked out for every control
}

enum Naming {
  private static let roles: [String: Role] = [
    "AXButton": .button, "AXLink": .link, "AXTextField": .field, "AXTextArea": .field, "AXComboBox": .field, "AXCheckBox": .box,
    "AXRadioButton": .choice, "AXPopUpButton": .menu, "AXMenuButton": .menu, "AXSlider": .slider, "AXMenuItem": .item,
  ]
  /// The window's own buttons are no part of what it shows, and pressing one would close or move the person's window.
  private static let windowButtons: Set<String> = ["AXCloseButton", "AXMinimizeButton", "AXZoomButton", "AXFullScreenButton"]
  private static let notPressable: Set<String> = ["AXStaticText", "AXWebArea", "AXWindow", "AXScrollArea", "AXApplication", "AXToolbar", "AXTabGroup"]

  static func hasRole(_ role: String) -> Bool { roles[role] != nil }
  static func mightBePressed(_ node: Node) -> Bool {
    !notPressable.contains(node.role ?? "") && !Naming.join([node.title ?? "", node.about ?? ""]).isEmpty
  }
  /// Whether the words under it are needed to name it or to read it.
  static func takesWordsFromInside(_ node: Node) -> Bool {
    let role = node.role.flatMap { roles[$0] }
    guard node.role == "AXHeading" || (role != nil && role != .field && role != .slider) else { return false }
    return Naming.join([node.title ?? "", node.about ?? ""]).isEmpty
  }

  static func controls(_ nodes: [Node], in window: CGRect, all: Bool = false) -> [Named] { read(nodes, in: window, all: all).controls }

  /// What can be read that isn't part of a control. What is typed in a field is part of it.
  static func words(_ nodes: [Node], in window: CGRect, all: Bool = false) -> [String] { read(nodes, in: window, all: all).words }

  /// The lines of `words` with a digit in them that show now, nearest the top first, 300 at most.
  static func figures(_ nodes: [Node], in window: CGRect, all: Bool = false) -> [Figure] {
    let tree = Read(nodes, window), found = read(nodes, in: window, all: all)
    let figures = zip(found.words, found.places).enumerated().compactMap { line, one -> Figure? in
      let (words, node) = one
      guard words.contains(where: \.isNumber), tree.shows(node) else { return nil }
      let frame = nodes[node].frame
      return Figure(line: line, at: Frame(x: frame.minX - window.minX, y: frame.minY - window.minY, w: frame.width, h: frame.height))
    }
    return Array(figures.sorted { ($0.at.y, $0.at.x) < ($1.at.y, $1.at.x) }.prefix(300))
  }

  /// The controls and the words as one is read after the other: each control says how many words come before it.
  /// With `all`, also what has to be scrolled to.
  static func read(_ nodes: [Node], in window: CGRect, all: Bool = false) -> (controls: [Named], words: [String], places: [Int]) {
    let tree = Read(nodes, window)
    var found: [Named] = []
    for (index, node) in nodes.enumerated() {
      guard let role = tree.role[index], all || tree.shows(index), !windowButtons.contains(node.subrole ?? "") else { continue }
      // A closed list's items have no words and nothing to press.
      if role == .item, Naming.join([node.title ?? "", node.about ?? ""]).isEmpty, tree.inside(index).isEmpty { continue }
      var name = Naming.join([node.title ?? ""])
      if name.isEmpty { name = Naming.join([node.about ?? ""]) }
      if name.isEmpty { name = Naming.join([node.placeholder ?? ""]) }
      if name.isEmpty, role != .field, role != .slider { name = tree.inside(index) }

      var control = Control(mark: "", role: role, name: name,
                            at: Frame(x: node.frame.minX - window.minX, y: node.frame.minY - window.minY, w: node.frame.width, h: node.frame.height))
      let secret = role == .field && (node.subrole == "AXSecureTextField" || node.subrole == Node.unread)
      if secret { control.secret = true }
      switch role {
      case .field, .slider, .menu:
        if !secret, let value = node.value, !value.isEmpty { control.value = value }
      case .box, .choice, .tab:
        control.on = node.value == "1" || node.selected == true
      default: break
      }
      if !node.enabled { control.off = true }
      if node.focused { control.focused = true }
      if node.role == "AXTextArea" { control.many = true }
      if ["AXComboBox", "AXPopUpButton", "AXMenuButton"].contains(node.role) { control.opens = true }
      // The address bar is the field in a browser's toolbar, whatever the person's language calls it.
      if role == .field, node.subrole == "AXSearchField" || (tree.hasPage && !tree.inPage(index) && tree.isUnder(index, "AXToolbar")) { control.search = true }
      found.append(Named(control: control, node: index, beside: tree.beside(index)))
    }
    let count = Dictionary(found.map { ($0.control.name, 1) }, uniquingKeysWith: +)
    for index in found.indices where found[index].control.name.isEmpty || count[found[index].control.name]! > 1 {
      if !found[index].beside.isEmpty { found[index].control.near = found[index].beside }
    }
    let shown = tree.texts.filter { all || tree.shows($0.node) }
    var controls: [Named] = [], words: [String] = [], places: [Int] = []
    for item in together(found.map { (node: $0.node, item: Listed.control($0)) } + shown.map { (node: $0.node, item: Listed.words($0.words, node: $0.node)) }, nodes, window) {
      switch item {
      case .control(var one):
        one.control.after = words.count
        controls.append(one)
      case .words(let one, let node): words.append(one); places.append(node)
      }
    }
    return (controls, words, places)
  }

  private enum Listed { case control(Named), words(String, node: Int) }

  /// What belongs together stays together: at each level of the tree, what is in it is put into reading order by the
  /// boxes around what is listed of it. So a card is read whole, then the next one.
  private static func together<T>(_ listed: [(node: Int, item: T)], _ nodes: [Node], _ window: CGRect) -> [T] {
    var own: [Int: T] = [:], inside: [Int: [Int]] = [:], reached = Set<Int>(), box: [Int: (real: CGRect?, any: CGRect)] = [:]
    for (node, item) in listed.sorted(by: { $0.node < $1.node }) {
      own[node] = item
      let frame = nodes[node].frame
      var at: Int? = node
      while let here = at {
        var known = box[here] ?? (nil, frame)
        known.any = known.any.union(frame)
        // What is squeezed against an edge has lost its place, so it says nothing about where the rest is.
        if frame.height > 1 { known.real = known.real?.union(frame) ?? frame }
        box[here] = known
        if reached.insert(here).inserted { inside[nodes[here].parent ?? -1, default: []].append(here) }
        at = nodes[here].parent
      }
    }
    func read(_ group: Int) -> [T] {
      let parts = inReadingOrder((inside[group] ?? []).sorted(), in: window) { box[$0]!.real ?? box[$0]!.any }
      return (own[group].map { [$0] } ?? []) + parts.flatMap(read)
    }
    return (inside[-1] ?? []).flatMap(read)
  }

  static func more(_ nodes: [Node], in window: CGRect) -> More {
    let tree = Read(nodes, window)
    var more = More(up: false, down: false)
    for node in nodes {
      guard let area = node.parent, nodes[area].role == "AXScrollArea", !tree.inPage(area) else { continue }
      // WebKit gives true places: the page sticks out of its scroll area.
      let view = nodes[area].frame.intersection(window)
      if node.frame.minY < view.minY - 1 { more.up = true }
      if node.frame.maxY > view.maxY + 1 { more.down = true }
    }
    // Chromium squeezes what is scrolled away to a line at the edge.
    for (index, node) in nodes.enumerated() where node.frame.height <= 1 && node.frame.width > 0 && tree.inPage(index) {
      let view = tree.view(index)
      if abs(node.frame.minY - view.minY) <= 1.5 { more.up = true }
      if abs(node.frame.maxY - view.maxY) <= 1.5 { more.down = true }
    }
    return more
  }

  // MARK: - The tree, worked out once

  private struct Read {
    struct Text { let node: Int; let words: String; let heading: Bool }
    let nodes: [Node], window: CGRect
    var role: [Role?]
    var texts: [Text] = []
    var hasPage = false
    private var children: [[Int]]
    private var page: [Int?] // the outermost page each node is in, itself included
    private var under: [Int: [Int]] = [:] // which texts are under a node, in the page's order

    init(_ nodes: [Node], _ window: CGRect) {
      self.nodes = nodes
      self.window = window
      role = Array(repeating: nil, count: nodes.count)
      children = Array(repeating: [], count: nodes.count)
      page = Array(repeating: nil, count: nodes.count)
      for (index, node) in nodes.enumerated() {
        if let parent = node.parent { children[parent].append(index) }
        page[index] = node.parent.flatMap { page[$0] } ?? (node.role == "AXWebArea" ? index : nil)
        if node.role == "AXWebArea" { hasPage = true }
      }
      for (index, node) in nodes.enumerated() {
        guard let name = node.role else { continue }
        if name == "AXRadioButton", isUnder(index, "AXTabGroup") { role[index] = .tab }
        else if let known = Naming.roles[name] { role[index] = known }
        else if node.presses, !Naming.join([node.title ?? "", node.about ?? ""]).isEmpty { role[index] = .other }
      }
      var taken = Array(repeating: false, count: nodes.count) // inside a control or a heading
      for (index, node) in nodes.enumerated() {
        let above = node.parent.map { taken[$0] || role[$0] != nil || nodes[$0].role == "AXHeading" } ?? false
        taken[index] = above
        guard !above, role[index] == nil else { continue }
        var words = ""
        let isHeading = node.role == "AXHeading"
        if node.role == "AXStaticText" { words = Naming.join([node.value ?? node.title ?? ""]) }
        else if isHeading { words = Naming.join([node.title ?? ""]); if words.isEmpty { words = inside(index) } }
        guard !words.isEmpty else { continue }
        texts.append(Text(node: index, words: words, heading: isHeading))
        var up = node.parent
        while let ancestor = up {
          under[ancestor, default: []].append(texts.count - 1)
          up = nodes[ancestor].role == "AXWebArea" ? nil : nodes[ancestor].parent // a page's words stay in the page
        }
      }
    }

    func isUnder(_ index: Int, _ role: String) -> Bool {
      var up = nodes[index].parent
      while let ancestor = up {
        if nodes[ancestor].role == role { return true }
        up = nodes[ancestor].parent
      }
      return false
    }

    func inPage(_ index: Int) -> Bool { page[index] != nil }

    /// Where something can be seen: the window, and for what is in a page, the page's visible part.
    func view(_ index: Int) -> CGRect {
      guard let root = page[index] else { return window }
      var view = window.intersection(nodes[root].frame)
      if let area = nodes[root].parent, nodes[area].role == "AXScrollArea" { view = view.intersection(nodes[area].frame) }
      return view
    }

    /// At least 2 points of it, both ways.
    func shows(_ index: Int) -> Bool {
      let seen = nodes[index].frame.intersection(view(index))
      return seen.width >= 2 && seen.height >= 2
    }

    /// The words under a node: its text, or else the names of what is in it, such as a picture's.
    func inside(_ index: Int) -> String {
      var texts: [String] = [], names: [String] = []
      var queue = Array(children[index].reversed())
      while let next = queue.popLast(), texts.count < 100 {
        let node = nodes[next]
        if node.role == "AXStaticText" { texts.append(node.value ?? node.title ?? "") }
        else { names.append(node.title.flatMap { $0.isEmpty ? nil : $0 } ?? node.about ?? "") }
        queue += children[next].reversed()
      }
      let words = Naming.join(texts)
      return words.isEmpty ? Naming.join(names) : words
    }

    /// In the closest thing around it that has words: the nearest heading above it, else the nearest words above,
    /// else the first after. The nearest is what stays in view with it.
    func beside(_ index: Int) -> String {
      var up = nodes[index].parent
      while let ancestor = up {
        if let here = under[ancestor] {
          let above = here.prefix { texts[$0].node < index }
          let text = above.last { texts[$0].heading } ?? above.last ?? here.first { texts[$0].heading } ?? here[0]
          return String(texts[text].words.prefix(80))
        }
        up = nodes[ancestor].parent
      }
      return ""
    }
  }

  /// Rows from the top, then left to right. A row is what overlaps its first by half its height. What Chromium has
  /// squeezed against an edge has lost its place, so it keeps the page's own order, above or below the rest.
  private static func inReadingOrder<T>(_ items: [T], in window: CGRect, _ frame: (T) -> CGRect) -> [T] {
    let squeezed = items.filter { frame($0).height <= 1 }
    let sorted = items.filter { frame($0).height > 1 }.enumerated().sorted { a, b in
      let (x, y) = (frame(a.element), frame(b.element))
      return (x.minY, x.minX, a.offset) < (y.minY, y.minX, b.offset)
    }.map(\.element)
    var rows: [[T]] = []
    for item in sorted {
      let here = frame(item)
      if let top = rows.last.map({ frame($0[0]) }), min(top.maxY, here.maxY) - here.minY >= here.height / 2 {
        rows[rows.count - 1].append(item)
      } else {
        rows.append([item])
      }
    }
    return squeezed.filter { frame($0).minY < window.midY }
      + rows.flatMap { $0.sorted { frame($0).minX < frame($1).minX } }
      + squeezed.filter { frame($0).minY >= window.midY }
  }

  static func join(_ parts: [String]) -> String {
    let words = parts.flatMap { $0.split(whereSeparator: \.isWhitespace) }.joined(separator: " ")
    return String(words.prefix(200))
  }
}
