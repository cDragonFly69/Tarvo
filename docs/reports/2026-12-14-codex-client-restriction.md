# Codex 官方客户端限制的识别与恢复

Codex 在集成工作区 `abf2459915d200dd316f7715d1557634a59da67d` 上修复了 Tavro 对特定 403 的处理。上游仅接受官方客户端，刷新额度无法解除该限制。未更改客户端身份、账号或授权策略。

## 用户能看到什么

当 Codex 返回 403 且明确要求官方客户端时，桥接层保留 403，聊天记录去掉重复的流式错误和本地路由。同一轮的失败与结束通知只生成一条提示。可用的本地输入框提供供应商选择入口，由用户选择兼容来源后重新发送。没有自动切换或重试。

以下是使用模拟报文生成的组件截图，未连接真实账号。

![深色提示](assets/2026-12-14-codex-client-restriction/dark.png)

![浅色提示](assets/2026-12-14-codex-client-restriction/light.png)

## 验证范围

专项测试 5 个文件共 34 项通过。回环 HTTP 测试验证了 403 状态及响应清理，日志测试验证了错误分类、去重与本地地址移除。复现命令如下。

```sh
TAVRO_BACKGROUND_LAUNCH=1 timeout 60 node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts codex-structured-journal-items.test cc-switch-protocol-bridge.test codex-authentication-failure.test cc-switch-session-change.test use-model-provider-sync.test --maxWorkers=2
```

`timeout 900 pnpm check:changed --base=HEAD` 覆盖工作区 110 个变更文件，退出码 1，42 项中 12 项失败。包括历史报告格式、类型检查、5.2 文件搜索取消测试、焦点读取、同步文件访问、阻塞调用及辅助函数、三项本地化检查、导入边界和 React 编译兼容性。未修改其他任务以绕过检查。

未打包安装，未进行桌面端点击或真实账号发信验证。仍需使用允许 Tavro 的来源验证完整发送流程。
