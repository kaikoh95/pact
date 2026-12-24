import CoreGraphics
import Foundation
import Testing
@testable import Hand

/// Where the lines with a digit stand, so that Pact's question card can keep off the price it is about.
struct FiguresTests {
  @Test func eachLineWithADigitThatShows() {
    var page = Page()
    let web = page.web()
    func text(_ words: String, y: Double) { page.add("AXStaticText", in: web, at: CGRect(x: 40, y: y, width: 90, height: 20)) { $0.value = words } }
    text("Order total", y: 100)
    text("$24.00", y: 130)
    text("Lamp A", y: 160)
    text("$99.00", y: 900) // further down than the page shows
    text("Ships in 2 days", y: 200)
    for all in [false, true] {
      let words = Naming.words(page.nodes, in: Page.window, all: all)
      let figures = Naming.figures(page.nodes, in: Page.window, all: all)
      #expect(figures.map { words[$0.line] } == ["$24.00", "Ships in 2 days"], "\(all)")
      #expect(figures.first?.at == Frame(x: 40, y: 130, w: 90, h: 20))
    }
  }

  @Test func theNearestTheTopFirstAndNoMoreThanThreeHundred() {
    var page = Page()
    let web = page.web(CGRect(x: 0, y: 80, width: 800, height: 520))
    for n in 0..<320 { page.add("AXStaticText", in: web, at: CGRect(x: 10, y: 560 - Double(n), width: 30, height: 10)) { $0.value = "item \(n)" } }
    let figures = Naming.figures(page.nodes, in: Page.window)
    #expect(figures.count == 300)
    #expect(figures.map(\.at.y) == figures.map(\.at.y).sorted() && figures.first?.at.y == 241)
  }

  @Test func aSightSaysThemAndLeavesThemOutWhereThereAreNone() throws {
    let window = Window(id: 1, app: "a", bundle: "b", title: "t", frame: Frame(x: 0, y: 0, w: 1, h: 1), front: false)
    var sight = Sight(window: window, scale: 1, controls: [], words: ["$1"], more: More(up: false, down: false))
    #expect(!String(decoding: try JSONEncoder().encode(sight), as: UTF8.self).contains("figures"))
    sight.figures = [Figure(line: 0, at: Frame(x: 1, y: 2, w: 3, h: 4))]
    #expect(try JSONDecoder().decode(Sight.self, from: JSONEncoder().encode(sight)).figures == sight.figures)
  }
}
