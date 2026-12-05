import AppKit
import SwiftUI

struct ReaderTextView: NSViewRepresentable {
    let text: String
    let highlight: NSRange?
    let onEdit: (String) -> Void
    let onPlayFrom: (Int) -> Void
    let onDropPDF: (URL) -> Void

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeNSView(context: Context) -> NSScrollView {
        let scrollView = NSScrollView()
        scrollView.hasVerticalScroller = true
        scrollView.autohidesScrollers = true
        scrollView.drawsBackground = false

        let textView = ReaderEditor(frame: NSRect(origin: .zero, size: scrollView.contentSize))
        textView.delegate = context.coordinator
        textView.isRichText = false
        textView.importsGraphics = false
        textView.drawsBackground = false
        textView.allowsUndo = true
        textView.isAutomaticQuoteSubstitutionEnabled = false
        textView.isAutomaticDashSubstitutionEnabled = false
        textView.isAutomaticSpellingCorrectionEnabled = false
        textView.isContinuousSpellCheckingEnabled = false
        textView.isVerticallyResizable = true
        textView.isHorizontallyResizable = false
        textView.autoresizingMask = .width
        textView.maxSize = NSSize(width: CGFloat.greatestFiniteMagnitude, height: CGFloat.greatestFiniteMagnitude)
        textView.textContainer?.widthTracksTextView = true
        textView.textContainer?.lineFragmentPadding = 0
        textView.textContainerInset = NSSize(width: 26, height: 21)
        textView.font = NSFont(name: "Georgia", size: 19) ?? .systemFont(ofSize: 19)
        textView.textColor = .labelColor
        textView.insertionPointColor = .labelColor
        textView.setAccessibilityLabel("Text to read")
        textView.registerForDraggedTypes(Array(Set(textView.registeredDraggedTypes + [.fileURL])))

        let paragraph = NSMutableParagraphStyle()
        paragraph.lineSpacing = 6
        paragraph.defaultTabInterval = 36
        textView.defaultParagraphStyle = paragraph
        textView.typingAttributes[.paragraphStyle] = paragraph
        scrollView.documentView = textView
        return scrollView
    }

    func updateNSView(_ scrollView: NSScrollView, context: Context) {
        guard let textView = scrollView.documentView as? ReaderEditor else { return }
        let coordinator = context.coordinator
        coordinator.onEdit = onEdit
        textView.onPlayFrom = onPlayFrom
        textView.onDropPDF = onDropPDF
        if coordinator.text != text {
            textView.string = text
            textView.undoManager?.removeAllActions()
            textView.setSelectedRange(NSRange(location: 0, length: 0))
            textView.scrollRangeToVisible(NSRange(location: 0, length: 0))
            coordinator.text = text
            coordinator.highlight = nil
        }
        guard coordinator.highlight != highlight, let layout = textView.layoutManager else { return }
        let length = textView.textStorage?.length ?? 0
        if let last = coordinator.highlight, NSMaxRange(last) <= length {
            layout.removeTemporaryAttribute(.backgroundColor, forCharacterRange: last)
        }
        if let highlight, NSMaxRange(highlight) <= length {
            layout.addTemporaryAttribute(.backgroundColor, value: ReaderPalette.highlight, forCharacterRange: highlight)
            textView.scrollRangeToVisible(highlight)
        }
        coordinator.highlight = highlight
    }

    final class Coordinator: NSObject, NSTextViewDelegate {
        var text = ""
        var highlight: NSRange?
        var onEdit: ((String) -> Void)?

        func textDidChange(_ notification: Notification) {
            guard let view = notification.object as? NSTextView else { return }
            if let highlight, let size = view.textStorage?.length, highlight.location < size {
                let visibleRange = NSIntersectionRange(highlight, NSRange(location: 0, length: size))
                view.layoutManager?.removeTemporaryAttribute(.backgroundColor, forCharacterRange: visibleRange)
            }
            highlight = nil
            text = view.string
            onEdit?(text)
        }
    }
}
