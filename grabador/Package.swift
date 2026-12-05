// swift-tools-version:6.0
import PackageDescription

let package = Package(
    name: "claqueta-grabador",
    platforms: [.macOS(.v14)],
    targets: [
        .executableTarget(
            name: "claqueta-grabador",
            path: "Sources/claqueta-grabador",
            linkerSettings: [
                // Incrusta Info.plist en el binario (sección __TEXT,__info_plist) para que
                // macOS tenga los textos de permiso de cámara y micrófono aunque el proceso
                // responsable sea el propio grabador. Ruta relativa: compilar desde grabador/.
                .unsafeFlags([
                    "-Xlinker", "-sectcreate",
                    "-Xlinker", "__TEXT",
                    "-Xlinker", "__info_plist",
                    "-Xlinker", "Info.plist",
                ])
            ]
        )
    ]
)
