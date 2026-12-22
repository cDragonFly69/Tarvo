# Tavro Shield Phase 3.5 交付报告

本次实现了透明 TUN 网络 sidecar、按账号持久化设备身份、宿主机路径脱敏和 P2 加固，并同步更新盾牌弹窗的中英文消费级文案。

## 交付内容

- `shield-vm-net-sidecar.ts` 生成 sing-box TUN 配置，DNS 通过受管 DoH 出站，所有路由默认走受管代理，sidecar 退出时 agent 立即终止。
- agent 使用 `--network=container:<sidecar>`、`--cap-drop=ALL` 和只读根文件系统，移除代理环境变量，并在启动前检查只读 DNS、TUN 网卡和实际 DNS 解析。
- `shield-vm-identity.ts` 为每个账号异步创建并永久复用 `dev-xxxxxx` 主机名、32 位 hex machine-id 和只读 machine-id 文件。
- 工作目录固定为 `/workspace`，账号目录固定为 `/shield-profile`，exec 路径转换使用 `path.relative` 边界检查。
- 镜像、Node、sing-box、Codex 和 Claude Code 版本已固定，attachProxy 生命周期监听器会在完成或失败时清理。
- Shield 状态增加 `networkMode` 与 `identityHostname`。弹窗和中英文资源改为面向普通用户的文案。

## 验证证据

- 原生 helper 构建成功，产物为 `native/provider-exec/.build/darwin-arm64/tavro-provider-exec`。
- Node 类型检查通过。
- Web 类型检查通过。
- Shield 单测、TavroShieldPopover 和 workbench render smoke 共 11 个测试文件、57 个测试全部通过。
- `oxfmt --check` 和 `oxlint --deny-warnings` 通过，JSON 资源解析通过，`git diff --check` 通过。
- 改动的 VM、sidecar 和 identity 文件没有主线程同步 fs 调用。

## 已知验证边界

本机 Docker daemon 当前不可连接，因此没有执行真实 Docker 容器、TUN 网卡、远端 DoH 和断网硬阻断的实机验证。相关行为由配置生成测试、sidecar 失败闭环测试、类型检查和静态检查覆盖。
