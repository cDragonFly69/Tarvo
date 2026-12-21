# Antigravity 账号添加和当前账号纠正

本机 agy 1.6.1 已在统一登录项中保存新账号，原有钥匙串项仍存在且访问令牌已过期。原实现只读旧项，添加后可能把旧账号再次保存。刷新头像遇到 Google 401 后，界面还会把失效快照的错误显示在当前账号旁边。

本次按 [Orca f871d5f](https://github.com/stablyai/orca/tree/f871d5f48e54d892ceb181107a8b4caaba88d36f/src/main/antigravity) 选择性移植。上游还调整了账号变更监听、凭据写入恢复和平台适配，未整体合并，以保留 Tavro 的加密存储、Rust 投影和代理实现。

macOS 钥匙串与文件存储依据 agy 标记选择凭据。跨账号切换先写入目标再发布标记并回读验证，缺失的统一登录项不会回退到旧账号。头像刷新跳过已过期的访问令牌。登录优先使用手动授权命令，仅在旧版明确拒绝命令语法时改用 ACP。

本机只读验证中，统一凭据访问 Google 用户信息接口返回 HTTP 200，身份与当前登录相符。未改动用户钥匙串或账号库。已在外部完成登录的账号可在账号页点击“保存”，无需再次授权。

运行 `pnpm test src/main/antigravity src/main/rate-limits/providers/antigravity --maxWorkers=2`，23 个文件共 150 项通过。切换和新增保存使用合成凭据验证，未切换用户的真实账号。Windows 凭据管理器和 Linux 桌面密钥环的统一登录适配不在本次移植范围。
