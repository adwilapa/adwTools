import Foundation
import Vision
import AppKit

struct OcrBlock: Codable {
    let text: String
    let x: Double
    let y: Double
    let width: Double
    let height: Double
}

struct OcrOutput: Codable {
    let ok: Bool
    let text: String
    let blocks: [OcrBlock]
    let error: String?
}

func emit(_ output: OcrOutput) {
    if let data = try? JSONEncoder().encode(output),
       let json = String(data: data, encoding: .utf8) {
        print(json)
    }
}

guard CommandLine.arguments.count >= 2 else {
    emit(OcrOutput(ok: false, text: "", blocks: [], error: "Path gambar tidak diberikan"))
    exit(1)
}

let imagePath = CommandLine.arguments[1]
let url = URL(fileURLWithPath: imagePath)

guard let nsImage = NSImage(contentsOf: url),
      let cgImage = nsImage.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
    emit(OcrOutput(ok: false, text: "", blocks: [], error: "Gagal membuka gambar untuk OCR: \(imagePath)"))
    exit(1)
}

let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.usesLanguageCorrection = true
if #available(macOS 13.0, *) {
    request.automaticallyDetectsLanguage = true
} else {
    request.recognitionLanguages = ["id-ID", "en-US"]
}

let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])
do {
    try handler.perform([request])
    let observations = request.results ?? []
    var rawBlocks: [OcrBlock] = []
    for obs in observations {
        guard let candidate = obs.topCandidates(1).first else { continue }
        let box = obs.boundingBox
        // Vision coordinates have origin at bottom-left; convert to top-left normalized (0..1)
        let topY = max(0.0, min(1.0, 1.0 - box.origin.y - box.size.height))
        rawBlocks.append(OcrBlock(
            text: candidate.string,
            x: max(0.0, min(1.0, box.origin.x)),
            y: topY,
            width: max(0.0, min(1.0, box.size.width)),
            height: max(0.0, min(1.0, box.size.height))
        ))
    }

    // Sort top-to-bottom, then left-to-right for clean reading order
    let sorted = rawBlocks.sorted { a, b in
        if abs(a.y - b.y) > max(a.height, b.height) * 0.45 {
            return a.y < b.y
        }
        return a.x < b.x
    }

    let joinedText = sorted.map { $0.text }.joined(separator: "\n")
    emit(OcrOutput(ok: true, text: joinedText, blocks: sorted, error: nil))
} catch {
    emit(OcrOutput(ok: false, text: "", blocks: [], error: error.localizedDescription))
    exit(1)
}
