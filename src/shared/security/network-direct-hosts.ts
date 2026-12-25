const NATURALLY_DIRECT_SUFFIXES = [
  'npmmirror.com',
  'cnpmjs.org',
  'npm.taobao.org',
  'mirrors.aliyun.com',
  'mirrors.cloud.tencent.com',
  'mirrors.huaweicloud.com',
  'repo.huaweicloud.com',
  'mirrors.ustc.edu.cn',
  'mirrors.tuna.tsinghua.edu.cn',
  'mirrors.cloud.aliyuncs.com'
] as const

function hostOf(domain: string): string {
  return domain
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]+:\/\//, '')
    .split(/[/?#]/)[0]
    .replace(/:\d+$/, '')
    .replace(/\.$/, '')
}

/** Hosts that are expected to stay on the local network, such as domestic package mirrors. */
export function isNaturallyDirectHost(domain: string): boolean {
  const host = hostOf(domain)
  if (!host) {
    return false
  }
  return NATURALLY_DIRECT_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`))
}
