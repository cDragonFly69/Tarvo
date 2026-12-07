# 项目设置“可用主机”支持修改本地路径与项目名

## 1. 一句话结论

已完成。项目设置的“可用主机”区域现已支持直接修改主机对应的项目名与本地路径（本地主机支持目录选择器浏览），包含单主机项目与文件夹项目；新的桌面应用已重新打包、签名并安装到本机应用程序目录启动运行。

## 2. 做完了什么

本次改动打通了从“可用主机”前端交互到主进程与运行时持久化层的完整链路，用户无需移除再重新导入项目即可原地调整本地路径和项目名。

### 2.1 “可用主机”行内编辑项目名与路径

打开任意项目的设置页后，即使该项目只配置了单个本地主机或以文件夹方式打开，“可用主机”列表都会常驻显示，每条主机记录都可直接点击“编辑”修改项目名与路径。

- 显示与编辑入口：在 `src/renderer/src/components/settings/repository/hosts/RepositoryHostSetupsSection.tsx` 中放宽了单主机隐藏条件，并在 `src/renderer/src/components/settings/repository/hosts/RepositoryHostSetupRow.tsx` 中展示每台主机上的项目名、路径与“编辑”按钮；同时在 `src/renderer/src/components/settings/repository/RepositoryPane.tsx` 中让文件夹项目也展示“可用主机”区块。
- 行内编辑表单与目录选择：新增 `src/renderer/src/components/settings/repository/hosts/RepositoryHostSetupEditForm.tsx`，支持修改项目名与路径，回车保存、Esc 取消；本地主机自动显示“浏览”按钮调用系统目录选择器。
- 状态刷新与文案：在 `src/renderer/src/store/projects/project-host-setup-actions.ts` 中，路径变更成功后会自动刷新对应主机的 worktree 列表，并将失败提示改为“更新项目失败”；中英文文案补充在 `src/renderer/src/i18n/locales/zh.json` 与 `src/renderer/src/i18n/locales/en.json`。

### 2.2 后端路径校验与持久化更新

修改路径前会在主进程与运行时控制器统一校验目录有效性、Git 仓库合法性与同主机路径冲突，避免写入损坏或重复的项目记录。

- 路径校验：新增 `src/main/workspaces/catalog/repo-path-update.ts`，校验非空绝对路径、目录存在性、Git 仓库根目录解析（文件夹项目不强制要求 Git）以及同主机重复路径检测。
- 持久化落盘：更新 `src/main/persistence/tracking-repos/project-host-setup-update.ts` 与 `src/main/persistence/tracking-repos/repo-update-operations.ts`，解除原先禁止修改仓库型主机路径的限制，允许更新 `path` 与 `displayName`，在路径变化时清理过期的 `folderUpgradeGitRootPath` 并同步更新项目与主机投影状态。
- IPC 与运行时同步：在 `src/main/ipc/repos/project-host-setup-handlers.ts` 与 `src/main/runtime/repositories/runtime-project-host-setup-controller.ts` 中接入路径校验，并在路径变更后刷新授权根目录缓存与工作树根准备。

### 2.3 本地重新打包、签名与安装

已基于最新源码完成桌面端、CLI、Web 客户端、移动端包与 macOS arm64 原生辅助模块编译，并通过本地开发证书签名安装到系统应用目录。

- 打包产物：构建版本为 `1.4.214-local.1796460633619.8e3e73da8efe`，使用 `Apple Development: 8615085084938 (AMS33SRKPH)` 完成签名。
- 安装与启动：使用 `ditto` 将 `dist/mac-arm64/Tavro.app` 覆盖安装至 `/Applications/Tavro.app`，签名校验通过并已启动应用。

## 3. 没做完什么

- 远程 SSH 与 Windows/WSL 主机的真机端到端路径修改未在本机执行：当前环境为单机 macOS arm64，未连接远程运行时或 WSL 实例；后端已在 `src/main/runtime/repositories/runtime-project-host-setup-controller.ts` 接入同一套校验逻辑，如需真机验收可在对应远程主机连接后实测。
- Swift CLI 辅助模块采用单架构编译：本机 CommandLineTools 缺少 `x86_64` Swift 兼容库，五个 macOS Swift 辅助模块通过 `--single-arch` 编译为 `arm64`；如需分发通用二进制，需在具备双架构 Xcode 工具链的机器上执行完整 `pnpm run build:mac`。

## 4. 证据

以下测试、静态检查、打包校验与离屏组件截图分别验证了后端路径校验与持久化逻辑、类型与规范、安装签名完整性，以及深浅双主题的界面呈现。单元测试证明了真实 Git 目录校验、非法/重复路径拦截与持久化投影同步，不替代真实用户点击系统目录对话框的交互；离屏组件截图证明了行内编辑布局与文案渲染，不包含真实 Electron 窗口焦点行为。

- 单元测试：`src/main/workspaces/catalog/repo-path-update.test.ts` 共 2 项测试全部通过（耗时 104 ms），覆盖合法 Git 路径解析、非 Git 目录拒绝、重复路径拒绝、仓库路径与项目名持久化及过期 `folderUpgradeGitRootPath` 清理。
- 静态与类型检查：`oxlint` 检查 12 个改动文件报 0 个警告、0 个错误；`pnpm tc:node` 与 `pnpm tc:web` 均以退出码 0 通过。
- 安装包签名校验：`codesign --verify --deep --strict /Applications/Tavro.app` 退出码 0，`/Applications/Tavro.app` 已正常启动。
- 深色主题“可用主机”行内编辑截图：

![深色主题可用主机行内编辑](assets/2026-12-05-project-host-edit-path-name/host-setup-edit-dark.png)

- 浅色主题“可用主机”行内编辑截图：

![浅色主题可用主机行内编辑](assets/2026-12-05-project-host-edit-path-name/host-setup-edit-light.png)

## 5. 用户怎么自己复核

在仓库根目录执行以下命令，可复现单元测试、类型检查以及深浅双主题的组件截图（当前环境需禁用 pnpm 自动版本切换）。

```bash
npm_config_manage_package_manager_versions=false pnpm test src/main/workspaces/catalog/repo-path-update.test.ts --maxWorkers=2
npm_config_manage_package_manager_versions=false pnpm tc:node
npm_config_manage_package_manager_versions=false pnpm tc:web
npm_config_manage_package_manager_versions=false pnpm fixtures:shot settings/repository/hosts/RepositoryHostSetupsSection:editingLocalHost
npm_config_manage_package_manager_versions=false pnpm fixtures:shot --theme light settings/repository/hosts/RepositoryHostSetupsSection:editingLocalHost
codesign --verify --deep --strict /Applications/Tavro.app
```

也可以直接打开已安装的 Tavro，进入任意项目的“设置”，在“可用主机”卡片中点击对应主机的“编辑”，修改项目名或通过“浏览”更换本地路径并保存，确认侧边栏项目名与工作区列表同步更新。

## 6. 参考

- 后端路径校验与单测：`src/main/workspaces/catalog/repo-path-update.ts`、`src/main/workspaces/catalog/repo-path-update.test.ts`
- 持久化与 IPC/运行时接入：`src/main/persistence/tracking-repos/project-host-setup-update.ts`、`src/main/persistence/tracking-repos/repo-update-operations.ts`、`src/main/ipc/repos/project-host-setup-handlers.ts`、`src/main/runtime/repositories/runtime-project-host-setup-controller.ts`
- 前端交互与组件：`src/renderer/src/store/projects/project-host-setup-actions.ts`、`src/renderer/src/components/settings/repository/RepositoryPane.tsx`、`src/renderer/src/components/settings/repository/hosts/RepositoryHostSetupsSection.tsx`、`src/renderer/src/components/settings/repository/hosts/RepositoryHostSetupRow.tsx`、`src/renderer/src/components/settings/repository/hosts/RepositoryHostSetupEditForm.tsx`、`src/renderer/src/components/settings/repository/hosts/RepositoryHostSetupsSection.fixture.tsx`
- 中英文文案：`src/renderer/src/i18n/locales/zh.json`、`src/renderer/src/i18n/locales/en.json`
