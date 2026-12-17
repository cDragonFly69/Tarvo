// Keep the same root across SSH sessions, including sessions without XDG_RUNTIME_DIR.
export const TAVROD_LINUX_HOME = [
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
  'LC_ALL=C ls -ldn /var/tmp | awk \'NR == 1 && substr($1,1,10) == "drwxrwxrwt" && $3 == 0 {ok=1} END {exit !ok}\' || tavro_home_error "Unsafe /var/tmp";',
  'HOME="/var/tmp/tavro-$tavro_uid";',
  '(umask 077; mkdir "$HOME") 2>/dev/null || [ -d "$HOME" ] || tavro_home_error "Cannot create private fallback HOME";',
  'LC_ALL=C ls -ldn "$HOME" | awk -v uid="$tavro_uid" \'NR == 1 && substr($1,1,10) == "drwx------" && $3 == uid {ok=1} END {exit !ok}\' &&',
  '[ ! -L "$HOME" ] && [ -w "$HOME" ] && [ -x "$HOME" ] || tavro_home_error "Unsafe fallback HOME (expected owner-only directory)";',
  'export HOME; fi;'
].join(' ')

export function tavrodFallbackHome(path: string): string | undefined {
  return /^(\/var\/tmp\/tavro-\d+)(?:\/\.tavro(?:-[a-f0-9]{8})?)?$/u.exec(path)?.[1]
}
