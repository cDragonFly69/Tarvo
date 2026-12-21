import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { AGY_FILE_SESSION_FLAG, agyTokenFile } from '../../../antigravity/native-credential-slot'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AntigravityAccountService } from '../../../antigravity/native-account-service'
import { readAntigravityCredentialFile } from '../../../antigravity/native-file-credentials'
import { stageCredentialFile } from '../../../credentials/credential-file-io'
import { scrubAgyTavroHomeEnvironment } from '../../../antigravity/antigravity-agy-tavro-home-environment'
import {
  fetchAntigravityRateLimits,
  type FetchAntigravityRateLimitsOptions
} from './antigravity-usage-fetcher'
import type { ProviderRateLimits } from '../../../../shared/agent-usage/rate-limits/rate-limit-types'

// The isolated file-store launch is verified against this official CLI release.
const ISOLATED_ACCOUNT_MINIMUM_VERSION = '1.5.24'
const ACCOUNT_DATA_DIRECTORY = 'antigravity-cli'

export async function fetchSavedAntigravityAccountUsage(
  accounts: AntigravityAccountService,
  accountId: string,
  options: FetchAntigravityRateLimitsOptions
): Promise<ProviderRateLimits> {
  return accounts.withSavedAccountCredential(accountId, options.signal, async (credential) => {
    const directory = await mkdtemp(join(tmpdir(), 'tavro-antigravity-quota-'))
    const data = join(directory, ACCOUNT_DATA_DIRECTORY)
    const tokenPath = join(data, agyTokenFile(credential.unified ? 'unified' : 'legacy'))
    try {
      await stageCredentialFile(tokenPath, credential.contents, {
        createDirectory: true,
        requirePrivateWindowsFile: true
      })
      if (credential.unified) {
        await writeFile(join(data, AGY_FILE_SESSION_FLAG), '', { flag: 'wx', mode: 0o600 })
      }
      options.signal.throwIfAborted()
      const env = Object.fromEntries(
        Object.entries(options.launch.env).filter(
          (entry): entry is [string, string] => entry[1] !== undefined
        )
      )
      const removed = scrubAgyTavroHomeEnvironment(env, {}, undefined, options.platform)
      for (const key of Object.keys(env)) {
        if (key.toUpperCase() === 'AGY_CLI_FORCE_FILE_TOKEN_STORAGE') {
          delete env[key]
        }
      }
      env.AGY_CLI_FORCE_FILE_TOKEN_STORAGE = '1'
      const value = await fetchAntigravityRateLimits({
        ...options,
        launch: {
          ...options.launch,
          accountId,
          authConfigured: true,
          minimumVersion: ISOLATED_ACCOUNT_MINIMUM_VERSION,
          args: ['--gemini_dir', directory, '--app_data_dir', ACCOUNT_DATA_DIRECTORY],
          env,
          envToDelete: [...(options.launch.envToDelete ?? []), ...removed].filter(
            (key) => key !== 'AGY_CLI_FORCE_FILE_TOKEN_STORAGE'
          )
        }
      })
      options.signal.throwIfAborted()
      const contents = await readAntigravityCredentialFile(tokenPath)
      if (contents === null) {
        throw new Error('The isolated Antigravity credential disappeared during quota refresh.')
      }
      return { value, contents }
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })
}
