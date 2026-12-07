#!/usr/bin/env bash
set -euo pipefail

if ! command -v python3 >/dev/null 2>&1; then
  printf '%s\n' 'Tavro 部署需要 Python 3.9+；请安装后重新运行。' >&2
  exit 1
fi
repo_dir=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
exec python3 -B "$repo_dir/cloud/deploy/auth/deploy.py" "$@"
