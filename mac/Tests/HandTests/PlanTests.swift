import CoreGraphics
import Testing
@testable import Hand

struct PlanTests {
  private func points(_ steps: [Plan.Step]) -> [CGPoint] {
    steps.compactMap { if case .drag(let at) = $0 { at } else { nil } }
  }

  @Test func aDragPressesWaitsGoesAlongTheLineRestsAndLetsGo() {
    let from = CGPoint(x: 10, y: 20), to = CGPoint(x: 250, y: 20)
    let steps = Plan.drag(from: from, to: to, hold: 400)
    #expect(Array(steps.prefix(4)) == [.move(from), .wait(30), .down(from), .wait(400)])
    #expect(Array(steps.suffix(3)) == [.drag(to), .wait(60), .up])
    let along = points(steps)
    #expect(along.count == 21 && along.allSatisfy { $0.y == 20 })
    #expect(zip(along, along.dropFirst()).allSatisfy { $1.x - $0.x <= Plan.stride && $1.x >= $0.x })
    #expect(steps.filter { $0 == .up }.count == 1 && steps.last == .up)
  }

  @Test func aShortDragStillMovesInSeveralStepsAndAPressIsNeverShorterThanAnAppNeeds() {
    let steps = Plan.drag(from: .zero, to: CGPoint(x: 3, y: 4), hold: 0)
    #expect(steps[3] == .wait(60))
    #expect(points(steps).count == 5 && points(steps).last == CGPoint(x: 3, y: 4))
  }

  @Test func whatIsHeld() throws {
    let shift = Plan.Modifier(code: 56, flag: .maskShift), cmd = Plan.Modifier(code: 55, flag: .maskCommand)
    let table: [(String, Plan.Held)] = [
      ("shift", Plan.Held(modifiers: [shift])), ("w", Plan.Held(key: 13)), ("Space", Plan.Held(key: 49)),
      ("cmd+shift", Plan.Held(modifiers: [cmd, shift])), ("shift+ArrowRight", Plan.Held(modifiers: [shift], key: 124)),
      ("option", Plan.Held(modifiers: [Plan.Modifier(code: 58, flag: .maskAlternate)])),
    ]
    for (words, held) in table { #expect(try Plan.hold(words) == held, "\(words)") }
  }

  @Test(arguments: ["", "w+shift", "a+b", "shift+shift", "hyper", "shift+"])
  func whatCannotBeHeldThrows(words: String) {
    #expect(throws: Sorry.self) { try Plan.hold(words) }
  }
}
