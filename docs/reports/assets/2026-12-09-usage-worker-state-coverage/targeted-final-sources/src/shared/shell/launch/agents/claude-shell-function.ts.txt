import {
  TAVRO_IMAGE_PROTOCOL_ENV,
  TAVRO_IMAGE_PROTOCOL_VALUE
} from '../../../terminal/images/terminal-image-protocol'
import {
  CLAUDE_HOOK_PLUGIN_DIR_ENV,
  CLAUDE_MANAGED_HOOK_COMMAND_PATTERN
} from '../../../agent-hook-listener/providers/claude/claude-hook-plugin'
import {
  MANAGED_CLAUDE_PROXY_ENV,
  MANAGED_PROXY_LOOPBACK,
  PROXY_ENVIRONMENT_KEYS,
  PROXY_ENV_KEYS
} from '../../../network/network-proxy'

const posixProxyAssignments = PROXY_ENV_KEYS.map(
  (key) => `      local -x ${key}="$${MANAGED_CLAUDE_PROXY_ENV}"`
).join('\n')
const fishProxyAssignments = PROXY_ENV_KEYS.map(
  (key) => `      set -lx ${key} "$${MANAGED_CLAUDE_PROXY_ENV}"`
).join('\n')

/** Re-read account selection on every launch in Tavro-routed panes with a real claude binary. Missing/empty pointer restores the user’s config; another pane override wins. Create account homes without a login silently and preserve Anthropic auth. Refuse nonabsolute pointers rather than run under the wrong account. */
export function getPosixClaudeShellFunction(): string {
  return `__tavro_claude_binary="$(unalias claude 2>/dev/null || :; command -v claude 2>/dev/null || :)"
# Why typeset -f: a user's own claude function wins; command -v prints its bare name, which -x tests against the cwd.
if ! typeset -f claude >/dev/null 2>&1 && [[ -n "\${__tavro_claude_binary:-}" && -x "\${__tavro_claude_binary}" ]] &&
   [[ -n "\${TAVRO_CLAUDE_PROFILE_POINTER:-}" || -n "\${${CLAUDE_HOOK_PLUGIN_DIR_ENV}:-}" || -n "\${${MANAGED_CLAUDE_PROXY_ENV}:-}" || "\${${TAVRO_IMAGE_PROTOCOL_ENV}:-}" == '${TAVRO_IMAGE_PROTOCOL_VALUE}' ]]; then
  # Why: a config folder Tavro never hooked gets Tavro's hooks from its plugin; one already carrying them would post twice.
  function __tavro_claude_hook_plugin {
    local __tavro_plugin="\${${CLAUDE_HOOK_PLUGIN_DIR_ENV}:-}" __tavro_sep=':'
    __tavro_claude_plugins=
    [ -n "$1" ] && [ "$1" != "\${TAVRO_CLAUDE_INJECTED_CONFIG_DIR:-}" ] && [ -n "$__tavro_plugin" ] || return 0
    # Why: a Windows path means a Windows Claude, which splits this list on semicolons.
    case "$__tavro_plugin" in [A-Za-z]:*) __tavro_sep=';' ;; esac
    case "$__tavro_sep\${CLAUDE_CODE_PLUGIN_DIRS:-}$__tavro_sep" in *"$__tavro_sep$__tavro_plugin$__tavro_sep"*) return 0 ;; esac
    [ -f "$__tavro_plugin/hooks/hooks.json" ] || return 0
    ! grep -qsE '${CLAUDE_MANAGED_HOOK_COMMAND_PATTERN}' "$1/settings.json" || return 0
    __tavro_claude_plugins="\${CLAUDE_CODE_PLUGIN_DIRS:+$CLAUDE_CODE_PLUGIN_DIRS$__tavro_sep}$__tavro_plugin"
  }
  function claude {
    local __tavro_claude_home __tavro_claude_pointer="\${TAVRO_CLAUDE_PROFILE_POINTER:-}" __tavro_claude_plugins
    if [[ -n "\${${MANAGED_CLAUDE_PROXY_ENV}:-}" ]]; then
${posixProxyAssignments}
      local -x NO_PROXY='${MANAGED_PROXY_LOOPBACK}' no_proxy='${MANAGED_PROXY_LOOPBACK}'
    fi
    if [[ "\${${TAVRO_IMAGE_PROTOCOL_ENV}:-}" == '${TAVRO_IMAGE_PROTOCOL_VALUE}' && -z "\${CLAUDE_CODE_FORCE_TERMINAL_IMAGES+x}" ]]; then
      local -x CLAUDE_CODE_FORCE_TERMINAL_IMAGES=1
    fi
    if [ -z "$__tavro_claude_pointer" ]; then
      __tavro_claude_hook_plugin "\${CLAUDE_CONFIG_DIR:-}"
      if [ -n "$__tavro_claude_plugins" ]; then local -x CLAUDE_CODE_PLUGIN_DIRS="$__tavro_claude_plugins"; fi
      command claude "$@"; return
    fi
    # Why: a WSL pane's pointer is relative to the guest home, which the host cannot know at spawn.
    case "$__tavro_claude_pointer" in '~/'*) __tavro_claude_pointer="\${HOME:-}/\${__tavro_claude_pointer#??}" ;; esac
    __tavro_claude_home="$(cat "$__tavro_claude_pointer" 2>/dev/null || :)"
    if [ -n "\${CLAUDE_CONFIG_DIR:-}" ] && [ "$CLAUDE_CONFIG_DIR" != "\${TAVRO_CLAUDE_INJECTED_CONFIG_DIR:-}" ] &&
      { [ -z "\${TAVRO_CLAUDE_USER_CONFIG_DIR:-}" ] || [ "\${CLAUDE_CONFIG_DIR%/}" != "\${TAVRO_CLAUDE_USER_CONFIG_DIR%/}" ]; }; then
      __tavro_claude_hook_plugin "$CLAUDE_CONFIG_DIR"
      if [ -n "$__tavro_claude_plugins" ]; then local -x CLAUDE_CODE_PLUGIN_DIRS="$__tavro_claude_plugins"; fi
      command claude "$@"; return
    fi
    # Why exec: bash can keep the subshell leading Claude's foreground group; zsh exec runs functions, hence unset -f.
    # Why: Tavro's value replaced the user's own at spawn, so System default restores theirs.
    if [ -z "$__tavro_claude_home" ] && [ -n "\${CLAUDE_CONFIG_DIR:-}" ] && [ -n "\${TAVRO_CLAUDE_USER_CONFIG_DIR:-}" ]; then
      __tavro_claude_hook_plugin "$TAVRO_CLAUDE_USER_CONFIG_DIR"
      ( unset TAVRO_CLAUDE_INJECTED_CONFIG_DIR; export CLAUDE_CONFIG_DIR="$TAVRO_CLAUDE_USER_CONFIG_DIR"
        [ -z "$__tavro_claude_plugins" ] || export CLAUDE_CODE_PLUGIN_DIRS="$__tavro_claude_plugins"; unset -f claude; exec claude "$@" ); return
    fi
    if [ -z "$__tavro_claude_home" ]; then
      ( unset CLAUDE_CONFIG_DIR TAVRO_CLAUDE_INJECTED_CONFIG_DIR; unset -f claude; exec claude "$@" ); return
    fi
    case "$__tavro_claude_home" in /*|[A-Za-z]:*) ;; *) return 1 ;; esac
    # Why -m 700: matches the folder Tavro's setup creates; a credentials folder stays private.
    [ -d "$__tavro_claude_home" ] || mkdir -p -m 700 -- "$__tavro_claude_home" 2>/dev/null
    ( export CLAUDE_CONFIG_DIR="$__tavro_claude_home" TAVRO_CLAUDE_INJECTED_CONFIG_DIR="$__tavro_claude_home"; unset -f claude; exec claude "$@" )
  }
fi
unset __tavro_claude_binary
`
}

/** Leading newline separates the preceding codex fragment, which has no trailing newline. */
export function getFishClaudeShellFunction(): string {
  return `
set -l __tavro_claude_type (type -t claude 2>/dev/null)
if test "$__tavro_claude_type" = file; and begin; test -n "$TAVRO_CLAUDE_PROFILE_POINTER"; or test -n "$${CLAUDE_HOOK_PLUGIN_DIR_ENV}"; or test -n "$${MANAGED_CLAUDE_PROXY_ENV}"; or test "$${TAVRO_IMAGE_PROTOCOL_ENV}" = '${TAVRO_IMAGE_PROTOCOL_VALUE}'; end
  # Why: a config folder Tavro never hooked gets Tavro's hooks from its plugin; one already carrying them would post twice.
  function __tavro_claude_hook_plugin
    set -l plugin "$${CLAUDE_HOOK_PLUGIN_DIR_ENV}"
    test -n "$argv[1]"; and test "$argv[1]" != "$TAVRO_CLAUDE_INJECTED_CONFIG_DIR"; and test -n "$plugin"; or return 0
    set -l sep ':'
    string match -qr '^[A-Za-z]:' -- "$plugin"; and set sep ';'
    contains -- "$plugin" (string split -- $sep "$CLAUDE_CODE_PLUGIN_DIRS"); and return 0
    test -f "$plugin/hooks/hooks.json"; or return 0
    test -f "$argv[1]/settings.json"; and string match -qr -- '${CLAUDE_MANAGED_HOOK_COMMAND_PATTERN}' < "$argv[1]/settings.json"; and return 0
    if test -n "$CLAUDE_CODE_PLUGIN_DIRS"; echo "$CLAUDE_CODE_PLUGIN_DIRS$sep$plugin"; else; echo "$plugin"; end
  end
  function claude
    if test -n "$${MANAGED_CLAUDE_PROXY_ENV}"
${fishProxyAssignments}
      set -lx NO_PROXY '${MANAGED_PROXY_LOOPBACK}'
      set -lx no_proxy '${MANAGED_PROXY_LOOPBACK}'
    end
    test "$${TAVRO_IMAGE_PROTOCOL_ENV}" = '${TAVRO_IMAGE_PROTOCOL_VALUE}'; and not set -q CLAUDE_CODE_FORCE_TERMINAL_IMAGES; and set -lx CLAUDE_CODE_FORCE_TERMINAL_IMAGES 1
    if test -z "$TAVRO_CLAUDE_PROFILE_POINTER"
      set -l plugins (__tavro_claude_hook_plugin "$CLAUDE_CONFIG_DIR")
      test -n "$plugins"; and set -lx CLAUDE_CODE_PLUGIN_DIRS "$plugins"
      command claude $argv
      return $status
    end
    # Why: a WSL pane's pointer is relative to the guest home, which the host cannot know at spawn.
    set -l pointer (string replace -r '^~/' "$HOME/" -- "$TAVRO_CLAUDE_PROFILE_POINTER")
    set -l profile (cat "$pointer" 2>/dev/null)
    set -l own (string trim -r -c / -- "$TAVRO_CLAUDE_USER_CONFIG_DIR")
    set -l current (string trim -r -c / -- "$CLAUDE_CONFIG_DIR")
    if test -n "$CLAUDE_CONFIG_DIR"; and test "$CLAUDE_CONFIG_DIR" != "$TAVRO_CLAUDE_INJECTED_CONFIG_DIR"; and begin; test -z "$own"; or test "$current" != "$own"; end
      set -l plugins (__tavro_claude_hook_plugin "$CLAUDE_CONFIG_DIR")
      test -n "$plugins"; and set -lx CLAUDE_CODE_PLUGIN_DIRS "$plugins"
      command claude $argv
      return $status
    end
    # Why command env: a user env function (e.g. grc's) pipes stdout, so Claude would start in --print mode.
    if test -z "$profile"; and test -n "$CLAUDE_CONFIG_DIR"; and test -n "$TAVRO_CLAUDE_USER_CONFIG_DIR"
      set -l plugins (__tavro_claude_hook_plugin "$TAVRO_CLAUDE_USER_CONFIG_DIR")
      test -n "$plugins"; and set -lx CLAUDE_CODE_PLUGIN_DIRS "$plugins"
      command env -u TAVRO_CLAUDE_INJECTED_CONFIG_DIR CLAUDE_CONFIG_DIR="$TAVRO_CLAUDE_USER_CONFIG_DIR" claude $argv
      return $status
    end
    if test -z "$profile"
      command env -u CLAUDE_CONFIG_DIR -u TAVRO_CLAUDE_INJECTED_CONFIG_DIR claude $argv
      return $status
    end
    if not string match -qr '^(/|[A-Za-z]:)' -- "$profile"
      return 1
    end
    test -d "$profile"; or mkdir -p -m 700 -- "$profile" 2>/dev/null
    command env CLAUDE_CONFIG_DIR="$profile" TAVRO_CLAUDE_INJECTED_CONFIG_DIR="$profile" claude $argv
  end
end
set -e __tavro_claude_type
`
}

export function getPowerShellClaudeShellFunction(): string {
  return `$tavroClaudeCommand = Get-Command claude -ErrorAction SilentlyContinue | Select-Object -First 1
if (($env:TAVRO_CLAUDE_PROFILE_POINTER -or $env:${CLAUDE_HOOK_PLUGIN_DIR_ENV} -or $env:${MANAGED_CLAUDE_PROXY_ENV} -or $env:${TAVRO_IMAGE_PROTOCOL_ENV} -ceq '${TAVRO_IMAGE_PROTOCOL_VALUE}') -and $tavroClaudeCommand -and
    $tavroClaudeCommand.CommandType -in @("Application", "ExternalScript")) {
function Global:claude {
    $names = @('CLAUDE_CONFIG_DIR', 'TAVRO_CLAUDE_INJECTED_CONFIG_DIR', 'CLAUDE_CODE_FORCE_TERMINAL_IMAGES', 'CLAUDE_CODE_PLUGIN_DIRS')
    $proxyNames = @(${PROXY_ENVIRONMENT_KEYS.map((key) => `'${key}'`).join(', ')})
    if ($env:${MANAGED_CLAUDE_PROXY_ENV}) { $names += $proxyNames }
    $saved = @{}
    foreach ($name in $names) { $saved[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }
    try {
        if ($env:${MANAGED_CLAUDE_PROXY_ENV}) {
            foreach ($name in $proxyNames) {
                $value = if ($name -ieq 'NO_PROXY') { '${MANAGED_PROXY_LOOPBACK}' } else { $env:${MANAGED_CLAUDE_PROXY_ENV} }
                [Environment]::SetEnvironmentVariable($name, $value, 'Process')
            }
        }
        if ($env:${TAVRO_IMAGE_PROTOCOL_ENV} -ceq '${TAVRO_IMAGE_PROTOCOL_VALUE}' -and -not (Test-Path Env:CLAUDE_CODE_FORCE_TERMINAL_IMAGES)) {
            $env:CLAUDE_CODE_FORCE_TERMINAL_IMAGES = '1'
        }
        $tavroClaudeHome = ''
        if ($env:TAVRO_CLAUDE_PROFILE_POINTER -and (Test-Path -LiteralPath $env:TAVRO_CLAUDE_PROFILE_POINTER -PathType Leaf)) {
            $tavroClaudeHome = [IO.File]::ReadAllText($env:TAVRO_CLAUDE_PROFILE_POINTER).TrimEnd()
        }
        # Why the separator swap: Windows names one folder with either separator.
        $own = ("$env:TAVRO_CLAUDE_USER_CONFIG_DIR" -replace '/', '\\').TrimEnd('\\')
        if (-not $env:TAVRO_CLAUDE_PROFILE_POINTER -or (
            $env:CLAUDE_CONFIG_DIR -and $env:CLAUDE_CONFIG_DIR -ne $env:TAVRO_CLAUDE_INJECTED_CONFIG_DIR -and
            (-not $own -or ("$env:CLAUDE_CONFIG_DIR" -replace '/', '\\').TrimEnd('\\') -ne $own))) {
            # A value set in this pane, other than the user's own, wins.
        } elseif (-not $tavroClaudeHome) {
            Remove-Item Env:TAVRO_CLAUDE_INJECTED_CONFIG_DIR -ErrorAction SilentlyContinue
            if ($env:CLAUDE_CONFIG_DIR -and $env:TAVRO_CLAUDE_USER_CONFIG_DIR) { $env:CLAUDE_CONFIG_DIR = $env:TAVRO_CLAUDE_USER_CONFIG_DIR }
            else { Remove-Item Env:CLAUDE_CONFIG_DIR -ErrorAction SilentlyContinue }
        } elseif (-not [IO.Path]::IsPathRooted($tavroClaudeHome)) {
            $global:LASTEXITCODE = 1
            return
        } else {
            if (-not [IO.Directory]::Exists($tavroClaudeHome)) { $null = New-Item -ItemType Directory -Path $tavroClaudeHome -Force -ErrorAction SilentlyContinue }
            $env:CLAUDE_CONFIG_DIR = $tavroClaudeHome
            $env:TAVRO_CLAUDE_INJECTED_CONFIG_DIR = $tavroClaudeHome
        }
        # Why: a config folder Tavro never hooked gets Tavro's hooks from its plugin; one already carrying them would post twice.
        $tavroPlugin = $env:${CLAUDE_HOOK_PLUGIN_DIR_ENV}
        $tavroConfig = $env:CLAUDE_CONFIG_DIR
        $sep = [IO.Path]::PathSeparator
        $plugins = @("$env:CLAUDE_CODE_PLUGIN_DIRS".Split($sep) | Where-Object { $_ })
        if ($tavroPlugin -and $tavroConfig -and $tavroConfig -ne $env:TAVRO_CLAUDE_INJECTED_CONFIG_DIR -and $plugins -notcontains $tavroPlugin -and
            (Test-Path -LiteralPath (Join-Path $tavroPlugin 'hooks/hooks.json') -PathType Leaf) -and
            -not (Select-String -Quiet -Pattern '${CLAUDE_MANAGED_HOOK_COMMAND_PATTERN}' -LiteralPath (Join-Path $tavroConfig 'settings.json') -ErrorAction SilentlyContinue)) {
            $env:CLAUDE_CODE_PLUGIN_DIRS = (@($plugins) + $tavroPlugin) -join $sep
        }
        $binary = Get-Command claude -CommandType Application,ExternalScript -ErrorAction Stop | Select-Object -First 1
        $claudeArgs = @(__TavroEscapeNativeArgs $binary.Source $args)
        if ($MyInvocation.ExpectingInput) { $input | & $binary.Source @claudeArgs } else { & $binary.Source @claudeArgs }
        $global:LASTEXITCODE = $LASTEXITCODE
    } catch { $global:LASTEXITCODE = 1; Write-Error $_ -ErrorAction Continue }
    finally {
        # Why Remove-Item: on .NET 9+ a $null value (passed as "") creates the variable empty instead of deleting it.
        foreach ($name in $names) {
            if ($null -eq $saved[$name]) { Remove-Item -LiteralPath "Env:$name" -ErrorAction SilentlyContinue }
            else { [Environment]::SetEnvironmentVariable($name, $saved[$name], 'Process') }
        }
    }
}
}
Remove-Variable tavroClaudeCommand -ErrorAction SilentlyContinue
`
}
