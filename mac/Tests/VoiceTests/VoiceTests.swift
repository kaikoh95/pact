import Foundation
import AVFoundation
import Speech
import Testing
@testable import Voice

/// A tone as the loudspeaker would be given it: 48,000 samples a second.
func tone(_ hertz: Double, seconds: Double) -> [Float] {
  (0..<Int(48_000 * seconds)).map { Float(0.4 * sin(2 * .pi * hertz * Double($0) / 48_000)) }
}

func pitch(_ samples: [Int16], rate: Double) -> Double {
  let rises = zip(samples, samples.dropFirst()).filter { $0 < 0 && $1 >= 0 }.count
  return Double(rises) * rate / Double(samples.count)
}

@Suite(.timeLimit(.minutes(1)))
struct FrameTests {
  let both = Frame(kind: 0, body: Data(#"{"hush":true}"#.utf8)).bytes + Frame(kind: 2, body: Data([1, 2])).bytes

  @Test func isItsLengthItsKindAndItsBytes() {
    #expect(Array(Frame(kind: 2, body: Data([7, 8])).bytes) == [0, 0, 0, 3, 2, 7, 8])
  }

  @Test func comesOutRightWhenCutAnywhere() throws {
    for cut in 0...both.count {
      var reader = FrameReader()
      let got = try reader.take(both.prefix(cut)) + reader.take(both.dropFirst(cut))
      #expect(got.map(\.kind) == [0, 2] && got.last?.body == Data([1, 2]), "cut at \(cut)")
    }
  }

  @Test func aHundredInOneReadAllComeOut() throws {
    var reader = FrameReader()
    let many = (0..<100).reduce(into: Data()) { $0 += Frame(kind: 1, body: Data([UInt8($1)])).bytes }
    #expect(try reader.take(many).map { $0.body.first! } == (0..<100).map { UInt8($0) })
  }

  @Test(arguments: [[0, 0, 0, 0], [255, 255, 255, 255]] as [[UInt8]])
  func aLengthThatCanNotBeIsRefused(_ length: [UInt8]) {
    var reader = FrameReader()
    #expect(throws: FrameReader.Broken.self) { try reader.take(Data(length + [0])) }
  }
}

@Suite(.timeLimit(.minutes(1)))
struct OpusTests {
  @Test func thereAndBackKeepsTheLengthAndTheTone() {
    let packets = OpusEncoder().packets(tone(440, seconds: 1))
    #expect(packets.count == 50)
    let decoder = OpusDecoder()
    let back = packets.flatMap(decoder.samples)
    #expect(abs(back.count - 16_000) <= 320, "\(back.count) samples")
    #expect(abs(pitch(Array(back.dropFirst(1600)), rate: 16_000) - 440) < 5)
  }

  @Test func aBrokenPacketGivesSilenceAndNoCrash() {
    let decoder = OpusDecoder()
    for broken in [Data(), Data([0xff]), Data((0..<400).map { _ in UInt8.random(in: 0...255) })] {
      let got = decoder.samples(broken)
      #expect(got.count == 320, "\(broken.count) bytes")
    }
    #expect(decoder.samples(OpusEncoder().packets(tone(440, seconds: 0.02))[0]).count == 320)
  }
}

struct IncomingTests {
  @Test func aMissingPacketIsSilenceAndALateOneIsDropped() {
    var line = Incoming()
    #expect(line.take(number: 7) == 0)
    #expect(line.take(number: 8) == 0)
    #expect(line.take(number: 11) == 2) // two never came
    #expect(line.take(number: 9) == nil) // too late
    #expect(line.take(number: 11) == nil) // twice
    #expect(line.take(number: 12) == 0)
  }

  @Test func afterALongBreakItStartsAfresh() {
    var line = Incoming()
    #expect(line.take(number: 1) == 0)
    #expect(line.take(number: 100_000) == 0) // not half an hour of silence
    #expect(line.take(number: 100_001) == 0)
  }
}

struct MixTests {
  let loud = [Int16](repeating: 1000, count: 320)

  @Test func voicesLieWhereTheyWereSaidAndAddUp() {
    var mix = Mix()
    mix.add(loud, voice: .heard(0), number: 5, now: 0)
    mix.add(loud, voice: .heard(0), number: 6, now: 0) // came at once, was said 20 ms later
    mix.add(loud, voice: .spoken, number: 0, now: 320)
    let all = mix.finish()
    #expect(all.count == 640)
    #expect(all[0] == 1000 && all[320] == 2000)
  }

  @Test func whatPactSaysFollowsItselfAndHushCutsWhatWasNotPlayed() {
    var mix = Mix()
    for _ in 0..<10 { mix.add(loud, voice: .spoken, number: 0, now: 0) } // made far quicker than it is played
    mix.hush(now: 640)
    #expect(mix.finish().count == 640)
  }

  @Test func whatIsOldEnoughIsHandedOnAndTheRestKept() {
    var mix = Mix()
    mix.add(loud, voice: .heard(0), number: 0, now: 0)
    #expect(mix.take(upTo: 160).count == 160)
    #expect(mix.finish().count == 160)
  }

  @Test func soundThatIsTooLoudIsHeldAtTheTop() {
    var mix = Mix()
    for voice in 0..<3 { mix.add([Int16](repeating: 20_000, count: 320), voice: .heard(voice), number: 0, now: 0) }
    #expect(mix.finish()[0] == Int16.max)
  }
}

/// Hearing and speaking need no permission, so there is never a prompt.
struct ReservedTests {
  /// An app may hold only so many languages: the one unused for longest gives way, and none without need.
  @Test func theOneUnusedForLongestGivesWay() {
    let used = ["en": Date(timeIntervalSince1970: 300), "de": Date(timeIntervalSince1970: 100), "ja": Date(timeIntervalSince1970: 200)]
    #expect(toLetGo(of: ["en", "de", "ja"], used: used, most: 3, for: "fr") == ["de"])
    #expect(toLetGo(of: ["en", "de", "ja"], used: used, most: 4, for: "fr") == [])
    #expect(toLetGo(of: ["en", "de", "ja"], used: used, most: 3, for: "de") == [])
    #expect(toLetGo(of: ["en", "new", "ja"], used: used, most: 3, for: "fr") == ["new"]) // never used here
  }
}

@Suite(.timeLimit(.minutes(1)))
struct PermissionTests {
  @Test func listeningAsksForNothing() async throws {
    #expect(SFSpeechRecognizer.authorizationStatus() == .notDetermined)
    guard #available(macOS 26, *), await Hearing.languages().contains(where: { $0.language == "en" && $0.state == .ready }) else {
      print("Skipped: this Mac has no English files to hear with.")
      return
    }
    let hearing = Hearing(draft: { _ in })
    try await hearing.listen(in: "en")
    await hearing.take([Int16](repeating: 0, count: 16_000))
    _ = await hearing.end(1)
    #expect(SFSpeechRecognizer.authorizationStatus() == .notDetermined)
  }
}

@Suite(.timeLimit(.minutes(1)))
struct RecordingThatFailsTests {
  let loud = [Int16](repeating: 1000, count: 320)

  /// Takes one piece and then no more, as a writer that has failed does.
  final class Breaks: SoundFile, @unchecked Sendable {
    var writes = 0, closed = false
    func write(_ samples: [Int16]) -> Bool {
      writes += 1
      return writes < 2
    }
    func close() { closed = true }
  }
  final class Count: @unchecked Sendable { var told = 0 }

  @Test func isSaidOnceAndNothingMoreIsTaken() async throws {
    let file = Breaks(), count = Count()
    let recording = Recording(failed: { count.told += 1 }, make: { _ in file })
    #expect(recording.start(URL(fileURLWithPath: "/nowhere/call.m4a")))
    recording.add(loud, voice: .spoken, number: 0)
    try await Task.sleep(for: .milliseconds(2200))
    #expect(count.told == 1)
    #expect(file.writes == 2) // the one that was taken and the one that wasn't
    recording.add(loud, voice: .spoken, number: 0)
    try await Task.sleep(for: .milliseconds(600))
    let done = try #require(recording.end())
    #expect(file.writes == 2 && file.closed && count.told == 1)
    #expect(done.seconds > 0) // what was written before is told of
  }
}
