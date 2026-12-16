# Orca 与 T3 Code 上游复用清单

2026-12-16 从 GitHub main 各读取 60 条提交。T3 Code 快照为 [92101d64](https://github.com/pingdotgg/t3code/commit/92101d640217c40f0f7f32e76836700deb173ac5)，Orca 为 [7803a6c4](https://github.com/stablyai/orca/commit/7803a6c4e23f815aa872e7a849497baf8b45993c)。两份记录均包含指定参考提交。下列候选按提交说明初筛，改动范围与冲突是预估，尚未合入或逐项验证。

## 聊天体验

优先保护用户已经写下的内容，同时解释阻塞原因。

- T3 Code [48902ba8 · #57368](https://github.com/pingdotgg/t3code/pull/57368) 在问题被停止或过期时把已输入回答退回编辑器。涉及问题卡和草稿状态，需适配 Tavro 多会话草稿键，避免覆盖新草稿。
- Orca [f2f7e5fd · #71240](https://github.com/stablyai/orca/pull/71240) 说明后台任务为何阻止切换 Agent。涉及队列提示和翻译，结构冲突低，需核对本地任务状态。

## 性能

两项都适合用长会话的渲染次数衡量。

- T3 Code [d6088dcb · #57330](https://github.com/pingdotgg/t3code/pull/57330) 避免父线程或宿主无关更新重绘聊天。涉及 ChatView 订阅，状态框架不同，需改写为稳定的 Zustand 选择器。
- Orca [9c97a72e · #71229](https://github.com/stablyai/orca/pull/71229) 批量启动工作线程标记动画并按事件对齐。涉及工作线程列表和动画时钟，和现有离屏暂停策略兼容性较好。

## Agent 协议

这两处改动有助于恢复历史会话时保留来源。

- T3 Code [cbed0b89 · #56899](https://github.com/pingdotgg/t3code/pull/56899) 保留 Codex 轮次来源。涉及服务端事件到日志的映射，协议差异大，应将新增字段设计为可选。
- Orca [9e614447 · #71109](https://github.com/stablyai/orca/pull/71109) 从启动结果补足 Claude 子代理缺失的模型。涉及子代理事件归并，冲突较低，需覆盖迟到结果和已有模型优先级。

## 稳定性修复

优先复现中断和恢复路径再移植。

- T3 Code [b8a813f7 · #57395](https://github.com/pingdotgg/t3code/pull/57395) 重启后实际发送 Codex 续作提示。涉及恢复逻辑，与本地重试机制可能重复，需验证幂等性。
- Orca [a81c26b1 · #71160](https://github.com/stablyai/orca/pull/71160) 最后一个后台任务结束时重新检查待切换请求。涉及生命周期与队列，需处理任务结束和用户取消并发。

## UI 细节

可以分开评估键盘导航和生产样式。

- T3 Code [5fea2726 · #57270](https://github.com/pingdotgg/t3code/pull/57270) 允许绑定上一轮和下一轮快捷键。涉及命令注册、虚拟列表定位，与现有编辑器快捷键可能冲突。
- Orca [f7c63e4e · #71154](https://github.com/stablyai/orca/pull/71154) 保留压缩后 Markdown 方向选择器。涉及预览样式，冲突低，需验证混合书写方向文本。

## 复核方式

在已登录 GitHub CLI 的环境执行 `gh api 'repos/pingdotgg/t3code/commits?sha=92101d64&per_page=60'` 和 `gh api 'repos/stablyai/orca/commits?sha=7803a6c4&per_page=60'`。本次实际移植内容见[时间线报告](2026-12-16-timeline-t3code-orca-and-antigravity-classic.md)。
