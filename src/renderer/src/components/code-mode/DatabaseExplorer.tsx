import { toast } from 'sonner'
import {
  visibleRows,
  isNumericColumn,
  toCsv,
  toTsv,
  type LocalSort
} from '@/vendor/openidea/features/database/resultView'
import { useState } from 'react'
import { Play, Table2, Columns3 } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { cellPreview } from '@/vendor/openidea/features/database/cellPreview'
import {
  catalog,
  inspectTable,
  type Driver,
  type Result,
  type Connection
} from '../../../../shared/code-workbench/database'
export function DatabaseExplorer() {
  const t = useTranslate()
  const [driver, setDriver] = useState<Driver>('sqlite')
  const [source, setSource] = useState<Connection>()
  const [name, setName] = useState('')
  const [tables, setTables] = useState<string[]>([])
  const [sql, setSql] = useState('SELECT 1')
  const [data, setData] = useState<Result>()
  const [sort, setSort] = useState<LocalSort | null>(null)
  const [filter, setFilter] = useState('')
  const rows = data
    ? visibleRows(data.rows.length, (row, col) => data.rows[row][col], new Map(), sort)
        .map((i) => data.rows[i])
        .filter(
          (row) => !filter || row.some((cell) => cell.toLowerCase().includes(filter.toLowerCase()))
        )
    : []
  const columns = data?.columns.map((name, index) => ({
    name,
    index,
    id: JSON.stringify([name, index])
  }))
  const numeric = data?.columns.map((_, i) =>
    isNumericColumn(
      '',
      rows.map((row) => row[i])
    )
  )
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const run = async (query: string, connection = source, connect = false) => {
    setBusy(true)
    setFailed(false)
    setData(undefined)
    setSort(null)
    setFilter('')
    const execute = async () => {
      const api = window.api.database
      if (!api) {
        throw new Error('Desktop required')
      }
      let next = connection
      if (!next) {
        const file = await api.pick()
        if (!file) {
          return
        }
        next = { driver: 'sqlite', id: file.id }
        setName(file.name)
      }
      const result = await api.query(next, query)
      if (connect) {
        setTables(result.rows.map((row) => row[0]))
        setSource(next)
      } else {
        setData(result)
      }
    }
    await execute()
      .catch(() => setFailed(true))
      .finally(() => setBusy(false))
  }
  const fields = {
    host: t('components.workspace.cleanup.browse.host', 'Host'),
    port: t('settings.managedNetwork.port', 'Port'),
    database: t('codeMode.database', 'Database'),
    user: t('components.native-chat.mcp.source.user', 'User'),
    password: t('settings.browser.passwords.form.password', 'Password')
  }
  const structure = t('codeMode.structure', 'Structure')
  return (
    <section className="flex min-h-0 flex-1 flex-col gap-2 scrollbar-sleek overflow-auto p-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <strong>{t('codeMode.database', 'Database')}</strong>
        <select
          className="rounded border bg-card p-1"
          disabled={busy || !!source}
          value={driver}
          onChange={(e) => {
            const value = e.target.value
            if (value === 'sqlite' || value === 'postgres' || value === 'mysql') {
              setDriver(value)
            }
          }}
        >
          <option value="sqlite">{t('codeMode.sqlite', 'SQLite')}</option>
          <option value="postgres">{t('codeMode.postgres', 'PostgreSQL')}</option>
          <option value="mysql">{t('codeMode.mysql', 'MySQL')}</option>
        </select>
        {source ? (
          <>
            <span className="truncate">{name}</span>
            {data ? (
              <>
                <Input
                  className="h-6 w-32"
                  placeholder={t('csv.filterRows', 'Filter rows')}
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                />
                <span>
                  {rows.length} / {data.rows.length}
                </span>
                {(['CSV', 'TSV'] as const).map((format) => (
                  <Button
                    size="xs"
                    key={format}
                    variant="ghost"
                    onClick={() =>
                      void navigator.clipboard
                        .writeText((format === 'CSV' ? toCsv : toTsv)(data.columns, rows))
                        .catch(() => toast.error(t('githubCliLogin.copyFailed', 'Copy failed')))
                    }
                  >
                    {format}
                  </Button>
                ))}
              </>
            ) : null}
            <Button
              size="xs"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setSource(undefined)
                setTables([])
                setData(undefined)
                setFailed(false)
                setSql('SELECT 1')
              }}
            >
              {t('codeMode.disconnect', 'Disconnect')}
            </Button>
          </>
        ) : null}
      </div>
      {!source ? (
        <form
          key={driver}
          className="flex flex-wrap items-center gap-2"
          autoComplete="off"
          onSubmit={(event) => {
            event.preventDefault()
            const form = new FormData(event.currentTarget)
            const field = (key: string) => String(form.get(key))
            if (driver === 'sqlite') {
              void run(catalog.sqlite, undefined, true)
              return
            }
            setName(field('database'))
            void run(
              catalog[driver],
              {
                driver,
                host: field('host'),
                port: Number(field('port')),
                user: field('user'),
                database: field('database'),
                password: field('password')
              },
              true
            )
          }}
        >
          {driver !== 'sqlite' ? (
            <>
              {t('codeMode.tls', 'TLS')}
              {Object.entries(fields).map(([key, label]) => (
                <Input
                  className="h-8 w-28"
                  required
                  key={key}
                  name={key}
                  placeholder={label}
                  aria-label={label}
                  type={key === 'password' ? 'password' : key === 'port' ? 'number' : 'text'}
                  defaultValue={key === 'port' ? (driver === 'mysql' ? 3306 : 5432) : undefined}
                />
              ))}
            </>
          ) : null}
          <Button disabled={busy} size="sm">
            {t('codeMode.connect', 'Connect')}
          </Button>
        </form>
      ) : (
        <div className="flex min-h-32 flex-1 gap-3">
          <div className="w-44 shrink-0 scrollbar-sleek overflow-auto border-r pr-2">
            {tables.map((table) => {
              const browse = (schema: boolean) => {
                const statement = inspectTable(driver, table, schema)
                setSql(statement)
                void run(statement)
              }
              return (
                <div key={table} className="flex">
                  <Button
                    variant="ghost"
                    size="xs"
                    disabled={busy}
                    className="min-w-0 flex-1 justify-start"
                    onClick={() => browse(false)}
                  >
                    <Table2 />
                    <span className="truncate">{table}</span>
                  </Button>
                  <Button
                    variant="ghost"
                    title={structure}
                    aria-label={structure}
                    size="xs"
                    disabled={busy}
                    onClick={() => browse(true)}
                  >
                    <Columns3 />
                  </Button>
                </div>
              )
            })}
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <div className="flex gap-1">
              <textarea
                aria-label={t('codeMode.sql', 'SQL')}
                className="min-w-0 flex-1 rounded border bg-background p-2 font-mono"
                value={sql}
                onChange={(e) => setSql(e.target.value)}
              />
              <Button size="sm" disabled={busy} onClick={() => void run(sql)}>
                <Play />
                {t('codeMode.selectRows', 'SELECT · 200')}
              </Button>
            </div>
            {data ? (
              <div className="scrollbar-sleek overflow-auto">
                <table className="w-full whitespace-nowrap text-left font-mono">
                  <thead className="sticky top-0 bg-muted">
                    <tr>
                      {columns?.map(({ name: column, index: i, id }) => (
                        <th className="px-3 py-1" key={id}>
                          <button
                            type="button"
                            onClick={() =>
                              setSort({
                                column: i,
                                descending: sort?.column === i && !sort.descending
                              })
                            }
                          >
                            {column}
                            {sort?.column === i ? (sort.descending ? ' ↓' : ' ↑') : ''}
                          </button>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr key={data.rows.indexOf(row)} className="border-b hover:bg-muted">
                        {row.map((cell, j) => (
                          <td
                            className="max-w-80 truncate px-3 py-1"
                            style={{ textAlign: numeric?.[j] ? 'right' : 'left' }}
                            key={columns?.[j].id}
                            title={cellPreview(cell)}
                          >
                            {cellPreview(cell)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>
        </div>
      )}
      {failed ? (
        <div role="alert" className="text-destructive">
          {t('codeMode.dbError', 'Check the connection, TLS and SELECT query.')}
        </div>
      ) : null}
    </section>
  )
}
