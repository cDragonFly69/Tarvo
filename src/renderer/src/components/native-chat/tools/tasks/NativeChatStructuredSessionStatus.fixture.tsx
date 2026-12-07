import { useState } from 'react'
import { defineFixture } from '@/component-fixtures/component-fixture'
import { setRendererUiLanguage } from '@/i18n/i18n'
import { Button } from '../../../ui/button'
import { NativeChatStructuredSessionStatus } from './NativeChatStructuredSessionStatus'

function RunningNodes(): React.JSX.Element {
  const [running, setRunning] = useState(true)
  return (
    <div className="relative flex h-80 flex-col bg-background p-4">
      <Button variant="outline" onClick={() => setRunning(!running)}>
        {running ? '完成节点' : '重新执行节点'}
      </Button>
      <div className="relative mt-auto">
        <NativeChatStructuredSessionStatus
          sessionId="fixture-node-lifecycle"
          paneKey="fixture-node-lifecycle"
          isVisible
          backgroundTasks={{
            show: true,
            isMonitoring: running,
            tasks: running
              ? [{ id: 'build', kind: 'command', description: '验证构建', state: 'working' }]
              : [],
            settledTasks: [],
            supportsStop: true,
            offersStopAll: false,
            incomplete: false
          }}
          stop={{ stoppingTaskIds: new Set(), stoppingAll: false, onStop: () => {} }}
        />
      </div>
    </div>
  )
}

export const lifecycle = defineFixture({
  width: 560,
  setup: () => setRendererUiLanguage('zh'),
  render: () => <RunningNodes />
})
