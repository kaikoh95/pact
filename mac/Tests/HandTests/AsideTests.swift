// More waiting for macOS at once than Swift has threads.
import Foundation
import Testing
@testable import Hand

struct AsideTests {
  @Test func anyNumberAtOnceGoesOn() async throws {
    let went = await withTaskGroup(of: Bool.self) { group in
      for _ in 0..<ProcessInfo.processInfo.activeProcessorCount * 2 {
        group.addTask {
          await aside {
            usleep(100_000) // so that all of them wait at the same time
            // As macOS's own calls do it: the work goes to a shared queue, and the call waits for it there.
            let work = DispatchGroup()
            DispatchQueue.global().async(group: work) {}
            return work.wait(timeout: .now() + 5) == .success
          }
        }
      }
      return await group.reduce(into: [Bool]()) { $0.append($1) }
    }
    #expect(went.allSatisfy { $0 })
  }

  @Test func whatWentWrongIsTold() async {
    await #expect(throws: Sorry("No.")) { try await aside { throw Sorry("No.") } }
  }
}
