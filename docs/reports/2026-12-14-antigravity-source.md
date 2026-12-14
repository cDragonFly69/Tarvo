# Antigravity 订阅账号误显示为 API

安装包来自 `0ff72f744f51`，本轮在仅多一笔报告提交的 `a644ca6f7` 上修复。原生会话没有显式 API 路由，Rust 却将 CC Switch 全局默认供应商投影为会话来源。选择列表另读订阅账号，导致同一界面显示两个来源。

## 修复范围

Rust 的会话来源解析器现在仅在显式路由下为 Antigravity 选择 CC Switch 供应商。订阅账号由原生账号目录提供。模型按钮、底部来源及额度使用同一选中项，保留原滑动器和布局。没有修改凭据或请求转发。

## 验证

旧二进制在无显式路由时误返回测试 API `ccs-relay`。运行 `pnpm run build:rust-runtime` 后，真实二进制测试 `session-effective-route-rust.test.ts` 从 3/4 变为 4/4，覆盖显式 API 和订阅两种路径。账号及额度相关测试另通过 9 项。

在深色 760 像素宽组件预览中同时注入模拟选中账号、默认 API 和过期 API 标签。模型按钮和底部字段都显示同一订阅账号。未使用真实账号发送消息，未覆盖安装。

![模拟账号与旧 API 缓存并存时的来源显示](assets/2026-12-14-antigravity-source/selected.png)

## 本地打包复验

Codex 在 `fix-sidebar-selection-layout` 工作区打出 Apple Silicon 开发签名包 `1.4.217-local.1797251616495.a644ca6f7959`，包含未提交修复。为通过桌面类型检查，通知行改为读取已有的 `TONE_CLASS` 映射。移动端重新生成依赖文件，原生工具用 Xcode 构建，最后通过 pnpm 12.18.0 执行仓库的 macOS 本地打包脚本，退出码 0。未公证、安装或发布。

App 和镜像内 App 均通过严格深度签名检查，ZIP 解压校验与 DMG 校验通过。DMG 的 SHA-256 为 `52e90bd5bd88cf055c532fbdca769d1299d8fe566d75a452160489c484070576`。

直接从只读镜像运行时触发 15 秒超时。将镜像中的 Rust 程序复制到本地后，用 `cmp` 确认与签名 App 内的程序一致。两份本地程序均通过[三项来源检查](assets/2026-12-14-antigravity-source/check.py)，涵盖账号待加载、已选订阅账号、显式 API，均保留模型。镜像已卸载。
