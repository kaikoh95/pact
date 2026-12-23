// swift-tools-version: 6.2
import PackageDescription

let package = Package(
  name: "Pact",
  platforms: [.macOS(.v15)],
  products: [
    .executable(name: "pact-hand", targets: ["PactHand"]),
    .executable(name: "Pact", targets: ["Pact"]),
    .executable(name: "Bench", targets: ["Bench"]),
  ],
  targets: [
    .target(name: "Hand"),
    .executableTarget(name: "PactHand", dependencies: ["Hand"]),
    .executableTarget(name: "Pact", dependencies: ["Hand"]),
    .executableTarget(name: "Bench"),
    .testTarget(name: "HandTests", dependencies: ["Hand", "Bench"]),
    .testTarget(name: "PactTests", dependencies: ["Pact"]),
    // Need a screen. Skipped unless PACT_BENCH=1.
    .testTarget(name: "BenchTests", dependencies: ["Hand", "Bench", "PactHand"]),
  ]
)
