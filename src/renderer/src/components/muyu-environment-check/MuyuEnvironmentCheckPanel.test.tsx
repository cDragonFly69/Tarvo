// @vitest-environment happy-dom
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { evaluateMuyuEnvironmentCheck } from '../../../../shared/muyu/environment-check/evaluate-environment-check'
import type { MuyuEnvironmentBackupSummary } from '../../../../shared/muyu/environment-check/environment-check-types'
import { ClaudeReadinessCard } from './ClaudeReadinessCard'
import { diagnosticText } from './environment-report-details'
import { MuyuEnvironmentCheckPanel } from './MuyuEnvironmentCheckPanel'

vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (_key: string, fallback: string) => fallback,
  useIntlLocale: () => 'en-US'
}))
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() }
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

const backups: MuyuEnvironmentBackupSummary[] = [
  {
    itemId: 'timezone',
    backedUpAt: Date.UTC(2026, 11, 17, 8, 30),
    summary: 'Time zone: Asia/Shanghai'
  },
  {
    itemId: 'system-language',
    backedUpAt: Date.UTC(2026, 11, 17, 8, 31),
    summary: 'System language: zh_CN'
  }
]

function stubApi(overrides: Record<string, unknown> = {}) {
  const requests: (string | undefined)[] = []
  vi.stubGlobal('api', {
    environmentCheck: {
      latest: async () => report,
      run: async (id?: string) => {
        requests.push(id ?? 'all')
        return report
      },
      backups: async () => backups,
      restore: async (id?: string) => {
        requests.push(id ?? 'restore-all')
        return {
          report,
          restoredItems: id ? [id] : ['timezone', 'system-language'],
          failures: [],
          backups: id ? backups.filter((backup) => backup.itemId !== id) : [],
          cancelledByUser: false,
          requiresLogoutOrRestart: false
        }
      },
      onChanged: () => () => {},
      onIpStabilityProgress: () => () => {},
      ...overrides
    }
  })
  return requests
}

it('omits addresses, credentials and query strings from diagnostics', () => {
  expect(diagnosticText(report)).not.toMatch(/alice|secret|private|localhost/)
  expect(JSON.parse(diagnosticText(report)).items).toHaveLength(8)
})

it('renders all checks and differentiates a single retry from a full check', async () => {
  const requests = stubApi()
  const ui = render(<MuyuEnvironmentCheckPanel />)
  await waitFor(() => expect(ui.container.querySelectorAll('summary')).toHaveLength(8))
  fireEvent.click(ui.getByRole('button', { name: 'Check again · dns-leak' }))
  const all = ui.getByRole('button', { name: 'Check again' })
  await waitFor(() => expect(all.hasAttribute('disabled')).toBe(false))
  fireEvent.click(all)
  await waitFor(() => expect(requests).toEqual(['dns-leak', 'all']))
})

it('restores one backed-up item and refreshes its backup state', async () => {
  const requests = stubApi()
  const ui = render(<MuyuEnvironmentCheckPanel />)
  await waitFor(() =>
    expect(ui.getByRole('button', { name: 'Restore original · timezone' })).toBeTruthy()
  )
  expect(ui.getByRole('button', { name: 'Restore all ({{count}})' })).toBeTruthy()
  fireEvent.click(ui.getByRole('button', { name: 'Restore original · timezone' }))
  await waitFor(() => expect(requests).toEqual(['timezone']))
  await waitFor(() =>
    expect(ui.queryByRole('button', { name: 'Restore original · timezone' })).toBeNull()
  )
  expect(ui.getByRole('button', { name: 'Restore original · system-language' })).toBeTruthy()
})

it('asks for confirmation before restoring all backed-up items', async () => {
  const requests = stubApi()
  const ui = render(<MuyuEnvironmentCheckPanel />)
  const restoreAll = await waitFor(() =>
    ui.getByRole('button', { name: 'Restore all ({{count}})' })
  )
  fireEvent.click(restoreAll)
  expect(requests).toEqual([])
  expect(ui.getByRole('alertdialog')).toBeTruthy()
  fireEvent.click(ui.getByRole('button', { name: 'Restore now' }))
  await waitFor(() => expect(requests).toEqual(['restore-all']))
  await waitFor(() =>
    expect(ui.queryByRole('button', { name: 'Restore all ({{count}})' })).toBeNull()
  )
})

it('shows loading state and ignores repeat restore clicks while restoring', async () => {
  let resolveRestore!: (value: unknown) => void
  const requests = stubApi({
    restore: (id?: string) => {
      requests.push(id ?? 'restore-all')
      return new Promise((resolve) => {
        resolveRestore = resolve
      })
    }
  })
  const ui = render(<MuyuEnvironmentCheckPanel />)
  const button = await waitFor(() =>
    ui.getByRole('button', { name: 'Restore original · timezone' })
  )
  fireEvent.click(button)
  await waitFor(() => expect(ui.getByRole('button', { name: /Restoring…/ })).toBeTruthy())
  const loadingButton = ui.getByRole('button', { name: /Restoring…/ })
  expect(loadingButton.hasAttribute('disabled')).toBe(true)
  fireEvent.click(loadingButton)
  expect(requests).toEqual(['timezone'])
  resolveRestore({
    report,
    restoredItems: ['timezone'],
    failures: [],
    backups: backups.filter((backup) => backup.itemId !== 'timezone'),
    cancelledByUser: false,
    requiresLogoutOrRestart: false
  })
  await waitFor(() =>
    expect(ui.queryByRole('button', { name: 'Restore original · timezone' })).toBeNull()
  )
})

it('keeps the restore button and shows an error when restore fails', async () => {
  stubApi({
    restore: async () => ({
      report,
      restoredItems: [],
      failures: [{ itemId: 'timezone', message: 'permission denied' }],
      backups,
      cancelledByUser: false,
      requiresLogoutOrRestart: false
    })
  })
  const ui = render(<MuyuEnvironmentCheckPanel />)
  const button = await waitFor(() =>
    ui.getByRole('button', { name: 'Restore original · timezone' })
  )
  fireEvent.click(button)
  await waitFor(() => expect(ui.getByRole('alert').textContent).toContain('permission denied'))
  expect(ui.getByRole('button', { name: 'Restore original · timezone' })).toBeTruthy()
})

it('disables one-click fix while a restore is running', async () => {
  let resolveRestore!: (value: unknown) => void
  const fixableReport = { ...report, hasAutoFixableItems: true }
  stubApi({
    latest: async () => fixableReport,
    restore: () =>
      new Promise((resolve) => {
        resolveRestore = resolve
      })
  })
  const ui = render(<MuyuEnvironmentCheckPanel />)
  const fixButton = await waitFor(() => ui.getByRole('button', { name: 'One-click fix' }))
  expect(fixButton.hasAttribute('disabled')).toBe(false)
  const restoreButton = await waitFor(() =>
    ui.getByRole('button', { name: 'Restore original · timezone' })
  )
  fireEvent.click(restoreButton)
  await waitFor(() => expect(ui.getByRole('button', { name: /Restoring…/ })).toBeTruthy())
  expect(fixButton.hasAttribute('disabled')).toBe(true)
  resolveRestore({
    report: fixableReport,
    restoredItems: ['timezone'],
    failures: [],
    backups: backups.filter((backup) => backup.itemId !== 'timezone'),
    cancelledByUser: false,
    requiresLogoutOrRestart: false
  })
  await waitFor(() => expect(fixButton.hasAttribute('disabled')).toBe(false))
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
