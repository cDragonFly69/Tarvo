import { quotePosixShell } from '../../../shared/shell/launch/shell-argument-quoting'

export type TavrodLinuxHomeOptions = {
  /** Isolated roots for shell tests; production uses /var/tmp and /tmp. */
  varTmp?: string
  tmp?: string
}

// Keep the same root across SSH sessions, including sessions without XDG_RUNTIME_DIR.
export function tavrodLinuxHomeCommand(options: TavrodLinuxHomeOptions = {}): string {
  const varTmp = quotePosixShell(options.varTmp ?? '/var/tmp')
  const tmp = quotePosixShell(options.tmp ?? '/tmp')
  return [
    'if ! { [ -d "$HOME" ] && [ -w "$HOME" ] && [ -x "$HOME" ]; }; then',
    'tavro_home_error() { echo "Tavro: $1" >&2; exit 1; };',
    '[ "${TAVRO_DISABLE_HOME_FALLBACK-}" != 1 ] || tavro_home_error "HOME unavailable and fallback disabled";',
    // Never bypass an existing profile or activation fence on a read-only mount.
    'if [ -d "$HOME" ]; then',
    '[ -r "$HOME" ] && [ -x "$HOME" ] || tavro_home_error "Cannot inspect HOME for existing state";',
    'for p in "$HOME"/.tavro "$HOME"/.tavro-*; do',
    '[ ! -e "$p" ] && [ ! -L "$p" ] || tavro_home_error "Read-only HOME contains Tavro state"; done; fi;',
    'tavro_uid=$(id -u) || tavro_home_error "Cannot identify SSH user";',
    'case "$tavro_uid" in ""|*[!0-9]*) tavro_home_error "Invalid SSH uid";; esac;',
    `tavro_var_tmp=${varTmp};`,
    `tavro_tmp=${tmp};`,
    // GNU and BusyBox stat both expose raw mode and numeric owner; ls -ldn ignores SELinux '.'/'+' suffixes.
    'tavro_backend=none; tavro_type=unreadable; tavro_perm=unknown; tavro_oct=; tavro_owner=unknown;',
    'tavro_inspect() {',
    'tavro_path=$1; tavro_backend=none; tavro_type=unreadable; tavro_perm=unknown; tavro_oct=; tavro_owner=unknown;',
    'tavro_meta=$(LC_ALL=C stat -c \'%f %a %u\' "$tavro_path" 2>/dev/null) || tavro_meta=;',
    'if [ -n "$tavro_meta" ]; then',
    'set -- $tavro_meta;',
    'if [ "$#" -eq 3 ]; then',
    'tavro_hex=$1; tavro_oct=$2; tavro_own=$3;',
    'case "$tavro_hex" in ""|*[!0-9a-fA-F]*) tavro_hex=;; esac;',
    'case "$tavro_oct" in ""|*[!0-7]*) tavro_oct=;; esac;',
    'case "$tavro_own" in ""|*[!0-9]*) tavro_own=;; esac;',
    'if [ -n "$tavro_hex" ] && [ -n "$tavro_oct" ] && [ -n "$tavro_own" ]; then',
    'while :; do case "$tavro_hex" in 0?*) tavro_hex=${tavro_hex#0};; *) break;; esac; done;',
    'while :; do case "$tavro_oct" in 0?*) tavro_oct=${tavro_oct#0};; *) break;; esac; done;',
    'while :; do case "$tavro_own" in 0?*) tavro_own=${tavro_own#0};; *) break;; esac; done;',
    'case "$tavro_hex" in 4???) tavro_type=directory;; [Aa]???) tavro_type=symlink;; 8???) tavro_type=regular;; [0-9a-fA-F]???) tavro_type=other;; *) tavro_type=unreadable;; esac;',
    'if [ "$tavro_type" != unreadable ]; then tavro_backend=stat; tavro_perm=0$tavro_oct; tavro_owner=$tavro_own; fi;',
    'fi; fi; fi;',
    'if [ "$tavro_backend" = none ]; then',
    'tavro_meta=$(LC_ALL=C ls -ldn "$tavro_path" 2>/dev/null | awk \'NR == 1 { print substr($1,1,10), $3 }\') || tavro_meta=;',
    'if [ -n "$tavro_meta" ]; then',
    'set -- $tavro_meta;',
    'if [ "$#" -eq 2 ]; then tavro_backend=ls; tavro_perm=$1; tavro_owner=$2; case "$tavro_perm" in d*) tavro_type=directory;; l*) tavro_type=symlink;; -*) tavro_type=regular;; *) tavro_type=other;; esac; fi; fi; fi;',
    'if [ -L "$tavro_path" ]; then tavro_type=symlink; elif [ "$tavro_backend" = none ] && [ ! -e "$tavro_path" ]; then tavro_type=missing; fi;',
    '};',
    'tavro_note() { tavro_diag="${tavro_diag:+$tavro_diag; }$1: type=$tavro_type mode=$tavro_perm owner=$tavro_owner (expected $2)"; };',
    'tavro_mode_is() { case "$tavro_backend" in stat) [ "$((0$tavro_oct))" -eq "$((0$1))" ];; ls) [ "$tavro_perm" = "$2" ];; *) return 1;; esac; };',
    'tavro_diag=; tavro_base=; tavro_xdg=${XDG_RUNTIME_DIR-};',
    'if [ -n "$tavro_xdg" ]; then',
    'while :; do case "$tavro_xdg" in */) tavro_xdg=${tavro_xdg%/};; *) break;; esac; done;',
    'case "$tavro_xdg" in /*) ;; *) tavro_xdg=;; esac;',
    'case "$tavro_xdg" in *[!ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789._/-]*) tavro_xdg=;; esac;',
    'case "$tavro_xdg" in ""|/|*//*|*/./*|*/../*|*/.|*/..) tavro_xdg=;; esac;',
    'if [ -n "$tavro_xdg" ]; then',
    'tavro_inspect "$tavro_xdg";',
    'if [ ! -L "$tavro_xdg" ] && [ "$tavro_type" = directory ] && [ "$tavro_owner" = "$tavro_uid" ] && tavro_mode_is 700 drwx------ && [ -w "$tavro_xdg" ] && [ -x "$tavro_xdg" ]; then tavro_base=$tavro_xdg; else tavro_note XDG_RUNTIME_DIR "directory mode=0700 owner=$tavro_uid"; fi;',
    'else tavro_diag="XDG_RUNTIME_DIR: unavailable or invalid"; fi;',
    'else tavro_diag="XDG_RUNTIME_DIR: unavailable"; fi;',
    'for tavro_name in /var/tmp /tmp; do',
    'case "$tavro_name" in /var/tmp) tavro_root=$tavro_var_tmp;; *) tavro_root=$tavro_tmp;; esac;',
    '[ -z "$tavro_base" ] || break;',
    'tavro_inspect "$tavro_root";',
    'if [ ! -L "$tavro_root" ] && [ "$tavro_type" = directory ] && [ "$tavro_owner" = 0 ] && tavro_mode_is 1777 drwxrwxrwt && [ -w "$tavro_root" ] && [ -x "$tavro_root" ]; then tavro_base=$tavro_root; else tavro_note "$tavro_name" "directory mode=1777 owner=0"; fi;',
    'done;',
    '[ -n "$tavro_base" ] || tavro_home_error "No safe fallback HOME ($tavro_diag)";',
    'HOME="$tavro_base/tavro-$tavro_uid";',
    '(umask 077; mkdir "$HOME") 2>/dev/null || [ -d "$HOME" ] || tavro_home_error "Cannot create private fallback HOME";',
    'tavro_inspect "$HOME";',
    'if ! { [ ! -L "$HOME" ] && [ "$tavro_type" = directory ] && [ "$tavro_owner" = "$tavro_uid" ] && tavro_mode_is 700 drwx------ && [ -w "$HOME" ] && [ -x "$HOME" ]; }; then tavro_home_error "Unsafe fallback HOME (type=$tavro_type mode=$tavro_perm owner=$tavro_owner; expected owner-only directory)"; fi;',
    'export HOME; fi;'
  ].join(' ')
}

export const TAVROD_LINUX_HOME = tavrodLinuxHomeCommand()

const FALLBACK_HOME_PATH = /^(\/(?:[A-Za-z0-9._-]+\/)+tavro-\d+)(?:\/\.tavro(?:-[a-f0-9]{8})?)?$/u

export function tavrodFallbackHome(path: string): string | undefined {
  const base = FALLBACK_HOME_PATH.exec(path)?.[1]
  if (!base) {
    return undefined
  }
  const segments = base.split('/').slice(1)
  return segments.some((segment) => segment === '' || segment === '.' || segment === '..')
    ? undefined
    : base
}
