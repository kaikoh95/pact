// The hands' side of the clean windows, with a script in the place of PactClean: nothing comes on the screen.
import Foundation
import Testing
@testable import Hand

struct CleanTests {
  private final class Heard: @unchecked Sendable {
    private let lock = NSLock()
    private var all: [Told] = []
    var news: [Told] { lock.withLock { all } }
    func hear(_ one: Told) { lock.withLock { all.append(one) } }
  }

  /// A stand-in that writes down what it was given, says what it is told to, and ends with its input unless stubborn.
  private func program(_ folder: URL, stubborn: Bool = false) throws -> URL {
    let url = folder.appendingPathComponent("stand-in")
    try """
    #!/bin/sh
    echo "$@" >> '\(folder.path)/given'
    echo '{"loaded":"http://a.example/"}'
    echo '{"downloaded":"\(folder.path)/list.csv","from":"http://a.example/list"}'
    while read line; do echo "$line" >> '\(folder.path)/asked'; done
    \(stubborn ? "exec sleep 30" : "")
    """.write(to: url, atomically: true, encoding: .utf8)
    try FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: url.path)
    return url
  }

  private func folder() throws -> URL {
    let url = FileManager.default.temporaryDirectory.appendingPathComponent("pact-clean-hands-\(UUID().uuidString)")
    try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
    return url
  }

  private func until(_ is_: () -> Bool) async throws {
    for _ in 0..<300 where !is_() { try await Task.sleep(for: .milliseconds(10)) }
    #expect(is_())
  }

  private func read(_ url: URL) -> String { (try? String(contentsOf: url, encoding: .utf8)) ?? "" }

  @Test func oneProgramForEachPartAndItsDownloadsAreTold() async throws {
    let folder = try folder(), heard = Heard()
    defer { try? FileManager.default.removeItem(at: folder) }
    let cleans = Cleans(program: try program(folder), say: heard.hear)
    let ask = Ask.Clean(part: "one", door: 5, folder: folder.path)
    let first = try cleans.open(ask, url: "http://a.example/")
    try await until { heard.news.count == 1 }
    #expect(heard.news == [.downloaded(part: "one", file: "\(folder.path)/list.csv", from: "http://a.example/list")])
    // The address goes in by the input: what a program was started with, anybody on the Mac can list.
    #expect(read(folder.appendingPathComponent("given")) == "--door 5 --folder \(folder.path)\n")
    #expect(Cleans.has(first))
    // The same part: the same program is told to go there, by its input.
    #expect(try cleans.open(ask, url: "http://a.example/two") == first)
    try await until { read(folder.appendingPathComponent("asked")) == "{\"open\":\"http://a.example/\"}\n{\"open\":\"http://a.example/two\"}\n" }
    #expect(try cleans.open(Ask.Clean(part: "two", door: 5, folder: folder.path), url: "http://a.example/") != first)
    #expect(cleans.part(of: first) == "one")
    await cleans.end()
    #expect(!Cleans.has(first))
  }

  @Test(arguments: [false, true]) func endingItIsOverWithinASecond(stubborn: Bool) async throws {
    let folder = try folder()
    defer { try? FileManager.default.removeItem(at: folder) }
    let cleans = Cleans(program: try program(folder, stubborn: stubborn), say: { _ in })
    let pid = try cleans.open(Ask.Clean(part: "one", door: 5, folder: folder.path), url: "http://a.example/")
    try await until { read(folder.appendingPathComponent("given")) != "" }
    let began = ContinuousClock.now
    await cleans.end(part: "one")
    #expect(ContinuousClock.now - began < .seconds(1))
    #expect(kill(pid, 0) != 0)
    #expect(!Cleans.has(pid))
  }

  @Test func onlyAWebAddressADoorAndAWholeFolderAreTaken() throws {
    let folder = try folder()
    defer { try? FileManager.default.removeItem(at: folder) }
    let cleans = Cleans(program: try program(folder), say: { _ in })
    for url in ["file:///etc/passwd", "mailto:a@b.example", "", "--windowless"] {
      #expect(throws: Sorry.self) { try cleans.open(Ask.Clean(part: "one", door: 5, folder: folder.path), url: url) }
    }
    for ask in [Ask.Clean(part: "one", door: 0, folder: folder.path), Ask.Clean(part: "one", door: 70000, folder: folder.path), Ask.Clean(part: "one", door: 5, folder: "x")] {
      #expect(throws: Sorry.self) { try cleans.open(ask, url: "http://a.example/") }
    }
    #expect(read(folder.appendingPathComponent("given")) == "")
  }

  @Test func itsWindowsAreTheCleanWindowsWhateverProgramTheySeemToBe() {
    let entries = [Windows.Entry(id: 7, pid: 99_999_999, layer: 0, alpha: 1, frame: CGRect(x: 0, y: 0, width: 900, height: 700), title: "Pact")]
    Cleans.note(99_999_999, true)
    defer { Cleans.note(99_999_999, false) }
    let apps = Windows.apps(of: entries)
    #expect(apps[99_999_999]?.bundle == "pact.clean")
    #expect(Windows.listed(entries, apps: apps, own: 1, bundle: "pact.clean").map(\.id) == [7])
  }
}
