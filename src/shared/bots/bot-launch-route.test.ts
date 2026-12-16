import { describe, expect, it } from 'vitest'
import { BotSchema, normalizePersistedBots } from '../bot-types'
import { applyBotUpdates, BotUpdate } from '../rpc-contract/bots-params'
import { botAutomationSetup, sameBotAgentSetup } from './bot-agent-setup'
import {
  BotLaunchSchema,
  botHomeModelSelection,
  botLaunchForModel,
  botLaunchSeedOptions,
  botLaunchWithPicks
} from './bot-launch'
import type { CcSwitchRoute } from '../cc-switch/cc-switch-types'
import { assertBotConfiguration } from './bot-configuration'

const route: CcSwitchRoute = {
  app: 'codex',
  providerId: `ccs-${'a'.repeat(64)}`,
  model: 'custom-model',
  effort: 'high'
}
const launch = { model: route.model, ccSwitch: route }
const bot = BotSchema.parse({
  id: 'employee',
  name: 'Reviewer',
  hostId: 'local',
  folder: 'reviewer',
  folderWorkspaceId: 'workspace',
  agent: 'codex',
  avatar: null,
  paused: false,
  members: [],
  slack: null,
  linear: null,
  github: null,
  chatSessionId: null,
  createdAt: 1,
  updatedAt: 1,
  launch,
  notifications: { needsPermission: true, taskComplete: true, couldNotFinish: true }
})

describe('a bot’s saved API source', () => {
  it('retains a Gemini model on its Claude executor and preserves work hours after reload', () => {
    const selected = applyBotUpdates(bot, {
      agent: 'claude',
      launch: {
        model: 'gemini-4-neon',
        ccSwitch: { app: 'claude', providerId: route.providerId, model: 'gemini-4-neon' }
      },
      workHours: {
        timeZone: 'Asia/Shanghai',
        windows: [{ weekdays: [2], startMinute: 540, endMinute: 1080 }]
      }
    })
    const [loaded] = normalizePersistedBots(JSON.parse(JSON.stringify([selected])))
    expect(loaded.agent).toBe('claude')
    expect(loaded.launch).toEqual({
      model: 'gemini-4-neon',
      ccSwitch: { app: 'claude', providerId: route.providerId, model: 'gemini-4-neon' }
    })
    expect(loaded.workHours).toEqual({
      timeZone: 'Asia/Shanghai',
      windows: [{ weekdays: [2], startMinute: 540, endMinute: 1080 }]
    })
    expect(botLaunchSeedOptions(loaded.launch)).toEqual({ model: 'gemini-4-neon' })
  })
  it('preserves an unreadable bot across reloads and refuses execution until explicitly repaired', () => {
    const damaged = {
      ...bot,
      launch: { ...launch, ccSwitch: { ...route, app: 'claude' } },
      workHours: { timeZone: 'Invalid/Zone', windows: [] }
    }
    const [recovered] = normalizePersistedBots([damaged])
    expect(recovered).toMatchObject({
      id: bot.id,
      folder: bot.folder,
      paused: true,
      configurationProblems: { launch: true, workHours: true }
    })
    expect(recovered.launch).toBeUndefined()
    expect(recovered.workHours).toBeUndefined()
    const [reloaded] = normalizePersistedBots(JSON.parse(JSON.stringify([recovered])))
    expect(reloaded).toEqual(recovered)
    expect(() => assertBotConfiguration(reloaded)).toThrow('Repair')
    expect(() => applyBotUpdates(reloaded, { paused: false })).toThrow('Repair')
    const partial = applyBotUpdates(reloaded, { launch })
    expect(partial.configurationProblems).toEqual({ workHours: true })
    expect(() => applyBotUpdates(partial, { paused: false })).toThrow('Repair')
    const repaired = applyBotUpdates(partial, { workHours: null })
    expect(repaired.configurationProblems).toBeUndefined()
    expect(repaired.paused).toBe(true)
    expect(applyBotUpdates(repaired, { paused: false }).paused).toBe(false)
    expect(() => assertBotConfiguration(repaired)).not.toThrow()
  })

  it('round-trips the source and work hours without adopting another chat’s defaults', () => {
    const hours = {
      timeZone: 'Asia/Shanghai',
      windows: [{ weekdays: [2, 3, 4, 5, 6], startMinute: 540, endMinute: 1080 }]
    }
    const updated = applyBotUpdates(
      bot,
      BotUpdate.parse({ botId: bot.id, updates: { workHours: hours } }).updates
    )
    const restored = BotSchema.parse(JSON.parse(JSON.stringify(updated)))
    expect(restored.launch).toEqual(launch)
    expect(restored.workHours).toEqual(hours)
    expect(botLaunchSeedOptions(restored.launch)).toEqual({ model: 'custom-model', effort: 'high' })
    expect(
      botLaunchWithPicks(restored.launch, [
        { modelId: 'another-model', optionId: 'model', value: 'another-model' }
      ])
    ).toEqual(launch)
    expect(applyBotUpdates(restored, { permissionMode: 'ask' }).launch).toEqual(launch)
    expect(applyBotUpdates(restored, { workHours: null }).workHours).toBeUndefined()
    expect(applyBotUpdates(restored, { agent: 'claude' }).launch).toBeUndefined()
    expect(applyBotUpdates(restored, { launch: null }).launch).toBeUndefined()
  })

  it('refuses contradictory or credential-bearing routes instead of falling back to a default account', () => {
    expect(BotLaunchSchema.safeParse({ ...launch, model: 'wrong-model' }).success).toBe(false)
    expect(BotLaunchSchema.safeParse({ ...launch, options: { effort: 'low' } }).success).toBe(false)
    expect(
      BotLaunchSchema.safeParse({ ccSwitch: { ...route, apiKey: 'must-not-persist' } }).success
    ).toBe(false)
    expect(() => applyBotUpdates(bot, { agent: 'claude', launch })).toThrow('another bot agent')
    expect(() =>
      botAutomationSetup({ runsIn: 'new', agentSetup: { agent: 'claude', launch } }, bot)
    ).toThrow('invalid')
    expect(
      sameBotAgentSetup(
        { agent: 'codex', launch },
        {
          agent: 'codex',
          launch: {
            model: route.model,
            ccSwitch: {
              effort: 'high',
              model: route.model,
              providerId: route.providerId,
              app: 'codex'
            }
          }
        }
      )
    ).toBe(true)
  })
})

describe('a bot model pick syncs with its Home Chat route', () => {
  it('keeps same-model options, replaces provider and drops stale effort on model change', () => {
    expect(
      botLaunchForModel(
        { model: route.model, options: { fastMode: 'true' }, ccSwitch: route },
        'codex',
        route.model,
        route.providerId,
        'low'
      )
    ).toEqual({
      model: route.model,
      options: { fastMode: 'true' },
      ccSwitch: { ...route, effort: 'low' }
    })
    const nextProvider = `ccs-${'b'.repeat(64)}`
    expect(
      botLaunchForModel(
        { model: route.model, options: { fastMode: 'true' }, ccSwitch: route },
        'codex',
        'other-model',
        nextProvider,
        'medium'
      )
    ).toEqual({
      model: 'other-model',
      ccSwitch: { app: 'codex', providerId: nextProvider, model: 'other-model', effort: 'medium' }
    })
  })

  it('keeps native Antigravity accounts out of ccSwitch routes while other clients route them', () => {
    expect(
      botLaunchForModel(
        undefined,
        'antigravity',
        'gemini-4-neon',
        'antigravity-account:acct-1',
        'medium'
      )
    ).toEqual({ model: 'gemini-4-neon', options: { effort: 'medium' } })
    expect(
      botLaunchForModel(
        undefined,
        'claude',
        'gemini-4-neon',
        'antigravity-account:acct-1',
        'medium'
      )
    ).toEqual({
      model: 'gemini-4-neon',
      ccSwitch: {
        app: 'claude',
        providerId: 'antigravity-account:acct-1',
        model: 'gemini-4-neon',
        effort: 'medium'
      }
    })
  })

  it('maps a saved launch onto the Home Chat selection, including default effort reset', () => {
    expect(botHomeModelSelection('session-1', launch)).toEqual({
      sessionId: 'session-1',
      route,
      modelPicked: true
    })
    expect(
      botHomeModelSelection('session-1', {
        model: 'gpt-6.1-sol',
        options: { effort: 'high' }
      })
    ).toEqual({
      sessionId: 'session-1',
      route: null,
      nativeModel: 'gpt-6.1-sol',
      nativeEffort: 'high',
      modelPicked: true
    })
    expect(botHomeModelSelection('session-1', { model: 'gpt-6.1-sol' })).toEqual({
      sessionId: 'session-1',
      route: null,
      nativeModel: 'gpt-6.1-sol',
      nativeEffort: 'default',
      modelPicked: true
    })
    expect(botHomeModelSelection('session-1', {})).toBeUndefined()
  })
})
