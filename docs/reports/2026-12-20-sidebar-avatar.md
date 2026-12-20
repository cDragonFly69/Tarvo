# 额度卡片的头像与界面语言

R97 桌面端补充，源码提交 `79f0e2e7828c`。邮箱前增加 15 像素圆形头像。优先使用服务商提供的图片，当前 Tavro 账号已登录且邮箱相同时可复用其头像。Codex 和 Claude 的托管账号记录本身没有图片字段。没有可用图片或加载失败时显示首字。

## 实际组件截图

Playwright 在 304 像素宽的侧栏中渲染 `sidebar/chrome/SidebarToolbar:accountCardWithAccount`。验证使用示例账号和本地拦截返回的企鹅头像，退出模拟登录后确认图片消失。中英文均检查了浅色和深色主题。

![中文浅色](assets/2026-12-20-sidebar-avatar/av-light-zh.png)
![中文深色](assets/2026-12-20-sidebar-avatar/av-dark-zh.png)
![英文浅色](assets/2026-12-20-sidebar-avatar/av-light-en.png)
![英文深色](assets/2026-12-20-sidebar-avatar/av-dark-en.png)

## 验证结果

11 种语言的额度标签、本地日期、时刻和悬停倒计时均已在浅色主题下切换检查。调整葡萄牙语周标签后，两行重置时间在该宽度下均未溢出。11 份语言目录和英文启动目录各增加 5 个键，占位符一致，原有内容保持不变。

5 个测试文件共 39 项通过。提交前运行 `pnpm check:changed --base=HEAD`，格式、静态检查、Node 和 Web 类型检查以及单元测试均通过。32 项检查有 11 项失败，类别与[上一次记录](2026-12-20-sidebar-quota.md)相同。

## 安装

运行 `pnpm run build:mac --dir --arm64 --publish never` 后，已将本地开发签名版 `1.4.217-local.1797764770565.79f0e2e7828c` 覆盖安装到 `/Applications/Tavro.app`。未公证。安装前后均通过签名、头像和多语言资源、三个 Node 目标、109 项 Rust 能力验证。安装后的应用归档与构建产物逐字节一致，旧版移至废纸篓。
