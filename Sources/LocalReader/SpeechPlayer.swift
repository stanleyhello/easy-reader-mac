import AVFoundation
import Combine
import Foundation

@MainActor
final class SpeechPlayer: ObservableObject {
    enum Phase: Equatable {
        case idle, preparing, playing, buffering, paused
    }

    @Published private(set) var phase: Phase = .idle
    @Published private(set) var highlight: NSRange?
    @Published private(set) var errorMessage: String?
    @Published var voice: ReaderVoice {
        didSet { defaults.set(voice.rawValue, forKey: "readerVoice") }
    }
    @Published var rate: Double {
        didSet {
            output?.timePitch.rate = Float(rate)
            defaults.set(rate, forKey: "readerRate")
        }
    }

    static let rateRange = 0.75...2.0

    private let defaults: UserDefaults
    private let synthesizer: KokoroSynthesizer
    private var output: Output?
    private var sessionID = UUID()
    private var work: Task<Void, Never>?
    private var parts: [SpeechSegment] = []
    private var nextToSchedule = 0
    private var queued = 0

    init(synthesizer: KokoroSynthesizer = KokoroSynthesizer(), defaults: UserDefaults = .standard) {
        self.synthesizer = synthesizer
        self.defaults = defaults
        voice = defaults.string(forKey: "readerVoice").flatMap(ReaderVoice.init(rawValue:)) ?? .heart
        let savedRate = defaults.object(forKey: "readerRate") as? Double
        rate = savedRate.flatMap { Self.rateRange.contains($0) ? $0 : nil } ?? 1
    }

    func warmVoice() async {
        try? await synthesizer.prepare()
    }

    func toggle(_ text: String) {
        switch phase {
        case .idle: play(text)
        case .preparing, .playing, .buffering: pause()
        case .paused: resume()
        }
    }

    func stop() {
        reset()
        errorMessage = nil
    }

    func clearError() {
        errorMessage = nil
    }

    func outputChanged() {
        guard phase != .idle, let output, !output.engine.isRunning else { return }
        reset()
        errorMessage = "Your Mac’s sound output changed. Press Play to start listening again."
    }

    func play(_ text: String, fromUTF16Offset offset: Int = 0) {
        stop()
        let id = sessionID
        phase = .preparing
        work = Task { [weak self] in
            let segments = await SpeechSegment.split(text, fromUTF16Offset: offset)
            guard let self, self.sessionID == id, !Task.isCancelled else { return }
            self.work = nil
            guard !segments.isEmpty else {
                self.fail(SpeechProblem.noText)
                return
            }
            self.parts = segments
            self.requestNext()
        }
    }

    private func pause() {
        if let node = output?.node, node.isPlaying { node.pause() }
        phase = .paused
    }

    private func resume() {
        if queued > 0, let output {
            output.node.play()
            phase = .playing
        } else {
            phase = nextToSchedule == 0 ? .preparing : .buffering
        }
        requestNext()
    }

    private func requestNext() {
        guard phase != .idle, work == nil, queued < 3, nextToSchedule < parts.count else { return }
        let id = sessionID
        let index = nextToSchedule
        let segment = parts[index]
        let voice = voice
        work = Task { [weak self, synthesizer] in
            do {
                let audio = try await synthesizer.render(segment.text, voice: voice)
                try Task.checkCancellation()
                guard let self, self.sessionID == id else { return }
                self.work = nil
                try self.enqueue(audio, at: index, session: id)
                self.requestNext()
            } catch {
                guard let self, self.sessionID == id, !Task.isCancelled else { return }
                self.fail(error)
            }
        }
    }

    private func enqueue(_ audio: SpeechAudio, at index: Int, session: UUID) throws {
        let output = try audioOutput(sampleRate: Double(audio.sampleRate))
        let node = output.node
        guard let buffer = AVAudioPCMBuffer(pcmFormat: output.format, frameCapacity: AVAudioFrameCount(audio.samples.count)),
              let channel = buffer.floatChannelData?.pointee else {
            throw SpeechProblem.outputUnavailable
        }
        buffer.frameLength = buffer.frameCapacity
        audio.samples.withUnsafeBufferPointer { samples in
            if let baseAddress = samples.baseAddress {
                channel.update(from: baseAddress, count: samples.count)
            }
        }

        if !output.engine.isRunning {
            do { try output.engine.start() }
            catch { throw SpeechProblem.outputUnavailable }
        }
        let wasEmpty = queued == 0
        queued += 1
        nextToSchedule += 1
        node.scheduleBuffer(buffer, at: nil, options: [], completionCallbackType: .dataPlayedBack) { [weak self] _ in
            DispatchQueue.main.async { self?.didPlay(index, session: session) }
        }
        if wasEmpty { highlight = parts[index].range }
        if phase != .paused {
            if !node.isPlaying { node.play() }
            phase = .playing
        }
    }

    private func didPlay(_ index: Int, session: UUID) {
        guard sessionID == session else { return }
        queued -= 1
        let following = index + 1
        if following == parts.count {
            reset()
            return
        }
        highlight = queued > 0 ? parts[following].range : nil
        if queued == 0 && phase != .paused { phase = .buffering }
        requestNext()
    }

    private func fail(_ error: Error) {
        reset()
        errorMessage = error.localizedDescription
    }

    private func reset() {
        sessionID = UUID()
        work?.cancel()
        work = nil
        if let output {
            output.node.stop()
            if output.engine.isRunning { output.engine.pause() }
        }
        parts = []
        nextToSchedule = 0
        queued = 0
        highlight = nil
        phase = .idle
    }

    private func audioOutput(sampleRate: Double) throws -> Output {
        if let output, output.format.sampleRate == sampleRate { return output }
        guard let format = AVAudioFormat(standardFormatWithSampleRate: sampleRate, channels: 1) else {
            throw SpeechProblem.outputUnavailable
        }
        output?.engine.stop()
        let newOutput = Output(format: format, rate: Float(rate))
        output = newOutput
        return newOutput
    }

    private struct Output {
        let engine = AVAudioEngine()
        let node = AVAudioPlayerNode()
        let timePitch = AVAudioUnitTimePitch()
        let format: AVAudioFormat

        init(format: AVAudioFormat, rate: Float) {
            self.format = format
            timePitch.rate = rate
            engine.attach(node)
            engine.attach(timePitch)
            engine.connect(node, to: timePitch, format: format)
            engine.connect(timePitch, to: engine.mainMixerNode, format: format)
        }
    }
}
