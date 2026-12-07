import {
  AgentEnvironmentParams,
  AgentEnvironmentApplyParams,
  AgentEnvironmentRestoreParams,
  AgentEnvironmentOpenSettingsParams
} from '../../../../../shared/rpc-contract/host-management/agent-environment-params'
import { getAgentEnvironmentService } from '../../../../agent-environment/agent-environment-service'
import { openAgentEnvironmentSettings } from '../../../../agent-environment/agent-environment-settings'
import { defineMethod } from '../../core'

export const AGENT_ENVIRONMENT_METHODS = [
  defineMethod({
    name: 'agentEnvironment.openSettings',
    permission: 'host-admin',
    params: AgentEnvironmentOpenSettingsParams,
    handler: ({ section }) => openAgentEnvironmentSettings(section)
  }),
  defineMethod({
    name: 'agentEnvironment.status',
    permission: 'workspace',
    params: AgentEnvironmentParams,
    handler: ({ agent }) => getAgentEnvironmentService().status(agent)
  }),
  defineMethod({
    name: 'agentEnvironment.check',
    permission: 'workspace',
    params: AgentEnvironmentParams,
    handler: ({ agent }) => getAgentEnvironmentService().check(agent)
  }),
  defineMethod({
    name: 'agentEnvironment.apply',
    permission: 'host-admin',
    params: AgentEnvironmentApplyParams,
    handler: ({ agent, reportId }) => getAgentEnvironmentService().apply(agent, reportId)
  }),
  defineMethod({
    name: 'agentEnvironment.restore',
    permission: 'host-admin',
    params: AgentEnvironmentRestoreParams,
    handler: ({ agent, id }) => getAgentEnvironmentService().restore(agent, id)
  })
] as const
