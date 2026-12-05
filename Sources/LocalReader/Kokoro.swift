import Foundation
import KokoroBridge
import NaturalLanguage

enum ReaderVoice: String, CaseIterable, Identifiable, Sendable {
    case heart = "Heart"
    case fable = "Fable"

    var id: Self { self }

    var label: String {
        switch self {
        case .heart: "Heart · US"
        case .fable: "Fable · UK"
        }
    }

    var speaker: Int32 {
        switch self {
        case .heart: 3
        case .fable: 25
        }
    }
}

struct SpeechSegment: Sendable {
    let text: String
    let range: NSRange

    static func split(_ text: String, fromUTF16Offset offset: Int = 0) async -> [Self] {
        let tokenizer = NLTokenizer(unit: .sentence)
        tokenizer.string = text
        tokenizer.setLanguage(.english)
        var result: [Self] = []
        tokenizer.enumerateTokens(in: text.startIndex..<text.endIndex) { sentence, _ in
            guard !Task.isCancelled else { return false }
            var start = sentence.lowerBound
            while start < sentence.upperBound {
                while start < sentence.upperBound && text[start].isWhitespace {
                    text.formIndex(after: &start)
                }
                guard start < sentence.upperBound else { break }
                let limit = text.index(start, offsetBy: 220, limitedBy: sentence.upperBound) ?? sentence.upperBound
                var end = limit
                if limit < sentence.upperBound, !text[limit].isWhitespace,
                   let boundary = text[start..<limit].lastIndex(where: \.isWhitespace), boundary > start {
                    end = boundary
                }
                while end > start && text[text.index(before: end)].isWhitespace {
                    text.formIndex(before: &end)
                }
                let range = NSRange(start..<end, in: text)
                let phrase = text[start..<end]
                if NSMaxRange(range) > offset, phrase.contains(where: { $0.isLetter || $0.isNumber }) {
                    result.append(Self(text: phrase.replacingOccurrences(of: "\0", with: " "),
                                       range: range))
                }
                start = end
            }
            return true
        }
        return result
    }
}

struct SpeechAudio: Sendable {
    let samples: [Float]
    let sampleRate: Int

    var duration: Double { Double(samples.count) / Double(sampleRate) }
}

enum SpeechProblem: LocalizedError {
    case modelUnavailable, noAudio, noText, outputUnavailable

    var errorDescription: String? {
        switch self {
        case .modelUnavailable: "The Kokoro voice files could not be loaded. Reopen a complete copy of the app."
        case .noAudio: "The voice could not read this passage. Try a different passage."
        case .noText: "Enter some words or numbers to read aloud."
        case .outputUnavailable: "Playback could not start. Check your Mac’s sound output and try again."
        }
    }
}

actor KokoroSynthesizer {
    private let folder: URL?
    private var engine: Engine?

    init(folder: URL? = Bundle.main.resourceURL?.appendingPathComponent("Kokoro", isDirectory: true)) {
        self.folder = folder
    }

    func prepare() throws {
        try Task.checkCancellation()
        if engine == nil { engine = try Engine(folder: folder) }
    }

    func render(_ text: String, voice: ReaderVoice) throws -> SpeechAudio {
        try prepare()
        guard let engine else { throw SpeechProblem.modelUnavailable }
        var generated = LRKokoroAudio()
        let succeeded = text.withCString { lr_kokoro_render(engine.handle, $0, voice.speaker, &generated) }
        guard succeeded, let samples = generated.samples else { throw SpeechProblem.noAudio }
        defer { lr_kokoro_release_audio(&generated) }
        try Task.checkCancellation()
        let audio = Array(UnsafeBufferPointer(start: samples, count: Int(generated.sample_count)))
        guard audio.allSatisfy(\.isFinite) else { throw SpeechProblem.noAudio }
        return SpeechAudio(samples: audio, sampleRate: Int(generated.sample_rate))
    }

    private final class Engine {
        let handle: OpaquePointer

        init(folder: URL?) throws {
            let resources = ["model.onnx", "voices.bin", "tokens.txt", "lexicon-us-en.txt", "lexicon-zh.txt", "espeak-ng-data"]
            guard let folder, resources.allSatisfy({ FileManager.default.isReadableFile(atPath: folder.appendingPathComponent($0).path) }),
                  let handle = folder.withUnsafeFileSystemRepresentation({ path in path.flatMap(lr_kokoro_load) }) else {
                throw SpeechProblem.modelUnavailable
            }
            self.handle = handle
        }

        deinit { lr_kokoro_unload(handle) }
    }
}
