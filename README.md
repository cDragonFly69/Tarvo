<p align="center"><img src="assets/brand/tavro-app-icon.svg" alt="Tavro" width="128"></p>

# Tavro

基于 Orca 直接二次开发，保留原有窗口、项目、工作树、会话、文件、终端、浏览器、账号与工具。迁入同步翻译、知识库、生图、网络连接查看、DNS 防泄漏和 Claude 全局代理，并提供三列模型菜单与推理等级滑条。

当前只有一份产品源码，直接放在仓库根。旧平台源码已退出运行入口；历史需求、交付报告和原始来源记录保留在 docs。迁移结果及真实调用的验证边界见[本轮报告](docs/reports/2026-11-27-orca-migration.md)。

## 运行

使用 Node 24（本次验证为 24.22.3）、pnpm 12.18.0。首次安装需联网：

```sh
pnpm install --frozen-lockfile --registry=https://registry.npmjs.org
pnpm dev
```

本机已保留独立的 Node／pnpm 工具链和已安装依赖，使用以下命令即可开发和复核：

```sh
export PATH="$PWD/.dravion/orca-toolchain/node_modules/.bin:$PATH"
export TAVRO_PNPM_GLOBAL_VIRTUAL_STORE=0
export PNPM_CONFIG_VERIFY_DEPS_BEFORE_RUN=false
pnpm --config.verify-deps-before-run=false dev
npm run verify
```

npm run verify 自动选取迁移模块的直接影响测试，并执行完整桌面类型与导入边界检查。测试按最多 20 个文件分批，每个进程硬超时 60 秒；摘要写入 .cache/migration-verification/result.json。日常增量继续使用 Orca 的 pnpm check:changed。

## 源码结构

源码和构建配置沿用 Orca 的原生组织方式，新增能力进入原有主进程、preload 与 renderer。

| 目录                                | 内容                               |
| ----------------------------------- | ---------------------------------- |
| src/main、src/preload、src/renderer | 桌面主进程、受限接口和界面         |
| src/shared、src/packages、src/cli   | 共享协议、工作区包和 CLI           |
| config、tests、native               | 构建、验证和平台原生适配           |
| mobile、cloud                       | Orca 原有手机端与云端源码          |
| docs、assets                        | 需求、历史记录、交付证据与品牌资产 |

本机旧配置、私钥和浏览器认证状态只保存在忽略目录 .dravion/legacy-local-state/2026-11-27。历史工作树和用户数据未清除，也不会自动导入新应用。知识库旧索引通过工具页的“导入旧库”显式导入。

## 文档与许可

[功能保留清单](docs/design/2026-11-27-desktop-retention.md)、[OT 阶段](docs/milestones/OT-desktop.md)、[R97 需求](docs/requirements.md#r97)和[ADR-076](docs/decisions.md#adr-076)描述当前范围。

Orca 源码固定在 dc171e6797e40e66eca047dc355ec43eefae716c，保留 [MIT 许可](LICENSE.orca)。Tavro 新增及迁入代码保留 [Apache-2.0](LICENSE)，第三方包与资源继续遵循各自许可。来源和清理登记见[源码来源](docs/source-provenance.md)。
