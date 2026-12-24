import Foundation
import Testing

/// `pact-hand` as a program of its own.
struct CommandTests {
  @Test func itEndsWhenItsInputEnds() async throws {
    let command = URL(fileURLWithPath: #filePath).appendingPathComponent("../../../.build/debug/pact-hand").standardized
    try #require(FileManager.default.isExecutableFile(atPath: command.path), "swift build first")
    let process = Process(), input = Pipe()
    process.executableURL = command
    process.arguments = ["ws://127.0.0.1:1/hand"] // nobody there: it goes on trying
    process.standardInput = input
    process.standardOutput = FileHandle.nullDevice
    process.standardError = FileHandle.nullDevice
    try process.run()
    defer { if process.isRunning { process.terminate() } }
    try input.fileHandleForWriting.write(contentsOf: Data("{\"secret\":\"made-up\"}\n".utf8))
    try await Task.sleep(for: .seconds(1))
    #expect(process.isRunning)
    try input.fileHandleForWriting.close()
    for _ in 0..<100 where process.isRunning { try await Task.sleep(for: .milliseconds(50)) }
    #expect(!process.isRunning && process.terminationStatus == 0)
  }
}
