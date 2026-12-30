@testable import TavroComputerUseMacOSCore
import XCTest

final class TrustedTavroApplicationTests: XCTestCase {
    func testTavroProductionAndDevelopmentBundlesCanUseTheComputerUseSidecar() {
        XCTAssertTrue(TrustedTavroApplication.isTrusted(bundleId: "com.stablyai.tavro"))
        XCTAssertTrue(TrustedTavroApplication.isTrusted(bundleId: "com.stablyai.tavro.dev"))
        XCTAssertTrue(TrustedTavroApplication.isTrusted(bundleId: "com.stablyai.tavro.dev.worktree"))
    }

    func testOrcaCannotDriveTheTavroSidecar() {
        XCTAssertFalse(TrustedTavroApplication.isTrusted(bundleId: "com.stablyai.orca"))
        XCTAssertFalse(TrustedTavroApplication.isTrusted(bundleId: "com.stablyai.orca.dev"))
    }

    func testUnrelatedApplicationsRemainUntrusted() {
        XCTAssertFalse(TrustedTavroApplication.isTrusted(bundleId: "com.example.other-app"))
    }
}
