// Apps, icons, the Trash and the Finder. Apps are made up in a folder of the test's own, and only files the test
// made itself go to the Trash.
import AppKit
import os
import Testing
@testable import Hand

struct OpeningTests {
  let scratch: Scratch
  init() throws { scratch = try Scratch() }

  func app(_ path: String, _ info: [String: Any]) throws {
    let contents = scratch.folder.appending(path: path).appending(path: "Contents")
    try FileManager.default.createDirectory(at: contents, withIntermediateDirectories: true)
    try PropertyListSerialization.data(fromPropertyList: info, format: .xml, options: 0).write(to: contents.appending(path: "Info.plist"))
  }

  @Test func appsAreTheRegularOnesInTheGivenFolders() throws {
    try app("one/Zebra.app", ["CFBundleIdentifier": "test.zebra", "CFBundlePackageType": "APPL"])
    try app("one/Agent.app", ["CFBundleIdentifier": "test.agent", "LSUIElement": true])
    try app("one/Helper.app", ["CFBundleIdentifier": "test.helper", "LSBackgroundOnly": "1"])
    try app("one/Pact.app", ["CFBundleIdentifier": "io.kaikoh.pact"])
    try app("one/Nameless.app", [:])
    try app("two/apple.app", ["CFBundleIdentifier": "test.apple"])
    try app("two/Again.app", ["CFBundleIdentifier": "test.zebra"])
    let found = Opening.installed(in: ["one", "two", "none"].map { scratch.folder.appending(path: $0) }, running: ["test.apple"])
    #expect(found == [
      Opening.App(name: "apple", bundle: "test.apple", running: true),
      Opening.App(name: "Zebra", bundle: "test.zebra", running: false),
    ])
  }

  @Test func anIconIsASmallPicture() throws {
    let picture = try Opening.icon(NSImage(systemSymbolName: "lamp.desk", accessibilityDescription: nil)!)
    let image = try #require(NSBitmapImageRep(data: picture))
    #expect(image.pixelsWide == 128 && image.pixelsHigh == 128)
    #expect(picture.starts(with: [0x89, 0x50, 0x4E, 0x47])) // PNG, because an icon has see-through corners
    #expect(throws: Sorry.self) { try Opening.icon(bundle: "test.no-such-app") }
  }

  @Test func ourOwnFilesGoToTheTrashAndAreCounted() throws {
    let name = "pact-test-\(UUID().uuidString)"
    let file = scratch.file("\(name).txt"), folder = scratch.file("\(name)-folder")
    try Data(repeating: 1, count: 1000).write(to: file)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false)
    try Data(repeating: 1, count: 234).write(to: folder.appending(path: "inside"))
    var landed: [URL] = []
    let bytes = try Opening.trash([file.path, folder.path, scratch.file("\(name)-missing").path]) { url in
      var there: NSURL?
      try FileManager.default.trashItem(at: url, resultingItemURL: &there)
      if let there { landed.append(there as URL) }
    }
    #expect(bytes == 1234)
    #expect(!FileManager.default.fileExists(atPath: file.path) && !FileManager.default.fileExists(atPath: folder.path))
    #expect(landed.count == 2)
    // What this test put there goes again, by its own full path.
    for one in landed where one.lastPathComponent.hasPrefix(name) { try? FileManager.default.removeItem(at: one) }
    for one in landed { #expect(!FileManager.default.fileExists(atPath: one.path)) }
  }

  @Test func theHomeFolderAndHalfPathsNeverGoToTheTrash() {
    var moved = 0
    for path in ["/", FileManager.default.homeDirectoryForCurrentUser.path, FileManager.default.homeDirectoryForCurrentUser.path + "/", "notes.txt", ""] {
      #expect(throws: Sorry.self, "\(path)") { try Opening.trash([path]) { _ in moved += 1 } }
    }
    #expect(moved == 0)
  }

  @Test func theFinderShowsOnlyWhatIsThere() throws {
    let file = scratch.file("shown.txt")
    try Data().write(to: file)
    var shown: [String] = []
    try Opening.reveal(file.path) { shown.append($0.path) }
    #expect(shown == [file.path])
    #expect(throws: Sorry.self) { try Opening.reveal(scratch.file("gone.txt").path) { shown.append($0.path) } }
    #expect(shown.count == 1)
  }
}
