/// Bundle ids of the apps whose computer-use sidecar may drive this helper.
public enum TrustedTavroApplication {
    public static func isTrusted(bundleId: String) -> Bool {
        bundleId == "com.stablyai.tavro" ||
            bundleId == "com.stablyai.tavro.dev" ||
            bundleId.hasPrefix("com.stablyai.tavro.dev.") ||
            bundleId == "com.github.Electron"
    }
}
