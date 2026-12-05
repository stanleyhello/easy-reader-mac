import AppKit
import AVFoundation
import SwiftUI

private let appName = Bundle.main.object(forInfoDictionaryKey: "CFBundleDisplayName") as? String ?? "Easy Reader"

@main
@MainActor
struct LocalReaderApp: App {
    @StateObject private var model = ReaderModel()

    var body: some Scene {
        Window(appName, id: "reader") {
            ReaderView(model: model, player: model.player)
                .frame(minWidth: 660, minHeight: 470)
        }
        .defaultSize(width: 820, height: 640)
        .windowStyle(.hiddenTitleBar)
    }
}

enum ReaderPalette {
    static let accent = Color(nsColor: adaptive(light: (0.28, 0.24, 0.64), dark: (0.37, 0.33, 0.70)))
    static let canvas = Color(nsColor: adaptive(light: (0.953, 0.951, 0.968), dark: (0.119, 0.115, 0.146)))
    static let paper = Color(nsColor: adaptive(light: (0.997, 0.995, 0.991), dark: (0.153, 0.149, 0.177)))
    static let highlight = adaptive(light: (0.88, 0.85, 1), dark: (0.35, 0.30, 0.57))
    static let border = Color.primary.opacity(0.12)

    private static func adaptive(light: (CGFloat, CGFloat, CGFloat), dark: (CGFloat, CGFloat, CGFloat)) -> NSColor {
        NSColor(name: nil) { appearance in
            let rgb = appearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua ? dark : light
            return NSColor(srgbRed: rgb.0, green: rgb.1, blue: rgb.2, alpha: 1)
        }
    }
}

@MainActor
private struct ReaderView: View {
    @ObservedObject var model: ReaderModel
    @ObservedObject var player: SpeechPlayer
    @State private var showLink = false
    @State private var link = ""
    @State private var acceptingDrop = false

    private var hasText: Bool { model.text.contains { !$0.isWhitespace } }

    var body: some View {
        VStack(spacing: 0) {
            header
                .padding(.bottom, 18)
            editor
            feedback
            controls
                .padding(.top, 16)
        }
        .padding(.top, 39)
        .padding(.horizontal, 25)
        .padding(.bottom, 21)
        .background(ReaderPalette.canvas.ignoresSafeArea())
        .tint(ReaderPalette.accent)
        .sheet(isPresented: $showLink) { linkSheet }
        .task { await player.warmVoice() }
        .onReceive(NotificationCenter.default.publisher(for: .AVAudioEngineConfigurationChange)) { _ in
            player.outputChanged()
        }
    }

    private var header: some View {
        HStack(spacing: 11) {
            Image(systemName: "waveform")
                .font(.system(size: 17, weight: .semibold))
                .foregroundStyle(.white)
                .frame(width: 36, height: 36)
                .background(ReaderPalette.accent, in: RoundedRectangle(cornerRadius: 11))
                .accessibilityHidden(true)
            Text(appName)
                .font(.system(size: 24, weight: .semibold))
                .tracking(-0.6)
                .accessibilityAddTraits(.isHeader)
            Spacer()
            Button(action: model.choosePDF) { Label("Open PDF", systemImage: "doc") }
                .keyboardShortcut("o", modifiers: .command)
                .help("Open a PDF (⌘O)")
            Button {
                link = ""
                showLink = true
            } label: { Label("Open Link", systemImage: "link") }
                .keyboardShortcut("l", modifiers: .command)
                .help("Open a public article (⌘L)")
        }
        .controlSize(.large)
    }

    private var editor: some View {
        VStack(spacing: 0) {
            HStack(spacing: 8) {
                Image(systemName: model.title == nil ? "text.alignleft" : "doc.text")
                    .foregroundStyle(.secondary)
                    .accessibilityHidden(true)
                Text(model.title ?? "Text to read")
                    .font(.system(size: 13, weight: .semibold))
                    .lineLimit(1)
                    .truncationMode(.tail)
                    .help(model.title ?? "Text to read")
                Spacer()
                if hasText {
                    Text("Click to play · ⌥-click to edit")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .accessibilityLabel("Click a sentence to play from there. Option-click to place the cursor.")
                }
            }
            .padding(.horizontal, 15)
            .frame(height: 38)
            Rectangle().fill(ReaderPalette.border).frame(height: 1)
                .accessibilityHidden(true)

            ZStack(alignment: .topLeading) {
                ReaderTextView(text: model.text, highlight: player.highlight, onEdit: model.edit,
                               onPlayFrom: { player.play(model.text, fromUTF16Offset: $0) },
                               onDropPDF: model.openPDF)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                if model.text.isEmpty {
                    Text("Paste text here or drop a PDF.")
                        .font(.system(size: 19, design: .serif))
                        .foregroundStyle(.secondary)
                        .padding(.leading, 26)
                        .padding(.top, 21)
                        .allowsHitTesting(false)
                        .accessibilityHidden(true)
                }
            }
        }
        .background(ReaderPalette.paper)
        .clipShape(RoundedRectangle(cornerRadius: 15))
        .overlay {
            RoundedRectangle(cornerRadius: 15)
                .strokeBorder(acceptingDrop ? ReaderPalette.accent : ReaderPalette.border, lineWidth: acceptingDrop ? 2 : 1)
                .allowsHitTesting(false)
        }
        .shadow(color: .black.opacity(0.045), radius: 9, x: 0, y: 3)
        .dropDestination(for: URL.self) { items, _ in
            guard let pdf = items.first(where: { $0.isFileURL && $0.pathExtension.lowercased() == "pdf" }) else { return false }
            model.openPDF(pdf)
            return true
        } isTargeted: { acceptingDrop = $0 }
    }

    @ViewBuilder
    private var feedback: some View {
        if let status = model.importStatus {
            HStack(spacing: 8) {
                ProgressView().controlSize(.small)
                Text(status).foregroundStyle(.secondary)
                Spacer()
                Button("Cancel", action: model.cancelImport)
            }
            .font(.callout)
            .padding(.top, 9)
        } else if let message = player.errorMessage.map({ ReaderModel.Message(text: $0, isError: true) }) ?? model.message {
            HStack(alignment: .top, spacing: 8) {
                Image(systemName: message.isError ? "exclamationmark.circle" : "info.circle")
                    .foregroundStyle(message.isError ? Color.red : Color.secondary)
                    .accessibilityHidden(true)
                Text(message.text)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
                Button(action: model.clearMessage) {
                    Image(systemName: "xmark").padding(3)
                }
                .buttonStyle(.borderless)
                .accessibilityLabel("Dismiss message")
            }
            .font(.callout)
            .padding(.top, 9)
        }
    }

    private var controls: some View {
        HStack(spacing: 11) {
            Button { player.toggle(model.text) } label: {
                HStack(spacing: 7) {
                    Image(systemName: playbackIcon).font(.system(size: 11, weight: .semibold))
                    Text(playbackLabel).fontWeight(.semibold)
                }
                .frame(minWidth: 91)
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.large)
            .tint(ReaderPalette.accent)
            .keyboardShortcut(.return, modifiers: .command)
            .disabled(!hasText && player.phase == .idle)
            .help("Play or pause (⌘Return)")

            Button(action: player.stop) { Image(systemName: "stop.fill").frame(width: 19) }
                .controlSize(.large)
                .disabled(player.phase == .idle)
                .accessibilityLabel("Stop")
                .help("Stop playback")

            Spacer(minLength: 12)
            Picker("Voice", selection: $player.voice) {
                ForEach(ReaderVoice.allCases) { voice in Text(voice.label).tag(voice) }
            }
            .fixedSize()
            .disabled(player.phase != .idle)
            .help("Voice for the next reading")

            Divider().frame(height: 21).padding(.horizontal, 3)
            Text("Speed").font(.callout)
            Slider(value: $player.rate, in: SpeechPlayer.rateRange, step: 0.05)
                .frame(width: 101)
                .accessibilityLabel("Playback speed")
            Text(player.rate.formatted(.number.precision(.fractionLength(0...2))) + "×")
                .font(.callout.monospacedDigit())
                .foregroundStyle(.secondary)
                .frame(width: 41, alignment: .trailing)
                .accessibilityHidden(true)
        }
    }

    private var playbackLabel: String {
        switch player.phase {
        case .idle: "Play"
        case .playing: "Pause"
        case .paused: "Resume"
        case .preparing: "Starting…"
        case .buffering: "Buffering…"
        }
    }

    private var playbackIcon: String {
        switch player.phase {
        case .idle, .paused: "play.fill"
        case .preparing, .playing, .buffering: "pause.fill"
        }
    }

    private var linkSheet: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Open a webpage").font(.title2.weight(.semibold))
            TextField("Webpage address", text: $link, prompt: Text("https://example.com/article"))
                .textFieldStyle(.roundedBorder)
                .onSubmit(importLink)
            HStack {
                Spacer()
                Button("Cancel") { showLink = false }.keyboardShortcut(.cancelAction)
                Button("Open", action: importLink)
                    .keyboardShortcut(.defaultAction)
                    .disabled(link.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
        }
        .padding(22)
        .frame(width: 435)
    }

    private func importLink() {
        guard !link.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        showLink = false
        model.openLink(link)
    }
}
