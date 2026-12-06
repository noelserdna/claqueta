import Foundation
import CoreGraphics
@preconcurrency import AVFoundation
@preconcurrency import ScreenCaptureKit

enum Principal {
    static func arrancar() {
        signal(SIGPIPE, SIG_IGN)
        _ = CGMainDisplayID()   // abre la conexión con el servidor de ventanas
        let g = Grabador()
        g.instalar()
        Salida.emitir("listo", ["version": Grabador.version])
        Thread.detachNewThread {
            while let linea = readLine(strippingNewline: true) {
                let limpia = linea.trimmingCharacters(in: .whitespacesAndNewlines)
                if limpia.isEmpty { continue }
                g.control.async { g.procesar(limpia) }
            }
            // Entrada cerrada: el proceso padre ha muerto o ha terminado.
            g.control.async { g.salir() }
        }
        RunLoop.main.run()
    }
}

private struct Toma {
    let t0: Double
    let camara: EscritorVideo?
    let pantalla: EscritorVideo?
    let voz: GrabacionVoz?
    let nombreVentana: String?
}

/// Orquesta las órdenes. Todo su estado se toca solo desde la cola serie `control`.
final class Grabador: @unchecked Sendable {
    static let version = "0.2.0"
    let control = DispatchQueue(label: "claqueta.control")
    private var camara: CapturaCamara?
    private var micro: CapturaMicro?
    private var pantalla: CapturaPantalla?
    private var toma: Toma?
    private var miniaturaFps = 0.0
    private var fuentes: [DispatchSourceSignal] = []
    private var observador: NSObjectProtocol?

    func instalar() {
        for s in [SIGINT, SIGTERM, SIGHUP] {
            signal(s, SIG_IGN)
            let f = DispatchSource.makeSignalSource(signal: s, queue: control)
            f.setEventHandler { [self] in
                Salida.log("señal \(s): cerrando")
                salir()
            }
            f.resume()
            fuentes.append(f)
        }
        observador = NotificationCenter.default.addObserver(
            forName: AVCaptureDevice.wasDisconnectedNotification, object: nil, queue: nil
        ) { [self] nota in
            guard let id = (nota.object as? AVCaptureDevice)?.uniqueID else { return }
            control.async { self.desconectado(id) }
        }
    }

    private func desconectado(_ id: String) {
        if let c = camara, c.id == id {
            Salida.error("sin_dispositivo", "se ha desconectado la cámara «\(c.nombre)»")
            c.cerrar()
            camara = nil
        }
        if let m = micro, m.id == id {
            Salida.error("sin_dispositivo", "se ha desconectado el micrófono «\(m.nombre)»")
            m.cerrar()
            micro = nil
        }
    }

    // MARK: Órdenes

    func procesar(_ linea: String) {
        guard let datos = linea.data(using: .utf8),
              let o = (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any],
              let cmd = o["cmd"] as? String else {
            Salida.error("interno", "orden ilegible: \(linea.prefix(200))")
            return
        }
        switch cmd {
        case "dispositivos": dispositivos()
        case "ventanas": ventanas()
        case "preparar": preparar(o)
        case "grabar": grabar(o)
        case "parar": parar()
        case "miniatura": miniatura(o)
        case "salir": salir()
        default: Salida.error("interno", "orden desconocida: \(cmd)")
        }
    }

    private func dispositivos() {
        let camaras = AVCaptureDevice.DiscoverySession(
            deviceTypes: [.builtInWideAngleCamera, .external, .continuityCamera],
            mediaType: .video, position: .unspecified).devices
        let micros = AVCaptureDevice.DiscoverySession(
            deviceTypes: [.microphone], mediaType: .audio, position: .unspecified).devices
        let camaraDefecto = AVCaptureDevice.default(for: .video)?.uniqueID
        let microDefecto = AVCaptureDevice.default(for: .audio)?.uniqueID
        Salida.emitir("dispositivos", [
            "camaras": camaras.map { ["id": $0.uniqueID, "nombre": $0.localizedName, "defecto": $0.uniqueID == camaraDefecto] as [String: Any] },
            "micros": micros.map { ["id": $0.uniqueID, "nombre": $0.localizedName, "defecto": $0.uniqueID == microDefecto] as [String: Any] },
        ])
    }

    private func ventanas() {
        do {
            let c = try Ventanas.contenido()
            Salida.emitir("ventanas", ["ventanas": Ventanas.grabables(c).map { Ventanas.describir($0, c) }])
        } catch let e as ErrorGrabador {
            Salida.error(e.codigo, e.mensaje)
        } catch {
            Salida.error("interno", "\(error)")
        }
    }

    /// Comprueba el permiso de cámara o micro. Si macOS aún no ha preguntado, lanza el
    /// diálogo y espera 20 s como mucho; no reintenta.
    private func permiso(_ tipo: AVMediaType, codigo: String, nombre: String) -> ErrorGrabador? {
        let ayuda = "Ajustes del Sistema › Privacidad y seguridad › \(nombre), para la app que lanza el grabador"
        switch AVCaptureDevice.authorizationStatus(for: tipo) {
        case .authorized:
            return nil
        case .notDetermined:
            Salida.log("macOS va a pedir permiso de \(nombre.lowercased()); esperando respuesta (20 s máx.)")
            let semaforo = DispatchSemaphore(value: 0)
            let caja = Caja(false)
            AVCaptureDevice.requestAccess(for: tipo) { ok in
                caja.valor = ok
                semaforo.signal()
            }
            if semaforo.wait(timeout: .now() + 20) == .timedOut {
                return ErrorGrabador(codigo, "nadie contestó al diálogo de permiso de \(nombre.lowercased()) en 20 s. Acéptalo y vuelve a preparar (\(ayuda))")
            }
            return caja.valor ? nil : ErrorGrabador(codigo, "permiso de \(nombre.lowercased()) denegado (\(ayuda))")
        case .denied:
            return ErrorGrabador(codigo, "permiso de \(nombre.lowercased()) denegado (\(ayuda))")
        case .restricted:
            return ErrorGrabador(codigo, "el permiso de \(nombre.lowercased()) está restringido en este equipo")
        @unknown default:
            return ErrorGrabador(codigo, "estado de permiso de \(nombre.lowercased()) desconocido")
        }
    }

    private func cadena(_ v: Any?) -> String? {
        guard let s = v as? String, !s.isEmpty else { return nil }
        return s
    }

    private func preparar(_ o: [String: Any]) {
        guard toma == nil else {
            Salida.error("interno", "no se puede preparar mientras se graba")
            return
        }
        let fps = min(max((o["fps"] as? NSNumber)?.doubleValue ?? 30, 1), 120)
        let idCamara = cadena(o["camara"])
        let idMicro = cadena(o["micro"])
        let idVentana = (o["ventana"] as? NSNumber)?.intValue

        // Cámara (se reutiliza la sesión si no cambia nada).
        if let c = camara, c.id == idCamara, c.fpsPedido == fps {
            // sigue abierta
        } else {
            camara?.cerrar()
            camara = nil
            if let id = idCamara {
                do {
                    if let e = permiso(.video, codigo: "permiso_camara", nombre: "Cámara") { throw e }
                    let c = try CapturaCamara(id: id, fps: fps)
                    camara = c
                    let m = miniaturaFps
                    c.cola.sync { c.miniaturaFps = m }
                    let (an, al) = c.dimensiones()
                    EscritorVideo.precalentar(ancho: an, alto: al, fps: c.fps, color709: true)
                } catch let e as ErrorGrabador {
                    Salida.error(e.codigo, e.mensaje)
                } catch {
                    Salida.error("interno", "\(error)")
                }
            }
        }

        // Micrófono.
        if let m = micro, m.id == idMicro {
            // sigue abierto
        } else {
            micro?.cerrar()
            micro = nil
            if let id = idMicro {
                do {
                    if let e = permiso(.audio, codigo: "permiso_micro", nombre: "Micrófono") { throw e }
                    micro = try CapturaMicro(id: id)
                } catch let e as ErrorGrabador {
                    Salida.error(e.codigo, e.mensaje)
                } catch {
                    Salida.error("interno", "\(error)")
                }
            }
        }

        // Ventana (siempre se reabre: puede haber cambiado de tamaño o de pantalla).
        pantalla?.cerrar()
        pantalla = nil
        if let id = idVentana {
            do {
                let c = try Ventanas.contenido()
                guard let v = c.windows.first(where: { Int($0.windowID) == id }) else {
                    throw ErrorGrabador("ventana_cerrada", "no existe la ventana \(id) (¿cerrada o minimizada?)")
                }
                let p = try CapturaPantalla(ventana: v, contenido: c, fps: fps)
                pantalla = p
                let (an, al) = p.dimensiones()
                EscritorVideo.precalentar(ancho: an, alto: al, fps: fps, color709: false)
            } catch let e as ErrorGrabador {
                Salida.error(e.codigo, e.mensaje)
            } catch {
                Salida.error("interno", "\(error)")
            }
        }

        Salida.emitir("preparado", [
            "camara": camara?.descripcion() ?? NSNull(),
            "micro": micro?.descripcion() ?? NSNull(),
            "ventana": pantalla?.descripcion() ?? NSNull(),
        ])
    }

    /// Miniatura de la cámara para el prompter: `fps` > 0 la enciende (máx. 15), 0 la apaga.
    private func miniatura(_ o: [String: Any]) {
        miniaturaFps = min(max((o["fps"] as? NSNumber)?.doubleValue ?? 0, 0), 15)
        let m = miniaturaFps
        if let c = camara { c.cola.sync { c.miniaturaFps = m } }
        Salida.log(m > 0 ? "miniatura de la cámara: \(m) fps" : "miniatura de la cámara: apagada")
    }

    private func grabar(_ o: [String: Any]) {
        guard toma == nil else {
            Salida.error("interno", "ya se está grabando")
            return
        }
        guard let ruta = cadena(o["dir"]), ruta.hasPrefix("/") else {
            Salida.error("interno", "grabar necesita «dir» con ruta absoluta")
            return
        }
        let reloj = ContinuousClock.now
        var pistas = Set((o["pistas"] as? [String]) ?? [])
        if o["pistas"] == nil || o["pistas"] is NSNull {
            if camara != nil { pistas.insert("camara") }
            if pantalla != nil { pistas.insert("pantalla") }
            if micro != nil { pistas.insert("voz") }
        }
        let desconocidas = pistas.subtracting(["camara", "pantalla", "voz"])
        guard desconocidas.isEmpty, !pistas.isEmpty else {
            Salida.error("interno", pistas.isEmpty ? "no hay pistas que grabar" : "pistas desconocidas: \(desconocidas.sorted().joined(separator: ", "))")
            return
        }
        if pistas.contains("camara") && camara == nil {
            Salida.error("sin_dispositivo", "se pidió la pista «camara» pero no hay cámara preparada")
            return
        }
        if pistas.contains("voz") && micro == nil {
            Salida.error("sin_dispositivo", "se pidió la pista «voz» pero no hay micrófono preparado")
            return
        }
        if pistas.contains("pantalla") {
            guard let p = pantalla else {
                Salida.error("sin_dispositivo", "se pidió la pista «pantalla» pero no hay ventana preparada")
                return
            }
            if p.estaDetenida() {
                Salida.error("ventana_cerrada", "la captura de «\(p.nombreVentana)» ya no está activa; vuelve a preparar")
                return
            }
        }

        let dir = URL(fileURLWithPath: ruta, isDirectory: true)
        var eCamara: EscritorVideo?
        var ePantalla: EscritorVideo?
        var voz: GrabacionVoz?
        do {
            do {
                try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            } catch {
                throw ErrorGrabador("disco", "no se pudo crear \(ruta): \(error.localizedDescription)")
            }
            if pistas.contains("camara"), let c = camara {
                let (an, al) = c.dimensiones()
                guard an > 0, al > 0 else {
                    throw ErrorGrabador("sin_dispositivo", "la cámara «\(c.nombre)» no entrega imagen")
                }
                eCamara = try EscritorVideo(
                    url: dir.appendingPathComponent("camara.mov"), ancho: an, alto: al, fps: c.fps,
                    bitrate: bitrateVideo(ancho: an, alto: al, fps: c.fps, bitsPorPixel: 0.20, variable: "CLAQUETA_CAMARA_MBPS",
                                          maximoMbps: camaraMbpsMaximoPorDefecto),
                    color709: true, contarHuecos: true)
            }
            if pistas.contains("pantalla"), let p = pantalla {
                let (an, al) = p.dimensiones()
                ePantalla = try EscritorVideo(
                    url: dir.appendingPathComponent("pantalla.mov"), ancho: an, alto: al, fps: p.fps,
                    bitrate: bitrateVideo(ancho: an, alto: al, fps: p.fps, bitsPorPixel: 0.25, variable: "CLAQUETA_PANTALLA_MBPS"),
                    color709: false, contarHuecos: false)
            }
            if pistas.contains("voz"), let m = micro {
                voz = GrabacionVoz(wav: try EscritorWav(url: dir.appendingPathComponent("voz.wav"), hz: m.hzObservado()))
            }
        } catch {
            let e = (error as? ErrorGrabador) ?? ErrorGrabador("interno", "\(error)")
            Salida.error(e.codigo, e.mensaje)
            eCamara?.cancelar()
            ePantalla?.cancelar()
            voz?.wav.cerrar()
            return
        }

        // Instante cero común: reloj del host, ya con los ficheros abiertos.
        let t0 = Reloj.ahora().seconds
        let fecha = Date()
        eCamara?.t0 = t0
        ePantalla?.t0 = t0
        voz?.t0 = t0
        if let e = eCamara, let c = camara { c.cola.sync { c.escritor = e } }
        if let v = voz, let m = micro { m.cola.sync { m.grabacion = v } }
        if let e = ePantalla { pantalla?.iniciar(e) }
        toma = Toma(t0: t0, camara: eCamara, pantalla: ePantalla, voz: voz,
                    nombreVentana: ePantalla == nil ? nil : pantalla?.nombreVentana)

        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd'T'HH:mm:ss.SSSxxx"
        Salida.emitir("grabando", ["inicio_reloj": f.string(from: fecha)])
        let ms = (ContinuousClock.now - reloj) / .milliseconds(1)
        Salida.log("grabando en \(ruta) [\(pistas.sorted().joined(separator: ", "))], arranque en \(Int(ms)) ms")
        for e in [eCamara, ePantalla].compactMap({ $0 }) {
            Salida.log("  \(e.url.lastPathComponent): HEVC Main \(e.ancho)x\(e.alto) a \(e.fps) fps, \(e.bitrate / 1_000_000) Mb/s\(e.porHardware ? ", por hardware" : "")")
        }
    }

    private func parar() {
        guard let t = toma else {
            Salida.error("interno", "no se estaba grabando")
            return
        }
        toma = nil
        let tFin = Reloj.ahora().seconds
        // Se deja de aceptar lo posterior a tFin y se espera un instante a que lleguen
        // los fotogramas anteriores que aún vienen de camino.
        if let c = camara { c.cola.sync { c.escritor?.tFin = tFin } } else { t.camara?.tFin = tFin }
        if let m = micro { m.cola.sync { m.grabacion?.tFin = tFin } } else { t.voz?.tFin = tFin }
        if let p = pantalla { p.cola.sync { t.pantalla?.tFin = tFin } } else { t.pantalla?.tFin = tFin }
        Thread.sleep(forTimeInterval: 0.15)
        if let c = camara { c.cola.sync { c.escritor = nil } }
        if let m = micro { m.cola.sync { m.grabacion = nil } }
        pantalla?.terminar()

        let grupo = DispatchGroup()
        for e in [t.camara, t.pantalla].compactMap({ $0 }) {
            grupo.enter()
            e.cerrar { grupo.leave() }
        }
        t.voz?.wav.cerrar()
        if grupo.wait(timeout: .now() + 15) == .timedOut {
            Salida.error("interno", "los ficheros de vídeo no terminaron de cerrarse en 15 s")
        }

        var pistas: [String: Any] = [:]
        if let e = t.camara {
            if let fallo = e.errorFinal { Salida.log("camara.mov: \(fallo)") }
            if e.fotogramas == 0 { Salida.error("interno", "camara.mov no tiene ningún fotograma") }
            pistas["camara"] = e.resumen()
        }
        if let e = t.pantalla {
            if let fallo = e.errorFinal { Salida.log("pantalla.mov: \(fallo)") }
            if e.fotogramas == 0 { Salida.error("interno", "pantalla.mov no tiene ningún fotograma") }
            var r = e.resumen()
            r["ventana"] = t.nombreVentana ?? ""
            pistas["pantalla"] = r
        }
        if let v = t.voz {
            if v.wav.muestras == 0 { Salida.error("interno", "voz.wav no tiene audio") }
            pistas["voz"] = v.resumen()
        }
        Salida.emitir("parado", ["duracion_s": redondear(tFin - t.t0), "pistas": pistas])
    }

    func salir() {
        if toma != nil { parar() }
        camara?.cerrar()
        micro?.cerrar()
        pantalla?.cerrar()
        exit(0)
    }
}
