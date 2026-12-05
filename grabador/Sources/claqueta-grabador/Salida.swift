import Foundation
@preconcurrency import CoreMedia

/// Salida estándar: SOLO líneas JSON, una por suceso. Salida de error: mensajes humanos.
enum Salida {
    private static let cerrojo = NSLock()

    static func emitir(_ ev: String, _ campos: [String: Any] = [:]) {
        var texto = "{\"ev\":\"\(ev)\""
        if !campos.isEmpty {
            guard let datos = try? JSONSerialization.data(
                    withJSONObject: campos, options: [.sortedKeys, .withoutEscapingSlashes]),
                  let resto = String(data: datos, encoding: .utf8) else {
                log("no se pudo serializar el suceso \(ev)")
                return
            }
            texto += "," + resto.dropFirst()
        } else {
            texto += "}"
        }
        texto += "\n"
        let bytes = Array(texto.utf8)
        cerrojo.lock()
        defer { cerrojo.unlock() }
        var escrito = 0
        while escrito < bytes.count {
            let n = bytes.withUnsafeBytes { write(1, $0.baseAddress! + escrito, bytes.count - escrito) }
            if n <= 0 {
                if errno == EINTR { continue }
                break
            }
            escrito += n
        }
    }

    static func error(_ codigo: String, _ mensaje: String) {
        log("ERROR [\(codigo)] \(mensaje)")
        emitir("error", ["codigo": codigo, "mensaje": mensaje])
    }

    static func log(_ texto: String) {
        FileHandle.standardError.write(Data(("[grabador] " + texto + "\n").utf8))
    }
}

struct ErrorGrabador: Error {
    let codigo: String
    let mensaje: String
    init(_ codigo: String, _ mensaje: String) {
        self.codigo = codigo
        self.mensaje = mensaje
    }
}

final class Caja<T>: @unchecked Sendable {
    var valor: T
    init(_ valor: T) { self.valor = valor }
}

/// Reloj común de todas las pistas: el del host (mach_absolute_time).
enum Reloj {
    static func ahora() -> CMTime { CMClockGetTime(CMClockGetHostTimeClock()) }

    /// Convierte una marca de tiempo del reloj de una sesión de captura al reloj del host.
    static func aHost(_ t: CMTime, desde reloj: CMClock?) -> CMTime {
        guard let reloj else { return t }
        return CMSyncConvertTime(t, from: reloj, to: CMClockGetHostTimeClock())
    }
}

/// Número con decimales fijos para el JSON (NSDecimalNumber evita colas como 3.0510000000000002).
func redondear(_ x: Double, _ decimales: Int = 3) -> NSDecimalNumber {
    guard x.isFinite else { return 0 }
    let n = NSDecimalNumber(string: String(format: "%.\(decimales)f", locale: Locale(identifier: "en_US_POSIX"), x))
    return n == NSDecimalNumber.notANumber || n.doubleValue == 0 ? 0 : n
}

func cuatroCC(_ codigo: UInt32) -> String {
    let b = [24, 16, 8, 0].map { UInt8((codigo >> $0) & 0xFF) }
    if b.allSatisfy({ $0 >= 32 && $0 < 127 }) {
        return String(bytes: b, encoding: .ascii) ?? String(codigo)
    }
    return String(codigo)
}

func entorno(_ nombre: String) -> Double? {
    guard let v = ProcessInfo.processInfo.environment[nombre] else { return nil }
    return Double(v)
}
