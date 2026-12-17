/**
 * 系统配置命令输出的解析与确定性「不存在」错误识别。
 */
import { IANA_TIMEZONE_RE } from './environment-check-backup-model'

export function parseZoneinfoPath(output: string): string | null {
  const match = /\/zoneinfo\/([^\s]+)/.exec(output.trim())
  const zone = (match?.[1] ?? output.trim()).replace(/^(?:posix|right)\//, '')
  return IANA_TIMEZONE_RE.test(zone) ? zone : null
}

export function parseDefaultArray(output: string): string[] {
  const open = output.indexOf('(')
  const close = output.lastIndexOf(')')
  const body = open !== -1 && close > open ? output.slice(open + 1, close) : output
  const values: string[] = []
  let index = 0
  while (index < body.length) {
    while (index < body.length && /[\s,]/.test(body[index])) {
      index++
    }
    if (index >= body.length) {
      break
    }
    if (body[index] === '"') {
      index++
      let value = ''
      while (index < body.length) {
        const char = body[index]
        if (char === '\\' && index + 1 < body.length) {
          value += body[index + 1]
          index += 2
          continue
        }
        if (char === '"') {
          index++
          break
        }
        value += char
        index++
      }
      values.push(value)
    } else {
      let value = ''
      while (
        index < body.length &&
        body[index] !== ',' &&
        body[index] !== ')' &&
        !/\s/.test(body[index])
      ) {
        value += body[index]
        index++
      }
      if (value) {
        values.push(value)
      }
    }
  }
  return values
}

export const REGISTRY_MISSING_RE =
  /unable to find the specified registry|cannot find the specified registry|specified registry key or value|找不到指定的注册表|не удается найти указанный/i
export const GSETTINGS_MISSING_RE =
  /no such schema|no such key|schema .*does not exist|key .*does not exist/i
export const LOCALE_MISSING_RE =
  /no locale|no such locale|locale (?:is )?not (?:set|configured)|locale .*(?:not|no) .*(?:set|configured)/i
