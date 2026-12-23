import Foundation
import Testing
@testable import Pact

struct SurroundingsTests {
  @Test func theNewestNodeOfThePersonsOwnIsFound() throws {
    let home = FileManager.default.temporaryDirectory.appending(path: "pact-home-\(UUID().uuidString)")
    for version in ["v9.11.0", "v22.1.0", "v25.8.2", "v18.0.0"] {
      let bin = home.appending(path: ".nvm/versions/node/\(version)/bin")
      try FileManager.default.createDirectory(at: bin, withIntermediateDirectories: true)
      #expect(FileManager.default.createFile(atPath: bin.appending(path: "node").path, contents: Data(), attributes: [.posixPermissions: 0o755]))
    }
    #expect(Surroundings.nodeFolders(home: home) == [home.appending(path: ".nvm/versions/node/v25.8.2/bin").path])
  }

  @Test func theServiceGetsAPathWithThePersonsToolsAndLittleElse() {
    let mine = ["HOME": "/Users/x", "USER": "x", "TMPDIR": "/t/", "PATH": "/odd", "SOME_API_KEY": "k", "LANG": "en_AU.UTF-8", "PACT_HOME": "relative"]
    let env = Surroundings.of(mine, home: URL(fileURLWithPath: "/Users/x"), pactHome: nil)
    #expect(env == ["HOME": "/Users/x", "USER": "x", "TMPDIR": "/t/", "LANG": "en_AU.UTF-8",
                    "PATH": "/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin:/usr/local/bin:/Users/x/.local/bin"])
  }
}

struct RestartsTests {
  @Test func triesAfterOneFiveAndFifteenSecondsThenGivesUp() {
    var restarts = Restarts()
    #expect([restarts.next(ranFor: .seconds(3)), restarts.next(ranFor: .zero), restarts.next(ranFor: .seconds(2)), restarts.next(ranFor: .zero)]
      == [.seconds(1), .seconds(5), .seconds(15), nil])
  }
  @Test func oneThatRanWellStartsFromTheBeginning() {
    var restarts = Restarts()
    _ = restarts.next(ranFor: .zero)
    _ = restarts.next(ranFor: .zero)
    #expect(restarts.next(ranFor: .seconds(120)) == .seconds(1))
  }
}
