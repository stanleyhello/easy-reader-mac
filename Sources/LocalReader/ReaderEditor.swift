import AppKit

final class ReaderEditor: NSTextView {
    var onPlayFrom: ((Int) -> Void)?
    var onDropPDF: ((URL) -> Void)?

    override func mouseDown(with event: NSEvent) {
        let modifiers: NSEvent.ModifierFlags = [.shift, .control, .option, .command]
        let plainClick = event.clickCount == 1 && event.modifierFlags.intersection(modifiers).isEmpty
        let point = convert(event.locationInWindow, from: nil)
        let offset = plainClick ? textOffset(at: point) : nil
        super.mouseDown(with: event)
        if let offset, selectedRange().length == 0 {
            onPlayFrom?(offset)
        }
    }

    func textOffset(at point: NSPoint) -> Int? {
        guard let layout = layoutManager, let container = textContainer, let storage = textStorage,
              storage.length > 0 else { return nil }
        let origin = textContainerOrigin
        let localPoint = NSPoint(x: point.x - origin.x, y: point.y - origin.y)
        let glyph = layout.glyphIndex(for: localPoint, in: container)
        guard glyph < layout.numberOfGlyphs else { return nil }
        let bounds = layout.boundingRect(forGlyphRange: NSRange(location: glyph, length: 1), in: container)
        guard bounds.contains(localPoint) else { return nil }
        let offset = layout.characterIndexForGlyph(at: glyph)
        return offset < storage.length ? offset : nil
    }

    override func draggingEntered(_ sender: any NSDraggingInfo) -> NSDragOperation {
        pdfURL(from: sender) != nil ? .copy : super.draggingEntered(sender)
    }

    override func draggingUpdated(_ sender: any NSDraggingInfo) -> NSDragOperation {
        pdfURL(from: sender) != nil ? .copy : super.draggingUpdated(sender)
    }

    override func prepareForDragOperation(_ sender: any NSDraggingInfo) -> Bool {
        pdfURL(from: sender) != nil || super.prepareForDragOperation(sender)
    }

    override func performDragOperation(_ sender: any NSDraggingInfo) -> Bool {
        guard let url = pdfURL(from: sender) else { return super.performDragOperation(sender) }
        onDropPDF?(url)
        return true
    }

    private func pdfURL(from sender: any NSDraggingInfo) -> URL? {
        let files = sender.draggingPasteboard.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL]
        return files?.first { $0.pathExtension.lowercased() == "pdf" }
    }
}
