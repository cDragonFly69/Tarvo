import { evaluateMuyuEnvironmentCheck } from '../../../../shared/muyu/environment-check/evaluate-environment-check'
import type { MuyuEnvironmentBackupSummary } from '../../../../shared/muyu/environment-check/environment-check-types'
import { defineFixture } from '../../component-fixtures/component-fixture'
import { MuyuEnvironmentCheckPanel } from './MuyuEnvironmentCheckPanel'

const report = evaluateMuyuEnvironmentCheck({
  checkedAt: Date.UTC(2026, 11, 17, 8, 30),
  route: { kind: 'proxy-setting', proxyUrl: 'http://127.0.0.1:7890', takeover: true },
  proxyIp: {
    ip: '203.0.113.42',
    countryCode: 'US',
    countryName: 'United States',
    region: 'California',
    city: 'Los Angeles',
    timezone: 'America/Los_Angeles',
    utcOffsetMinutes: -480,
    languages: ['en-US'],
    isp: 'Example ISP',
    hostingKind: 'isp',
    coordinates: null
  },
  ipStability: null,
  dnsLeak: {
    mode: 'muyu-doh',
    dohCountryCode: 'US',
    resolvers: [
      { ip: '198.51.100.2', countryCode: 'US', countryName: 'United States', isp: 'Example DNS' }
    ]
  },
  local: {
    platform: 'darwin',
    locationServicesState: 'disabled',
    timezone: 'America/Los_Angeles',
    rawTimezoneName: 'America/Los_Angeles',
    utcOffsetMinutes: -480,
    regionCode: 'US',
    geolocationCountryCode: null,
    geolocationCoordinates: null,
    systemLanguage: 'en-US',
    systemLocale: 'en_US'
  },
  aiConnectivity: {
    endpoints: [
      {
        id: 'claude',
        label: 'Claude',
        host: 'api.anthropic.com',
        status: 'reachable',
        latencyMs: 128,
        httpStatus: 401
      },
      {
        id: 'codex',
        label: 'Codex',
        host: 'api.openai.com',
        status: 'reachable',
        latencyMs: 96,
        httpStatus: 401
      },
      {
        id: 'antigravity',
        label: 'Antigravity',
        host: 'antigravity.example',
        status: 'reachable',
        latencyMs: 140,
        httpStatus: 401
      },
      {
        id: 'grok',
        label: 'Grok',
        host: 'api.x.ai',
        status: 'reachable',
        latencyMs: 112,
        httpStatus: 401
      },
      {
        id: 'cursor',
        label: 'Cursor',
        host: 'api2.cursor.sh',
        status: 'reachable',
        latencyMs: 120,
        httpStatus: 401
      }
    ],
    clockSkewMs: 12
  }
})

const backups: MuyuEnvironmentBackupSummary[] = [
  {
    itemId: 'timezone',
    backedUpAt: Date.UTC(2026, 11, 17, 8, 20),
    summary: 'Time zone: Asia/Shanghai'
  },
  {
    itemId: 'location-match',
    backedUpAt: Date.UTC(2026, 11, 17, 8, 20),
    summary: 'Region locale: zh_CN · Region country: CN'
  },
  {
    itemId: 'system-language',
    backedUpAt: Date.UTC(2026, 11, 17, 8, 20),
    summary: 'Preferred languages: zh-Hans-CN'
  }
]

function setupEnvironmentApi(): void {
  Reflect.set(window.api, 'environmentCheck', {
    run: async () => report,
    latest: async () => report,
    backups: async () => backups,
    fix: async () => ({
      report,
      fixedItems: [],
      manualItems: [],
      backups,
      cancelledByUser: false,
      requiresLogoutOrRestart: false
    }),
    restore: async () => ({
      report,
      restoredItems: [],
      failures: [],
      backups,
      cancelledByUser: false,
      requiresLogoutOrRestart: false
    }),
    confirm: async () => true,
    isConfirmed: async () => true,
    openSystemPane: async () => true,
    startupState: async () => ({ confirmedAt: Date.now(), skipNextLaunch: false }),
    setSkipNextLaunch: async () => {},
    ipStability: async () => report.ipStability,
    ipStabilityTest: async () => null,
    cancelIpStabilityTest: async () => {},
    resetIpStability: async () => {},
    onChanged: () => () => {},
    onIpStabilityProgress: () => () => {}
  })
}

function Harness(): React.JSX.Element {
  return (
    <div className="bg-background p-4 text-foreground">
      <div className="w-[560px] rounded-xl border border-border bg-popover p-4 shadow-floating">
        <MuyuEnvironmentCheckPanel />
      </div>
    </div>
  )
}

export const restoredWithBackups = defineFixture({
  width: 592,
  setup: setupEnvironmentApi,
  render: () => <Harness />
})

export const restoreAllConfirm = defineFixture({
  width: 592,
  setup: setupEnvironmentApi,
  interact: (frame) => {
    const target = [...frame.querySelectorAll('button')].find((button) =>
      /Restore all|恢复全部/.test(button.textContent ?? '')
    )
    target?.click()
  },
  render: () => <Harness />
})
