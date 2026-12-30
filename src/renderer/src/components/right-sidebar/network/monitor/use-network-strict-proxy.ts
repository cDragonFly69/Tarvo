import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import {
  readManagedNetworkBridge,
  writeClaudeGuardEnabled,
  writeStrictProxyAddress,
  writeStrictProxyEnabled,
  type ManagedNetworkBridge
} from './NetworkStrictProxyBridge'

export function useNetworkStrictProxy(
  visible: boolean,
  managedNetworkApi?: ManagedNetworkBridge
): {
  enabled: boolean
  proxyUrl: string
  busy: boolean
  error: string | null
  toggle: (enabled: boolean) => void
  saveUrl: (url: string) => void
  claudeGuardEnabled: boolean
  claudeGuardBusy: boolean
  claudeGuardError: string | null
  toggleClaudeGuard: (enabled: boolean) => void
  refresh: () => void
} {
  const t = useTranslate()
  const [enabled, setEnabled] = useState(false)
  const [proxyUrl, setProxyUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [claudeGuardEnabled, setClaudeGuardEnabled] = useState(true)
  const [claudeGuardBusy, setClaudeGuardBusy] = useState(false)
  const [claudeGuardError, setClaudeGuardError] = useState<string | null>(null)
  const [reloadSeq, setReloadSeq] = useState(0)
  const generation = useRef(0)
  const guardGeneration = useRef(0)

  const refresh = useCallback(() => {
    setReloadSeq((seq) => seq + 1)
  }, [])

  useEffect(() => {
    if (!visible) {
      return
    }
    const managedNetwork = managedNetworkApi ?? readManagedNetworkBridge()
    if (!managedNetwork) {
      return
    }
    let cancelled = false
    const currentGen = generation.current
    const currentGuardGen = guardGeneration.current
    void managedNetwork
      .get()
      .then((status) => {
        if (cancelled) {
          return
        }
        if (generation.current === currentGen) {
          setEnabled(status.settings.strictProxy)
          setProxyUrl(status.settings.proxyUrl || status.settings.claudeProxy.url || '')
        }
        if (guardGeneration.current === currentGuardGen) {
          setClaudeGuardEnabled(
            status.settings.claudeProcessGuard !== false &&
              status.settings.claudeTelemetryBlock !== false
          )
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [managedNetworkApi, visible, reloadSeq])

  const toggle = useCallback(
    (nextEnabled: boolean) => {
      const managedNetwork = managedNetworkApi ?? readManagedNetworkBridge()
      if (!managedNetwork) {
        return
      }
      generation.current += 1
      setBusy(true)
      setError(null)
      setEnabled(nextEnabled)
      void writeStrictProxyEnabled(managedNetwork, nextEnabled, proxyUrl)
        .then((result) => {
          if (result.ok) {
            setEnabled(result.status.settings.strictProxy)
            setProxyUrl(
              result.status.settings.proxyUrl || result.status.settings.claudeProxy.url || ''
            )
            setError(null)
            return
          }
          setEnabled(result.status?.settings.strictProxy ?? !nextEnabled)
          setError(
            result.reason === 'no-proxy'
              ? t(
                  'components.rightSidebar.network.strictProxyNoProxyError',
                  'No running proxy was found. Open your proxy app or enter a fixed proxy address below.'
                )
              : t(
                  'components.rightSidebar.network.strictProxySaveError',
                  'Could not save proxy lock setting. Please try again.'
                )
          )
        })
        .catch(() => {
          setEnabled(!nextEnabled)
          setError(
            t(
              'components.rightSidebar.network.strictProxySaveError',
              'Could not save proxy lock setting. Please try again.'
            )
          )
        })
        .finally(() => setBusy(false))
    },
    [managedNetworkApi, proxyUrl, t]
  )

  const saveUrl = useCallback(
    (nextUrl: string) => {
      const managedNetwork = managedNetworkApi ?? readManagedNetworkBridge()
      if (!managedNetwork) {
        return
      }
      generation.current += 1
      setBusy(true)
      setError(null)
      void writeStrictProxyAddress(managedNetwork, nextUrl)
        .then((result) => {
          if (result.ok) {
            setEnabled(result.status.settings.strictProxy)
            setProxyUrl(
              result.status.settings.proxyUrl || result.status.settings.claudeProxy.url || ''
            )
            setError(null)
            return
          }
          setError(
            result.reason === 'invalid-url'
              ? t(
                  'components.rightSidebar.network.strictProxyInvalidUrlError',
                  'Enter a valid proxy address, such as http://127.0.0.1:7890'
                )
              : t(
                  'components.rightSidebar.network.strictProxySaveError',
                  'Could not save proxy lock setting. Please try again.'
                )
          )
        })
        .catch(() => {
          setError(
            t(
              'components.rightSidebar.network.strictProxySaveError',
              'Could not save proxy lock setting. Please try again.'
            )
          )
        })
        .finally(() => setBusy(false))
    },
    [managedNetworkApi, t]
  )

  const toggleClaudeGuard = useCallback(
    (nextEnabled: boolean) => {
      const managedNetwork = managedNetworkApi ?? readManagedNetworkBridge()
      if (!managedNetwork) {
        return
      }
      guardGeneration.current += 1
      setClaudeGuardBusy(true)
      setClaudeGuardError(null)
      setClaudeGuardEnabled(nextEnabled)
      void writeClaudeGuardEnabled(managedNetwork, nextEnabled)
        .then((result) => {
          if (result.ok) {
            setClaudeGuardEnabled(
              result.status.settings.claudeProcessGuard !== false &&
                result.status.settings.claudeTelemetryBlock !== false
            )
            setClaudeGuardError(null)
            return
          }
          const fallback = result.status
            ? result.status.settings.claudeProcessGuard !== false &&
              result.status.settings.claudeTelemetryBlock !== false
            : !nextEnabled
          setClaudeGuardEnabled(fallback)
          setClaudeGuardError(
            t(
              'components.rightSidebar.network.claudeGuardSaveError',
              'Could not save guard setting. Please try again.'
            )
          )
        })
        .catch(() => {
          setClaudeGuardEnabled(!nextEnabled)
          setClaudeGuardError(
            t(
              'components.rightSidebar.network.claudeGuardSaveError',
              'Could not save guard setting. Please try again.'
            )
          )
        })
        .finally(() => setClaudeGuardBusy(false))
    },
    [managedNetworkApi, t]
  )

  return {
    enabled,
    proxyUrl,
    busy,
    error,
    toggle,
    saveUrl,
    claudeGuardEnabled,
    claudeGuardBusy,
    claudeGuardError,
    toggleClaudeGuard,
    refresh
  }
}
