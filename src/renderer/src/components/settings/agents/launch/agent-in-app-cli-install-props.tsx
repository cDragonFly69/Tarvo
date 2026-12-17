import type { ReactNode } from 'react'
import { AgentInAppCliInstallControl } from '@/components/agent-cli-install/AgentInAppCliInstallControl'
import { isProxyCliInstallAgent } from '../../../../../../shared/network/proxy-cli-install'
import {
  installProxyCli,
  useProxyCliInstallApiAvailable
} from '@/lib/agent-cli-install/proxy-cli-install-store'

export function useLocalInAppCliInstall(): boolean {
  return useProxyCliInstallApiAvailable()
}

export function localInAppCliInstallRowProps(options: {
  available: boolean
  local: boolean
  isDetected: boolean
  agent: string
}): { cliInstall?: ReactNode; onInstallInApp?: () => void } {
  const { available, local, isDetected, agent } = options
  if (!available || !local || isDetected || !isProxyCliInstallAgent(agent)) {
    return {}
  }
  return {
    cliInstall: <AgentInAppCliInstallControl agent={agent} />,
    onInstallInApp: () => void installProxyCli(agent)
  }
}
