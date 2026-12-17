// @vitest-environment happy-dom
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { evaluateMuyuEnvironmentCheck } from '../../../../shared/muyu/environment-check/evaluate-environment-check'
import { ClaudeReadinessCard } from './ClaudeReadinessCard'
import { diagnosticText } from './environment-report-details'
import { MuyuEnvironmentCheckPanel } from './MuyuEnvironmentCheckPanel'

vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (_key: string, fallback: string) => fallback
}))
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
const report = evaluateMuyuEnvironmentCheck({
  route: {
    kind: 'proxy-setting',
    proxyUrl: 'http://alice:secret@localhost:9999/?key=private',
    takeover: true
  },
  proxyIp: null,
  aiConnectivity: null,
  local: {
    platform: 'linux',
    locationServicesState: 'unavailable',
    regionCode: null,
    systemLanguage: null,
    systemLocale: null,
    timezone: null,
    rawTimezoneName: null,
    utcOffsetMinutes: 0,
    geolocationCoordinates: null,
    geolocationCountryCode: null
  }
})
it('omits addresses, credentials and query strings from diagnostics', () => {
  expect(diagnosticText(report)).not.toMatch(/alice|secret|private|localhost/)
  expect(JSON.parse(diagnosticText(report)).items).toHaveLength(8)
})
it('renders all checks and differentiates a single retry from a full check', async () => {
  const requests: string[] = []
  vi.stubGlobal('api', {
    environmentCheck: {
      latest: async () => report,
      run: async (id?: string) => {
        requests.push(id ?? 'all')
        return report
      },
      onChanged: () => () => {},
      onIpStabilityProgress: () => () => {}
    }
  })
  const ui = render(<MuyuEnvironmentCheckPanel />)
  await waitFor(() => expect(ui.container.querySelectorAll('summary')).toHaveLength(8))
  fireEvent.click(ui.getByRole('button', { name: 'Check again · dns-leak' }))
  const all = ui.getByRole('button', { name: 'Check again' })
  await waitFor(() => expect(all.hasAttribute('disabled')).toBe(false))
  fireEvent.click(all)
  await waitFor(() => expect(requests).toEqual(['dns-leak', 'all']))
})

it('requires confirmation before each paid test and invalidates success when changing models', async () => {
  const requests: unknown[] = []
  vi.stubGlobal('api', {
    environmentCheck: {
      checkClaude: async (model?: string) => {
        requests.push(model)
        return { status: model ? 'ready' : 'signedIn' }
      }
    }
  })
  const ui = render(<ClaudeReadinessCard onClose={() => {}} />)
  fireEvent.click(await ui.findByText('Test reply'))
  fireEvent.click(ui.getByText('Cancel'))
  expect(requests).toEqual([undefined])
  fireEvent.click(ui.getByText('Test reply'))
  fireEvent.click(ui.getByText('Send test'))
  await ui.findByText('Start Claude')
  expect(requests).toEqual([undefined, 'sonnet'])
  fireEvent.change(ui.getByRole('combobox'), { target: { value: 'haiku' } })
  expect(ui.queryByText('Start Claude')).toBeNull()
  expect(requests).toEqual([undefined, 'sonnet'])
})
