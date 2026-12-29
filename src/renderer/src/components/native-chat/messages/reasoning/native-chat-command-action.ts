/** What a shell command is for, finer than "ran a command", so a live glyph can say which. */
export type NativeChatCommandAction =
  | 'test'
  | 'check'
  | 'build'
  | 'install'
  | 'service'
  | 'web'
  | 'versionControl'
  | 'run'
  | 'search'
  | 'read'
  | 'list'
  | 'wait'

const MAX_COMMAND_CHARS = 4000
const HEREDOC_BODY = /<<-?\s*(['"]?)([A-Za-z_]\w*)\1([^\n]*)\n[\s\S]*?(?:\n[ \t]*\2(?=\s|$)|$)/g
// A commit message or pattern can hold separators that split nothing.
const QUOTED_SEPARATORS = /"(?:[^"\\]|\\.)*"|'[^']*'/g
const SEGMENT_BREAK = /\n|&&|\|\||;|&(?![>&\d])/
const LEADING_WORDS =
  /^(?:[({!]\s*|(?:do|then|else|if|elif|while|until|time|sudo|env|command|exec|nohup|timeout\s+\S+)\s+|[A-Za-z_]\w*=(?:"[^"]*"|'[^']*'|\S*)\s+|(?:\S*\/)?(?:node_modules\/\.bin|bin)\/(?=\w)|(?:npx|bunx|pnpm exec|pnpm dlx|yarn dlx|uvx?(?: run)?|poetry run)\s+)+/
const SETUP_WORDS =
  /^(?:cd|pushd|popd|export|unset|set|source|\.|echo|printf|true|false|fi|done|esac|for|case|return|exit|shopt|trap|local|mkdir|\[+|[A-Za-z_]\w*=\S*$)(?:\s|$)/

const RUN_SCRIPT = String.raw`(?:npm|pnpm|yarn|bun)(?:\s+-\S+)*(?:\s+run)?(?:\s+-\S+)*\s+`

// Ordered by how much a mixed command is "about" each: `cat a && pnpm test` is a test.
const ACTIONS: readonly (readonly [NativeChatCommandAction, RegExp])[] = [
  [
    'test',
    new RegExp(
      String.raw`^(?:vitest|jest|pytest|mocha|cypress|playwright\s+test|(?:cargo|go|swift|dotnet|mvn|gradle|\./gradlew|make|deno|mix)\s+test|python3?\s+-m\s+(?:pytest|unittest)|node\s+(?:--test|\S*(?:vitest|playwright|jest))|${RUN_SCRIPT}(?:test|e2e))(?![\w])`
    )
  ],
  [
    'check',
    new RegExp(
      String.raw`^(?:(?:tsc|tsgo|eslint|oxlint|oxfmt|prettier|biome|ruff|mypy|pyright|shellcheck|rustfmt)(?![\w])|cargo\s+(?:clippy|check|fmt)|go\s+vet|gofmt|codesign|node\s+\S*(?:check|lint|verify|typecheck)|${RUN_SCRIPT}(?:lint|check|tc|typecheck|format|verify)(?![a-z]))`
    )
  ],
  [
    'build',
    new RegExp(
      String.raw`^(?:(?:cargo|go|swift|dotnet|docker|vite|next|gradle|\./gradlew)\s+build|(?:make|cmake|ninja|xcodebuild|webpack|rollup|esbuild|tsup|electron-builder)(?![\w])|node\s+\S*(?:build|package)|${RUN_SCRIPT}(?:build|package|dist))`
    )
  ],
  [
    'install',
    /^(?:(?:npm|pnpm|yarn|bun|pip3?|brew|apt|apt-get|gem|cargo|poetry|uv|go|winget|choco)\s+(?:i|install|add|ci|sync|update|upgrade|get)|rustup)(?![\w-])/
  ],
  ['web', /^(?:curl|wget|gh|http|Invoke-WebRequest|iwr)(?![\w])/],
  [
    'run',
    /^(?:(?:python3?|node|ruby|perl|php|java|bash|sh|zsh|deno|bun|tsx|pwsh)(?![\w])|(?:cargo|go|swift|dotnet)\s+run|\.{0,2}\/)/
  ],
  ['versionControl', /^(?:git|hg|svn|jj)(?![\w])/],
  [
    'service',
    new RegExp(
      String.raw`^(?:(?:tavro|docker|docker-compose|podman|kubectl|ssh|scp|rsync|systemctl|launchctl|pm2|open|ps|pgrep|pkill|kill|lsof|osascript)(?![\w])|${RUN_SCRIPT}(?:dev|start|serve|preview))`
    )
  ],
  ['search', /^(?:rg|grep|egrep|fgrep|zgrep|ugrep|ag|ack|Select-String|findstr)(?![\w])/],
  ['read', /^(?:cat|bat|head|tail|less|more|sed\s+-n|awk|jq|nl|diff|Get-Content|type)(?![\w])/],
  ['list', /^(?:ls|find|fd|tree|du|df|stat|wc|file|which|pwd|Get-ChildItem|dir)(?![\w])/],
  ['wait', /^(?:sleep|wait|Start-Sleep)(?![\w])/]
]

function segmentAction(segment: string): NativeChatCommandAction | null {
  // What a pipe feeds only trims the output, so its first command names the work.
  const text = segment.trim().replace(LEADING_WORDS, '').split('|', 1)[0]
  if (!text || text.startsWith('#') || SETUP_WORDS.test(text)) {
    return null
  }
  return ACTIONS.find(([, pattern]) => pattern.test(text))?.[0] ?? null
}

export function classifyNativeChatCommand(command: string): NativeChatCommandAction {
  const script = command
    .slice(0, MAX_COMMAND_CHARS)
    .replace(HEREDOC_BODY, '$3\n')
    .replace(QUOTED_SEPARATORS, (quoted) => (/[\n;&|]/.test(quoted) ? "''" : quoted))
  const found = new Set(script.split(SEGMENT_BREAK).map(segmentAction))
  return ACTIONS.find(([action]) => found.has(action))?.[0] ?? 'run'
}
