import CoreFoundation
import Foundation
import PDFKit
import SwiftSoup
import Vision

struct ReaderDocument: Sendable {
    let title: String
    let text: String
    var skippedPages = 0
}

enum ImportProblem: LocalizedError {
    case invalidLink, webResponse, noArticle, largeArticle
    case unreadablePDF, lockedPDF, noPDFText

    var errorDescription: String? {
        switch self {
        case .invalidLink: "Enter a complete webpage address."
        case .webResponse: "This page could not be opened. You can paste its text into the reader."
        case .noArticle: "No readable article text was found. You can paste the text into the reader."
        case .largeArticle: "This page is too large to import. You can paste the section you want to read."
        case .unreadablePDF: "This PDF could not be opened."
        case .lockedPDF: "Unlock the PDF in Preview, then copy the text or open an unlocked copy."
        case .noPDFText: "No readable text was found in this PDF."
        }
    }
}

enum ReaderImporter {
    static func webURL(from input: String) throws -> URL {
        let address = input.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !address.isEmpty, address.rangeOfCharacter(from: .whitespacesAndNewlines) == nil else {
            throw ImportProblem.invalidLink
        }
        let hasScheme = address.contains("://")
        guard let components = URLComponents(string: hasScheme ? address : "https://\(address)"),
              let scheme = components.scheme?.lowercased(), ["https", "http"].contains(scheme),
              let host = components.host, host.contains(".") || host == "localhost" || host.contains(":"),
              components.user == nil, components.password == nil, let url = components.url else {
            throw ImportProblem.invalidLink
        }
        return url
    }

    static func openWeb(_ url: URL) async throws -> ReaderDocument {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.httpShouldSetCookies = false
        configuration.httpCookieStorage = nil
        configuration.urlCredentialStorage = nil
        configuration.timeoutIntervalForRequest = 20
        configuration.timeoutIntervalForResource = 45
        let session = URLSession(configuration: configuration)
        defer { session.invalidateAndCancel() }
        var request = URLRequest(url: url)
        request.setValue("text/html, application/xhtml+xml", forHTTPHeaderField: "Accept")

        let (stream, response): (URLSession.AsyncBytes, URLResponse)
        do {
            (stream, response) = try await session.bytes(for: request)
        } catch {
            try Task.checkCancellation()
            throw ImportProblem.webResponse
        }
        guard let response = response as? HTTPURLResponse,
              (200..<300).contains(response.statusCode),
              ["text/html", "application/xhtml+xml", nil].contains(response.mimeType) else {
            throw ImportProblem.webResponse
        }

        let maximumBytes = 8 * 1024 * 1024
        guard response.expectedContentLength <= maximumBytes else { throw ImportProblem.largeArticle }
        var data = Data()
        do {
            for try await byte in stream {
                guard data.count < maximumBytes else { throw ImportProblem.largeArticle }
                data.append(byte)
            }
        } catch let error as ImportProblem {
            throw error
        } catch {
            try Task.checkCancellation()
            throw ImportProblem.webResponse
        }
        try Task.checkCancellation()

        let declaredEncoding = response.textEncodingName.flatMap { name -> String.Encoding? in
            let encoding = CFStringConvertIANACharSetNameToEncoding(name as CFString)
            guard encoding != kCFStringEncodingInvalidId else { return nil }
            return String.Encoding(rawValue: CFStringConvertEncodingToNSStringEncoding(encoding))
        }
        let html = declaredEncoding.flatMap { String(data: data, encoding: $0) }
            ?? String(data: data, encoding: .utf8)
            ?? String(decoding: data, as: UTF8.self)
        return try extractArticle(from: html, url: response.url ?? url)
    }

    static func extractArticle(from html: String, url: URL) throws -> ReaderDocument {
        let page = try SwiftSoup.parse(html, url.absoluteString)
        let title = try page.title().trimmingCharacters(in: .whitespacesAndNewlines)
        if ["just a moment...", "attention required!", "access denied"].contains(title.lowercased()) {
            throw ImportProblem.webResponse
        }
        try page.select("script, style, nav, header[role=banner], footer, aside, form, noscript, button, svg, [hidden], [aria-hidden=true]").remove()
        let blocks = "h1, h2, h3, h4, h5, h6, p, li, blockquote, pre, figcaption"
        for selector in ["article", "main, [role=main]", "body"] {
            let candidates = try page.select(selector).array().compactMap { element -> [String]? in
                let elements = try element.select(blocks).array()
                let paragraphs = try elements.compactMap { block -> String? in
                    let nested = try block.select(blocks).array().contains { $0 !== block }
                    let text = try nested ? block.ownText() : block.text()
                    let clean = text.trimmingCharacters(in: .whitespacesAndNewlines)
                    return clean.isEmpty ? nil : clean
                }
                if !paragraphs.isEmpty { return paragraphs }
                let fallback = try element.text().trimmingCharacters(in: .whitespacesAndNewlines)
                return fallback.isEmpty ? nil : [fallback]
            }
            guard let article = candidates.max(by: { length($0) < length($1) }) else { continue }
            return ReaderDocument(title: title.isEmpty ? (url.host ?? "Article") : title,
                                  text: article.joined(separator: "\n\n"))
        }
        throw ImportProblem.noArticle
    }

    static func openPDF(_ url: URL, progress: @MainActor @Sendable (Int, Int) -> Void = { _, _ in }) async throws -> ReaderDocument {
        let accessed = url.startAccessingSecurityScopedResource()
        defer { if accessed { url.stopAccessingSecurityScopedResource() } }
        guard let pdf = PDFDocument(url: url) else { throw ImportProblem.unreadablePDF }
        guard !pdf.isLocked else { throw ImportProblem.lockedPDF }
        guard pdf.pageCount > 0 else { throw ImportProblem.unreadablePDF }

        var pages: [String] = []
        var skipped = 0
        for index in 0..<pdf.pageCount {
            try Task.checkCancellation()
            await progress(index + 1, pdf.pageCount)
            guard let page = pdf.page(at: index) else {
                skipped += 1
                continue
            }
            var text = page.string?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            if !text.contains(where: { $0.isLetter || $0.isNumber }) {
                text = (try? recognizeScan(page)) ?? ""
            }
            if text.isEmpty {
                skipped += 1
            } else {
                pages.append(text.replacingOccurrences(of: "\u{00ad}", with: "")
                    .components(separatedBy: "\n\n")
                    .map { $0.split(whereSeparator: \.isWhitespace).joined(separator: " ") }
                    .filter { !$0.isEmpty }
                    .joined(separator: "\n\n"))
            }
        }
        try Task.checkCancellation()
        guard !pages.isEmpty else { throw ImportProblem.noPDFText }
        return ReaderDocument(title: url.deletingPathExtension().lastPathComponent,
                              text: pages.joined(separator: "\n\n"), skippedPages: skipped)
    }

    private static func length(_ paragraphs: [String]) -> Int {
        paragraphs.reduce(0) { $0 + $1.utf8.count }
    }

    static func recognizeScan(_ page: PDFPage) throws -> String {
        guard let pdf = page.pageRef else { return "" }
        let box = pdf.getBoxRect(.cropBox).standardized
        guard box.width.isFinite, box.height.isFinite, box.width > 0, box.height > 0 else { return "" }
        let sideways = abs(pdf.rotationAngle % 180) == 90
        let scale = min(3.0, 2_200 / max(box.width, box.height))
        let width = max(1, Int(ceil((sideways ? box.height : box.width) * scale)))
        let height = max(1, Int(ceil((sideways ? box.width : box.height) * scale)))
        let rect = CGRect(x: 0, y: 0, width: width, height: height)
        guard let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8,
                                      bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
                                      bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return "" }
        context.setFillColor(CGColor(gray: 1, alpha: 1))
        context.fill(rect)
        context.concatenate(pdf.getDrawingTransform(.cropBox, rect: rect, rotate: 0, preserveAspectRatio: true))
        context.drawPDFPage(pdf)
        guard let image = context.makeImage() else { return "" }

        let recognize = VNRecognizeTextRequest()
        recognize.recognitionLevel = .accurate
        recognize.automaticallyDetectsLanguage = true
        recognize.usesLanguageCorrection = true
        try VNImageRequestHandler(cgImage: image, options: [:]).perform([recognize])
        return (recognize.results ?? [])
            .compactMap { $0.topCandidates(1).first?.string }
            .joined(separator: " ")
    }
}
