// Run from the repository root when the silver mark or accent swatches change.
import AppKit

let files = FileManager.default
let icons = URL(fileURLWithPath: "src-tauri/icons", isDirectory: true)
let dock = icons.appendingPathComponent("dock")
let iconset = files.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".iconset")
let css = try String(contentsOfFile: "apps/desktop-ui/src/styles/appearance.css", encoding: .utf8)
guard let mark = NSImage(contentsOf: icons.appendingPathComponent("icon.png")), mark.isValid else {
    fatalError("Invalid Corax mark")
}

func accent(_ name: String) throws -> NSColor {
    let pattern = #"\[data-palette="\#(name)"\]\s*\{[^}]*--swatch-accent:\s*#([0-9a-fA-F]{6});"#
    let regex = try NSRegularExpression(pattern: pattern)
    guard let match = regex.firstMatch(in: css, range: NSRange(css.startIndex..., in: css)),
          let range = Range(match.range(at: 1), in: css), let rgb = Int(css[range], radix: 16) else {
        fatalError("Missing accent: \(name)")
    }
    func channel(_ shift: Int) -> CGFloat { CGFloat((rgb >> shift) & 255) / 255 }
    return NSColor(srgbRed: channel(16), green: channel(8), blue: channel(0), alpha: 1)
}

func render(_ color: NSColor, pixels: Int) -> Data {
    guard let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: pixels, pixelsHigh: pixels,
        bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
        colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0),
        let context = NSGraphicsContext(bitmapImageRep: bitmap) else { fatalError("No icon context") }
    NSGraphicsContext.saveGraphicsState()
    defer { NSGraphicsContext.restoreGraphicsState() }
    NSGraphicsContext.current = context
    context.imageInterpolation = .high
    // Match the macOS app icon grid. Leave transparency only outside the tile.
    let scale = CGFloat(pixels) / 1024
    let tile = NSRect(x: 100 * scale, y: 100 * scale, width: 824 * scale, height: 824 * scale)
    let radius = 186 * scale
    color.setFill()
    NSBezierPath(roundedRect: tile, xRadius: radius, yRadius: radius).fill()
    // The source has more clear space below the mark than above it.
    mark.draw(in: tile.offsetBy(dx: 0, dy: -30 * scale), from: .zero, operation: .sourceOver, fraction: 1)
    guard let png = bitmap.representation(using: .png, properties: [:]) else { fatalError("No PNG") }
    return png
}

try files.createDirectory(at: iconset, withIntermediateDirectories: false)
defer { try? files.removeItem(at: iconset) }
try files.createDirectory(at: dock, withIntermediateDirectories: true)
for name in ["indigo", "ocean", "forest", "sunset", "rose", "iris"] {
    let color = try accent(name)
    try render(color, pixels: 512).write(to: dock.appendingPathComponent(name + ".png"), options: .atomic)
    if name != "indigo" { continue }
    for size in [16, 32, 128, 256, 512] {
        for scale in [1, 2] {
            let suffix = scale == 2 ? "@2x" : ""
            let file = iconset.appendingPathComponent("icon_\(size)x\(size)\(suffix).png")
            try render(color, pixels: size * scale).write(to: file)
        }
    }
}
let tool = Process()
tool.executableURL = URL(fileURLWithPath: "/usr/bin/iconutil")
tool.arguments = ["-c", "icns", iconset.path, "-o", icons.appendingPathComponent("icon.icns").path]
try tool.run()
tool.waitUntilExit()
if tool.terminationStatus != 0 { throw CocoaError(.fileWriteUnknown) }
