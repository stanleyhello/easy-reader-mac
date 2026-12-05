import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

private func color(_ red: CGFloat, _ green: CGFloat, _ blue: CGFloat, _ alpha: CGFloat = 1) -> CGColor {
    CGColor(red: red, green: green, blue: blue, alpha: alpha)
}

private func paint(_ context: CGContext, rounded rect: CGRect, radius: CGFloat, color: CGColor) {
    context.addPath(CGPath(roundedRect: rect, cornerWidth: radius, cornerHeight: radius, transform: nil))
    context.setFillColor(color)
    context.fillPath()
}

private func icon(size: Int) -> CGImage? {
    let space = CGColorSpace(name: CGColorSpace.sRGB)!
    guard let context = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8,
                                  bytesPerRow: 0, space: space,
                                  bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
    context.scaleBy(x: CGFloat(size) / 1024, y: CGFloat(size) / 1024)

    let tile = CGRect(x: 70, y: 70, width: 884, height: 884)
    let shape = CGPath(roundedRect: tile, cornerWidth: 205, cornerHeight: 205, transform: nil)
    context.saveGState()
    context.setShadow(offset: CGSize(width: 0, height: -12), blur: 28, color: color(0.12, 0.08, 0.32, 0.42))
    context.addPath(shape)
    context.setFillColor(color(0.23, 0.17, 0.56))
    context.fillPath()
    context.restoreGState()
    context.addPath(shape)
    context.clip()
    let tones = [color(0.47, 0.40, 0.84), color(0.24, 0.18, 0.60), color(0.14, 0.11, 0.39)]
    let gradient = CGGradient(colorsSpace: space, colors: tones as CFArray, locations: [0, 0.68, 1])!
    context.drawLinearGradient(gradient, start: CGPoint(x: 260, y: 960), end: CGPoint(x: 750, y: 90), options: [])

    paint(context, rounded: CGRect(x: 361, y: 231, width: 354, height: 499), radius: 53,
          color: color(0.66, 0.59, 0.97))
    context.saveGState()
    context.setShadow(offset: CGSize(width: 0, height: -9), blur: 18, color: color(0.13, 0.09, 0.37, 0.47))
    paint(context, rounded: CGRect(x: 303, y: 265, width: 367, height: 504), radius: 54,
          color: color(0.974, 0.959, 1))
    context.restoreGState()

    let heights: [CGFloat] = [55, 115, 175, 105, 58]
    for (index, height) in heights.enumerated() {
        let x = 367 + CGFloat(index) * 48
        paint(context, rounded: CGRect(x: x, y: 525 - height / 2, width: 29, height: height), radius: 14.5,
              color: color(0.31, 0.25, 0.68))
    }
    paint(context, rounded: CGRect(x: 370, y: 355, width: 176, height: 18), radius: 9,
          color: color(0.72, 0.67, 0.87))
    return context.makeImage()
}

private func record(_ type: String, contents: Data) -> Data {
    var bytes = Data(type.utf8)
    var length = UInt32(contents.count + 8).bigEndian
    withUnsafeBytes(of: &length) { bytes.append(contentsOf: $0) }
    bytes.append(contents)
    return bytes
}

let representations = [("icp4", 16), ("icp5", 32), ("icp6", 64), ("ic07", 128), ("ic08", 256),
                       ("ic09", 512), ("ic10", 1024), ("ic11", 32), ("ic12", 64), ("ic13", 256), ("ic14", 512)]
var frames = Data()
for (type, size) in representations {
    let png = NSMutableData()
    guard let image = icon(size: size),
          let destination = CGImageDestinationCreateWithData(png, UTType.png.identifier as CFString, 1, nil) else {
        throw CocoaError(.fileWriteUnknown)
    }
    CGImageDestinationAddImage(destination, image, nil)
    guard CGImageDestinationFinalize(destination) else { throw CocoaError(.fileWriteUnknown) }
    frames.append(record(type, contents: png as Data))
}
try record("icns", contents: frames).write(to: URL(fileURLWithPath: CommandLine.arguments[1]))
