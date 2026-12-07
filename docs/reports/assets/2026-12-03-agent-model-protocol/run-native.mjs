import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runProcess } from '@tavro/process-host'

const [agent = 'claude', protocol = 'chat-completions', mode = 'minimal'] = process.argv.slice(2)
const temporary = mkdtempSync(join(tmpdir(), 'tavro-protocol-native-'))
try {
  const result = await runProcess({
    program: process.execPath,
    args: [
      '--import',
      'tsx',
      join(import.meta.dirname, 'verify-native.mts'),
      agent,
      protocol,
      join(import.meta.dirname, `${agent}-${protocol}${mode === 'default' ? '-default' : ''}.json`),
      mode
    ],
    cwd: process.cwd(),
    timeoutMs: 58_000,
    maxOutputBytes: 1024 * 1024,
    env: {
      PATH: process.env.PATH,
      HOME: temporary,
      USERPROFILE: temporary,
      TMPDIR: temporary,
      TAVRO_BACKGROUND_LAUNCH: '1'
    }
  })
  process.stdout.write(result.stdout)
  process.stderr.write(result.stderr)
  process.exitCode = result.code ?? 1
} finally {
  rmSync(temporary, { recursive: true, force: true })
}
