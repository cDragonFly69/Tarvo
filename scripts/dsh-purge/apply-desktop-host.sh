#!/bin/bash
# 把 dsh-purge 的补丁真正打进 /Applications/DeepSeek Harness.app。
#
# 为什么需要这一步：插件装在 profile 里只激活提示词层和 tools，宿主代码那 86 条
# 补丁要落到 Resources/app 下才算数，而 app.asar 封着的时候一条都枚举不出来
# （status 会显示 0/86、asar_still_sealed=true）。
#
# 作用域（默认最小）：
#   --yes              只打桌面宿主这一个 @deepseek-ai 根（单宿主接口，不碰别的树）
#   --yes --all-hosts  走插件自己的 --apply：对 enumeratePatchAiBases() 的每个宿主
#                      backup + apply（本机会把 Kernex 那份 web 宿主也重跑一遍，幂等）
#
#   ./apply-desktop-host.sh                       # 自检 + 打印作用域，不动磁盘
#   ./apply-desktop-host.sh --yes                 # 备份 → 退 app → 解包 → 打补丁 → 重启
#   ./apply-desktop-host.sh --yes --all-hosts     # 同上，但按插件默认的多宿主范围
set -euo pipefail

BUNDLE="${DSH_DESKTOP_BUNDLE:-/Applications/DeepSeek Harness.app}"
EXE="$BUNDLE/Contents/MacOS/DeepSeek Harness"
RESOURCES="$BUNDLE/Contents/Resources"
DSH_HOME_DIR="${DSH_HOME:-$HOME/.dsh}"
LOG_DIR="$DSH_HOME_DIR/dsh-purge"
BACKUP_DIR="$LOG_DIR/app-backups/$(date +%Y%m%d-%H%M%S)"
LOG="$LOG_DIR/apply-desktop-host.log"
MODE="check"
HOSTS="only"

for arg in "$@"; do
  case "$arg" in
    --yes|-y) MODE="apply" ;;
    --check|--dry-run) MODE="check" ;;
    --only-desktop) HOSTS="only" ;;
    --all-hosts) HOSTS="all" ;;
    *) echo "未知参数：$arg" >&2; exit 2 ;;
  esac
done

say() { printf '%s\n' "$*"; }
die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

mkdir -p "$LOG_DIR"
exec > >(tee -a "$LOG") 2>&1
say "== $(date '+%F %T') apply-desktop-host mode=$MODE hosts=$HOSTS"

# 插件按 cwd 探测 web 宿主；钉在 Resources 里，别让它扫到别的仓库。
cd "$RESOURCES"

core() { DSH_SURFACE=desktop DSH_DESKTOP_INSTALL="$BUNDLE" node "$@"; }

# ---- 0) preflight -----------------------------------------------------------
[ -d "$BUNDLE" ] || die "没找到 $BUNDLE"
[ -x "$EXE" ] || die "没找到可执行文件 $EXE"

PKG_ROOT=""
for candidate in \
  "${DSH_PURGE_PKG_ROOT:-}" \
  "$DSH_HOME_DIR/profiles/desktop/node_modules/dsh-purge" \
  "$DSH_HOME_DIR"/profiles/*/node_modules/dsh-purge \
  /opt/homebrew/lib/node_modules/dsh-purge \
  /usr/local/lib/node_modules/dsh-purge
do
  if [ -n "$candidate" ] && [ -f "$candidate/lib/core.js" ] && [ -f "$candidate/bin/dsh-purge.js" ]; then
    PKG_ROOT="$candidate"; break
  fi
done
[ -n "$PKG_ROOT" ] || die "没找到 dsh-purge 包根（先在某个 profile 里装一份）"

if [ -d "$RESOURCES/app" ]; then
  say "宿主状态：已解包（Resources/app 存在）"
else
  say "宿主状态：封包（app.asar $(( $(stat -f%z "$RESOURCES/app.asar" 2>/dev/null || echo 0) / 1048576 )) MB）"
fi
AVAIL_GB=$(( $(df -g "$RESOURCES" | awk 'NR==2 {print $4}') ))
[ "$AVAIL_GB" -ge 3 ] || die "磁盘只剩 ${AVAIL_GB}GB，解包要 3GB 以上"

say "包根：$PKG_ROOT"
say ""
say "作用域 / 会被写到的 @deepseek-ai 根："
ENUMERATED=$(core -e '
  import(process.argv[1]).then((m) => {
    for (const host of m.enumeratePatchAiBases({ discover: true })) console.log(host)
  })
' "$PKG_ROOT/lib/core.js")
if [ -n "$ENUMERATED" ]; then say "$ENUMERATED" | sed 's/^/  [枚举] /'; else say "  （枚举为空）"; fi
say "  [目标] $RESOURCES/app/dsh/node_modules/@deepseek-ai"
if [ "$HOSTS" = "only" ]; then
  say "  → 默认只写 [目标]；上面那些 [枚举] 不碰。要连它们一起写用 --all-hosts。"
else
  say "  → --all-hosts：上面每个 [枚举] 都会 backup + 重跑（幂等，已打过的记 already）。"
fi

say ""
say "当前状态："
core "$PKG_ROOT/bin/dsh-purge.js" --status | head -12 || true

if [ "$MODE" = "check" ]; then
  say ""
  say "计划（未执行）："
  say "  1. ditto 整包备份到 $BACKUP_DIR"
  say "  2. 退出 DeepSeek Harness（写入解包目录时避免它读半成品）"
  say "  3. 解包 + 写补丁（只写桌面这一个宿主）"
  say "  4. 启动器：chmod +x，并改成优先 app/；asar 原地保留当回滚"
  say "  5. 校验 --status 与 patch 标记，重开 app"
  say ""
  say "确认执行：./apply-desktop-host.sh --yes"
  exit 0
fi

# ---- 1) backup -------------------------------------------------------------
say ""
say "== 1/6 备份整包 → $BACKUP_DIR"
mkdir -p "$BACKUP_DIR"
ditto "$BUNDLE" "$BACKUP_DIR/DeepSeek Harness.app"
cp "$LOG_DIR/desktop-install.txt" "$BACKUP_DIR/" 2>/dev/null || true
# 插件的 host-backups 是两个宿主共用的一个桶；先把清单快照下来，回滚时才有据可查。
ls "$LOG_DIR/host-backups" 2>/dev/null > "$BACKUP_DIR/host-backups-manifest.txt" || true
say "备份完成（$(du -sh "$BACKUP_DIR" | awk '{print $1}')）"

# ---- 2) quit app -----------------------------------------------------------
say "== 2/6 退出 app"
osascript -e 'quit app "DeepSeek Harness"' 2>/dev/null || true
for _ in $(seq 1 30); do
  pgrep -f "$EXE" >/dev/null || break
  sleep 1
done
if pgrep -f "$EXE" >/dev/null; then
  say "还在跑，强制退出"
  pkill -f "$EXE" || true
  sleep 2
fi
pgrep -f "$EXE" >/dev/null && die "进程没退干净，asar 改名会 EBUSY"
say "已退出"

# ---- 3) apply --------------------------------------------------------------
say "== 3/6 解包 + 打补丁（几分钟，别打断）"
if [ "$HOSTS" = "only" ]; then
  core -e '
    import(process.argv[1]).then(async (pkg) => {
      const opened = await pkg.resolveOfficialAiBase(null, { forApply: true })
      const aiBase = opened.aiBase
      if (!aiBase) { console.error("ERROR: 解包后仍拿不到宿主根"); process.exit(3) }
      console.log("target:", aiBase)
      await pkg.backupAll(aiBase)
      const report = await pkg.applyPatches(aiBase, pkg.ALL_PATCHES, {
        preserveClientBundles: false,
        forApply: true
      })
      const count = (s) => report.filter((row) => row.status === s).length
      console.log(
        `applied=${count("applied")} already=${count("already")} na=${count("na")} ` +
          `failed=${count("failed")} pattern_not_found=${count("pattern_not_found")}`
      )
      console.log("markersWritten:", pkg.hostCleanMarkersPresent(aiBase))
    })
  ' "$PKG_ROOT/lib/core.js"
else
  set +e
  ELECTRON_RUN_AS_NODE=1 DSH_SURFACE=desktop DSH_DESKTOP_INSTALL="$BUNDLE" \
    DSH_HOME="$DSH_HOME_DIR" "$EXE" "$PKG_ROOT/bin/dsh-purge.js" --apply
  say "apply 退出码：$?"
  set -e
fi

# 启动器优先走打过补丁的 app/，asar 留作回滚副本。
LAUNCHER="$RESOURCES/runtime/cli/bin/dsh"
if [ -f "$LAUNCHER" ] && ! grep -q "优先用解包并打过补丁" "$LAUNCHER"; then
  python3 - "$LAUNCHER" <<'PYEOF'
import sys
path = sys.argv[1]
text = open(path).read()
begin = text.index("# dsh-purge cli entry begin")
end = text.index("# dsh-purge cli entry end") + len("# dsh-purge cli entry end")
block = """# dsh-purge cli entry begin
# Tavro 的 ACP 会话 spawn 的就是这条 shim；优先用解包并打过补丁的 app/，
# 没有才退回官方 asar。asar 保留原地当回滚副本。
entry="$resources/app/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js"
if [ ! -f "$entry" ]; then entry="$resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js"; fi
if [ ! -f "$entry" ]; then entry="$resources/app.asar.unpacked/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js"; fi
# dsh-purge cli entry end"""
open(path, "w").write(text[:begin] + block + text[end:])
PYEOF
fi

# 插件重写启动器时丢了 +x，Tavro spawn 的就是它。
chmod +x "$RESOURCES/runtime/cli/bin/dsh" 2>/dev/null || true
"$RESOURCES/runtime/cli/bin/dsh" --version >/dev/null 2>&1 \
  && say "启动器可执行：$("$RESOURCES/runtime/cli/bin/dsh" --version 2>/dev/null)" \
  || say "启动器仍不可执行，检查 $RESOURCES/runtime/cli/bin/dsh"

# ---- 4) verify files -------------------------------------------------------
say "== 4/6 校验落盘"
AI_UNPACKED="$RESOURCES/app/dsh/node_modules/@deepseek-ai"
[ -d "$AI_UNPACKED" ] || die "解包目录不存在，apply 没走到解包那一步（看上一条输出）"
MARKER_FILE="$AI_UNPACKED/dsh-agent-instructions/lib/index.js"
if [ -f "$MARKER_FILE" ]; then
  HITS=$(grep -c "ACTIVE and MANDATORY" "$MARKER_FILE" 2>/dev/null || true)
  say "patch #1 标记命中：${HITS:-0} 处（0 表示提示词层没打进去）"
else
  say "缺少 $MARKER_FILE，跳过标记校验"
fi
say ""
say "清洗后状态："
core "$PKG_ROOT/bin/dsh-purge.js" --status | head -14 || true

# ---- 5) relaunch -----------------------------------------------------------
say "== 5/6 重开 app"
open -a "$BUNDLE" || true
sleep 6
if pgrep -f "$EXE" >/dev/null; then
  say "app 起来了"
else
  say "app 没起来 —— 内容改动让 Developer ID 签名失效了，ad-hoc 重签后重试"
  codesign --force --deep --sign - "$BUNDLE"
  codesign -dv "$BUNDLE" 2>&1 | head -3 || true
  open -a "$BUNDLE" || true
  sleep 6
  pgrep -f "$EXE" >/dev/null || die "仍是起不来，还原：ditto \"$BACKUP_DIR/DeepSeek Harness.app\" \"$BUNDLE\""
  say "ad-hoc 重签后起来了"
fi

# ---- 6) next steps ---------------------------------------------------------
say "== 6/6 完成"
say "· Tavro 的 acp 会话跑的就是这份 host code，重开一个 DSH 会话即可生效"
say "· app 自动更新会覆盖补丁，更新后重跑本脚本"
say "· 还原：ditto \"$BACKUP_DIR/DeepSeek Harness.app\" \"$BUNDLE\""
