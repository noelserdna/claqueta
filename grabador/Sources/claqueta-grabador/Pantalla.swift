import Foundation
import CoreGraphics
@preconcurrency import AVFoundation
@preconcurrency import ScreenCaptureKit

enum Ventanas {
    /// Pide a ScreenCaptureKit las ventanas visibles. Bloquea como mucho 20 s.
    static func contenido() throws -> SCShareableContent {
        let semaforo = DispatchSemaphore(value: 0)
        let caja = Caja<(SCShareableContent?, Error?)>((nil, nil))
        SCShareableContent.getExcludingDesktopWindows(false, onScreenWindowsOnly: true) { c, e in
            caja.valor = (c, e)
            semaforo.signal()
        }
        if semaforo.wait(timeout: .now() + 20) == .timedOut {
            throw ErrorGrabador(
                CGPreflightScreenCaptureAccess() ? "interno" : "permiso_pantalla",
                "ScreenCaptureKit no respondió en 20 s (¿diálogo de permiso de grabación de pantalla sin contestar?)")
        }
        if let c = caja.valor.0 { return c }
        throw traducir(caja.valor.1, contexto: "no se pudieron listar las ventanas")
    }

    static func traducir(_ error: Error?, contexto: String) -> ErrorGrabador {
        let ns = error as NSError?
        let texto = ns?.localizedDescription ?? "error desconocido"
        let declinado = ns?.domain == SCStreamErrorDomain && ns?.code == SCStreamError.Code.userDeclined.rawValue
        if declinado || !CGPreflightScreenCaptureAccess() {
            return ErrorGrabador("permiso_pantalla",
                "\(contexto): falta el permiso de «Grabación de pantalla y audio del sistema» para la app que lanza el grabador (Ajustes del Sistema › Privacidad y seguridad). \(texto)")
        }
        return ErrorGrabador("interno", "\(contexto): \(texto)")
    }

    /// Píxeles por punto de la pantalla en la que está (el centro de) la ventana.
    static func escala(_ v: SCWindow, _ c: SCShareableContent) -> Double {
        let centro = CGPoint(x: v.frame.midX, y: v.frame.midY)
        let pantalla = c.displays.first { $0.frame.contains(centro) }
            ?? c.displays.first { $0.frame.intersects(v.frame) }
            ?? c.displays.first
        guard let pantalla, let modo = CGDisplayCopyDisplayMode(pantalla.displayID), modo.width > 0 else { return 2 }
        return Double(modo.pixelWidth) / Double(modo.width)
    }

    static func grabables(_ c: SCShareableContent) -> [SCWindow] {
        c.windows.filter { v in
            guard v.windowLayer == 0, v.isOnScreen, v.owningApplication != nil else { return false }
            let titulo = v.title ?? ""
            if titulo.isEmpty { return v.frame.width >= 300 && v.frame.height >= 200 }
            return v.frame.width >= 120 && v.frame.height >= 80
        }
    }

    static func par(_ x: Double) -> Int { max(2, Int(x.rounded()) & ~1) }

    static func describir(_ v: SCWindow, _ c: SCShareableContent) -> [String: Any] {
        let e = escala(v, c)
        return [
            "id": Int(v.windowID),
            "app": v.owningApplication?.applicationName ?? "",
            "titulo": v.title ?? "",
            "ancho": par(Double(v.frame.width) * e),   // píxeles reales: puntos × escala
            "alto": par(Double(v.frame.height) * e),
            "escala": e,
        ]
    }
}

/// Captura de una ventana con ScreenCaptureKit. El flujo queda abierto desde `preparar`.
final class CapturaPantalla: NSObject, SCStreamOutput, SCStreamDelegate, @unchecked Sendable {
    let idVentana: Int
    let app: String
    let titulo: String
    let escala: Double
    let fps: Double
    private(set) var ancho: Int
    private(set) var alto: Int
    let cola = DispatchQueue(label: "claqueta.pantalla")
    private var flujo: SCStream?
    private let primerFotograma = DispatchSemaphore(value: 0)

    // Solo en `cola`:
    private var escritor: EscritorVideo?
    private var ultima: CVPixelBuffer?
    private var visto = false
    private(set) var detenida = false

    var nombreVentana: String { titulo.isEmpty ? app : "\(app) — \(titulo)" }

    init(ventana: SCWindow, contenido: SCShareableContent, fps: Double) throws {
        idVentana = Int(ventana.windowID)
        app = ventana.owningApplication?.applicationName ?? ""
        titulo = ventana.title ?? ""
        self.fps = fps

        let filtro = SCContentFilter(desktopIndependentWindow: ventana)
        var e = Double(filtro.pointPixelScale)
        var rect = filtro.contentRect
        if e <= 0 { e = Ventanas.escala(ventana, contenido) }
        if rect.width < 1 || rect.height < 1 { rect = ventana.frame }
        escala = e
        // Resolución real en píxeles (puntos × escala), par en ambos ejes para 4:2:0.
        ancho = Ventanas.par(Double(rect.width) * e)
        alto = Ventanas.par(Double(rect.height) * e)

        let cfg = SCStreamConfiguration()
        cfg.width = ancho
        cfg.height = alto
        cfg.minimumFrameInterval = CMTime(value: 1000, timescale: CMTimeScale((fps * 1000).rounded()))
        cfg.showsCursor = true
        cfg.queueDepth = 6
        cfg.captureResolution = .best
        cfg.scalesToFit = false
        cfg.ignoreShadowsSingleWindow = true
        cfg.capturesAudio = false
        // A propósito NO se tocan pixelFormat, colorSpaceName ni colorMatrix: se deja el
        // formato por defecto de ScreenCaptureKit. En macOS 26.5 entrega Y'CbCr 4:2:0 de
        // 8 bit en rango de vídeo («420v») etiquetado BT.709, que el codificador HEVC
        // consume sin conversión. Forzar BGRA/sRGB da imagen lavada en macOS 26.
        super.init()

        let s = SCStream(filter: filtro, configuration: cfg, delegate: self)
        do {
            try s.addStreamOutput(self, type: .screen, sampleHandlerQueue: cola)
        } catch {
            throw Ventanas.traducir(error, contexto: "no se pudo preparar la captura de «\(nombreVentana)»")
        }
        let semaforo = DispatchSemaphore(value: 0)
        let caja = Caja<Error?>(nil)
        s.startCapture { error in
            caja.valor = error
            semaforo.signal()
        }
        if semaforo.wait(timeout: .now() + 20) == .timedOut {
            throw ErrorGrabador(CGPreflightScreenCaptureAccess() ? "interno" : "permiso_pantalla",
                                "la captura de «\(nombreVentana)» no arrancó en 20 s")
        }
        if let error = caja.valor {
            throw Ventanas.traducir(error, contexto: "no se pudo capturar «\(nombreVentana)»")
        }
        flujo = s
        if primerFotograma.wait(timeout: .now() + 3) == .timedOut {
            Salida.log("aviso: la ventana «\(nombreVentana)» aún no entrega imagen")
        }
    }

    func cerrar() {
        guard let s = flujo else { return }
        flujo = nil
        let semaforo = DispatchSemaphore(value: 0)
        s.stopCapture { _ in semaforo.signal() }
        _ = semaforo.wait(timeout: .now() + 2)
        cola.sync { ultima = nil }
    }

    func estaDetenida() -> Bool { cola.sync { detenida } }

    func dimensiones() -> (Int, Int) { cola.sync { (ancho, alto) } }

    func descripcion() -> [String: Any] {
        let (an, al) = dimensiones()
        return ["id": idVentana, "app": app, "titulo": titulo, "ancho": an, "alto": al,
                "escala": escala, "fps": fps == fps.rounded() ? Int(fps) as Any : redondear(fps) as Any]
    }

    /// Engancha el escritor y le da ya el último fotograma visto: una ventana quieta no
    /// produce fotogramas nuevos y la pista debe empezar en el instante cero.
    func iniciar(_ e: EscritorVideo) {
        cola.sync {
            escritor = e
            if let u = ultima { e.anadir(u, pts: e.t0) }
        }
    }

    /// Suelta el escritor; si la imagen llevaba quieta un rato, repite el último fotograma
    /// cerca del final para que la pista dure lo que la toma.
    func terminar() {
        cola.sync {
            if let e = escritor, let u = ultima, let ultimoPTS = e.ultimoPTS, e.tFin.isFinite,
               e.tFin - ultimoPTS > 1.5 / fps {
                e.anadir(u, pts: e.tFin - 1.0 / fps)
            }
            escritor = nil
        }
    }

    func stream(_ stream: SCStream, didOutputSampleBuffer sb: CMSampleBuffer, of tipo: SCStreamOutputType) {
        guard tipo == .screen, sb.isValid,
              let adjuntos = CMSampleBufferGetSampleAttachmentsArray(sb, createIfNecessary: false) as? [[SCStreamFrameInfo: Any]],
              let crudo = adjuntos.first?[.status] as? Int,
              let estado = SCFrameStatus(rawValue: crudo) else { return }
        var pts = CMSampleBufferGetPresentationTimeStamp(sb)   // ya viene en el reloj del host
        if !pts.isNumeric { pts = Reloj.ahora() }
        switch estado {
        case .complete, .started:
            guard let imagen = CMSampleBufferGetImageBuffer(sb) else { return }
            ultima = imagen
            if !visto {
                visto = true
                ancho = CVPixelBufferGetWidth(imagen) & ~1
                alto = CVPixelBufferGetHeight(imagen) & ~1
                let fmt = cuatroCC(CVPixelBufferGetPixelFormatType(imagen))
                let primarios = CVBufferCopyAttachment(imagen, kCVImageBufferColorPrimariesKey, nil) as? String ?? "—"
                let transferencia = CVBufferCopyAttachment(imagen, kCVImageBufferTransferFunctionKey, nil) as? String ?? "—"
                let matriz = CVBufferCopyAttachment(imagen, kCVImageBufferYCbCrMatrixKey, nil) as? String ?? "—"
                let cs = CVBufferCopyAttachment(imagen, kCVImageBufferCGColorSpaceKey, nil)
                let nombreCS = cs.map { (CFGetTypeID($0) == CGColorSpace.typeID ? (($0 as! CGColorSpace).name as String?) : nil) ?? "sin nombre" } ?? "—"
                Salida.log("pantalla: fotogramas \(CVPixelBufferGetWidth(imagen))x\(CVPixelBufferGetHeight(imagen)) \(fmt), primarios=\(primarios) transferencia=\(transferencia) matriz=\(matriz) espacio=\(nombreCS)")
                primerFotograma.signal()
            }
            escritor?.anadir(imagen, pts: pts.seconds)
        case .idle:
            // Sin cambios en la ventana: se repite el último fotograma para mantener la cadencia.
            if let u = ultima { escritor?.anadir(u, pts: pts.seconds) }
        default:
            break
        }
    }

    func stream(_ stream: SCStream, didStopWithError error: Error) {
        let e: ErrorGrabador
        let ns = error as NSError
        if ns.domain == SCStreamErrorDomain && ns.code == SCStreamError.Code.userDeclined.rawValue {
            e = Ventanas.traducir(error, contexto: "la captura de «\(nombreVentana)» se detuvo")
        } else {
            e = ErrorGrabador("ventana_cerrada", "la captura de «\(nombreVentana)» se detuvo: \(ns.localizedDescription)")
        }
        cola.async {
            self.detenida = true
            self.ultima = nil
        }
        Salida.error(e.codigo, e.mensaje)
    }
}
