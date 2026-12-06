import Foundation
@preconcurrency import AVFoundation

/// WAV PCM entero de 24 bit, mono. La cabecera se reescribe cada segundo para que
/// el fichero sea legible aunque el proceso muera a mitad de toma.
final class EscritorWav: @unchecked Sendable {
    let url: URL
    let hz: Int
    private let fd: Int32
    private(set) var muestras = 0
    private var muestrasEnCabecera = 0
    private(set) var fallo: String?

    init(url: URL, hz: Int) throws {
        self.url = url
        self.hz = hz
        fd = open(url.path, O_WRONLY | O_CREAT | O_TRUNC, 0o644)
        guard fd >= 0 else {
            throw ErrorGrabador("disco", "\(url.lastPathComponent): \(String(cString: strerror(errno)))")
        }
        let c = cabecera(bytesDatos: 0)
        let n = c.withUnsafeBytes { write(fd, $0.baseAddress, $0.count) }
        guard n == c.count else {
            close(fd)
            throw ErrorGrabador("disco", "\(url.lastPathComponent): \(String(cString: strerror(errno)))")
        }
    }

    private func cabecera(bytesDatos: Int) -> [UInt8] {
        func le32(_ v: Int) -> [UInt8] { let u = UInt32(truncatingIfNeeded: v); return [UInt8(u & 255), UInt8((u >> 8) & 255), UInt8((u >> 16) & 255), UInt8((u >> 24) & 255)] }
        func le16(_ v: Int) -> [UInt8] { [UInt8(v & 255), UInt8((v >> 8) & 255)] }
        var c = [UInt8]()
        c += Array("RIFF".utf8) + le32(36 + bytesDatos) + Array("WAVE".utf8)
        c += Array("fmt ".utf8) + le32(16) + le16(1) + le16(1) + le32(hz) + le32(hz * 3) + le16(3) + le16(24)
        c += Array("data".utf8) + le32(bytesDatos)
        return c
    }

    func escribir(_ m: ArraySlice<Float>) {
        guard fallo == nil, !m.isEmpty else { return }
        var bytes = [UInt8](repeating: 0, count: m.count * 3)
        var i = 0
        for x in m {
            let v = Int32(max(-8_388_608, min(8_388_607, (x * 8_388_608).rounded())))
            bytes[i] = UInt8(truncatingIfNeeded: v)
            bytes[i + 1] = UInt8(truncatingIfNeeded: v >> 8)
            bytes[i + 2] = UInt8(truncatingIfNeeded: v >> 16)
            i += 3
        }
        var escrito = 0
        while escrito < bytes.count {
            let n = bytes.withUnsafeBytes { write(fd, $0.baseAddress! + escrito, bytes.count - escrito) }
            if n <= 0 {
                if errno == EINTR { continue }
                fallo = "\(url.lastPathComponent): \(String(cString: strerror(errno)))"
                Salida.error("disco", fallo!)
                return
            }
            escrito += n
        }
        muestras += m.count
        if muestras - muestrasEnCabecera >= hz { actualizarCabecera() }
    }

    func silencio(_ n: Int) {
        guard n > 0 else { return }
        escribir(ArraySlice(repeating: 0, count: n))
    }

    private func actualizarCabecera() {
        let c = cabecera(bytesDatos: muestras * 3)
        _ = c.withUnsafeBytes { pwrite(fd, $0.baseAddress, $0.count, 0) }
        muestrasEnCabecera = muestras
    }

    func cerrar() {
        actualizarCabecera()
        close(fd)
    }
}

/// Estado de la pista de voz durante una toma. Se usa desde la cola del micro.
/// Los tiempos van en segundos del reloj del host (Double: resolución < 1 ns), para no
/// depender de la aritmética de CMTime entre escalas distintas.
final class GrabacionVoz: @unchecked Sendable {
    let wav: EscritorWav
    var t0 = 0.0
    var tFin = Double.infinity
    private(set) var primero: Double?
    private var finAnterior: Double?
    private(set) var huecos = 0

    init(wav: EscritorWav) { self.wav = wav }

    /// `pts`: instante de la primera muestra del bloque, en el reloj del host.
    func procesar(_ m: [Float], pts: Double, hz: Double) {
        guard pts.isFinite, !m.isEmpty, pts < tFin else { return }
        let n = m.count
        let finBloque = pts + Double(n) / hz
        var desde = 0
        if primero == nil {
            guard finBloque > t0 else { return }
            if pts < t0 {
                // Recorta el bloque para que la pista empiece en el cero común, a la muestra.
                desde = Int(((t0 - pts) * hz).rounded())
                guard desde < n else { return }
            }
            primero = pts + Double(desde) / hz
        } else if let f = finAnterior {
            let salto = pts - f
            if salto > 0.005 {
                // Discontinuidad del dispositivo: se rellena con silencio para no perder la sincronía.
                huecos += 1
                Salida.log("aviso: hueco de \(Int(salto * 1000)) ms en el audio; se rellena con silencio")
                wav.silencio(Int((salto * hz).rounded()))
            }
        }
        var hasta = n
        if finBloque > tFin {
            hasta = min(n, Int(((tFin - pts) * hz).rounded()))
            guard hasta > desde else { return }
        }
        wav.escribir(m[desde..<hasta])
        finAnterior = finBloque
    }

    func resumen() -> [String: Any] {
        [
            "fichero": wav.url.lastPathComponent,
            "inicio_s": redondear(primero.map { $0 - t0 } ?? 0),
            "hz": wav.hz,
            "bits": 24,
            "canales": 1,
            "muestras": wav.muestras,
            "duracion_s": redondear(Double(wav.muestras) / Double(wav.hz)),
            "huecos": huecos,
        ]
    }
}

/// Pasa un bloque de audio PCM (cualquier formato lineal habitual) a mono en coma flotante.
func decodificarMono(_ sb: CMSampleBuffer) -> (muestras: [Float], hz: Double, canales: Int)? {
    guard let fd = CMSampleBufferGetFormatDescription(sb),
          let p = CMAudioFormatDescriptionGetStreamBasicDescription(fd) else { return nil }
    let a = p.pointee
    let n = CMSampleBufferGetNumSamples(sb)
    guard a.mFormatID == kAudioFormatLinearPCM, n > 0, a.mChannelsPerFrame > 0,
          a.mFormatFlags & kAudioFormatFlagIsBigEndian == 0 else { return nil }
    let canales = Int(a.mChannelsPerFrame)
    let separado = a.mFormatFlags & kAudioFormatFlagIsNonInterleaved != 0
    let esFloat = a.mFormatFlags & kAudioFormatFlagIsFloat != 0
    let altos = a.mFormatFlags & kAudioFormatFlagIsAlignedHigh != 0
    let bits = Int(a.mBitsPerChannel)
    let porBloque = separado ? 1 : canales
    let bytes = Int(a.mBytesPerFrame) / porBloque
    guard [2, 3, 4, 8].contains(bytes) else { return nil }

    var salida = [Float](repeating: 0, count: n)
    let ok: Bool? = try? sb.withAudioBufferList { lista, _ in
        for bloque in lista {
            guard let base = bloque.mData else { continue }
            let crudo = UnsafeRawPointer(base)
            let tramas = min(n, Int(bloque.mDataByteSize) / (bytes * porBloque))
            for i in 0..<tramas {
                var suma: Float = 0
                for c in 0..<porBloque {
                    let q = crudo + (i * porBloque + c) * bytes
                    switch (esFloat, bytes) {
                    case (true, 4): suma += q.loadUnaligned(as: Float32.self)
                    case (true, 8): suma += Float(q.loadUnaligned(as: Float64.self))
                    case (false, 2): suma += Float(q.loadUnaligned(as: Int16.self)) / 32768
                    case (false, 3):
                        let b0 = Int32(q.load(as: UInt8.self))
                        let b1 = Int32((q + 1).load(as: UInt8.self))
                        let b2 = Int32((q + 2).load(as: Int8.self))
                        suma += Float(b0 | (b1 << 8) | (b2 << 16)) / 8_388_608
                    case (false, 4):
                        let v = q.loadUnaligned(as: Int32.self)
                        if bits == 24 && !altos { suma += Float(v) / 8_388_608 }
                        else { suma += Float(Double(v) / 2_147_483_648) }
                    default: break
                    }
                }
                salida[i] += suma
            }
        }
        return true
    }
    guard ok == true else { return nil }
    if canales > 1 {
        let k = 1 / Float(canales)
        for i in 0..<n { salida[i] *= k }
    }
    return (salida, a.mSampleRate, canales)
}

/// Sesión de captura del micrófono: vúmetro siempre, WAV cuando hay toma.
final class CapturaMicro: NSObject, AVCaptureAudioDataOutputSampleBufferDelegate, @unchecked Sendable {
    let id: String
    let nombre: String
    let cola = DispatchQueue(label: "claqueta.micro")
    private let sesion = AVCaptureSession()
    private let primerBloque = DispatchSemaphore(value: 0)

    // Solo en `cola`:
    var grabacion: GrabacionVoz?
    private(set) var hz: Double = 0
    private(set) var canalesOrigen = 0
    private var sumaCuadrados: Double = 0
    private var pico: Float = 0
    private var cuenta = 0
    private var avisadoFormato = false

    init(id: String) throws {
        guard let dispositivo = AVCaptureDevice(uniqueID: id), dispositivo.hasMediaType(.audio) else {
            throw ErrorGrabador("sin_dispositivo", "no existe el micrófono «\(id)»")
        }
        self.id = id
        nombre = dispositivo.localizedName
        super.init()
        let entrada: AVCaptureDeviceInput
        do {
            entrada = try AVCaptureDeviceInput(device: dispositivo)
        } catch {
            throw ErrorGrabador("sin_dispositivo", "no se pudo abrir el micrófono «\(nombre)»: \(error.localizedDescription)")
        }
        let salida = AVCaptureAudioDataOutput()
        // Se pide ya en el formato del fichero; si el sistema entrega otro, se convierte a mano.
        salida.audioSettings = [
            AVFormatIDKey: kAudioFormatLinearPCM,
            AVSampleRateKey: 48_000,
            AVNumberOfChannelsKey: 1,
            AVLinearPCMBitDepthKey: 24,
            AVLinearPCMIsFloatKey: false,
            AVLinearPCMIsBigEndianKey: false,
            AVLinearPCMIsNonInterleaved: false,
        ]
        salida.setSampleBufferDelegate(self, queue: cola)
        sesion.beginConfiguration()
        guard sesion.canAddInput(entrada), sesion.canAddOutput(salida) else {
            sesion.commitConfiguration()
            throw ErrorGrabador("interno", "no se pudo configurar la sesión del micrófono «\(nombre)»")
        }
        sesion.addInput(entrada)
        sesion.addOutput(salida)
        sesion.commitConfiguration()
        sesion.startRunning()
        guard sesion.isRunning else {
            throw ErrorGrabador("interno", "la sesión del micrófono «\(nombre)» no arrancó")
        }
        if primerBloque.wait(timeout: .now() + 3) == .timedOut {
            Salida.log("aviso: el micrófono «\(nombre)» aún no entrega audio")
        }
    }

    func cerrar() {
        sesion.stopRunning()
    }

    func hzObservado() -> Int {
        let v = cola.sync { hz }
        return v > 0 ? Int(v.rounded()) : 48_000
    }

    func descripcion() -> [String: Any] {
        let (h, c) = cola.sync { (hz, canalesOrigen) }
        return ["id": id, "nombre": nombre, "hz": h > 0 ? Int(h.rounded()) : 48_000, "canales": max(c, 1)]
    }

    func captureOutput(_ output: AVCaptureOutput, didOutput sb: CMSampleBuffer, from connection: AVCaptureConnection) {
        guard let (m, frecuencia, canales) = decodificarMono(sb) else {
            if !avisadoFormato {
                avisadoFormato = true
                Salida.error("interno", "formato de audio no admitido del micrófono «\(nombre)»")
            }
            return
        }
        if hz == 0 {
            hz = frecuencia
            canalesOrigen = canales
            primerBloque.signal()
        }
        for x in m {
            sumaCuadrados += Double(x * x)
            let a = abs(x)
            if a > pico { pico = a }
        }
        cuenta += m.count
        if Double(cuenta) >= frecuencia / 18 {   // ~18 veces por segundo
            let rms = (sumaCuadrados / Double(cuenta)).squareRoot()
            let db = max(-120, 20 * log10(max(rms, 1e-6)))
            let dbPico = max(-120, 20 * log10(max(Double(pico), 1e-6)))
            Salida.emitir("nivel", ["db": redondear(db, 1), "pico": redondear(dbPico, 1)])
            sumaCuadrados = 0
            pico = 0
            cuenta = 0
        }
        if let g = grabacion {
            let pts = Reloj.aHost(CMSampleBufferGetPresentationTimeStamp(sb), desde: sesion.synchronizationClock)
            g.procesar(m, pts: pts.seconds, hz: frecuencia)
        }
    }
}
