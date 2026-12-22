# Shield 三期验证摘要

在 macOS arm64、Node 24.24.0 和二期基线 69ccdef47 上执行。以下为脱敏结果。

## 真实探测

本机返回 container、desktop-linux、stopped、available=false。直接调用 ensureShieldVmReady 得到 TavroShieldBlockedError，错误码 SHIELD_VM_UNAVAILABLE，提示启动 Docker Desktop 或 Colima。

## 自动验证

Vitest 运行 8 个文件，共 38 项通过。Shield 34 项包含三种模拟后端、缺失和真实子进程超时、挂载拒绝、参数边界、出口漂移以及通过 Node 子进程和回环套接字进行的双路二进制转发。Workbench 的 4 项渲染检查全部通过。

pnpm 启动器报 ENOEXEC。直接运行 pnpm 12.18.0 的模块时，工作区 node_modules 软链接触发 ERR_PNPM_UNSAFE_TASK_RUN_STATE_PATH。使用本地 Node 脚本和二进制执行下列检查，均退出 0。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
timeout 60 ./node_modules/.bin/vitest run --config config/vitest.config.ts shield workbench-render-smoke.test.tsx --maxWorkers=2 --reporter=verbose
timeout 900 node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.node.json
timeout 900 node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json
files=$(git diff --name-only 69ccdef47 -- src)
timeout 900 ./node_modules/.bin/oxlint --deny-warnings $files
timeout 900 ./node_modules/.bin/oxfmt --check $files
```

检查 20 个源码和测试文件的增量，未新增同步文件系统调用、同步进程调用或 Zustand selector。渲染测试通过时仍有模型目录和配对服务器空响应的 stderr 提示。

## 增量门禁

运行 node config/scripts/preflight/changed-checks/check-changed.mjs --base=HEAD --maxWorkers=2，退出 1。工作区包构建通过临时启动脚本在 src/packages/process-host 下直接执行 tsx --conditions=tavro-source scripts/build-dist.mjs。42 项中 34 项通过，包含单测、四个类型项目、改动质量、导入边界和主线程阻塞辅助函数检查。

未通过的项目中，daemon-blocking-call-ratchet 指向 rust-mobile-remote-bridge.ts，main-sync-spawn-ratchet 指向已有 Rust 客户端，zod-prefer-lazy-ratchet 指向未改动的 shield-settings-store.ts。

localization coverage 包含二期已有的 Web 代理错误文案，localization catalogs 和 localization extraction 涉及启动更新卡片等翻译键。test file runners 未收集 install-macos-app-safely.test.mjs，react-compiler-compat-ratchet 指向 WorkerDockRoster.tsx。
