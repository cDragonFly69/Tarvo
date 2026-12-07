# 聊天认证归属与登录提示修复

## 当前结论

修复已安装并重启。本机agy认证会话不再被另一套Tavro统一Google登录状态要求重新登录；登录提示、Bot就绪判断和认证标签遵循会话归属。真实模型请求未主动执行，整仓发布门禁仍未通过。

## 根因与改动

会话状态已有 `ownLogin` 标记，表示已有会话沿用运行程序自己的认证及历史；聊天登录卡却一直查询按宿主共享的统一Google登录状态。两者不一致时，正在使用本机API配置的会话也可能显示“登录即可开始聊天”。认证标签还把 `ownLogin` 直接转换成 `oauth-personal`，错误标注为Google登录。

聊天与Bot共同复用的登录提示hook现在接受会话认证归属，本机自行认证的会话不订阅另一套统一登录状态。Bot的等待与重试也采用同一归属。此类会话只显示实际运行的agy及其已知版本，不再提供会改变另一套配置的认证切换菜单；真实失败仍由原会话错误与恢复路径呈现。

显式选择Gemini API或gcloud的托管会话继续按原配置执行；官方Google认证会话仍显示原登录入口。API密钥存在不等于Google账号已登录，也不作为成功认证的伪造依据。Tavro/GitHub身份与模型提供方认证保持独立。

## 验证与限制

六组真实组件明暗渲染覆盖本机认证归属、显式API菜单和未登录的官方Google入口；本机归属夹具验证无统一登录条及错误的认证切换按钮。夹具不调用用户账号，不证明真实模型请求成功。构建、完整检查、签名及安装回执保存在本报告同名证据目录。

[渲染回执](assets/2026-12-07-chat-auth-ownership/fixtures.json)、[定向lint](assets/2026-12-07-chat-auth-ownership/lint.txt)及[完整桌面构建](assets/2026-12-07-chat-auth-ownership/build.txt)通过。[整仓门禁](assets/2026-12-07-chat-auth-ownership/gate.txt)42项中26项失败，类型错误位于旧dravion-tools、更新卡及其他侧栏路径，本轮未绕过检查或覆盖其他会话修改。

候选版本 `1.4.215-local.1796630593199.972794430564` 的[包内内容与签名核对](assets/2026-12-07-chat-auth-ownership/package-result.json)通过，7097个文件与冻结构建一致；[隐藏启动回执](assets/2026-12-07-chat-auth-ownership/packaged-smoke.json)确认零可见窗口、无页面异常、renderer加载和测试清理。Apple Development签名，未公证。最终替换以 `installation.json` 和 `installed-final.json` 为准，旧包备份目标 `.dravion/chat-auth-ownership/previous-Tavro.app`。

[安装回执](assets/2026-12-07-chat-auth-ownership/installation.json)确认旧版正常退出后完成原子替换；[安装核对](assets/2026-12-07-chat-auth-ownership/installed-final.json)及[重启后复核](assets/2026-12-07-chat-auth-ownership/restart-readback.json)确认实际版本、ASAR哈希与候选一致，安装版再次通过签名检查。旧包备份存在，测试进程、一次性安装任务和临时plist已清理。

![本机会话不再标成Google登录](assets/2026-12-07-chat-auth-ownership/native-chat__antigravity-auth__NativeChatAntigravityAuth--ownRuntimeAuth.light.png)

## 自行复核

在已有本机API会话中继续聊天，输入框上方不应再弹另一套Google登录卡；本机会话的认证标签显示运行程序，不宣称它是Google账号。切回明确使用Google认证的新会话，缺少官方登录时仍应有登录入口。未读取或修改API密钥，没有主动切换用户认证方式。

源码涉及 `NativeChatInstallSlot.tsx`、`NativeChatSignInStrip.tsx`、`BotSetupInstall.tsx` 与 `NativeChatAntigravityAuthChip.tsx`。本轮复用既有会话状态、认证store及宿主边界，保留共享工作区其他改动，未提交或推送。
