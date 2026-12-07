/** 出口 IP 解析的公共类型与语言归一（Muyu `A.u`）。 */
export type MuyuTraceResult = { ip: string; countryCode: string | null }

/** Muyu A.u()：国家码 + geo 服务给出的语言列表去重合并。 */
export function languagesFor(countryCode: string | null, extra?: string[] | null): string[] {
  const result = new Set<string>()
  for (const item of extra ?? []) {
    const trimmed = item.trim()
    if (trimmed) {
      result.add(trimmed)
    }
  }
  if (countryCode) {
    result.add(countryCode.toLowerCase())
  }
  return result.size > 0 ? [...result] : []
}
