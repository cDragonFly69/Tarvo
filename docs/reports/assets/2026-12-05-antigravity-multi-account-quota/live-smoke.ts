import { app } from 'electron'
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { setAppEnvironment } from '../../../../src/shared/app-lifecycle/app-environment'
import { setSecretStore } from '../../../../src/shared/secure-storage/secret-store'
import { ElectronSecretStore } from '../../../../src/main/host/electron-secret-store'
import { createEncryptedAntigravityAccountStore } from '../../../../src/main/antigravity/native-account-store'
import { createAntigravityHostCredentialBackend } from '../../../../src/main/antigravity/native-credential-backend'
import { AntigravityAccountService } from '../../../../src/main/antigravity/native-account-service'
import { fetchSavedAntigravityAccountUsage } from '../../../../src/main/rate-limits/providers/antigravity/antigravity-saved-account-usage'
import { getPreReadyMacAppName } from '../../../../src/main/startup/profile-startup/dev-instance-identity'

const [output, command, vaultPath] = process.argv.slice(2)
if (!output || !command || !vaultPath) {
  throw new Error('Expected receipt path, agy executable and encrypted vault path')
}
app.setName(getPreReadyMacAppName({ isDev: false }, process.platform) ?? 'Tavro')
app.setActivationPolicy?.('prohibited')
const controller = new AbortController()
const timer = setTimeout(() => controller.abort(), 90_000)
const receipt: Record<string, unknown> = {
  startedAt: new Date().toISOString(),
  realCli: true,
  vaultWritten: false
}
let stage = 'startup'

async function main() {
  const profile = await mkdtemp(join(tmpdir(), 'tavro-quota-smoke-'))
  app.setPath('userData', profile)
  const tempBefore = new Set(await readdir(tmpdir()))
  try {
    await app.whenReady()
    setAppEnvironment({
      getPath: (name) =>
        name === 'home' ? homedir() : name === 'exe' ? process.execPath : profile,
      getAppPath: () => process.cwd(),
      getVersion: () => 'quota-smoke',
      isPackaged: () => false,
      onWillQuit: () => {},
      exit: (code) => app.exit(code),
      getAppMetrics: () => []
    })
    setSecretStore(new ElectronSecretStore())
    // Actual account data stays in memory; the probe never updates the user's vault or native login.
    stage = 'read-encrypted-vault'
    let vault = await createEncryptedAntigravityAccountStore(vaultPath).read()
    stage = 'read-native-identity'
    const backend = createAntigravityHostCredentialBackend(homedir())
    const nativeBefore = await backend.read()
    const service = new AntigravityAccountService(
      {
        read: async () => structuredClone(vault),
        write: async (next) => {
          vault = structuredClone(next)
        }
      },
      {
        read: () => backend.read(),
        write: async () => {
          throw new Error('Native login writes are forbidden during this probe')
        }
      }
    )
    const before = await service.listAccounts()
    const rows: Record<string, unknown>[] = []
    stage = 'query-account-quotas'
    for (let index = 0; index < before.accounts.length; index++) {
      const account = before.accounts[index]
      const started = Date.now()
      const reading = await fetchSavedAntigravityAccountUsage(service, account.id, {
        launch: { command, env: { ...process.env }, authConfigured: true },
        signal: controller.signal,
        resolveCwd: () => profile
      })
      rows.push({
        account: `account-${index + 1}`,
        active: account.id === before.activeAccountId,
        status: reading.status,
        elapsedMs: Date.now() - started,
        failureKind: reading.usageMetadata?.failureKind ?? null,
        windows:
          reading.buckets?.map(({ name, usedPercent, windowMinutes }) => ({
            name,
            usedPercent,
            windowMinutes
          })) ?? []
      })
    }
    const after = await service.listAccounts()
    const nativeAfter = await backend.read()
    receipt.accounts = rows
    receipt.selectionUnchanged =
      before.selectedAccountId === after.selectedAccountId &&
      before.activeAccountId === after.activeAccountId
    receipt.nativeCredentialUnchanged = nativeBefore?.contents === nativeAfter?.contents
    receipt.passed =
      rows.length >= 2 &&
      rows.every((row) => row.status === 'ok') &&
      receipt.selectionUnchanged &&
      receipt.nativeCredentialUnchanged
  } catch (error) {
    receipt.passed = false
    receipt.failedStage = stage
    receipt.errorType = error instanceof Error ? error.name : 'unknown'
    // Exception text may contain provider diagnostics; keep credentials out of the receipt.
  } finally {
    controller.abort()
    clearTimeout(timer)
    receipt.quotaDirectoriesCleaned = (await readdir(tmpdir())).every(
      (name) => !name.startsWith('tavro-antigravity-quota-') || tempBefore.has(name)
    )
    await rm(profile, { recursive: true, force: true })
    await writeFile(output, `${JSON.stringify(receipt, null, 2)}\n`)
    console.log(JSON.stringify(receipt))
    app.exit(receipt.passed ? 0 : 1)
  }
}
void main()
