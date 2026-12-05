// swift-tools-version: 6.0
import Foundation
import PackageDescription

let runtime = URL(fileURLWithPath: #filePath)
    .deletingLastPathComponent()
    .appendingPathComponent("Vendor/Runtime", isDirectory: true)

let package = Package(
    name: "LocalReader",
    platforms: [.macOS(.v15)],
    products: [.executable(name: "LocalReader", targets: ["LocalReader"])],
    dependencies: [.package(path: "Vendor/SwiftSoup")],
    targets: [
        .target(
            name: "KokoroBridge",
            cSettings: [.unsafeFlags(["-I", runtime.appendingPathComponent("include").path])],
            linkerSettings: [
                .unsafeFlags([
                    "-L", runtime.path,
                    "-lSherpaOnnxC", "-lonnxruntime"
                ]),
                .linkedLibrary("c++"),
                .linkedFramework("Accelerate"),
                .linkedFramework("CoreML"),
                .linkedFramework("Foundation")
            ]
        ),
        .executableTarget(
            name: "LocalReader",
            dependencies: ["KokoroBridge", .product(name: "SwiftSoup", package: "SwiftSoup")]
        )
    ],
    swiftLanguageModes: [.v5]
)
