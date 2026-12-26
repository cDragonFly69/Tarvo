import { expect, it } from 'vitest'
import { AcpStructuredOptions } from '../options/acp-structured-options'
import { applyAcpMessageOptions } from './acp-message-execution-options'

it('skips redundant set_config_option RPCs when a new session already matches requested defaults', async () => {
  const options = new AcpStructuredOptions({ fastConfigId: 'fast_mode' })
  options.adoptSession(
    {
      configOptions: [
        {
          id: 'model',
          name: 'Model',
          category: 'model',
          type: 'select',
          currentValue: 'gemini-3-pro',
          options: [
            { value: 'gemini-3-pro', name: 'Gemini 3 Pro' },
            { value: 'gemini-3-flash', name: 'Gemini 3 Flash' }
          ]
        },
        {
          id: 'thought_level',
          name: 'Reasoning',
          category: 'thought_level',
          type: 'select',
          currentValue: 'high',
          options: [
            { value: 'low', name: 'Low' },
            { value: 'high', name: 'High' }
          ]
        },
        {
          id: 'fast_mode',
          name: 'Fast',
          type: 'select',
          currentValue: 'false',
          options: [
            { value: 'false', name: 'Off' },
            { value: 'true', name: 'On' }
          ]
        }
      ]
    },
    'new'
  )

  const calls: string[] = []
  await applyAcpMessageOptions(
    {
      options,
      spec: { agent: 'antigravity', dialect: { fastConfigId: 'fast_mode' } }
    } as never,
    {
      model: 'gemini-3-pro',
      effort: 'high',
      fastMode: 'false'
    },
    async (key, value) => {
      calls.push(`${key}=${value}`)
    },
    () => true
  )
  expect(calls).toEqual([])

  // A non-matching option still issues its RPC.
  await applyAcpMessageOptions(
    {
      options,
      spec: { agent: 'antigravity', dialect: { fastConfigId: 'fast_mode' } }
    } as never,
    {
      model: 'gemini-3-flash',
      effort: 'low',
      fastMode: 'true'
    },
    async (key, value) => {
      calls.push(`${key}=${value}`)
    },
    () => true
  )
  expect(calls).toEqual(['model=gemini-3-flash', 'effort=low', 'fastMode=true'])
})
