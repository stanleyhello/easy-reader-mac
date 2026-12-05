import AppKit
import CoreGraphics
import CoreText
import Foundation
import PDFKit

@main
@MainActor
struct ReaderChecks {
    private let phrase = "Local Reader can speak scanned documents."

    static func main() async {
        do { try await Self().run() }
        catch {
            fputs("Verification failed. \(error)\n", stderr)
            exit(1)
        }
    }

    private func run() async throws {
        if ProcessInfo.processInfo.environment["LOCAL_READER_VERIFY_ARTICLE_URL"] != nil {
            try await testLiveArticle()
            return
        }
        if ProcessInfo.processInfo.environment["LOCAL_READER_VERIFY_SEEK"] == "1" {
            try await testSegmentRangesAndLongSentence()
            try testClickLocation()
            try await testSeekingPlayback()
            print("Passed click-to-play range selection, highlighting, and replacing a queued jump with a newer one.")
            return
        }
        if ProcessInfo.processInfo.environment["LOCAL_READER_VERIFY_AUDIO"] == "1" {
            try await testDevicePlayback()
            print("Passed playback, pause, resume, speed changes, highlighting, completion, and stop.")
            return
        }
        try await testSegmentRangesAndLongSentence()
        try testArticleExtractionKeepsContentOnceAndOmitsNavigation()
        try await testTextPDFAndImageOnlyPDF()
        try await testFailedImportLeavesTheEditorIntact()
        print("Passed text segmentation, article parsing, selectable PDF extraction, scanned PDF OCR, and import error recovery.")
        try await testKokoroColdWarmAndLongPassage()
    }

    private func testSegmentRangesAndLongSentence() async throws {
        let paragraph = "Café 😊. A second sentence follows. " + String(repeating: "Long text, ", count: 60) + "ends here."
        let segments = await SpeechSegment.split(paragraph)
        try expect(segments.count > 4, "Long text should be split into bounded pieces.")
        try expect(segments.allSatisfy { $0.text.count <= 220 }, "Every segment should fit the speech model.")
        try expect(segments.map(\.text).joined(separator: " ") == paragraph, "Splitting should preserve what is read.")
        for segment in segments {
            try expect((paragraph as NSString).substring(with: segment.range) == segment.text, "Each segment should highlight exactly its text.")
        }
        let middle = (paragraph as NSString).range(of: "second").location
        let fromMiddle = await SpeechSegment.split(paragraph, fromUTF16Offset: middle)
        try expect(fromMiddle.first?.text == "A second sentence follows.", "A click after emoji should start at its containing sentence.")
        try expect(fromMiddle.first?.range == segments[1].range, "A click should preserve the full sentence's highlight range.")
        let last = try unwrap(segments.last, "The final segment should be present.")
        let fromLast = await SpeechSegment.split(paragraph, fromUTF16Offset: NSMaxRange(last.range) - 2)
        try expect(fromLast.count == 1 && fromLast.first?.range == last.range, "A click inside a long sentence should start at its own segment.")
    }

    private func testArticleExtractionKeepsContentOnceAndOmitsNavigation() throws {
        let html = """
        <html><head><title>A page you can read</title></head><body>
          <nav>Skip this navigation</nav>
          <article><h1>A title</h1><p>First paragraph with a <a href="/link">link</a>.</p>
            <blockquote><p>Quote shown only once.</p></blockquote>
            <ol><li>First item<ul><li>Nested item</li></ul></li></ol>
            <p hidden>Ignore this hidden paragraph.</p>
          </article><footer>Skip this footer</footer>
        </body></html>
        """
        let result = try ReaderImporter.extractArticle(from: html, url: ReaderImporter.webURL(from: "example.com/news"))
        try expect(result.title == "A page you can read", "Use the page title.")
        try expect(result.text == "A title\n\nFirst paragraph with a link.\n\nQuote shown only once.\n\nFirst item\n\nNested item", "Keep the article text and omit boilerplate.")
        let unsupportedLink = try? ReaderImporter.webURL(from: "file:///Users/a/document.pdf")
        try expect(unsupportedLink == nil, "The link field should accept only web addresses.")
    }

    private func testTextPDFAndImageOnlyPDF() async throws {
        let selectable = try makePDF(scanned: false)
        let scanned = try makePDF(scanned: true)
        defer {
            try? FileManager.default.removeItem(at: selectable)
            try? FileManager.default.removeItem(at: scanned)
        }
        try expect(PDFDocument(url: selectable)?.page(at: 0)?.string?.contains(phrase) == true, "The text fixture should have selectable text.")
        let scannedPage = try unwrap(PDFDocument(url: scanned)?.page(at: 0), "The image-only fixture should have one page.")
        let visionText = try ReaderImporter.recognizeScan(scannedPage)
        try expect(visionText == phrase, "Vision should recover the words from pixels: \(visionText)")
        let original = try await ReaderImporter.openPDF(selectable)
        let recognized = try await ReaderImporter.openPDF(scanned)
        try expect(original.text == phrase, "Extract the PDF text exactly.")
        try expect(recognized.text == phrase, "OCR should recover the text on the scanned PDF: \(recognized.text)")
        try expect(recognized.skippedPages == 0, "The page contains recognizable text.")
    }

    private func testFailedImportLeavesTheEditorIntact() async throws {
        let model = ReaderModel()
        model.edit(phrase)
        model.openLink("invalid link")
        try expect(model.text == phrase && model.message?.isError == true, "Keep the editor intact after an invalid link.")

        let missing = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).pdf")
        model.openPDF(missing)
        try await waitUntil { model.importStatus == nil }
        try expect(model.text == phrase && model.message?.isError == true, "Keep the editor intact after a missing PDF.")
    }

    private func testKokoroColdWarmAndLongPassage() async throws {
        let synth = KokoroSynthesizer(folder: modelFolder)
        let timer = ContinuousClock()
        let cold = timer.now
        let first = try await synth.render("The first page is ready to read.", voice: .heart)
        let coldTime = seconds(cold.duration(to: timer.now))
        let warm = timer.now
        let second = try await synth.render("The first page is ready to read.", voice: .heart)
        let warmTime = seconds(warm.duration(to: timer.now))
        let otherVoice = try await synth.render("The first page is ready to read.", voice: .fable)
        try expect(first.sampleRate == 24_000 && first.duration > 0.5, "Kokoro should produce 24 kHz speech.")
        try expect(second.samples != otherVoice.samples, "Both voice choices should produce distinct audio.")
        try expect(first.samples.contains(where: { abs($0) > 0.01 }), "The speech should be audible.")

        let text = """
        On a morning by the coast, the fog rolled in from the bay. The sunlight came through as we closed the gate. The road was quiet and the shopkeepers were getting ready for the day. We stopped for a coffee before taking the long way home.
        """
        let segments = await SpeechSegment.split(Array(repeating: text, count: 5).joined(separator: "\n\n"))
        var duration = 0.0
        let start = timer.now
        for segment in segments {
            duration += try await synth.render(segment.text, voice: .heart).duration
        }
        let elapsed = seconds(start.duration(to: timer.now))
        print(String(format: "Kokoro first generated audio %.3f s cold, %.3f s warm. Rendered %.1f s of speech in %.2f s (%.1f× realtime).",
                     coldTime, warmTime, duration, elapsed, duration / elapsed))
        try expect(duration > 45 && duration / elapsed > 2, "Generation should keep up with double-speed playback.")
    }

    private func testLiveArticle() async throws {
        guard let source = ProcessInfo.processInfo.environment["LOCAL_READER_VERIFY_ARTICLE_URL"] else {
            throw CheckProblem(message: "A public verification URL is required.")
        }
        let article = try await ReaderImporter.openWeb(ReaderImporter.webURL(from: source))
        try expect(article.title.localizedCaseInsensitiveContains("Swift") && article.text.count > 500, "The live Swift article should contain its title and text.")
        print("Imported \(article.text.count) characters from “\(article.title)”.")
    }

    private func testDevicePlayback() async throws {
        let name = "org.localreader.verification.\(UUID().uuidString)"
        let preferences = try unwrap(UserDefaults(suiteName: name), "The playback settings need a temporary domain.")
        defer { preferences.removePersistentDomain(forName: name) }
        let player = SpeechPlayer(synthesizer: KokoroSynthesizer(folder: modelFolder), defaults: preferences)
        defer { player.stop() }

        let text = "\(phrase) It can also read the next sentence while you hear the first. A pause keeps your place and resume picks it back up."
        player.toggle(text)
        try await waitUntil { player.phase == .playing || player.errorMessage != nil }
        try expect(player.errorMessage == nil, player.errorMessage ?? "Audio output should start.")
        let firstRange = try unwrap(player.highlight, "The first sentence should be highlighted.")
        try expect((text as NSString).substring(with: firstRange) == phrase, "Highlight the first sentence.")
        player.toggle(text)
        try expect(player.phase == .paused, "Pause playback.")
        try await Task.sleep(for: .milliseconds(180))
        try expect(player.highlight == firstRange, "Pause should keep the current place.")
        player.rate = 1.5
        player.toggle(text)
        try expect(player.phase == .playing, "Resume audio at the adjusted speed.")
        try await waitUntil { player.highlight != firstRange }
        try expect(player.highlight != nil, "The next sentence should have started.")
        try await waitUntil { player.phase == .idle }
        try expect(player.errorMessage == nil, "Playback should finish without error.")

        player.toggle(text)
        player.stop()
        try await Task.sleep(for: .milliseconds(180))
        try expect(player.phase == .idle && player.highlight == nil, "Stopping should clear queued audio and highlighting.")
    }

    private func testSeekingPlayback() async throws {
        let name = "org.localreader.verification.\(UUID().uuidString)"
        let preferences = try unwrap(UserDefaults(suiteName: name), "The playback settings need a temporary domain.")
        defer { preferences.removePersistentDomain(forName: name) }
        let player = SpeechPlayer(synthesizer: KokoroSynthesizer(folder: modelFolder), defaults: preferences)
        defer { player.stop() }

        let text = "The first sentence is here. The middle sentence is here. The final sentence is here."
        let source = text as NSString
        player.play(text, fromUTF16Offset: source.range(of: "middle").location)
        player.toggle(text)
        try await waitUntil { player.highlight != nil || player.errorMessage != nil }
        try expect(player.errorMessage == nil, player.errorMessage ?? "The middle sentence should render.")
        try expect(player.highlight == source.range(of: "The middle sentence is here."), "Begin at the clicked sentence.")

        player.play(text, fromUTF16Offset: source.range(of: "first").location)
        player.play(text, fromUTF16Offset: source.range(of: "final").location)
        player.toggle(text)
        try await waitUntil { player.highlight != nil || player.errorMessage != nil }
        try expect(player.errorMessage == nil, player.errorMessage ?? "The final sentence should render.")
        try expect(player.highlight == source.range(of: "The final sentence is here."), "The newest click should replace the older request and its queued audio.")
    }

    private func testClickLocation() throws {
        let editor = ReaderEditor(frame: NSRect(x: 0, y: 0, width: 500, height: 300))
        editor.font = .systemFont(ofSize: 19)
        editor.textContainerInset = NSSize(width: 26, height: 21)
        editor.string = "Café 😊 is first.\n\nThe middle sentence goes here."
        let layout = try unwrap(editor.layoutManager, "The editor needs text layout.")
        let container = try unwrap(editor.textContainer, "The editor needs a text container.")
        layout.ensureLayout(for: container)
        let offset = (editor.string as NSString).range(of: "middle").location
        let glyph = layout.glyphIndexForCharacter(at: offset)
        let rect = layout.boundingRect(forGlyphRange: NSRange(location: glyph, length: 1), in: container)
        let origin = editor.textContainerOrigin
        let click = NSPoint(x: origin.x + rect.midX, y: origin.y + rect.midY)
        try expect(editor.textOffset(at: click) == offset, "Click coordinates should map to the right character below emoji and line breaks.")
        try expect(editor.textOffset(at: NSPoint(x: 480, y: click.y)) == nil, "Clicking beyond the line should not jump.")
    }

    private var modelFolder: URL {
        if let path = ProcessInfo.processInfo.environment["LOCAL_READER_VERIFY_MODEL"] {
            return URL(fileURLWithPath: path, isDirectory: true)
        }
        return URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Vendor/Kokoro", isDirectory: true)
    }

    private func waitUntil(_ finished: () -> Bool) async throws {
        let deadline = ContinuousClock.now.advanced(by: .seconds(9))
        while !finished() && ContinuousClock.now < deadline { try await Task.sleep(for: .milliseconds(25)) }
        try expect(finished(), "The reader did not reach the expected state.")
    }

    private func seconds(_ duration: Duration) -> Double {
        Double(duration.components.seconds) + Double(duration.components.attoseconds) / 1e18
    }

    private func makePDF(scanned: Bool) throws -> URL {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("LocalReader-\(UUID().uuidString).pdf")
        var box = CGRect(x: 0, y: 0, width: 590, height: 140)
        let pdf = try unwrap(CGContext(url as CFURL, mediaBox: &box, nil), "Could not create the test PDF.")
        pdf.beginPDFPage(nil)
        if scanned {
            let bitmap = try unwrap(CGContext(data: nil, width: 1_180, height: 280, bitsPerComponent: 8,
                                              bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
                                              bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue), "Could not draw the PDF scan.")
            bitmap.setFillColor(gray: 1, alpha: 1)
            bitmap.fill(CGRect(x: 0, y: 0, width: 1_180, height: 280))
            bitmap.scaleBy(x: 2, y: 2)
            drawPhrase(in: bitmap)
            pdf.draw(try unwrap(bitmap.makeImage(), "Could not make the PDF scan image."), in: box)
        } else {
            drawPhrase(in: pdf)
        }
        pdf.endPDFPage()
        pdf.closePDF()
        return url
    }

    private func drawPhrase(in context: CGContext) {
        let font = CTFontCreateWithName("Helvetica" as CFString, 25, nil)
        let attributes = [NSAttributedString.Key(kCTFontAttributeName as String): font]
        let text = NSAttributedString(string: phrase, attributes: attributes)
        let line = CTLineCreateWithAttributedString(text)
        context.setFillColor(gray: 0, alpha: 1)
        context.textPosition = CGPoint(x: 32, y: 67)
        CTLineDraw(line, context)
    }

    private struct CheckProblem: Error, CustomStringConvertible {
        let message: String
        var description: String { message }
    }

    private func expect(_ condition: Bool, _ message: String) throws {
        if !condition { throw CheckProblem(message: message) }
    }

    private func unwrap<T>(_ value: T?, _ message: String) throws -> T {
        guard let value else { throw CheckProblem(message: message) }
        return value
    }
}
