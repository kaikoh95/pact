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
    .target(name: "Voice"),
    .executableTarget(name: "PactVoice", dependencies: ["Voice"]),
    .executableTarget(name: "PactClean"),
    .testTarget(name: "HandTests", dependencies: ["Hand", "Bench"]),
    .testTarget(name: "PactTests", dependencies: ["Pact"]),
  ]
)
