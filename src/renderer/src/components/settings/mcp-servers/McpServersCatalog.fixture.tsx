import { defineFixture } from '../../../component-fixtures/component-fixture'
import { MCP_SERVER_CATALOG } from '../../../../../shared/mcp-servers/mcp-server-catalog'
import { McpServersCatalog } from './McpServersCatalog'
import { McpServersAddDialog } from './McpServersAddDialog'

export const agyFast = defineFixture({
  width: 720,
  render: () => (
    <div className="bg-background p-6">
      <McpServersCatalog
        view="all"
        query="agy-fast"
        entries={MCP_SERVER_CATALOG}
        servers={[]}
        onAdd={() => {}}
        onCustom={() => {}}
        onManage={() => {}}
        noMatch={null}
      />
    </div>
  )
})

export const cuaDriver = defineFixture({
  width: 720,
  render: () => (
    <div className="bg-background p-6">
      <McpServersCatalog
        view="all"
        query="Cua"
        entries={MCP_SERVER_CATALOG}
        servers={[]}
        onAdd={() => {}}
        onCustom={() => {}}
        onManage={() => {}}
        noMatch={null}
      />
    </div>
  )
})

export const cuaCommand = defineFixture({
  width: 960,
  render: () => (
    <McpServersAddDialog
      target={{ kind: 'local' }}
      servers={[]}
      open
      onOpenChange={() => {}}
      onSignIn={() => {}}
      onManage={() => {}}
    />
  ),
  interact() {
    const row = document.querySelector('[title="Cua Driver"]')?.closest('li')
    const add = row?.querySelector('button')
    if (!add) {
      throw new Error('Cua Driver catalog entry is missing')
    }
    add.click()
  }
})
