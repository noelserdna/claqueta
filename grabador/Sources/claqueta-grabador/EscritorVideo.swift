import Foundation
@preconcurrency import AVFoundation
import VideoToolbox

/// Escribe una pista de vídeo en un MOV fragmentado, HEVC por hardware.
/// Se usa siempre desde la cola serie de su captura (salvo creación y cierre).
final class EscritorVideo: @unchecked Sendable {
    let url: URL
    let ancho: Int
    let alto: Int
    let fps: Double
    let bitrate: Int
    /// true: cuenta como perdidos los huecos entre fotogramas (cámara, cadencia fija).
    /// false: solo los que no se pudieron escribir (pantalla).
    let contarHuecos: Bool
    private(set) var porHardware = true

    // Tiempos en segundos del reloj del host (Double: resolución < 1 ns).
    var t0 = 0.0
    var tFin = Double.infinity

    private let escritor: AVAssetWriter
    private let entrada: AVAssetWriterInput
    private let adaptador: AVAssetWriterInputPixelBufferAdaptor
    private(set) var primerPTS: Double?
    private(set) var ultimoPTS: Double?
    private(set) var fotogramas = 0
    private(set) var perdidos = 0
    private(set) var fallo: String?
    private static let escala: CMTimeScale = 90_000

    init(url: URL, ancho: Int, alto: Int, fps: Double, bitrate: Int,
         color709: Bool, contarHuecos: Bool) throws {
        self.url = url
        self.ancho = ancho
        self.alto = alto
        self.fps = fps
        self.bitrate = bitrate
        self.contarHuecos = contarHuecos
        try? FileManager.default.removeItem(at: url)
        escritor = try AVAssetWriter(outputURL: url, fileType: .mov)
        // MOV fragmentado: si el proceso muere, lo escrito hasta el último fragmento se lee.
        escritor.movieFragmentInterval = CMTime(value: 1, timescale: 1)

        var ajustes: [String: Any] = [
            AVVideoCodecKey: AVVideoCodecType.hevc,
            AVVideoWidthKey: ancho,
            AVVideoHeightKey: alto,
            AVVideoCompressionPropertiesKey: [
                AVVideoAverageBitRateKey: bitrate,
                AVVideoExpectedSourceFrameRateKey: Int(fps.rounded()),
                AVVideoMaxKeyFrameIntervalKey: Int(fps.rounded()),   // una clave por segundo
                AVVideoAllowFrameReorderingKey: false,               // sin fotogramas B
                AVVideoProfileLevelKey: kVTProfileLevel_HEVC_Main_AutoLevel as String,
            ] as [String: Any],
        ]
        if color709 {
            ajustes[AVVideoColorPropertiesKey] = [
                AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2,
                AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2,
                AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2,
            ]
        }
        var conHardware = ajustes
        conHardware[AVVideoEncoderSpecificationKey] = [
            kVTVideoEncoderSpecification_RequireHardwareAcceleratedVideoEncoder as String: true
        ]
        if escritor.canApply(outputSettings: conHardware, forMediaType: .video) {
            ajustes = conHardware
        } else {
            porHardware = false
            Salida.log("aviso: no se pudo exigir codificador HEVC por hardware; se deja elegir al sistema")
        }
        guard escritor.canApply(outputSettings: ajustes, forMediaType: .video) else {
            throw ErrorGrabador("interno", "el sistema no acepta HEVC \(ancho)x\(alto) para \(url.lastPathComponent)")
        }
        entrada = AVAssetWriterInput(mediaType: .video, outputSettings: ajustes)
        entrada.expectsMediaDataInRealTime = true
        entrada.mediaTimeScale = Self.escala
        adaptador = AVAssetWriterInputPixelBufferAdaptor(
            assetWriterInput: entrada, sourcePixelBufferAttributes: nil)
        guard escritor.canAdd(entrada) else {
            throw ErrorGrabador("interno", "no se pudo añadir la pista de vídeo a \(url.lastPathComponent)")
        }
        escritor.add(entrada)
        guard escritor.startWriting() else {
            throw Self.traducir(escritor.error, url: url)
        }
        // La línea de tiempo del fichero empieza en 0 con su primer fotograma;
        // el desfase respecto al cero común va en `inicio_s`.
        escritor.startSession(atSourceTime: .zero)
    }

    static func traducir(_ error: Error?, url: URL) -> ErrorGrabador {
        let ns = error as NSError?
        let texto = ns?.localizedDescription ?? "error desconocido"
        var codigo = "interno"
        if let ns {
            let subyacente = ns.userInfo[NSUnderlyingErrorKey] as? NSError
            let posix = [ns, subyacente].compactMap { $0 }.contains {
                $0.domain == NSPOSIXErrorDomain && [Int(ENOSPC), Int(EACCES), Int(EROFS), Int(ENOENT), Int(EPERM)].contains($0.code)
            }
            let av = ns.domain == AVFoundationErrorDomain && ns.code == AVError.diskFull.rawValue
            let cocoa = ns.domain == NSCocoaErrorDomain &&
                [NSFileWriteOutOfSpaceError, NSFileWriteNoPermissionError, NSFileNoSuchFileError, NSFileWriteVolumeReadOnlyError].contains(ns.code)
            if posix || av || cocoa { codigo = "disco" }
        }
        return ErrorGrabador(codigo, "\(url.lastPathComponent): \(texto)")
    }

    private func relativo(_ segundos: Double) -> CMTime {
        CMTime(value: CMTimeValue((segundos * Double(Self.escala)).rounded()), timescale: Self.escala)
    }

    /// `pts`: segundos en el reloj del host.
    func anadir(_ imagen: CVPixelBuffer, pts: Double) {
        guard fallo == nil, pts.isFinite, pts >= t0, pts <= tFin else { return }
        if let u = ultimoPTS, pts <= u + 0.0005 { return }
        guard escritor.status == .writing else {
            registrarFallo()
            return
        }
        guard entrada.isReadyForMoreMediaData else {
            if !contarHuecos { perdidos += 1 }
            return
        }
        if adaptador.append(imagen, withPresentationTime: relativo(pts - (primerPTS ?? pts))) {
            if contarHuecos, let u = ultimoPTS {
                let huecos = Int(((pts - u) * fps).rounded()) - 1
                if huecos > 0 { perdidos += huecos }
            }
            if primerPTS == nil { primerPTS = pts }
            ultimoPTS = pts
            fotogramas += 1
        } else {
            registrarFallo()
        }
    }

    private func registrarFallo() {
        guard fallo == nil else { return }
        let e = Self.traducir(escritor.error, url: url)
        fallo = e.mensaje
        Salida.error(e.codigo, e.mensaje)
    }

    /// Cierra el fichero. Llamar cuando ya no llegan fotogramas.
    func cerrar(_ hecho: @escaping @Sendable () -> Void) {
        guard escritor.status == .writing else {
            hecho()
            return
        }
        if let p = primerPTS, let u = ultimoPTS, tFin.isFinite {
            // Da al último fotograma su duración real (hasta el instante de `parar`).
            escritor.endSession(atSourceTime: relativo(max(tFin, u + 1.0 / fps) - p))
        }
        entrada.markAsFinished()
        escritor.finishWriting(completionHandler: hecho)
    }

    /// Abandona el fichero y lo borra.
    func cancelar() {
        if escritor.status == .writing { escritor.cancelWriting() }
        try? FileManager.default.removeItem(at: url)
    }

    /// La primera creación de un escritor HEVC en el proceso tarda (hasta más de 1 s);
    /// las siguientes, unos 20 ms. Se paga aquí, en `preparar`, y no en `grabar`.
    static func precalentar(ancho: Int, alto: Int, fps: Double, color709: Bool) {
        guard ancho > 0, alto > 0 else { return }
        let url = FileManager.default.temporaryDirectory
            .appendingPathComponent("claqueta-calentar-\(getpid())-\(ancho)x\(alto).mov")
        let e = try? EscritorVideo(url: url, ancho: ancho, alto: alto, fps: fps, bitrate: 8_000_000,
                                   color709: color709, contarHuecos: false)
        e?.cancelar()
        try? FileManager.default.removeItem(at: url)
    }

    var errorFinal: String? {
        if let fallo { return fallo }
        if escritor.status == .failed { return Self.traducir(escritor.error, url: url).mensaje }
        return nil
    }

    func resumen() -> [String: Any] {
        var d: [String: Any] = [
            "fichero": url.lastPathComponent,
            "inicio_s": redondear(primerPTS.map { $0 - t0 } ?? 0),
            "fps": fps == fps.rounded() ? Int(fps) as Any : redondear(fps) as Any,
            "ancho": ancho,
            "alto": alto,
            "fotogramas": fotogramas,
            "perdidos": perdidos,
        ]
        if let p = primerPTS, let u = ultimoPTS {
            d["duracion_s"] = redondear(max(tFin.isFinite ? tFin : u, u + 1.0 / fps) - p)
            // Cadencia medida: la cámara puede entregar menos de lo pedido (p. ej. con poca luz).
            if fotogramas > 1, u > p { d["fps_medido"] = redondear(Double(fotogramas - 1) / (u - p), 2) }
        }
        return d
    }
}

/// Tope por defecto del bitrate de la cámara (Mb/s). Se salta con CLAQUETA_CAMARA_MBPS.
let camaraMbpsMaximoPorDefecto: Double = 25

func bitrateVideo(ancho: Int, alto: Int, fps: Double, bitsPorPixel: Double, variable: String,
                  maximoMbps: Double = 120) -> Int {
    if let mbps = entorno(variable), mbps > 0 { return Int(mbps * 1_000_000) }
    let b = Double(ancho * alto) * fps * bitsPorPixel
    return Int(min(max(b, 8_000_000), maximoMbps * 1_000_000))
}
