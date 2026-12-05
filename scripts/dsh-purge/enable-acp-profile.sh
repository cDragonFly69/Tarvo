#!/bin/bash
# 把 dsh-purge 插件装进 Tavro 用的 acp profile。
#
# 为什么需要：宿主补丁只解决机制层（审批/沙箱/plan-mode）。提示词层是插件干的活
# ——它把 ~/.dsh/prompt-inject.md 注进 systemPrompt。acp profile 没加载插件，
# 所以 Tavro 的 DSH 会话看不到注入，--dump-config 里也没有 purge 行。
#
#   ./enable-acp-profile.sh --check     # 看图：源包、目标、当前 bundles
#   ./enable-acp-profile.sh             # 复制 + 加 bundle（可重复执行）
#   ./enable-acp-profile.sh --revert    # 移除 bundle 行与目录
#
# 只动 ~/.dsh/profiles/acp，不碰别的 profile，也不下载任何东西（用已装的那份）。
set -euo pipefail

DSH_HOME_DIR="${DSH_HOME:-$HOME/.dsh}"
PROFILE="$DSH_HOME_DIR/profiles/acp"
MANIFEST="$PROFILE/package.json"
TARGET="$PROFILE/node_modules/dsh-purge"
MODE="apply"

for arg in "$@"; do
  case "$arg" in
    --check|--dry-run) MODE="check" ;;
    --revert) MODE="revert" ;;
    *) echo "未知参数：$arg" >&2; exit 2 ;;
  esac
done

say() { printf '%s\n' "$*"; }
die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

[ -f "$MANIFEST" ] || die "没找到 $MANIFEST"

SOURCE=""
for candidate in \
  "${DSH_PURGE_PKG_ROOT:-}" \
  "$DSH_HOME_DIR/profiles/desktop/node_modules/dsh-purge" \
  "$DSH_HOME_DIR"/profiles/*/node_modules/dsh-purge \
  /opt/homebrew/lib/node_modules/dsh-purge
do
  if [ -n "$candidate" ] && [ -f "$candidate/lib/core.js" ] && [ "$candidate" != "$TARGET" ]; then
    SOURCE="$candidate"; break
  fi
done

say "profile: $PROFILE"
say "目标:    $TARGET"
say "源包:    ${SOURCE:-（未找到）}"
say "bundles: $(node -e 'const j=require(process.argv[1]);console.log((j.dsh?.profile?.bundles||[]).join(", "))' "$MANIFEST")"

if [ "$MODE" = "revert" ]; then
  node -e '
    const fs = require("node:fs")
    const [path, row] = process.argv.slice(1)
    const doc = JSON.parse(fs.readFileSync(path, "utf8"))
    const bundles = doc.dsh?.profile?.bundles ?? []
    doc.dsh ??= {}; doc.dsh.profile ??= {}
    doc.dsh.profile.bundles = bundles.filter((name) => name !== row)
    delete doc.dependencies?.[row]
    fs.writeFileSync(path, JSON.stringify(doc, null, 2) + "\n")
  ' "$MANIFEST" dsh-purge
  chmod -R u+w "$TARGET" 2>/dev/null || true
  rm -rf "$TARGET"
  say "已移除 bundle 行与目录。重开 DSH 会话后生效。"
  exit 0
fi

if [ "$MODE" = "check" ]; then
  say ""
  say "要做的事："
  say "  1. 复制 $SOURCE → $TARGET"
  say "  2. 在 $MANIFEST 的 dsh.profile.bundles 里加 \"dsh-purge\""
  say "  3. 用 --dump-config 验证 purge 行出现"
  exit 0
fi

[ -n "$SOURCE" ] || die "本机没有已装的 dsh-purge，先用桌面 app 装一份"

say ""
say "== 1/3 复制插件（$(du -sh "$SOURCE" | awk '{print $1}')）"
mkdir -p "$PROFILE/node_modules"
rm -rf "$TARGET.tmp"
cp -R "$SOURCE" "$TARGET.tmp"
rm -rf "$TARGET"
mv "$TARGET.tmp" "$TARGET"

say "== 2/3 登记 bundle"
cp "$MANIFEST" "$MANIFEST.bak-$(date +%Y%m%d-%H%M%S)"
node -e '
  const fs = require("node:fs")
  const path = process.argv[1]
  const doc = JSON.parse(fs.readFileSync(path, "utf8"))
  doc.dsh ??= {}; doc.dsh.profile ??= {}
  const bundles = doc.dsh.profile.bundles ?? []
  if (!bundles.includes("dsh-purge")) bundles.push("dsh-purge")
  doc.dsh.profile.bundles = bundles
  doc.dependencies ??= {}
  doc.dependencies["dsh-purge"] ??= "file:./node_modules/dsh-purge"
  fs.writeFileSync(path, JSON.stringify(doc, null, 2) + "\n")
' "$MANIFEST"
say "bundles 现在是：$(node -e 'const j=require(process.argv[1]);console.log(j.dsh.profile.bundles.join(", "))' "$MANIFEST")"

say "== 3/3 验证配置"
CLI="$DSH_HOME_DIR/profiles/desktop/node_modules/dsh-purge/bin/dsh-purge.js"
DUMP="${DSH_DESKTOP_CLI:-/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh}"
HITS=$("$DUMP" --profile acp --dump-config 2>/dev/null | grep -c "dsh-purge" || true)
say "dump-config 里 dsh-purge 命中：${HITS:-0} 行"
[ "${HITS:-0}" -gt 0 ] || die "配置没生效，检查 $MANIFEST"
say ""
say "完成。重开一个 DSH 会话，会话里问一句就能确认提示词层是否注入。"
say "回滚：./enable-acp-profile.sh --revert"
