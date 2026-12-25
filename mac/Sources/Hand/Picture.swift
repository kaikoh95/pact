// One picture of one window, also while it is covered: numbers and black boxes drawn on, JPEG, and reading words.
// And which fields are private, so that their boxes are black.
import CoreImage
import CoreText
import ImageIO
@preconcurrency import ScreenCaptureKit
import Vision

/// The fields only the person may see: those the Mac calls secret, and those whose name matches a pattern.
struct Private {
  private let patterns: [NSRegularExpression]

  /// The patterns are the service's. One that can't be read means no picture at all.
  init(_ patterns: [String]) throws {
    do { self.patterns = try patterns.map { try NSRegularExpression(pattern: $0, options: .caseInsensitive) } }
    catch { throw Sorry("Pact couldn't tell which fields are private, so it took no picture.") }
  }

  func hides(_ control: Named) -> Bool {
    if control.control.secret == true { return true }
    let words = [control.control.name, control.control.near].compactMap(\.self).joined(separator: " ").precomposedStringWithCompatibilityMapping
    return patterns.contains { $0.firstMatch(in: words, range: NSRange(words.startIndex..., in: words)) != nil }
  }
}

enum Picture {
  private static let margin = 3.0

  /// Whether a private field is not where it was, or one came or went.
  static func moved(_ before: [Frame], _ after: [Frame]) -> Bool {
    before.count != after.count || zip(before, after).contains { a, b in
      max(abs(a.x - b.x), abs(a.y - b.y), abs(a.w - b.w), abs(a.h - b.h)) > 1
    }
  }

  /// Black boxes over the private fields, then each control's number. Places are in points from the window's top left.
  static func draw(_ image: CGImage, scale: Double, tags: [(number: String, at: Frame)], black: [Frame]) -> CGImage {
    let width = Double(image.width), height = Double(image.height)
    let context = CGContext(data: nil, width: image.width, height: image.height, bitsPerComponent: 8, bytesPerRow: 0,
                            space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
    context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
    // Core Graphics counts from the bottom.
    func place(_ frame: Frame) -> CGRect {
      CGRect(x: frame.x * scale, y: height - (frame.y + frame.h) * scale, width: frame.w * scale, height: frame.h * scale)
    }
    context.setFillColor(CGColor(red: 0, green: 0, blue: 0, alpha: 1))
    for frame in black { context.fill(place(Frame(x: frame.x - margin, y: frame.y - margin, w: frame.w + 2 * margin, h: frame.h + 2 * margin)).integral) }

    let font = CTFontCreateWithName("Helvetica-Bold" as CFString, 11 * max(1, scale * 0.8), nil)
    let colour = CGColor(red: 0.75, green: 0.1, blue: 0.35, alpha: 1)
    let whole = CGRect(x: 0, y: 0, width: width, height: height)
    for (number, frame) in tags {
      let box = place(frame)
      let seen = box.intersection(whole)
      guard seen.width >= 2, seen.height >= 2 else { continue } // not in the picture
      let words = NSAttributedString(string: number, attributes: [
        NSAttributedString.Key(kCTFontAttributeName as String): font,
        NSAttributedString.Key(kCTForegroundColorAttributeName as String): CGColor(red: 1, green: 1, blue: 1, alpha: 1),
      ])
      let line = CTLineCreateWithAttributedString(words)
      let size = CTLineGetBoundsWithOptions(line, .useOpticalBounds)
      let tag = CGRect(x: min(max(0, box.minX), width - size.width - 6), y: max(0, min(box.maxY, height) - size.height),
                       width: size.width + 6, height: size.height)
      context.setStrokeColor(colour)
      context.stroke(box)
      context.setFillColor(colour)
      context.fill(tag)
      context.textPosition = CGPoint(x: tag.minX + 3, y: tag.minY - size.minY)
      CTLineDraw(line, context)
    }
    return context.makeImage()!
  }

  static func jpeg(_ image: CGImage) -> Data {
    let data = NSMutableData()
    let writer = CGImageDestinationCreateWithData(data, "public.jpeg" as CFString, 1, nil)!
    CGImageDestinationAddImage(writer, image, [kCGImageDestinationLossyCompressionQuality: 0.7] as CFDictionary)
    CGImageDestinationFinalize(writer)
    return data as Data
  }

  // MARK: - Taking one

  private static let listed = Listed()

  /// Listing every window takes 100 ms, so one is kept for 5 s while it keeps its size.
  private actor Listed {
    private var windows: [CGWindowID: (window: SCWindow, at: ContinuousClock.Instant)] = [:]

    func window(_ seen: Seen, fresh: Bool) async throws -> SCWindow {
      let now = ContinuousClock.now
      windows = windows.filter { now - $0.value.at < .seconds(5) }
      if !fresh, let kept = windows[seen.id], kept.window.frame.size == seen.frame.size { return kept.window }
      let all = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true).windows
      guard let window = all.first(where: { $0.windowID == seen.id }) else { throw Windows.gone }
      windows[seen.id] = (window, now)
      return window
    }
  }

  /// The window's pixels. `longest` never makes it larger than the screen shows it. With `seen.over`, those windows are
  /// in it too, where they lie on it.
  static func buffer(_ seen: Seen, longest: Int) async throws -> (buffer: CVPixelBuffer, scale: Double) {
    // Asking without leave would put macOS's question in front of the person.
    guard CGPreflightScreenCaptureAccess() else { throw Sorry("Pact may not record the screen yet.") }
    if !seen.over.isEmpty, let with = try await together(seen, longest: longest) { return with }
    for fresh in [false, true] {
      let window = try await listed.window(seen, fresh: fresh)
      let filter = SCContentFilter(desktopIndependentWindow: window)
      filter.includeMenuBar = false
      let size = filter.contentRect.size
      let scale = min(Double(filter.pointPixelScale), Double(max(1, longest)) / max(size.width, size.height))
      let configuration = SCStreamConfiguration()
      configuration.width = Int(size.width * scale)
      configuration.height = Int(size.height * scale)
      configuration.showsCursor = false
      configuration.ignoreShadowsSingleWindow = true
      configuration.includeChildWindows = false // with them a margin once put every box in the wrong place
      configuration.scalesToFit = true
      configuration.pixelFormat = kCVPixelFormatType_32BGRA
      let sample = try await SCScreenshotManager.captureSampleBuffer(contentFilter: filter, configuration: configuration)
      // The window may have changed size since it was listed, which would put every box in the wrong place.
      if let buffer = sample.imageBuffer, abs(Double(configuration.width) - seen.frame.width * scale) <= 2,
         abs(Double(configuration.height) - seen.frame.height * scale) <= 2 {
        return (buffer, scale)
      }
    }
    throw Sorry("That window keeps changing its size. Try again in a moment.")
  }

  /// The window with what lies over it: the display with only these windows on it, cut to the window's own frame, as
  /// its stream is. The cut is the frame itself, so no shadow or child window can add a margin, and every box stays
  /// where it is. Nil where that can't be exact: a window that is not whole on one display, or one that has gone.
  private static func together(_ seen: Seen, longest: Int) async throws -> (buffer: CVPixelBuffer, scale: Double)? {
    let all = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
    guard let window = all.windows.first(where: { $0.windowID == seen.id }),
          let cut = WindowStream.cut(seen.frame, displays: all.displays.map(\.frame)), cut.source.size == seen.frame.size else { return nil }
    let over = all.windows.filter { seen.over.contains($0.windowID) }
    guard !over.isEmpty else { return nil }
    let filter = SCContentFilter(display: all.displays[cut.display], including: [window] + over)
    let scale = min(Double(filter.pointPixelScale), Double(max(1, longest)) / max(seen.frame.width, seen.frame.height))
    let configuration = SCStreamConfiguration()
    configuration.sourceRect = cut.source
    configuration.width = Int(seen.frame.width * scale)
    configuration.height = Int(seen.frame.height * scale)
    configuration.showsCursor = false
    configuration.scalesToFit = true
    configuration.pixelFormat = kCVPixelFormatType_32BGRA
    let sample = try await SCScreenshotManager.captureSampleBuffer(contentFilter: filter, configuration: configuration)
    return sample.imageBuffer.map { ($0, scale) }
  }

  static func take(_ window: Seen, longest: Int) async throws -> (image: CGImage, scale: Double) {
    let (buffer, scale) = try await buffer(window, longest: longest)
    let picture = CIImage(cvPixelBuffer: buffer)
    guard let image = CIContext().createCGImage(picture, from: picture.extent) else { throw Sorry("Pact couldn't take a picture of that window.") }
    return (image, scale)
  }

  // MARK: - Reading words

  /// The words in a small part of a window, read from the picture itself.
  static func words(_ window: Seen, at: Frame, around: Double = 4) async throws -> String {
    let (image, scale) = try await take(window, longest: .max)
    let area = CGRect(x: (at.x - around) * scale, y: (at.y - around) * scale, width: (at.w + 2 * around) * scale, height: (at.h + 2 * around) * scale)
    guard let part = image.cropping(to: area.integral.intersection(CGRect(x: 0, y: 0, width: image.width, height: image.height))) else { return "" }
    return try await read(part)
  }

  static func read(_ image: CGImage) async throws -> String {
    try await aside {
      let request = VNRecognizeTextRequest()
      request.recognitionLevel = .accurate
      request.automaticallyDetectsLanguage = true
      request.usesLanguageCorrection = false
      try VNImageRequestHandler(cgImage: image).perform([request])
      return (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }.joined(separator: " ")
    }
  }

  /// The first reading takes ten times as long as the rest, so one is done ahead.
  static let warm: Void = {
    Task.detached {
      let context = CGContext(data: nil, width: 64, height: 32, bitsPerComponent: 8, bytesPerRow: 0,
                              space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
      _ = try? await read(context.makeImage()!)
    }
  }()
}
