import Foundation
@preconcurrency import AVFoundation

/// Sesión de captura de la cámara. Los fotogramas llegan siempre; se escriben cuando hay toma.
final class CapturaCamara: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate, @unchecked Sendable {
    let id: String
    let nombre: String
    let fpsPedido: Double
    private(set) var fps: Double
    private(set) var formato = ""
    let cola = DispatchQueue(label: "claqueta.camara")
    private let sesion = AVCaptureSession()
    private let primerFotograma = DispatchSemaphore(value: 0)

    // Solo en `cola`:
    var escritor: EscritorVideo?
    private(set) var ancho = 0
    private(set) var alto = 0
    private var descartados = 0
    private var ultimaMiniatura = 0.0

    /// Miniatura para el prompter (fotogramas por segundo; 0 = apagada). Solo en `cola`.
    var miniaturaFps = 0.0
    let miniatura = Miniatura()

    init(id: String, fps fpsPedido: Double) throws {
        guard let dispositivo = AVCaptureDevice(uniqueID: id), dispositivo.hasMediaType(.video) else {
            throw ErrorGrabador("sin_dispositivo", "no existe la cámara «\(id)»")
        }
        self.id = id
        self.fpsPedido = fpsPedido
        fps = fpsPedido
        nombre = dispositivo.localizedName
        super.init()

        let entrada: AVCaptureDeviceInput
        do {
            entrada = try AVCaptureDeviceInput(device: dispositivo)
        } catch {
            throw ErrorGrabador("sin_dispositivo", "no se pudo abrir la cámara «\(nombre)»: \(error.localizedDescription)")
        }
        let salida = AVCaptureVideoDataOutput()
        // 4:2:0 de 8 bit en rango de vídeo: lo que el codificador HEVC consume sin conversión.
        salida.videoSettings = [
            kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange
        ]
        salida.alwaysDiscardsLateVideoFrames = false
        salida.setSampleBufferDelegate(self, queue: cola)

        sesion.beginConfiguration()
        guard sesion.canAddInput(entrada), sesion.canAddOutput(salida) else {
            sesion.commitConfiguration()
            throw ErrorGrabador("interno", "no se pudo configurar la sesión de la cámara «\(nombre)»")
        }
        sesion.addInput(entrada)
        sesion.addOutput(salida)
        sesion.commitConfiguration()

        // Formato: la mayor resolución que dé los fps pedidos; a igualdad, sin compresión.
        let elegido = Self.elegirFormato(dispositivo, fps: fpsPedido)
        do {
            try dispositivo.lockForConfiguration()
        } catch {
            throw ErrorGrabador("sin_dispositivo", "la cámara «\(nombre)» está en uso exclusivo: \(error.localizedDescription)")
        }
        if let (f, duracion, fpsReal) = elegido {
            dispositivo.activeFormat = f
            dispositivo.activeVideoMinFrameDuration = duracion
            dispositivo.activeVideoMaxFrameDuration = duracion
            fps = fpsReal
            let d = CMVideoFormatDescriptionGetDimensions(f.formatDescription)
            formato = "\(d.width)x\(d.height) \(cuatroCC(CMFormatDescriptionGetMediaSubType(f.formatDescription)))"
            let rangos = f.videoSupportedFrameRateRanges.map { "\($0.minFrameRate)–\($0.maxFrameRate)" }.joined(separator: ", ")
            Salida.log("cámara «\(nombre)»: formato \(formato), cadencias admitidas [\(rangos)], se pide \(fpsReal) fps")
            if abs(fpsReal - fpsPedido) > 0.01 {
                Salida.log("aviso: la cámara «\(nombre)» no da \(fpsPedido) fps; se usa \(fpsReal)")
            }
        }
        // En macOS hay que arrancar con el dispositivo bloqueado para que la sesión
        // no sustituya el formato elegido por el de su ajuste predefinido.
        sesion.startRunning()
        dispositivo.unlockForConfiguration()
        guard sesion.isRunning else {
            throw ErrorGrabador("interno", "la sesión de la cámara «\(nombre)» no arrancó")
        }
        if primerFotograma.wait(timeout: .now() + 5) == .timedOut {
            Salida.log("aviso: la cámara «\(nombre)» aún no entrega imagen")
        }
    }

    static func elegirFormato(_ d: AVCaptureDevice, fps: Double) -> (AVCaptureDevice.Format, CMTime, Double)? {
        func preferencia(_ f: AVCaptureDevice.Format) -> Int {
            switch cuatroCC(CMFormatDescriptionGetMediaSubType(f.formatDescription)) {
            case "420v", "420f": return 3
            case "2vuy", "yuvs", "yuv2": return 2
            case "jpeg", "dmb1", "mjpg": return 0
            default: return 1
            }
        }
        func pixeles(_ f: AVCaptureDevice.Format) -> Int {
            let dim = CMVideoFormatDescriptionGetDimensions(f.formatDescription)
            return Int(dim.width) * Int(dim.height)
        }
        var mejor: (AVCaptureDevice.Format, CMTime, Double)?
        var mejorClave = (0, 0)
        for f in d.formats {
            for r in f.videoSupportedFrameRateRanges where r.minFrameRate - 0.01 <= fps && fps <= r.maxFrameRate + 0.01 {
                let duracion: CMTime
                if abs(r.maxFrameRate - fps) < 0.01 { duracion = r.minFrameDuration }
                else if abs(r.minFrameRate - fps) < 0.01 { duracion = r.maxFrameDuration }
                else { duracion = CMTime(value: 1000, timescale: CMTimeScale((fps * 1000).rounded())) }
                let clave = (pixeles(f), preferencia(f))
                if mejor == nil || clave > mejorClave {
                    mejor = (f, duracion, fps)
                    mejorClave = clave
                }
            }
        }
        if mejor != nil { return mejor }
        // Ningún formato da esos fps: mayor resolución y su cadencia más cercana.
        var distancia = Double.infinity
        for f in d.formats {
            for r in f.videoSupportedFrameRateRanges {
                let dist = abs(r.maxFrameRate - fps)
                let clave = (pixeles(f), preferencia(f))
                if mejor == nil || clave > mejorClave || (clave == mejorClave && dist < distancia) {
                    mejor = (f, r.minFrameDuration, r.maxFrameRate)
                    mejorClave = clave
                    distancia = dist
                }
            }
        }
        return mejor
    }

    func cerrar() {
        sesion.stopRunning()
    }

    func dimensiones() -> (Int, Int) {
        cola.sync { (ancho, alto) }
    }

    func descripcion() -> [String: Any] {
        let (an, al) = dimensiones()
        return ["id": id, "nombre": nombre, "ancho": an, "alto": al,
                "fps": fps == fps.rounded() ? Int(fps) as Any : redondear(fps) as Any,
                "formato": formato]
    }

    func captureOutput(_ output: AVCaptureOutput, didOutput sb: CMSampleBuffer, from connection: AVCaptureConnection) {
        guard let imagen = CMSampleBufferGetImageBuffer(sb) else { return }
        if ancho == 0 {
            ancho = CVPixelBufferGetWidth(imagen)
            alto = CVPixelBufferGetHeight(imagen)
            primerFotograma.signal()
        }
        if let e = escritor {
            let pts = Reloj.aHost(CMSampleBufferGetPresentationTimeStamp(sb), desde: sesion.synchronizationClock)
            e.anadir(imagen, pts: pts.seconds)
        }
        // Después de entregar el fotograma al codificador: la miniatura nunca lo retrasa.
        if miniaturaFps > 0 {
            let t = CMSampleBufferGetPresentationTimeStamp(sb).seconds
            if !(t - ultimaMiniatura < 1 / miniaturaFps - 0.005), miniatura.encargar(imagen) {
                ultimaMiniatura = t
            }
        }
    }

    func captureOutput(_ output: AVCaptureOutput, didDrop sb: CMSampleBuffer, from connection: AVCaptureConnection) {
        descartados += 1
        if escritor != nil && (descartados == 1 || descartados % 30 == 0) {
            Salida.log("aviso: la captura de cámara descartó un fotograma (van \(descartados))")
        }
    }
}
