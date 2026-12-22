# 热覆盖与 app.asar 重启保护交付报告

日期：2026-12-22
范围：安装安全锁、运行期 app.asar 自检、工作台重启横幅与 BUG-068
结论：代码和定向门禁已完成；完整 pnpm 门禁受宿主 pnpm 12.18.0 ENOEXEC 阻塞，未执行真实安装覆盖。

本轮加固修复了 AppleScript 参数注入、目标进程误匹配、超时校验与临时文件回滚，并将 app.asar guard 改为单一幂等注册点。更新状态现在持久保存在主进程内，新窗口会通过 IPC 查询并显示横幅。

## 1. 一句话结论

Tavro 现在会阻止在主进程运行时直接覆盖应用包，并在检测到磁盘版本变化后给出温和重启入口。重启动作沿用现有 Electron relaunch 和 renderer checkpoint 生命周期，不会在运行中的旧包上继续加载新分片。真实 `/Applications/Tavro.app` 安装没有执行，因为任务明确禁止覆盖或打包。

## 2. 做完了什么

**安全安装。** 安装脚本识别目标应用的主可执行文件并排除自身 PID，运行中把产物复制到暂存包，退出后才原子切换；非运行态也通过临时目录和 rename 替换，失败时保留旧包。退出超时仅接受 100–300000 毫秒的有限整数，AppleScript 通过 argv 传递应用名。实现位于 `scripts/install-macos-app-safely.mjs`。

**运行期保护。** 打包态启动时异步记录 `app.asar` 的 inode、mtime 和 size；guard 只有一个注册入口并具有幂等保护。子进程事件只有在明确异常原因和命中模块错误特征时才触发检查；确认文件变化时保留更新状态，即使当时没有窗口也不会丢失。实现位于 `src/main/app-bundle/app-asar-integrity.ts`。

**重启横幅。** 工作台顶部先订阅事件，再查询主进程当前更新状态，因此新打开的窗口也能显示提醒；提供非阻塞中英文横幅和重启操作。实现位于 `src/renderer/src/app-shell/AppBundleUpdatedBanner.tsx`。

**缺陷记录。** 已追加 BUG-068，记录现象、根因、两层修复、验证范围和后续重构约束。记录位于 `docs/bug-checklist.md`。

## 3. 没做完什么

**真实安装包验收未做。** 没有覆盖或拉起 `/Applications/Tavro.app`，因为用户明确禁止这两项破坏性操作；需要用户在独立测试包和受控安装环境中执行脚本的 `--source`、`--apply-staged` 与 `--relaunch` 流程。

**仓库标准 pnpm gate 未做。** 宿主 pnpm 切换到声明版本时返回 `ENOEXEC`，所以不能声称 `pnpm check:changed`、`tc:node` 或 `tc:web` 通过；已经使用邻近工作树依赖直接运行等价的 TypeScript、Vitest、oxlint 和 oxfmt 检查。

## 4. 证据

### 测试

定向 Vitest 通过 4 个测试文件、10 项断言；其中 `workbench-render-smoke.test.tsx` 单独运行通过 4/4。直接 TypeScript 检查通过 Node 和 Web 两个项目，oxlint 与 oxfmt 检查也通过。

```sh
./node_modules/.bin/vitest run --config config/vitest.config.ts \
  scripts/install-macos-app-safely.test.mjs \
  src/main/app-bundle/app-asar-integrity.test.ts \
  src/renderer/src/app-shell/AppBundleUpdatedBanner.test.tsx \
  src/renderer/src/app-shell/workbench-render-smoke.test.tsx
./node_modules/.bin/tsc --noEmit -p config/tsconfig.node.json
./node_modules/.bin/tsc --noEmit -p config/tsconfig.tc.web.json
```

- `src/renderer/src/app-shell/AppBundleUpdatedBanner.test.tsx`：覆盖事件到达和窗口挂载后读取已持久化状态。
- 独立 guard 用例覆盖幂等注册与无关 child-process-gone 事件忽略。

测试证明了脚本计划、参数安全、指纹比较、错误特征识别和横幅交互；它们不证明真实签名安装包或 `/Applications` 权限环境。

### 构建

没有打包，也没有写入或替换 `/Applications/Tavro.app`。宿主 Node 为 v26.12.1，而仓库声明 Node 24；因此仅执行了不改写安装目录的静态和定向测试。

## 5. 需要你决定的问题

无。当前实现遵循用户指定的“默认暂存、明确动作后切换”策略。

## 6. 怎么自己复核

在安装包测试目录准备一个新的 `.app`，确认 Tavro 未运行后执行以下定向测试；不要把 `--app-path` 指向真实用户安装，除非已经进入隔离环境。

```sh
pnpm vitest run --config config/vitest.config.ts \
  scripts/install-macos-app-safely.test.mjs \
  src/main/app-bundle/app-asar-integrity.test.ts \
  src/renderer/src/app-shell/AppBundleUpdatedBanner.test.tsx \
  src/renderer/src/app-shell/workbench-render-smoke.test.tsx
```

## 7. 参考

- 缺陷记录：`docs/bug-checklist.md` 的 BUG-068
- 安装脚本：`scripts/install-macos-app-safely.mjs`
- 主进程保护：`src/main/app-bundle/app-asar-integrity.ts`
- 渲染横幅：`src/renderer/src/app-shell/AppBundleUpdatedBanner.tsx`
- 呈现规范：`docs/reporting.md`

---

改动尚未提交，留在 `cDragonFly69/feat-hot-overwrite-and-asar-restart-guard`；未执行 git push。
