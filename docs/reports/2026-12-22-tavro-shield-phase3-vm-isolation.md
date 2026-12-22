# Tavro Shield 三期极限隔离

极限隔离已接入受管启动链，本机验证了后端停机拦截，在线运行仍待真机验收。

## 做完了什么

桌面端按 Lima VZ、OrbStack、Docker 或 Colima 的顺序寻找本地引擎。三个入口都需要 Docker API。引擎在线且缺少镜像时，可调用 bootstrapShieldVm 构建含 Codex 和 Claude Code 的 Linux 镜像。

每次启动创建独立容器，只绑定一个工作区和一个账号目录。根文件系统只读，网络关闭。容器内回环代理通过标准输入输出转发到本次受管监听端口，启动前强制执行 80 毫秒连通检查和出口复核。

## 尚未验证的范围

本机没有 Lima 和 OrbStack，Docker Desktop 套接字无法连接。尚未验证真实镜像构建、文件权限、CLI 登录和公网阻断。需要在有运行中引擎和代理节点的 Mac 上复核。其他 CLI 需要镜像内已安装相应 Linux 可执行文件。

隔离边界是运行 Agent 的容器。已有虚拟机和引擎属于可信宿主，代码不修改它们原有的文件共享设置，无法保证底层虚拟机本身看不到宿主目录。授权目录内已有的数据会对 Agent 可见。

本分支仅提供盾牌面板所需的健康快照和管理接口，面板在独立分支。本次未打包、覆盖应用或推送。

## 证据

[验证摘要](assets/2026-12-22-tavro-shield-phase3-vm-isolation/verification.md) 区分了本机实测、模拟运行时和静态检查。

定向测试 38 项通过，Node 和 Web 类型检查、格式及 lint 通过。增量门禁通过 34/42 项。余下 8 项涉及已有同步调用、Zod 初始化、翻译、测试收集和 React 编译兼容性。

仓库禁止直接引入 child_process，已有 execFileCapture 又触发主线程同步路径检查。探测改用项目的异步 runProcess，传入独立的程序名、参数、时限和环境。容器长连接使用 spawnProcess 和异步可执行文件解析。

## 如何复核

在已安装工作区依赖的 Node 24 环境中执行以下命令。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
timeout 60 ./node_modules/.bin/vitest run --config config/vitest.config.ts shield workbench-render-smoke.test.tsx --maxWorkers=2
./node_modules/.bin/tsx -e "import {probeShieldVmRuntime} from './src/main/security/shield/vm/shield-vm-runtime-probe'; probeShieldVmRuntime().then(console.log)"
```

新建专用 Lima 实例前，将 SHIELD_WORKSPACE 和 SHIELD_PROFILE 分别设为已授权项目和账号配置目录的绝对路径。安装提示使用 [Lima 的 mount-only 参数](https://lima-vm.io/docs/reference/limactl_start/) 替换默认共享。启动后通过桌面端 shield.bootstrapShieldVm() 构建镜像，再调用 shield.probeShieldVmRuntime() 确认就绪。

## 参考

见 [R97 完成记录](../milestones/OT-desktop.md)、[执行编排](../../src/main/security/shield/vm/shield-vm-orchestrator.ts) 和[启动前检](../../src/main/security/shield/shield-launch.ts)。
