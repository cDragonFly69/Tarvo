# Tavro Shield「完全隔离」OrbStack 自动探测与一键配置闭环报告

日期：2026-12-23
范围：Tavro Shield 完全隔离档的虚拟环境探测、一键启动配置与前端自动刷新
结论：本机已安装的 OrbStack 能被正确识别，点击一次即可完成启动、隔离配置与体检，失败可重试。

## 1. 一句话结论

本机已经装好的 OrbStack 或 Docker 现在会被自动认出来，不会再被误判成未安装。点「一键启动并配置」后，界面会从 1/3 走到 3/3 再到已开启完全隔离，中途不会出现按钮消失或卡住。如果等待超时或启动失败，界面会用大白话说明原因并保留重试按钮。本轮只做了本地提交，没有推送到远端。

## 2. 做完了什么

**准确识别本机已装环境。** 探测逻辑不再只看命令名，而是直接检查常见安装位置、应用程序目录、命令行工具路径和 Docker 连接入口，因此即使应用启动时环境变量里没有常见路径，也能认出已经装好的 OrbStack 或 Docker。界面会明确区分未安装、已安装未启动、已就绪三种状态，并在两者都安装时以真正正在提供服务的那一个为准。落在主进程的虚拟环境探测与安装检测模块。

**一键启动并配置。** 点击按钮后会依次拉起应用、带超时地等待环境就绪、自动完成完全隔离配置与代理识别和体检，界面显示 1/3、2/3、3/3 的分步进度。整个过程有超时上限，不会无限等待；失败或超时会显示中文原因并恢复重试按钮，重复点击也只触发一次。落在主进程的一键配置流程、进程间接口与预加载桥接。

**弹窗和窗口自动刷新。** 打开弹窗、切换完全隔离档位、窗口重新获得焦点或页面从后台回到前台时，会自动静默重新检查一次环境状态，并做了去重防抖。未就绪时以较低频率温和轮询，弹窗关闭、组件卸载、页面隐藏或环境就绪后立即停止并清理定时器。落在渲染进程的 Shield 面板钩子与轮询逻辑。

**所有提示使用大白话。** 新增的进度、失败和重试文案都避免内部工程术语，出错时只把原始英文或接口报错写到控制台，界面展示中文说明。中英文语言包已同步更新。问题记录已写入 `docs/bug-checklist.md` 的 BUG-080。

## 3. 没做完什么

**没有在可见的桌面窗口里人工点一遍。** 本轮通过组件测试验证了弹窗内的进度、失败重试、焦点与页面可见性刷新逻辑，也用真实主进程探测函数核验了本机环境，但没有启动完整桌面应用做截图验收。需要用户在安装新版后打开完全隔离弹窗确认实际观感。

**没有推送远端。** 按要求只做了本地提交，分支 `cDragonFly69/fix-shield-orbstack-autodetect` 尚未推送或开 PR。

## 4. 证据

### 本机实机探测

直接调用主进程的安装检测与运行时探测函数，在当前 Mac 上得到：

```text
INSTALLATION {
  "installedAppName": "OrbStack",
  "installedAppPath": "/Applications/OrbStack.app",
  "orbCliPath": "/usr/local/bin/orbctl",
  "dockerCliPath": "/usr/local/bin/docker",
  "hasOrbStackSocket": true,
  "hasDockerSocket": true,
  "hasOrbStack": true,
  "hasDocker": true
}
RUNTIME {
  "networkMode": "transparent-tun",
  "available": true,
  "backend": "orbstack",
  "vmName": "orbstack",
  "version": "29.8.2",
  "state": "running",
  "installedAppName": "OrbStack",
  "installHint": ""
}
```

```sh
./node_modules/.bin/tsx -e "
import { detectVmInstallation, probeShieldVmRuntime } from './src/main/security/shield/vm/shield-vm-runtime-probe.ts';
(async () => {
  console.log(JSON.stringify(await detectVmInstallation(), null, 2));
  console.log(JSON.stringify(await probeShieldVmRuntime(), null, 2));
})();
"
```

### 测试

Shield 主进程与渲染进程相关 14 个测试文件共 89 项全部通过，其中新增的探测、一键配置、进度状态机、弹窗恢复与轮询测试覆盖三态探测、空路径场景、成功闭环、超时与权限失败重试、重试竞态、焦点与可见性刷新以及卸载清理。`workbench-render-smoke.test.tsx` 4/4 通过。

```sh
./node_modules/.bin/vitest run --config config/vitest.config.ts src/main/security/shield/__tests__ src/renderer/src/components/native-chat/composer/shield --maxWorkers=2
./node_modules/.bin/vitest run --config config/vitest.config.ts src/renderer/src/app-shell/workbench-render-smoke.test.tsx
```

### 静态检查

Node 与 Web 类型检查退出码均为 0；本轮改动的全部 TypeScript 文件通过 `oxlint --deny-warnings`，改动的源码与语言文件通过 `oxfmt --check`。

```sh
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.node.json
node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json
git diff --name-only cbe00605b..HEAD -- 'src/**' | grep -E '\.(ts|tsx)$' | xargs ./node_modules/.bin/oxlint --deny-warnings
git diff --name-only cbe00605b..HEAD -- 'src/**' | grep -E '\.(ts|tsx|json)$' | xargs ./node_modules/.bin/oxfmt --check
```

## 5. 怎么自己复核

在分支工作区里先确认 `node_modules` 可用，然后依次执行上面的测试与静态检查命令。要验证本机探测，直接运行上面的 `tsx` 片段即可看到当前机器上 OrbStack 的识别结果与运行状态。
