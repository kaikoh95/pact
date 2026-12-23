// Apps, icons, the Trash and the Finder.
import AppKit

enum Opening {
  struct App: Codable, Equatable, Sendable { var name, bundle: String; var running: Bool }

  static var folders: [URL] {
    ["/Applications", "/System/Applications", FileManager.default.homeDirectoryForCurrentUser.path + "/Applications"]
      .map { URL(fileURLWithPath: $0, isDirectory: true) }
  }

  static func apps() -> (apps: [App], browser: String) {
    let running = Set(NSWorkspace.shared.runningApplications.compactMap(\.bundleIdentifier))
    return (installed(in: folders, running: running), defaultBrowser())
  }

  static func defaultBrowser() -> String {
    NSWorkspace.shared.urlForApplication(toOpen: URL(string: "https://example.com")!).flatMap { Bundle(url: $0)?.bundleIdentifier } ?? ""
  }

  /// Regular apps in these folders and one folder further in, such as Utilities, by name.
  static func installed(in folders: [URL], running: Set<String>) -> [App] {
    var found: [App] = [], seen: Set<String> = [Windows.pact]
    for folder in folders {
      let inside = contents(folder)
      let apps = inside.filter { $0.pathExtension == "app" } + inside.filter { $0.pathExtension != "app" }.flatMap(contents)
        .filter { $0.pathExtension == "app" }
      for url in apps {
        guard let info = Bundle(url: url)?.infoDictionary, let bundle = info["CFBundleIdentifier"] as? String,
              regular(info), seen.insert(bundle).inserted else { continue }
        var name = FileManager.default.displayName(atPath: url.path)
        if name.hasSuffix(".app") { name.removeLast(4) }
        found.append(App(name: name, bundle: bundle, running: running.contains(bundle)))
      }
    }
    return found.sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
  }

  private static func contents(_ folder: URL) -> [URL] {
    (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil, options: .skipsHiddenFiles)) ?? []
  }

  /// One with a place in the Dock.
  private static func regular(_ info: [String: Any]) -> Bool {
    !["LSUIElement", "LSBackgroundOnly"].contains { key in
      (info[key] as? NSNumber)?.boolValue ?? (info[key] as? NSString)?.boolValue ?? false
    }
  }

  static func icon(bundle: String) throws -> Data {
    guard let url = NSWorkspace.shared.urlForApplication(withBundleIdentifier: bundle) else { throw Sorry("That app isn't on this Mac.") }
    return try icon(NSWorkspace.shared.icon(forFile: url.path))
  }

  /// 128 pixels square, as PNG.
  static func icon(_ image: NSImage) throws -> Data {
    let side = 128
    guard let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: side, pixelsHigh: side, bitsPerSample: 8, samplesPerPixel: 4,
                                        hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0),
          let context = NSGraphicsContext(bitmapImageRep: bitmap) else { throw Sorry("Your Mac couldn't draw that icon.") }
    NSGraphicsContext.saveGraphicsState()
    defer { NSGraphicsContext.restoreGraphicsState() }
    NSGraphicsContext.current = context
    image.draw(in: NSRect(x: 0, y: 0, width: side, height: side))
    context.flushGraphics()
    guard let data = bitmap.representation(using: .png, properties: [:]) else { throw Sorry("Your Mac couldn't draw that icon.") }
    return data
  }

  /// Moves files and folders to the Trash and says how much they held. What isn't there is left out.
  static func trash(_ files: [String], move: (URL) throws -> Void = { try FileManager.default.trashItem(at: $0, resultingItemURL: nil) }) throws -> Int {
    let home = FileManager.default.homeDirectoryForCurrentUser.standardizedFileURL.path
    // All are looked at first, so that nothing has gone when one can't.
    let urls = try files.map { file in
      let url = URL(fileURLWithPath: file).standardizedFileURL
      guard file.hasPrefix("/"), url.path != "/", url.path != home else { throw Sorry("Pact won't put that in the Trash.") }
      return url
    }
    var bytes = 0
    for url in urls where FileManager.default.fileExists(atPath: url.path) {
      let size = size(of: url)
      do { try move(url) } catch { throw Sorry("Your Mac couldn't put that in the Trash.") }
      bytes += size
    }
    return bytes
  }

  private static func size(of url: URL) -> Int {
    let keys: Set<URLResourceKey> = [.isRegularFileKey, .fileSizeKey]
    func own(_ url: URL) -> Int {
      let values = try? url.resourceValues(forKeys: keys)
      return values?.isRegularFile == true ? values?.fileSize ?? 0 : 0
    }
    let inside = FileManager.default.enumerator(at: url, includingPropertiesForKeys: Array(keys))
    return own(url) + (inside?.compactMap { $0 as? URL }.reduce(0) { $0 + own($1) } ?? 0)
  }

  static func reveal(_ file: String, show: (URL) -> Void = { NSWorkspace.shared.activateFileViewerSelecting([$0]) }) throws {
    guard file.hasPrefix("/"), FileManager.default.fileExists(atPath: file) else { throw Sorry("That file isn't there any more.") }
    show(URL(fileURLWithPath: file))
  }
}
