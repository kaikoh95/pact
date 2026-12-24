// swift-tools-version: 6.2
import PackageDescription

let package = Package(
  name: "Pact",
  platforms: [.macOS(.v15)],
  products: [
    .executable(name: "pact-hand", targets: ["PactHand"]),
    .executable(name: "Pact", targets: ["Pact"]),
    .executable(name: "Bench", targets: ["Bench"]),
    .executable(name: "PactVoice", targets: ["PactVoice"]),
    .executable(name: "PactClean", targets: ["PactClean"]),
  ],
  targets: [
    .target(name: "Hand"),
    .executableTarget(name: "PactHand", dependencies: ["Hand"]),
    .executableTarget(name: "Pact", dependencies: ["Hand"]),
    .executableTarget(name: "Bench"),
    // The Mac's ears and mouth: a program of its own, which decides nothing.
    .target(name: "Voice"),
    .executableTarget(name: "PactVoice", dependencies: ["Voice"]),
    // The clean window, for a part of somebody else's job: a program of its own, with nothing of the person's.
    .executableTarget(name: "PactClean"),
    .testTarget(name: "VoiceTests", dependencies: ["Voice"]),
    .testTarget(name: "HandTests", dependencies: ["Hand", "Bench"]),
    .testTarget(name: "PactTests", dependencies: ["Pact"]),
    // Need a screen. Skipped unless PACT_BENCH=1.
    .testTarget(name: "BenchTests", dependencies: ["Hand", "Bench", "PactHand"]),
  ]
)
