import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { setAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { TerminalHostCapError } from '../../shared/terminal/pty/lifecycle/terminal-host-cap-refusal'
import { RustAdmissionClient } from '../rust-runtime/rust-admission-client'
import { resolveRustRuntimePath } from '../rust-runtime/rust-runtime-path'
import {
  RustAutomaticWorkMarker,
  RustSelfInitiatedTreeKillLog
} from './admission/rust-crash-attribution'
import { RustProcessGrowthBreaker } from './admission/rust-process-growth-breaker'
import { RustTerminalSpawnGate } from './admission/rust-terminal-spawn-gate'
import { TerminalSpawnDeferredError } from './admission/terminal-spawn-deferred-error'

const tempDirs: string[] = []

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

beforeAll(() => {
  setAppEnvironment({
    getPath: () => tmpdir(),
    getAppPath: () => process.cwd(),
    getVersion: () => '0.0.0',
    isPackaged: () => false,
    onWillQuit: () => {},
    exit: () => {},
    getAppMetrics: () => []
  })
})

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) {
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

describe.skipIf(process.platform === 'win32')(
  'Rust 6.4 admission, breaker & attribution E2E',
  () => {
    it('declares runtime.admission in tavro-rust capabilities alongside 6.1-6.3', () => {
      const binary = resolveRustRuntimePath()
      expect(existsSync(binary)).toBe(true)
      const raw = execFileSync(binary, ['capabilities'], { encoding: 'utf8' })
      const parsed = JSON.parse(raw) as { implemented: string[] }
      expect(parsed.implemented).toContain('runtime.admission')
      expect(parsed.implemented).toContain('runtime.daemon-lifecycle')
      expect(parsed.implemented).toContain('runtime.pty-scrollback')
      expect(parsed.implemented).toContain('runtime.producer-pause')
      expect(parsed.implemented).toContain('runtime.controlled-process')
      expect(parsed.implemented).toContain('runtime.process-tree-probe')
    })

    it('fails explicitly without silent fallback when tavro-rust binary is missing', async () => {
      const missingClient = new RustAdmissionClient({
        executable: '/nonexistent/path/to/tavro-rust-missing'
      })
      const gate = new RustTerminalSpawnGate(missingClient, { gateId: 'missing-bin-gate' })
      await expect(
        gate.admit({
          clientId: 'c1',
          declaredIntent: 'interactive',
          hasAgentSessionClaim: false,
          hasHistorySeed: false,
          deadlineAt: Date.now() + 5_000
        })
      ).rejects.toThrow()
      missingClient.dispose()
    })

    it('enforces spawn admission, deferrals, and host cap via RustTerminalSpawnGate', async () => {
      const client = new RustAdmissionClient()
      let pressure: 'ok' | 'elevated' | 'critical' | 'unknown' = 'ok'
      let workMode:
        | { kind: 'normal' }
        | {
            kind: 'paused'
            reason: 'unclean_host_death' | 'pressure' | 'operator'
            since: number
          } = {
        kind: 'normal'
      }
      let now = 10_000
      let armed = false

      const gate = new RustTerminalSpawnGate(client, {
        gateId: 'e2e-gate-1',
        mode: 'enforce',
        maxTerminals: 2,
        now: () => now,
        pressure: () => pressure,
        automaticWorkMode: () => workMode,
        armAutomaticWork: () => {
          armed = true
        }
      })

      try {
        const interactiveLease = await gate.admit({
          clientId: 'ui-1',
          declaredIntent: 'interactive',
          hasAgentSessionClaim: false,
          hasHistorySeed: false,
          deadlineAt: now + 5_000
        })
        expect(interactiveLease.charge).toBe('interactive')
        interactiveLease.commit('sess-1', true)

        const autoLease = await gate.admit({
          clientId: 'restore-1',
          declaredIntent: 'automatic-restore',
          hasAgentSessionClaim: true,
          hasHistorySeed: true,
          deadlineAt: now + 5_000
        })
        expect(autoLease.charge).toBe('automatic')
        expect(armed).toBe(true)
        autoLease.commit('sess-2', true)

        // Host cap (2) is now full; interactive request gets TerminalHostCapError.
        await expect(
          gate.admit({
            clientId: 'ui-2',
            declaredIntent: 'interactive',
            hasAgentSessionClaim: false,
            hasHistorySeed: false,
            deadlineAt: now + 5_000
          })
        ).rejects.toBeInstanceOf(TerminalHostCapError)

        await gate.onSessionExit('sess-1')
        await gate.onSessionExit('sess-2')

        // Paused mode defers automatic-restore.
        workMode = { kind: 'paused', reason: 'unclean_host_death', since: now - 100 }
        await expect(
          gate.admit({
            clientId: 'restore-2',
            declaredIntent: 'automatic-restore',
            hasAgentSessionClaim: true,
            hasHistorySeed: true,
            deadlineAt: now + 5_000
          })
        ).rejects.toThrow(TerminalSpawnDeferredError)

        // Critical pressure defers automatic-restore.
        workMode = { kind: 'normal' }
        pressure = 'critical'
        await expect(
          gate.admit({
            clientId: 'restore-3',
            declaredIntent: 'automatic-restore',
            hasAgentSessionClaim: true,
            hasHistorySeed: true,
            deadlineAt: now + 5_000
          })
        ).rejects.toThrow(TerminalSpawnDeferredError)
      } finally {
        await gate.dispose()
        client.dispose()
      }
    })

    it('evaluates sustained process growth and counts descendants via RustProcessGrowthBreaker', async () => {
      const client = new RustAdmissionClient()
      const breaker = new RustProcessGrowthBreaker(client, 'e2e-monitor-1')

      try {
        const limits = {
          hostElevatedDescendants: 1500,
          growthPerSecond: 40,
          sustainMs: 10_000,
          minRisingSamples: 3
        }
        const v1 = await breaker.evaluate(
          { atMs: 0, hostDescendants: 10, scopes: { s1: 5 } },
          limits
        )
        expect(v1.level).toBe('ok')

        const v2 = await breaker.evaluate(
          { atMs: 4_000, hostDescendants: 250, scopes: { s1: 245 } },
          limits
        )
        expect(v2.level).toBe('elevated')
        expect(v2.rising).toBe(true)

        const vUnknown = await breaker.evaluate(
          { atMs: 6_000, hostDescendants: null, scopes: {} },
          limits
        )
        expect(vUnknown.level).toBe('unknown')
        expect(vUnknown.rising).toBe(true)

        await breaker.evaluate({ atMs: 8_000, hostDescendants: 500, scopes: { s1: 495 } }, limits)
        const vCritical = await breaker.evaluate(
          { atMs: 11_000, hostDescendants: 700, scopes: { s1: 695 } },
          limits
        )
        expect(vCritical.level).toBe('critical')
        expect(vCritical.trips.length).toBeGreaterThanOrEqual(1)

        const counts = await breaker.countDescendants(
          [
            { pid: 100, ppid: 1 },
            { pid: 101, ppid: 100 },
            { pid: 102, ppid: 101 },
            { pid: 200, ppid: 100 },
            { pid: 201, ppid: 200 }
          ],
          [100],
          [200]
        )
        expect(counts.get(100)).toBe(2)
      } finally {
        await breaker.dispose()
        client.dispose()
      }
    })

    it('tracks tree-kill attribution, ledger shares, and boot-aware run markers in Rust', async () => {
      const client = new RustAdmissionClient()
      const dir = makeTempDir('tavro-rust-adm-')
      const killLog = new RustSelfInitiatedTreeKillLog(client, 'e2e-kills-1')
      const marker = new RustAutomaticWorkMarker(client)

      try {
        await killLog.record({
          pid: 1234,
          site: 'win-kill',
          scope: 'win-taskkill-tree',
          at: 4_800
        })
        for (let i = 0; i < 32; i++) {
          await killLog.record({
            pid: 2000 + i,
            site: 'pty-teardown',
            scope: 'posix-process-group',
            at: 4_850 + i
          })
        }
        const details = await killLog.details(5_000)
        expect(details.selfInitiatedTreeKillCount).toBe(1)
        expect(details.selfInitiatedKills).toContain('win-taskkill-tree/win-kill/pid1234')

        const markerPath = await marker.markerPathFor(join(dir, 'daemon.pid'))
        expect(markerPath).toBe(join(dir, 'daemon.automatic-work-run.json'))
        const boot = await marker.readBootIdentity(1_000_000)
        const previous = {
          schemaVersion: 1 as const,
          boot,
          state: 'running' as const,
          mode: { kind: 'normal' as const }
        }
        await marker.writeAtomic(markerPath, previous)
        const parsed = await marker.parse(readFileSync(markerPath, 'utf8'))
        expect(parsed).toEqual(previous)
        const startupMode = await marker.decideStartup(parsed, boot, 1_005_000)
        expect(startupMode).toEqual({
          kind: 'paused',
          reason: 'unclean_host_death',
          since: 1_005_000
        })

        await client.ledgerCreate('e2e-ledger', { dir, maxTerminals: 10, pid: process.pid })
        writeFileSync(
          join(dir, `${process.pid + 1}.json`),
          JSON.stringify({
            schemaVersion: 1,
            pid: process.pid + 1,
            updatedAt: 1000,
            terminals: 4
          })
        )
        const reserved = await client.ledgerTryReserve(
          'e2e-ledger',
          { terminals: 2, automaticInFlight: 0, automaticLive: 0, automaticAdmits: [] },
          10,
          10_000
        )
        expect(reserved).toBe(true)
        await client.ledgerDestroy('e2e-ledger')
      } finally {
        await killLog.dispose()
        client.dispose()
      }
    })
  }
)
