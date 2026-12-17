import { expect, it } from 'vitest'
import { createClaudeCheck, readClaudeStatus } from './claude-readiness'

const ok = {
  code: 0,
  timedOut: false,
  stderr: '',
  stdout: JSON.stringify({
    type: 'result',
    subtype: 'success',
    is_error: false,
    result: 'TAVRO_OK'
  })
}
it('requires a successful structured reply and never treats authentication as chat success', () => {
  expect(readClaudeStatus(ok, true)).toBe('ready')
  for (const output of [
    { ...ok, code: 1 },
    { ...ok, stdout: 'TAVRO_OK' },
    { ...ok, stdout: '{"loggedIn":true}' },
    { ...ok, stdout: ok.stdout.replace('false', 'true') },
    { ...ok, stdout: ok.stdout.replace('TAVRO_OK', 'other') }
  ]) {
    expect(readClaudeStatus(output, true)).not.toBe('ready')
  }
  expect(readClaudeStatus({ ...ok, timedOut: true }, true)).toBe('timeout')
  expect(readClaudeStatus({ ...ok, code: 1, stdout: '{"loggedIn":false}' }, false)).toBe(
    'signedOut'
  )
})
it.each([
  ['401 invalid api key', 'auth'],
  ['429', 'quota'],
  ['model not found', 'model'],
  ['unsupported_country', 'restricted'],
  ['ECONNREFUSED', 'network'],
  ['overloaded', 'service'],
  ['unknown option', 'missing'],
  ['403', 'unknown']
])('classifies %s without forwarding error text', (reason, status) => {
  expect(
    readClaudeStatus(
      { ...ok, code: 1, stdout: JSON.stringify({ result: `${reason} private` }) },
      true
    )
  ).toBe(status)
})
it('checks auth without sending, coalesces confirmed requests and returns only safe fields', async () => {
  const check = createClaudeCheck(async () => ({
    command: process.execPath,
    account: 'system',
    env: {},
    prefixArgs: [
      '-e',
      `
 const args=process.argv.slice(1)
 if(args[0]==='--version')console.log('2.1.351 (Claude Code)')
 else if(args[0]==='auth')console.log(JSON.stringify({loggedIn:true,token:'private'}))
 else if(args.includes('--print')&&args.includes('--strict-mcp-config')&&args.includes('--no-session-persistence')&&args[args.indexOf('--tools')+1]===''&&args[args.indexOf('--model')+1]==='sonnet')console.log(JSON.stringify({type:'result',subtype:'success',is_error:false,result:'TAVRO_OK',email:'private'}))
 else process.exit(2)
 `,
      '--'
    ]
  }))
  expect(() => check('--version')).toThrow()
  expect(await check(undefined)).toEqual({ version: '2.1.351', status: 'signedIn' })
  const first = check('sonnet')
  expect(check('sonnet')).toBe(first)
  expect(await first).toEqual({ version: '2.1.351', status: 'ready' })
})
