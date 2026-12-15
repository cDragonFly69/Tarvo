import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { NativeChatModelRoutePicker } from '@/components/native-chat/session/options/controls/NativeChatModelRoutePicker'
import { useCcSwitchProviders } from '@/hooks/use-cc-switch-providers'
import { useCcSwitchModelCatalog } from '@/hooks/use-cc-switch-model-catalog'
import { TooltipProvider } from '@/components/ui/tooltip'

const root = createRoot(document.getElementById('picker'))
const now = Date.now
let elapsed = 0
Date.now = () => now() + elapsed
const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))
function Picker({ name }) {
  const { providers } = useCcSwitchProviders('codex')
  const provider = providers.find((entry) => entry.name === name)
  const active = providers.find((entry) => entry.name === 'gamma' && name === 'idle')
  useCcSwitchModelCatalog('codex', window.baseline ? active?.id : active, true)
  if (!provider) {
    return <div data-ready={providers.length === 5} />
  }
  return (
    <TooltipProvider>
      <NativeChatModelRoutePicker
        surface="models"
        app="codex"
        currentProvider={provider.id}
        providers={providers}
        catalog={{ models: [], loading: false, error: null }}
        choices={[]}
        busy={false}
        canUseNative
        canChangeRoute
        readOnlyReason={null}
      />
    </TooltipProvider>
  )
}
window.runPicker = async (mode) => {
  const rows = []
  const render = (name) => flushSync(() => root.render(<Picker name={name} />))
  const read = (name) =>
    document.querySelector('[data-model-section]')?.textContent.includes(`gpt-${name}-0`)
  const open = async (name, provider, advance = 0, initial = {}) => {
    elapsed += advance
    await window.measure('advance', advance)
    const start = performance.now()
    const duration = () => +(performance.now() - start).toFixed(2)
    render(provider)
    const hasRows = !!read(provider)
    const firstCommit = hasRows ? duration() : null
    let ready = firstCommit
    const observer = new MutationObserver(() => {
      if (ready === null && read(provider)) {
        ready = duration()
      }
    })
    observer.observe(document.body, { subtree: true, childList: true, characterData: true })
    do {
      await frame()
      if (duration() > 5000) {
        throw new Error(`${name} failed: ${document.body.innerText.slice(0, 200)}`)
      }
    } while (!read(provider))
    const firstFrame = duration()
    observer.disconnect()
    await new Promise((resolve) => setTimeout(resolve, window.probeDelay + 100))
    if (!read(provider)) {
      throw new Error(`Lost ${provider} after refresh`)
    }
    rows.push({
      name,
      firstCommit: ready,
      firstFrame,
      hasRows,
      ...initial,
      ipc: window.ipcTimes(),
      ...(await window.measure('metrics'))
    })
  }
  if (mode === 'restart') {
    elapsed = 371000
    await window.measure('advance', elapsed)
  }
  render(null)
  const start = performance.now()
  while (!document.querySelector('[data-ready="true"]')) {
    if (performance.now() - start > 3000) {
      throw new Error('Missing providers')
    }
    await frame()
  }
  await open(mode, 'alpha')
  if (mode === 'cold') {
    render(null)
    await frame()
    await open('warm', 'alpha')
    await open('new-provider', 'beta')
    await open('switch-back', 'alpha')
    await open('account-one', 'one')
    await open('account-two', 'two')
    await open('renderer-expired', 'alpha', 61000)
    await open('switch-expired', 'beta', 310000)
    await open('expired', 'alpha')
    render('idle')
    await new Promise((resolve) => setTimeout(resolve, window.probeDelay + 1500))
    const warmup = await window.measure('metrics')
    await open('prewarmed', 'gamma', 0, {
      warmupHttp: warmup.http ?? [],
      warmupIpc: window.ipcTimes()
    })
  }
  return rows
}
