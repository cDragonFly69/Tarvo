import type { Store } from '../../persistence/loading-store/store'
import type { TavroRuntimeService } from '../../runtime/tavro-runtime'
import {
  SkillDiscoveryTargetSchema,
  type SkillDiscoveryResult,
  type SkillDiscoveryTarget
} from '../../../shared/skills/discovery/skills'
import {
  BundledSkillAutoUpdateRequestSchema,
  LocalBundledSkillExecuteRequestSchema,
  LocalBundledSkillPlanRequestSchema,
  type BundledSkillInstallResult,
  type BundledSkillPlan
} from '../../../shared/skills/bundled/bundled-skill-plan'
import {
  discoverSkillsOnTarget,
  resolveSkillDiscoveryTarget
} from '../../skills/discovery/skill-discovery-target'
import { unavailableWhileWslDistroStopped } from '../../skills/discovery/skill-discovery-stopped-wsl-roots'
import { runAsWslUserAct, wslDistroForPath } from '../../wsl/filesystem/wsl-unc-access-gate'
import { registerSkillCloudIpcHandlers } from './skill-cloud-ipc-handlers'
import { handleMainWindowSkillIpc } from './skill-ipc-main-window'
import type { SkillStatsSnapshot } from '../../../shared/skill-stats/skill-stats-types'
import { getSkillUsageStats } from '../../skill-stats/skill-stats-service'

export function registerSkillsHandlers(store: Store, runtime?: TavroRuntimeService): void {
  const discoverResolved = async (
    resolvedTarget: Awaited<ReturnType<typeof resolveSkillDiscoveryTarget>>,
    refresh: boolean,
    readStoppedWslRootsFor?: 'all' | readonly string[]
  ): Promise<SkillDiscoveryResult> =>
    discoverSkillsOnTarget(resolvedTarget, store.getRepos(), {
      providerRootOverrides: await runtime?.resolveSkillDiscoveryProviderRoots(resolvedTarget),
      refresh,
      ...(readStoppedWslRootsFor ? { readStoppedWslRootsFor } : {})
    })
  // Passive UI mounts discovery, so it must not start a stopped WSL distro.
  const discover = async (target?: SkillDiscoveryTarget): Promise<SkillDiscoveryResult> => {
    const parsedTarget = target ? SkillDiscoveryTargetSchema.parse(target) : undefined
    return unavailableWhileWslDistroStopped(
      async () =>
        discoverResolved(
          await resolveSkillDiscoveryTarget(parsedTarget, { refuseStoppedWslDistro: true }),
          parsedTarget?.refresh === true
        ),
      parsedTarget?.sourceKinds
    )
  }
  // Share is a click on named skills: it may start their distro, as any user act may.
  const discoverForUserAct = async (
    target?: SkillDiscoveryTarget,
    skillDirectories?: readonly string[]
  ): Promise<SkillDiscoveryResult> => {
    const parsedTarget = target ? SkillDiscoveryTargetSchema.parse(target) : undefined
    const resolvedTarget = await resolveSkillDiscoveryTarget(parsedTarget)
    const distro =
      resolvedTarget.kind === 'wsl'
        ? resolvedTarget.distro
        : resolvedTarget.cwd
          ? wslDistroForPath(resolvedTarget.cwd)
          : null
    return runAsWslUserAct(distro, () =>
      // Only the chosen skills' roots may start a stopped distro; without folders, any may.
      discoverResolved(resolvedTarget, parsedTarget?.refresh === true, skillDirectories ?? 'all')
    )
  }

  handleMainWindowSkillIpc(
    'skills:discover',
    async (_event, target?: SkillDiscoveryTarget): Promise<SkillDiscoveryResult> => discover(target)
  )
  handleMainWindowSkillIpc(
    'skills:getUsageStats',
    async (_event, options?: { forceRefresh?: boolean }): Promise<SkillStatsSnapshot> =>
      getSkillUsageStats({
        forceRefresh: options?.forceRefresh === true,
        repos: store.getRepos()
      })
  )

  if (!runtime) {
    return
  }
  registerSkillCloudIpcHandlers(runtime, discoverForUserAct)

  // Local host only; paired hosts plan Tavro's skills over RPC.
  handleMainWindowSkillIpc(
    'skills:bundledPlan',
    async (_event, value: unknown): Promise<BundledSkillPlan> =>
      runtime.planLocalBundledSkills(LocalBundledSkillPlanRequestSchema.parse(value ?? {}))
  )
  handleMainWindowSkillIpc(
    'skills:bundledExecute',
    async (_event, value: unknown): Promise<BundledSkillInstallResult> =>
      runtime.executeLocalBundledSkills(LocalBundledSkillExecuteRequestSchema.parse(value))
  )
  handleMainWindowSkillIpc(
    'skills:bundledAutoUpdate',
    async (_event, value: unknown): Promise<BundledSkillInstallResult> =>
      runtime.autoUpdateLocalBundledSkills(BundledSkillAutoUpdateRequestSchema.parse(value))
  )
}
