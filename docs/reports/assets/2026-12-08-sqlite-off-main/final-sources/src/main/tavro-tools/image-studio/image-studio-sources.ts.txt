import type { CodexRateLimitAccountsState } from '../../../shared/agent-accounts/managed-account-types'
import type { ImageApiProfileRef } from '../../../shared/tavro-tools/image-api-contract'
import type {
  ImageStudioAccount,
  StudioAspectRatio,
  StudioCcSwitchSource,
  StudioImageQuality,
  StudioReferenceImageInput
} from '../../../shared/tavro-tools/image-studio-contract'
import { isAntigravityStudioAccountId } from './antigravity-image-run'
import type { ImageRunResult, runCodexStudioImage } from './codex-image-run'
import { studioAccountIdentity, studioAccountName } from './image-studio-account-identity'
import { studioCodexAccounts, type StudioCodexAccount } from './image-studio-accounts'

export type ImageSourceRunOptions = {
  aspectRatio?: StudioAspectRatio
  quality?: StudioImageQuality
  referenceImages?: readonly StudioReferenceImageInput[]
}

export type ImageSource = {
  name: string
  run: (
    prompt: string,
    signal: AbortSignal,
    options?: ImageSourceRunOptions
  ) => Promise<ImageRunResult>
}

export type ImageStudioPorts = {
  resolveApi?: (ref: ImageApiProfileRef, model?: string) => ImageSource | Promise<ImageSource>
  resolveCcSwitch?: (
    source: StudioCcSwitchSource,
    model?: string
  ) => ImageSource | Promise<ImageSource>
  listAccounts: () => Promise<CodexRateLimitAccountsState>
  listAntigravityAccounts?: () => Promise<ImageStudioAccount[]>
  probe: (account: StudioCodexAccount, cwd: string) => Promise<ImageStudioAccount>
  run: (
    input: Omit<Parameters<typeof runCodexStudioImage>[0], 'settings'>
  ) => Promise<ImageRunResult>
  runAntigravity?: (input: {
    accountId: string
    prompt: string
    model?: string
    aspectRatio?: StudioAspectRatio
    quality?: StudioImageQuality
    referenceImages?: readonly StudioReferenceImageInput[]
    signal: AbortSignal
  }) => Promise<ImageRunResult>
}

export async function resolveStudioAccountSources(
  ports: ImageStudioPorts,
  ids: string[],
  model: string | undefined
): Promise<ImageSource[]> {
  const codexIds = ids.filter((id) => !isAntigravityStudioAccountId(id))
  const agyIds = ids.filter((id) => isAntigravityStudioAccountId(id))
  const [codexState, agyList] = await Promise.all([
    codexIds.length > 0 ? ports.listAccounts() : Promise.resolve(null),
    agyIds.length > 0 && ports.listAntigravityAccounts
      ? ports.listAntigravityAccounts()
      : Promise.resolve([])
  ])
  const codexAccounts = codexState ? studioCodexAccounts(codexState) : []
  const seenCodex = new Set<string>()
  const sources: ImageSource[] = []

  for (const id of ids) {
    if (isAntigravityStudioAccountId(id)) {
      const agy = agyList.find((entry) => entry.id === id)
      if (!agy || !ports.runAntigravity) {
        throw new Error('所选 Antigravity 账号已不可用，请重新选择。')
      }
      const runAntigravity = ports.runAntigravity
      sources.push({
        name: `${agy.name} · Antigravity`,
        run: (prompt, signal, options) =>
          runAntigravity({
            accountId: id,
            prompt,
            model,
            aspectRatio: options?.aspectRatio,
            quality: options?.quality,
            referenceImages: options?.referenceImages,
            signal
          })
      })
      continue
    }
    const account = codexAccounts.find((entry) => entry.id === id)
    if (!account || account.managedHomeRuntime === 'wsl') {
      throw new Error('所选本机 Codex 账号已不可用，请重新选择。')
    }
    const identity = studioAccountIdentity(account)
    if (seenCodex.has(identity)) {
      throw new Error('同一 Codex 账号不能重复加入批次。')
    }
    seenCodex.add(identity)
    sources.push({
      name: studioAccountName(account),
      run: (prompt, signal, options) => {
        const ratioHint = options?.aspectRatio ? `\nAspect ratio: ${options.aspectRatio}` : ''
        const qualityHint = options?.quality === 'hd' ? '\nHigh detail and crisp quality.' : ''
        return ports.run({
          account,
          prompt: `${prompt}${ratioHint}${qualityHint}`,
          signal,
          model
        })
      }
    })
  }
  return sources
}
