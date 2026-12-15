/** Code/config language families the shared file icon renders with a distinct glyph. */
export type FileLanguageId =
  | 'typescript'
  | 'javascript'
  | 'python'
  | 'go'
  | 'rust'
  | 'java'
  | 'kotlin'
  | 'swift'
  | 'ruby'
  | 'php'
  | 'csharp'
  | 'c'
  | 'cpp'
  | 'sql'
  | 'shell'
  | 'json'
  | 'yaml'
  | 'toml'
  | 'markdown'
  | 'css'
  | 'html'
  | 'vue'
  | 'unknown'

const LANGUAGE_BY_EXTENSION: Record<string, FileLanguageId> = {
  ts: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  tsx: 'typescript',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  jsx: 'javascript',
  py: 'python',
  pyw: 'python',
  pyi: 'python',
  go: 'go',
  rs: 'rust',
  java: 'java',
  kt: 'kotlin',
  kts: 'kotlin',
  swift: 'swift',
  rb: 'ruby',
  rake: 'ruby',
  php: 'php',
  cs: 'csharp',
  csx: 'csharp',
  c: 'c',
  h: 'c',
  cc: 'cpp',
  cpp: 'cpp',
  cxx: 'cpp',
  hpp: 'cpp',
  hh: 'cpp',
  hxx: 'cpp',
  sql: 'sql',
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell',
  fish: 'shell',
  json: 'json',
  json5: 'json',
  jsonc: 'json',
  yaml: 'yaml',
  yml: 'yaml',
  toml: 'toml',
  ini: 'toml',
  cfg: 'toml',
  conf: 'toml',
  md: 'markdown',
  mdx: 'markdown',
  markdown: 'markdown',
  css: 'css',
  scss: 'css',
  sass: 'css',
  less: 'css',
  html: 'html',
  htm: 'html',
  xhtml: 'html',
  xml: 'html',
  svg: 'html',
  vue: 'vue'
}

const LANGUAGE_BY_FILENAME: Record<string, FileLanguageId> = {
  dockerfile: 'shell',
  makefile: 'shell',
  'cmakelists.txt': 'toml',
  gemfile: 'ruby',
  rakefile: 'ruby'
}

function fileBaseName(filePath: string): string {
  const clean = filePath.split(/[?#]/)[0] ?? filePath
  const lastSlash = Math.max(clean.lastIndexOf('/'), clean.lastIndexOf('\\'))
  return lastSlash >= 0 ? clean.slice(lastSlash + 1) : clean
}

export function fileExtension(filePath: string | null | undefined): string {
  if (!filePath) {
    return ''
  }
  const name = fileBaseName(filePath)
  const lastDot = name.lastIndexOf('.')
  if (lastDot <= 0 || lastDot === name.length - 1) {
    return ''
  }
  return name.slice(lastDot + 1).toLowerCase()
}

/** Resolve a path to a language family; unknown extensions keep the generic file icon. */
export function resolveFileLanguage(filePath: string | null | undefined): FileLanguageId {
  if (!filePath) {
    return 'unknown'
  }
  const name = fileBaseName(filePath)
  if (!name) {
    return 'unknown'
  }
  const lowerName = name.toLowerCase()
  const byName = LANGUAGE_BY_FILENAME[lowerName]
  if (byName) {
    return byName
  }
  return LANGUAGE_BY_EXTENSION[fileExtension(name)] ?? 'unknown'
}
