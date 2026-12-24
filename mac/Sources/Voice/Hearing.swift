// Speech into words with Apple's own: SpeechTranscriber, and DictationTranscriber for the languages only it has. Both
// need no permission. The next listener is made ready before the last one is finished, so nothing waits for it.
import AVFoundation
import Speech

/// The languages this Mac can hear or could download, one for each language whatever its region.
public struct Hears: Codable, Equatable, Sendable {
  public enum State: String, Codable, Sendable { case ready, download, downloading, none }
  public var language: String
  public var state: State
  public var bytes: Int? = nil
  public var done: Double? = nil
  public var by = "mac"
}

public struct CantHear: Error { public let why: String }

/// An app may hold only so many languages. The one unused for longest gives way.
public func toLetGo(of held: [String], used: [String: Date], most: Int, for wanted: String) -> [String] {
  guard !held.contains(wanted), held.count >= most else { return [] }
  return Array(held.sorted { used[$0, default: .distantPast] < used[$1, default: .distantPast] }.prefix(held.count - most + 1))
}

@available(macOS 26, *)
public actor Hearing {
  private struct Listener {
    let feed: AsyncStream<AnalyzerInput>.Continuation
    let analyzer: SpeechAnalyzer
    let reader: Task<String, Never>
  }

  private let draft: @Sendable (String) -> Void
  private var module: (locale: Locale, dictation: Bool)?
  private var listener: Listener?
  private var spare: Listener?
  private var waiting: [Int16] = [] // heard while there was no listener
  private var sound: [Int16] = [] // the stretch being heard, to hear again with another
  private var stretches: [(number: Int, sound: [Int16])] = []

  public init(draft: @escaping @Sendable (String) -> Void) { self.draft = draft }

  public static func languages() async -> [Hears] {
    let ready = Set(await SpeechTranscriber.installedLocales.compactMap(\.language.languageCode?.identifier))
      .union(await DictationTranscriber.installedLocales.compactMap(\.language.languageCode?.identifier))
    var all = Set(await SpeechTranscriber.supportedLocales.compactMap(\.language.languageCode?.identifier))
    all.formUnion(await DictationTranscriber.supportedLocales.compactMap(\.language.languageCode?.identifier))
    return all.sorted().map { Hears(language: $0, state: ready.contains($0) ? .ready : .download) }
  }

  /// As the person calls it, in the app's own language.
  private static func name(_ language: String) -> String { Locale(identifier: "en").localizedString(forLanguageCode: language) ?? language }

  /// Which of Apple's two hears a language, and in which of its regions: the Mac's own, where it has files for that.
  private static func choose(_ language: String) async throws -> (locale: Locale, dictation: Bool) {
    let wanted = Locale(identifier: language)
    if let locale = await SpeechTranscriber.supportedLocale(equivalentTo: wanted) { return (locale, false) }
    if let locale = await DictationTranscriber.supportedLocale(equivalentTo: wanted) { return (locale, true) }
    throw CantHear(why: "This Mac can't hear \(name(language)).")
  }

  private func modules(_ locale: Locale, dictation: Bool) -> (any SpeechModule, AsyncStream<(String, Bool)>) {
    let (results, feed) = AsyncStream<(String, Bool)>.makeStream()
    if dictation {
      let one = DictationTranscriber(locale: locale, contentHints: [], transcriptionOptions: [.punctuation], reportingOptions: [.volatileResults], attributeOptions: [])
      Task {
        do { for try await result in one.results { feed.yield((String(result.text.characters), result.isFinal)) } } catch {}
        feed.finish()
      }
      return (one, results)
    }
    let one = SpeechTranscriber(locale: locale, transcriptionOptions: [], reportingOptions: [.volatileResults, .fastResults], attributeOptions: [])
    Task {
      do { for try await result in one.results { feed.yield((String(result.text.characters), result.isFinal)) } } catch {}
      feed.finish()
    }
    return (one, results)
  }

  private func make() async throws -> Listener {
    guard let module else { throw CantHear(why: "No language is chosen.") }
    let (one, results) = modules(module.locale, dictation: module.dictation)
    let analyzer = SpeechAnalyzer(modules: [one], options: .init(priority: .userInitiated, modelRetention: .processLifetime))
    try await analyzer.prepareToAnalyze(in: heard16)
    let (input, feed) = AsyncStream<AnalyzerInput>.makeStream()
    try await analyzer.start(inputSequence: input)
    let draft = self.draft
    let reader = Task {
      var final = ""
      for await (words, isFinal) in results {
        if isFinal { final += words } else { draft(final + words) }
      }
      return final
    }
    return Listener(feed: feed, analyzer: analyzer, reader: reader)
  }

  /// Gets ready in a language, if this Mac has its files. It never downloads them.
  public func listen(in language: String) async throws {
    let chosen = try await Self.choose(language)
    let installed = chosen.dictation ? await DictationTranscriber.installedLocales : await SpeechTranscriber.installedLocales
    guard installed.contains(where: { $0.identifier(.bcp47) == chosen.locale.identifier(.bcp47) }) else {
      throw CantHear(why: "This Mac has to download \(Self.name(language)) first.")
    }
    drop(listener)
    drop(spare)
    (listener, spare, sound, waiting, stretches) = (nil, nil, [], [], [])
    module = chosen
    listener = try await make()
    spare = try await make()
  }

  private func drop(_ one: Listener?) {
    guard let one else { return }
    one.feed.finish()
    Task { await one.analyzer.cancelAndFinishNow() }
  }

  public func take(_ samples: [Int16]) {
    guard module != nil else { return }
    sound += samples
    if sound.count > 60 * 16_000 { sound.removeFirst(sound.count - 60 * 16_000) } // a stretch nobody ended
    guard let listener else { return waiting += samples }
    feed(listener, samples)
  }

  private func feed(_ listener: Listener, _ samples: [Int16]) {
    guard !samples.isEmpty else { return }
    let block = AVAudioPCMBuffer(pcmFormat: heard16, frameCapacity: AVAudioFrameCount(samples.count))!
    block.frameLength = block.frameCapacity
    samples.withUnsafeBufferPointer { block.int16ChannelData![0].update(from: $0.baseAddress!, count: samples.count) }
    listener.feed.yield(AnalyzerInput(buffer: block))
  }

  private func words(of one: Listener) async -> String {
    one.feed.finish()
    try? await one.analyzer.finalizeAndFinishThroughEndOfInput()
    return await one.reader.value.trimmingCharacters(in: .whitespacesAndNewlines)
  }

  /// Ends the stretch being heard and gives its words.
  public func end(_ number: Int) async -> String {
    guard let done = listener else { return "" }
    listener = spare
    spare = nil
    stretches = Array((stretches + [(number, sound)]).suffix(8))
    sound = []
    if listener == nil {
      listener = try? await make()
      if let listener { feed(listener, waiting); waiting = [] }
    }
    let got = await words(of: done)
    if spare == nil { spare = try? await make() }
    return got
  }

  /// Hears stretches that were ended before as one. Nil: none of them is kept any more.
  public func again(_ numbers: [Int]) async -> String? {
    let all = stretches.filter { numbers.contains($0.number) }.flatMap(\.sound)
    guard !all.isEmpty, let one = try? await make() else { return nil }
    feed(one, all)
    return await words(of: one)
  }

  /// Has the Mac fetch a language, for every app on it. Only when the person asked for that.
  public func download(_ language: String, progress: @escaping @Sendable (Double) -> Void) async throws {
    let chosen = try await Self.choose(language)
    let (one, _) = modules(chosen.locale, dictation: chosen.dictation)
    let settings = UserDefaults.standard
    let held = await AssetInventory.reservedLocales.map { $0.identifier(.bcp47) }
    var used = settings.dictionary(forKey: "used") as? [String: Date] ?? [:]
    let wanted = chosen.locale.identifier(.bcp47)
    for gone in toLetGo(of: held, used: used, most: AssetInventory.maximumReservedLocales, for: wanted) {
      await AssetInventory.release(reservedLocale: Locale(identifier: gone))
    }
    used[wanted] = .now
    settings.set(used, forKey: "used")
    try await AssetInventory.reserve(locale: chosen.locale)
    guard let request = try await AssetInventory.assetInstallationRequest(supporting: [one]) else { return progress(1) }
    let watching = request.progress.observe(\.fractionCompleted) { got, _ in progress(got.fractionCompleted) }
    defer { watching.invalidate() }
    try await request.downloadAndInstall()
    progress(1)
  }
}
