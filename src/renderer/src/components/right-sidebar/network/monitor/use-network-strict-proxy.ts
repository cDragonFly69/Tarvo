import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import {
  readManagedNetworkBridge,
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
} {
  const t = useTranslate()
  const [enabled, setEnabled] = useState(false)
  const [proxyUrl, setProxyUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const generation = useRef(0)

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
    void managedNetwork
      .get()
      .then((status) => {
        if (cancelled || generation.current !== currentGen) {
          return
        }
        setEnabled(status.settings.strictProxy)
        setProxyUrl(status.settings.proxyUrl || status.settings.claudeProxy.url || '')
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [managedNetworkApi, visible])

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

  return { enabled, proxyUrl, busy, error, toggle, saveUrl }
}
