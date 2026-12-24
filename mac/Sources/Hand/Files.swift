// Files that go with a part of a job (0.4). The person picks them in the Mac's own window for choosing, so Pact never
// reads a file they didn't point at. A PDF's text is taken here, page by page, so that a part can be given only its pages.
import AppKit
import PDFKit

enum Files {
  /// The Mac's own window for choosing. Nothing chosen is an empty list. At most ten, as a part takes.
  @MainActor static func pick() async -> [String] {
    let panel = NSOpenPanel()
    panel.canChooseFiles = true
    panel.canChooseDirectories = false
    panel.allowsMultipleSelection = true
    panel.message = "Choose what goes with this part"
    panel.prompt = "Add"
    NSApp.activate(ignoringOtherApps: true)
    let answer = await panel.begin()
    guard answer == .OK else { return [] }
    return panel.urls.prefix(10).map(\.path)
  }

  /// The words of each page of a PDF, in order. A page without words is an empty text.
  static func text(of file: String) throws -> [String] {
    guard file.hasPrefix("/"), let document = PDFDocument(url: URL(fileURLWithPath: file)), !document.isLocked else { throw Sorry("Pact couldn't read that PDF.") }
    return (0..<min(document.pageCount, 5000)).map { document.page(at: $0)?.string ?? "" }
  }
}
