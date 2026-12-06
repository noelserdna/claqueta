import Foundation
@preconcurrency import AVFoundation
import VideoToolbox
import ImageIO
import UniformTypeIdentifiers

/// Miniatura de la cámara para el prompter: el fotograma reducido a JPEG pequeño, en una
/// cola aparte de baja prioridad. Si la anterior aún no ha terminado, el fotograma se salta:
/// nunca hay más de un fotograma de la cámara retenido por la miniatura.
final class Miniatura: @unchecked Sendable {
    /// Alto de la imagen en píxeles; el ancho sale de la proporción de la cámara.
    static let alto = 144
    private let cola = DispatchQueue(label: "claqueta.miniatura", qos: .utility)
    private let cerrojo = NSLock()
    private var ocupada = false
    private var transferencia: VTPixelTransferSession?
    private var destino: CVPixelBuffer?
    // Medida de la carga (salida de error cada 60 s).
    private var hechas = 0
    private var segundos = 0.0
    private var bytes = 0
    private var desde = Date()

    /// Encarga una miniatura. false si la anterior sigue en curso (no se encarga nada).
    func encargar(_ imagen: CVPixelBuffer) -> Bool {
        cerrojo.lock()
        if ocupada { cerrojo.unlock(); return false }
        ocupada = true
        cerrojo.unlock()
        let caja = Caja(imagen)
        cola.async { [self] in
            let t = ContinuousClock.now
            if let jpeg = hacer(caja.valor) {
                Salida.emitir("miniatura", ["jpeg": jpeg.base64EncodedString()])
                hechas += 1
                bytes += jpeg.count
                segundos += Double((ContinuousClock.now - t) / .microseconds(1)) / 1e6
                if Date().timeIntervalSince(desde) >= 60 {
                    Salida.log(String(format: "miniatura: %d en %.0f s, %.1f ms de media, %.1f KB de media",
                                      hechas, Date().timeIntervalSince(desde), segundos / Double(hechas) * 1000,
                                      Double(bytes) / Double(hechas) / 1024))
                    hechas = 0; segundos = 0; bytes = 0; desde = Date()
                }
            }
            cerrojo.lock()
            ocupada = false
            cerrojo.unlock()
        }
        return true
    }

    private func hacer(_ imagen: CVPixelBuffer) -> Data? {
        let an = CVPixelBufferGetWidth(imagen), al = CVPixelBufferGetHeight(imagen)
        guard an > 0, al > 0 else { return nil }
        let alto = Self.alto
        let ancho = (Int((Double(an) / Double(al) * Double(alto)).rounded()) + 1) & ~1
        if transferencia == nil {
            var s: VTPixelTransferSession?
            guard VTPixelTransferSessionCreate(allocator: nil, pixelTransferSessionOut: &s) == noErr, let s else { return nil }
            VTSessionSetProperty(s, key: kVTPixelTransferPropertyKey_ScalingMode, value: kVTScalingMode_Normal)
            transferencia = s
        }
        if destino == nil || CVPixelBufferGetWidth(destino!) != ancho || CVPixelBufferGetHeight(destino!) != alto {
            var b: CVPixelBuffer?
            let atributos = [kCVPixelBufferIOSurfacePropertiesKey as String: [:]] as CFDictionary
            guard CVPixelBufferCreate(nil, ancho, alto, kCVPixelFormatType_32BGRA, atributos, &b) == kCVReturnSuccess else { return nil }
            destino = b
        }
        guard let t = transferencia, let d = destino,
              VTPixelTransferSessionTransferImage(t, from: imagen, to: d) == noErr else { return nil }
        var cg: CGImage?
        guard VTCreateCGImageFromCVPixelBuffer(d, options: nil, imageOut: &cg) == noErr, let cg else { return nil }
        let datos = NSMutableData()
        guard let dest = CGImageDestinationCreateWithData(datos, UTType.jpeg.identifier as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(dest, cg, [kCGImageDestinationLossyCompressionQuality: 0.6] as CFDictionary)
        guard CGImageDestinationFinalize(dest) else { return nil }
        return datos as Data
    }
}
