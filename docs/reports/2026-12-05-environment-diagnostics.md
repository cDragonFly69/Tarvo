# 环境检测：IP 查询失败与系统还原入口

日期：2026-12-05。范围：R97 环境检测的失败提示、配置与还原状态、手动设置入口。

## 1. 一句话结论

已修复源码中的失败原因丢失和配置区展开空白问题，针对性测试与隐藏界面验证通过。实际 IP 查询遭到第三方服务限流，修复后会明确说明原因；查询服务本身的限流仍可能持续。本轮尚未替换已安装应用。

## 2. 做完了什么

IP 查询失败现在会显示 HTTP 状态、超时、连接失败或返回数据无效的具体原因，并随报告保存。匿名实测中，所在地查询返回 HTTP 429 和 RateLimited；同一路径的 Claude 官方接口返回 HTTP 401，证明该接口可达，但不证明登录或模型调用成功。

“系统配置与还原”现在有展开标记和明确的内容。没有可靠所在地时说明为何不能自动配置，没有原始设置备份时说明为何不能还原。已有备份的还原入口始终优先，IP 查询失败不会阻止还原。

“手动设置说明”增加电脑定位服务、日期与时间、语言与地区三个按钮，复用现有的系统设置入口和主机能力检查。检测不可用的项目仍显示相应手动指引。

## 3. 尚未完成的部分

查询服务的 HTTP 429 来自 ipapi.co，当前没有拿到所在地结果，也没有将它伪装成成功。可在服务恢复后点击“重新检测”；本轮没有更换查询服务或增加额外外部查询。

已安装的应用尚未更新，因此当前正在运行的旧版本仍可能保留原来的显示。需要将本次源码纳入下一次构建安装才能在日常应用中生效。本轮没有执行真实系统配置或还原；按钮验证证明界面回调正确，不能代替系统授权弹窗和实际设置写入的验收。

共享工作区的整体门禁没有通过。它覆盖相对 main 的 1,056 个变动文件，49 项检查中 22 项通过、27 项失败；失败涉及其他路径的格式、翻译、静态规则及 Bot 错误文案的句末标点断言。这些问题保留在原始输出中，本轮不扩展修改其他功能，合并发布前仍需对应任务处理。

## 4. 证据

实际匿名请求的脱敏记录保存在 [network-probe.json](assets/2026-12-05-environment-diagnostics/network-probe.json)。记录包含请求状态和限流原因，不包含出口 IP、账号、密钥或用户缓存内容。

四个后端测试文件共 34 项通过，覆盖限流不可生成配置、失败信息持久化、重启后还原、写入冲突及恢复记录保护。首轮沙箱限制了测试进程身份读取；允许读取后，同一组测试在 60 秒硬超时内通过，没有修改业务代码绕过该保护。[测试原始记录](assets/2026-12-05-environment-diagnostics/verification/environment-tests.txt)

隐藏浏览器在 960 × 760 和 360 × 740 视口验证深浅主题、折叠与展开、三个手动设置按钮、重新检测及已有备份的还原回调。未出现页面错误或横向溢出；本次浏览器和 fixture 服务已关闭。[界面结果](assets/2026-12-05-environment-diagnostics/ui-verification.json)

下面截图来自可复现的组件 fixture，使用示例状态，不是用户系统变更后的实机截图。

![所在地查询显示限流原因](assets/2026-12-05-environment-diagnostics/rate-limit.dark.png)

![配置区说明原因并提供手动设置按钮](assets/2026-12-05-environment-diagnostics/configuration.light.png)

![查询失败时已有备份仍可还原](assets/2026-12-05-environment-diagnostics/restore-during-rate-limit.dark.png)

生产 main、preload、renderer 构建在 23.5 秒完成，preload 输出契约和 renderer 启动图验证通过。本轮相关源码在构建前后的 SHA256 一致。[构建记录](assets/2026-12-05-environment-diagnostics/verification/production-build.txt)

仓库门禁在 68.2 秒结束，Node、Web、CLI、Bot eval 类型检查通过；关联单测两批共 214 项通过、1 项 Bot 文案断言失败。门禁输出中没有指向本轮环境检测路径的错误，但部分长输出被门禁自身截断，因此另行执行本轮 11 个源码及诊断脚本的 lint，结果通过。环境检测使用的 89 个受保护文案键也已核对，英文、中文和保护清单无缺失。[完整门禁](assets/2026-12-05-environment-diagnostics/verification/changed-gate.txt) · [范围内 lint](assets/2026-12-05-environment-diagnostics/verification/scoped-lint.txt) · [文案核对](assets/2026-12-05-environment-diagnostics/copy-verification.json)

验证过程中 pnpm 自动依赖检查曾移除链接；已从原缓存离线恢复，下载数为 0，锁文件和依赖清单 SHA256 保持不变。[恢复记录](assets/2026-12-05-environment-diagnostics/verification/dependency-recovery.txt)

## 5. 自己复核

前提是本机已有仓库依赖、Node 24.22.3、pnpm 12.18.0 和 Chrome；还原事务测试需要读取本机进程身份，界面脚本需要本机监听端口和启动无头浏览器。脚本使用临时文件及 fixture 回调，不操作真实系统配置。

```sh
cd /Users/dragonfly/codeproject/Tavro
python3 docs/reports/assets/2026-12-05-environment-diagnostics/run-check.py --name environment-tests --timeout 60 -- pnpm test src/main/agent-environment/agent-environment-network.test.ts src/main/agent-environment/agent-environment-service.test.ts src/main/agent-environment/agent-environment-report.test.ts src/main/agent-environment/system-environment-transaction.test.ts --maxWorkers=2
python3 docs/reports/assets/2026-12-05-environment-diagnostics/run-check.py --name ui --timeout 150 -- node docs/reports/assets/2026-12-05-environment-diagnostics/verify-ui.mjs
```

## 6. 参考

本轮沿用既有网络通道、配置预览和原值还原事务；新增测试只覆盖配置授权与持久恢复的不变量。

- [R97 环境检测需求](../requirements.md#r97-agent-environment-20261201)
- [OT-desktop 完成记录](../milestones/OT-desktop.md)
- [网络检测](../../src/main/agent-environment/agent-environment-network.ts)、[检测缓存](../../src/main/agent-environment/agent-environment-cache.ts)
- [检查项显示](../../src/renderer/src/components/agent-environment/AgentEnvironmentCheckRow.tsx)、[配置与还原显示](../../src/renderer/src/components/agent-environment/AgentEnvironmentSystemChanges.tsx)

本轮未提交、推送或安装。工作保留在 tavro-main，共享工作区已有的其他改动保持原样。
