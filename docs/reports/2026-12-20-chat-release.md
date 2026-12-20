# Tavro 桌面聊天与环境检测合并交付

按 [R97](../requirements.md#r97-chat-bundle) 续办 tavro-main 中断的聊天与 Shell 检测任务。本次使用本地集成分支 cDragonFly69/rust-all-fixes-and-perf-integration，构建源码为 `36c0e408f456`。保留 tavro-main 中其他未提交工作。

## 改动

聊天排版通过 `f91fa2769` 合入。过程说明和最终答复使用相同字重，活动明细使用系统字体，展开命令保留等宽文本。

提交 `2206d5b71` 将长路径折行迁移到当前共享文件链接组件。自动翻译遇到日志暂未就绪时，最多追加五次本地读取，累计等待 3.85 秒。翻译前仍验证本地会话、根消息、版本、完整性和回合成功状态。翻译后复核原文，超时显示原因和重试按钮，不自动重复请求模型。

提交 `c3b5c563c` 修复 Shell 代理误报。比较协议、主机和端口，统一 localhost、127.0.0.1 和 IPv6 本地回环的写法。用本机配置只读核对，无路由对照组报出 HTTP_PROXY 和 HTTPS_PROXY，传入系统代理后为零项。未改写系统代理或 Shell 文件。

## 验证

环境检测、翻译、聊天活动与动效共 15 个文件 97 项测试通过。工作台四视图渲染测试另有 4 项通过。完整类型检查和 15 个改动源码文件的格式与 lint 均通过。日志时序测试使用模拟日志，未调用付费翻译服务。

增量检查以 `8204eec37` 为基线，41 项中 17 项失败，涉及全库阻塞调用、布局、文件长度、定时器、数据读取、翻译目录、导入边界和 React 编译器等。输出未列出此次修改的源文件。没有修改检查基线。

无头 Chrome 截图使用 640px 文件链接夹具和 760px 聊天排版夹具。验证后关闭夹具服务和浏览器。

![文件链接浅色](assets/2026-12-20-chat-release/path-light.png)
![文件链接深色](assets/2026-12-20-chat-release/path-dark.png)
![聊天记录浅色](assets/2026-12-20-chat-release/log-light.png)
![聊天记录深色](assets/2026-12-20-chat-release/log-dark.png)

## 构建

使用 Node 24、pnpm 12.18.0 和 Xcode 执行 `pnpm run build:mac`。本地 arm64 版本为 `1.4.217-local.1797743029317.36c0e408f456`。开发签名通过 `codesign --verify --deep --strict`。已检查包内的翻译重读间隔、代理比较、文件链接样式和活动行高。未公证、未推送、未替换已安装的 Tavro。

DMG 通过 hdiutil verify，ZIP 通过 unzip -tq。以下为 SHA-256 校验值。

```text
40c649f72e32a09cfbdf8af3c9b6e9255e592bcb60c321ae0903a3df73f1d3c0  dist/Tavro-1.4.217-local.1797743029317.36c0e408f456-arm64-mac.zip
bc8352eb6b7f26ba42f5ce120844f89a81c835ae2210e61931de74a4d82d1e3a  dist/Tavro-macos-arm64.dmg
```
