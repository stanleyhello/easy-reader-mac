import AppKit
import Combine
import UniformTypeIdentifiers

@MainActor
final class ReaderModel: ObservableObject {
    let player = SpeechPlayer()

    @Published private(set) var text = ""
    @Published private(set) var title: String?
    @Published private(set) var importStatus: String?
    @Published private(set) var message: Message?

    private var importTask: Task<Void, Never>?
    private var importID = UUID()

    struct Message {
        let text: String
        let isError: Bool
    }

    private enum Source {
        case pdf(URL), webpage(URL)
    }

    func edit(_ newText: String) {
        guard newText != text else { return }
        cancelImport()
        player.stop()
        if newText.isEmpty { title = nil }
        text = newText
        message = nil
    }

    func choosePDF() {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.pdf]
        panel.allowsMultipleSelection = false
        panel.canChooseDirectories = false
        panel.prompt = "Open PDF"
        let select: (NSApplication.ModalResponse) -> Void = { [weak self] response in
            if response == .OK, let url = panel.url { self?.openPDF(url) }
        }
        if let window = NSApp.keyWindow { panel.beginSheetModal(for: window, completionHandler: select) }
        else { panel.begin(completionHandler: select) }
    }

    func openPDF(_ url: URL) {
        importSource(.pdf(url), status: "Opening PDF…")
    }

    func openLink(_ text: String) {
        do {
            let url = try ReaderImporter.webURL(from: text)
            importSource(.webpage(url), status: "Opening webpage…")
        } catch {
            cancelImport()
            message = Message(text: error.localizedDescription, isError: true)
        }
    }

    func cancelImport() {
        importID = UUID()
        importTask?.cancel()
        importTask = nil
        importStatus = nil
    }

    func clearMessage() {
        message = nil
        player.clearError()
    }

    private func importSource(_ source: Source, status: String) {
        cancelImport()
        player.clearError()
        message = nil
        importStatus = status
        let id = importID
        importTask = Task { [weak self] in
            do {
                let content: ReaderDocument
                switch source {
                case .pdf(let url):
                    content = try await ReaderImporter.openPDF(url) { page, count in
                        guard let self, self.importID == id else { return }
                        self.importStatus = "Reading page \(page) of \(count)…"
                    }
                case .webpage(let url):
                    content = try await ReaderImporter.openWeb(url)
                }
                try Task.checkCancellation()
                guard let self, self.importID == id else { return }
                self.player.stop()
                self.title = content.title
                self.text = content.text
                if content.skippedPages > 0 {
                    let count = content.skippedPages
                    self.message = Message(text: count == 1 ? "One page had no readable text." : "\(count) pages had no readable text.", isError: false)
                }
                self.cancelImport()
            } catch {
                guard let self, self.importID == id, !Task.isCancelled else { return }
                self.message = Message(text: error.localizedDescription, isError: true)
                self.cancelImport()
            }
        }
    }
}
