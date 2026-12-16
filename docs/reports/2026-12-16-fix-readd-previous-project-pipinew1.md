# R97 项目重新添加与目录定位修复报告

2026-12-16 · [桌面阶段](../milestones/OT-desktop.md) · [BUG-044](../bug-checklist.md)

## 1. 结论

重新添加仓库内的文件夹时，父仓库是否已登记不再影响选中目录。代码模式能按已登记的目录找到同一工作区，侧栏会切回工作区列表。验证覆盖注册和状态逻辑，尚未实测 macOS 原生面板。

## 2. 现场与修复

**磁盘与持久化。** 只读核查显示，`pipinew1` 是指向 `Kernex/plugins/project/PipiMeow/application` 的符号链接。该目录的 Git 顶层是 Kernex，内部另有独立的 `pipinew/.git`。所选目录本身并非关联检出的根。

本机配置库的项目与宿主记录使用真实目录，项目名是 `pipimeow`。分片工作区元数据仍为 `application`，没有隐藏、归档或项目筛选证据。两个名字指向同一目录。历史侧栏消失的瞬间无法从这个快照还原。

**目录身份。** macOS 项目选择器请求保留别名。本地和 runtime 先判断真实子目录，再复用父检出。配置宿主仍按检出处理。Rust 目录比较按规范路径相等匹配，同主机内的关联检出也使用这一能力查找主项目。

**重开与显示。** 复用已有的取消隐藏和解除主工作区元数据归档逻辑。文件夹主工作区未固定且名称等于目录默认名时，显示项目名，保留原有数据及其他实例名称。Code 模式按注册返回的路径选中本地工作区，避免按最长祖先猜测。

添加后重新请求权威列表，避免加入恢复前的旧请求。远程返回文件夹时也完成激活。显式添加会打开侧栏、切回工作区并扩展项目和主机筛选。

## 3. 验证范围

未操作运行中的应用或修改用户配置，未打包、安装或推送。没有对原生目录面板或实际远程主机进行端到端验证。Rust 源码未修改，注册测试用真实文件系统 realpath 代替 Rust 服务调用。

## 4. 证据与复核

基线为 `e8ccb75b6`。补入父项目移除用例后，本地及 runtime 两项均失败，实际注册了父仓库。修复后 5 文件 12 项通过，耗时 1.06 秒。Node、Web 类型检查均退出 0。

改动文件通过 oxfmt 和 oxlint 严格检查。增量检查耗时 229.4 秒，41 项中 25 项通过，包括单元测试、类型检查和改动代码质量。16 项未通过，涉及同步调用、状态读写、定时器、翻译与本地化、React 编译器兼容性和导入边界。

将失败输出与改动路径取交集，只有 `local-repo-registration.ts` 被主机读取规则点名。用规则本身的 `countRawRepoHostReads` 分别检查基线和当前源码，两者均为 0，配置仍记为 4。本次未放宽规则或清理无关基线。

[本地注册测试](../../src/main/ipc/repos/local-repo-registration.test.ts)使用临时仓库、嵌套仓库、符号链接及真实关联检出。[远程注册测试](../../src/main/runtime/repositories/runtime-repository-registration-controller.test.ts)覆盖移除重加和跨主机归档隔离。[目录选择测试](../../src/renderer/src/components/code-mode/code-folder-worktree.test.ts)排除祖先、同路径实例及其他主机。[侧栏测试](../../src/renderer/src/components/sidebar/worktree-list/controls/project-filter-reveal.test.ts)检查关闭、活动视图与筛选状态。

在已安装依赖的仓库根使用 Node 24、pnpm 12.18.0 和 Git。本机 pnpm 启动脚本报 ENOEXEC，改用同版本原生可执行文件，并直接运行测试入口。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
timeout 900 pnpm tc:node
timeout 900 pnpm tc:web
timeout 60 node config/scripts/test-runtime/execution-policy/run-vitest.mjs src/main/ipc/repos/local-repo-registration.test.ts src/main/runtime/repositories/runtime-repository-registration-controller.test.ts src/renderer/src/components/sidebar/worktree-list/controls/project-filter-reveal.test.ts src/renderer/src/components/code-mode/code-folder-worktree.test.ts src/main/git/repositories/discovery/repo-detection.test.ts --maxWorkers=2
timeout 900 pnpm check:changed --base=e8ccb75b6
```

## 5. 参考

注册与选中目录的规则分别见[注册目标](../../src/main/workspaces/catalog/project-registration-target.ts)和[代码模式打开目录](../../src/renderer/src/components/code-mode/code-project-session.ts)。[重开逻辑](../../src/main/workspaces/catalog/project-reopen-restoration.ts)仅解除元数据归档，已删除检出仍需走分支恢复流程。
