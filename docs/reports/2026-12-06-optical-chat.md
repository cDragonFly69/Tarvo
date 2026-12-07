# Tavro 光学主题与聊天交互

## 当前结论

用户后续明确要求完全1:1，原先已安装的CSS适配版不满足该验收目标。新目标尚未完成；目前已固定原版参照并真实渲染，等待确认范围是完整套件还是上下文瓶与详情卡。以下安装和旧验证记录仅说明此前版本状态。

增强版已安装并重启，液体上下文仪表已补充玻璃层次、刻度、双层液面与悬浮波动，账号头像和聊天交互成果已纳入统一构建。隐藏运行验证通过，但液体效果仍非原插件的 WebGL 浅水模拟，整仓发布门禁也未通过。

## 1:1 原版参照

上游参照为 Obsidian Prism `1.0.9-beta.6`，提交 `0b1982b243fdd03d4b56344496b28eca77f052af`。原源码位于工作区外临时研究目录，未导入 Tavro 应用。通过公开挂载接口在独立无头浏览器中实际运行，明暗两组各三个液位均确认 `rendererMode: webgl2`，浏览器已关闭。

原版采用96×220逻辑像素的画布，截图以2倍像素比保存；6%、46%、94%为上游合成输入，刻度为原版默认值，不是 Tavro 账号或模型真实数据。当前截图只建立静态基准，不证明动态时序1:1或新实现已接入。[原始状态](assets/2026-12-06-optical-chat/prism-reference/reference.json)及[复现入口](assets/2026-12-06-optical-chat/render-prism-reference.mjs)保留版本与参数。

![原版WebGL液体瓶基准](assets/2026-12-06-optical-chat/prism-reference/original-vials-dark.png)

本机项目规则禁止GPL代码片段进入主应用；上游标记为 `GPL-3.0-only`。直接复用原渲染器需要遵循既有独立程序、网络或命令行通信边界并保留许可及来源，不将源码改名当成原创实现。

## 做完了什么

主题插件提供 Slate Night、Ember Night、Frost Day 和 Linen Day 四款冷暖深浅配色，以及四张原创本地 PNG 背景。通过 Tavro 原有 data 插件接口安装，不运行上游注入器，也未复制 GPL 实现。插件标识为 `local.optical-studio`。

聊天上下文按钮可显示液体瓶，沿用真实供应商窗口容量、估算标记、临界警告和原有详情弹层。它表示上下文占用，不把订阅额度或模型容量固定成演示值。关闭光学效果时恢复原圆环。

续接补强将原先静态椭圆液面改为双层波动，增加玻璃高光、瓶口及刻度。液位遵循真实占用，空瓶和满瓶不显示越界波峰；波动只在悬浮或键盘聚焦时运行，空闲停止，减少动态效果时关闭动画及液位过渡。它仍是独立实现的 CSS 光学仪表，不等同于上游 WebGL 浅水物理模拟，不能称为逐像素复刻。

模型选择菜单增加按键材质、当前选择边框和按下反馈，沿用真实目录、选择保存、推理等级滑条及键盘行为。已有的交互像素伙伴继续响应输入、工作和点击，本次增加可持久化开关。外观设置提供「聊天光学效果」及「像素伙伴」，动态效果遵循系统偏好。

## 尚未完成

续接核查（2026-12-06）：当前分支仍为 `tavro-main`，HEAD 为 `da337b1a0415fe055571f804b9e86a3881adceac`。上次格式化已结束，没有遗留候选 App 或验证脚本进程；`node --check docs/reports/assets/2026-12-06-optical-chat/verify-candidate.mjs` 退出码为 0，设置桥的 `window.api.settings.get/set` 与当前 preload 源码一致。这些静态检查不能解释或消除此前运行超时。

用户随后明确允许本次复用仓库现有 Playwright CDP 隐藏验证脚本，解除缺失 `$electron` 技能对该步骤的阻挡。复用头像线程已成功的 Electron 启动与关闭流程后，旧候选版的设置开关往返、刷新后持久化、主题安装与原有授权流程均通过，零可见窗口、无页面异常，进程和临时 profile 已清理。旧脚本的超时仍作为历史失败保留，未据此修改产品启动逻辑。

当前应用已切换到增强版，用户 profile 的主题槽位未自动改写。整仓增量门禁 49 项中 27 项失败，包含重命名基线、格式、阻塞调用、导入边界和本地化问题；[最终完整检查](assets/2026-12-06-optical-chat/final-gate.txt)用时100.1秒。没有放宽门禁或覆盖其他会话改动，不能标记为可发布。

首次安装随旧版退出中断，后续改用独立系统任务完成原子替换。当前版本 `1.4.214-local.1796556434308.da337b1a0415`，SHA-256 为 `6fea4e7093e5d7b53277d1de15e9364c41e5581af1db2db4dde22bea00094f1a`，重启后的版本、哈希与签名核对通过。旧包保存在 `.dravion/optical-chat/previous-installed-Tavro.app`；[替换回执](assets/2026-12-06-optical-chat/installation.json)与[安装后核对](assets/2026-12-06-optical-chat/installed-final.json)保存结果。

安装期间先遇到系统 Python 缺少 `hashlib.file_digest`，改用本机 Python 3.12。独立任务在成功替换后发生重复调用，末次失败记录不能代表安装状态；现已移除系统任务，脚本也增加已安装版本与哈希校验，重复执行不再替换或重启。历史末次回执保存在 `independent-install-last-attempt.json`，最终状态依据重启后的只读核对，不以退出码推测。

最新[隐藏运行回执](assets/2026-12-06-optical-chat/packaged-runtime.json)替代此前启动未验收的状态；`candidate-runtime.json` 保留旧连接脚本失败历史。安装新插件后还需按原有流程提交精确 manifest fingerprint 的授权，不能只调用安装或启用就断言主题列表可用；新验证脚本已显式完成这一步。

本轮适配范围是用户选定的主题背景、上下文瓶、模型动效和像素伙伴，不等同于上游全部功能或逐像素复刻。上游注入器、后台 daemon、3D 键盘、视频壁纸编辑器和独立工作区没有作为原插件加载；Tavro 原有翻译、额度、文件及浏览器能力继续沿用。

## 验证与证据

四组类型检查通过，本轮组件的针对性设计系统 lint 通过；整仓门禁仍失败。[检查摘要](assets/2026-12-06-optical-chat/checks.json)保留命令和逐项结论，完整日志位于 `.dravion/optical-chat/check-changed.log`，可能随构建目录清理。实际工具链为 Node 26.12.1 和 pnpm 12.18.0 脚本入口，并未声称使用要求中的 Node 24。

续接改用 Node 24.22.3 / pnpm 12.18.0。完整桌面资产、CLI、preload、Web 投影和移动网页构建通过；最新[整仓门禁日志](assets/2026-12-06-optical-chat/resumed-gate.txt)仍为 49 项中 27 项失败，不能作为发布就绪交付。本轮[定向 lint](assets/2026-12-06-optical-chat/resumed-targeted-lint.txt)通过。

[液位与动效验证](assets/2026-12-06-optical-chat/vial-interaction.json)实际检查明暗主题中 0%、42%、94%、100% 的液位、空满边界、空闲停止、悬浮波动与减少动态效果；浏览器及服务已关闭。[复现脚本](assets/2026-12-06-optical-chat/verify-vial.mjs)使用真实组件与合成占用数据。

![补强后的液体瓶与模型菜单](assets/2026-12-06-optical-chat/vial-hover-dark.png)

三个指定线程已分别核查：[账号与额度头像](2026-12-06-google-avatar-app-install.md)、[聊天交互生产验证](2026-12-06-chat-interaction.md)、[后端部署准备](2026-12-06-backend-deployment.md)。GitHub 头像已有完整传递链路；Google/GPT 外圈保持供应商品牌，账号照片仅在悬浮卡内。聊天生产交互八组检查通过，但浅色场景仍有 57–63 毫秒长任务。真实云登录上线还依赖部署主机、域名和 OAuth 配置，未把容器本地验证当作公网部署成功。

[主题校验与安装](assets/2026-12-06-optical-chat/theme-validation.json)记录四款主题、安装标识、内容哈希及最低 4.56:1 的关键文字对比度。[组件渲染回执](assets/2026-12-06-optical-chat/fixtures.json)包含明暗、关闭效果、打开上下文详情及点击伙伴共八张截图。样例数据用于呈现验证，不证明账号在线消费或远端主机运行。

[重启后插件回执](assets/2026-12-06-optical-chat/current-plugin.json)再次确认 `local.optical-studio` 保持安装状态；安装不等于已选作当前主题。

![浅色上下文详情](assets/2026-12-06-optical-chat/native-chat__usage__NativeChatOptical--details.light.png)

![深色聊天效果](assets/2026-12-06-optical-chat/native-chat__usage__NativeChatOptical--optical.dark.png)

[打包回执](assets/2026-12-06-optical-chat/package-result.json)记录统一候选版本、SHA-256、7096 个包内文件比对及 `codesign --verify --deep --strict` 成功。候选路径为 `.dravion/optical-chat/resumed-package/mac-arm64/Tavro.app`，安装原子交换后该路径移至旧包备份；Apple Development 签名，未公证。二进制留在构建目录，关键证据已单独保存，不能保证构建目录永久存在。

[隐藏候选运行回执](assets/2026-12-06-optical-chat/candidate-runtime.json)与[复现脚本](assets/2026-12-06-optical-chat/verify-candidate.mjs)记录 1100×760 视口、独立 profile、后台启动和设置往返结果；以回执的 `passed` 字段判定，不以预期代替观察。

## 自行复核

已安装的四款主题可在当前 Tavro 的「设置 → 外观」中分别选择浅色和深色主题。聊天或终端背景不透明度低于 100% 时，主题图片可见。启用「减少视觉效果」时，宿主按原有策略关闭背景。

在仓库根目录运行以下命令可复核插件与组件；需先修复本机 pnpm 原生启动入口，或使用已安装的 `pnpm.mjs` 脚本入口。组件命令使用隐藏浏览器，结束后关闭本次验证服务器。

```sh
tavro plugin validate resources/plugins/launch/local.tavro-optical-themes --json
tavro plugin list --json
TAVRO_BACKGROUND_LAUNCH=1 node config/scripts/component-fixtures/fixtures-shot.mjs native-chat/usage/NativeChatOptical --theme both
node config/scripts/component-fixtures/fixtures-shot.mjs --stop
```

## 参考与源码

本次追溯 [R97 补充需求](../requirements.md#r97-optical-chat-20261206)、[OT 完成记录](../milestones/OT-desktop.md#optical-chat-20261206)及[来源登记](../source-provenance.md)。源码位于 `resources/plugins/launch/local.tavro-optical-themes/`、`src/renderer/src/components/native-chat/usage/NativeChatContextVial.tsx`、`src/renderer/src/components/settings/appearance/OpticalChatSettings.tsx` 和 `src/renderer/src/app-shell/appearance/optical-chat-effects.css`。

改动保留在 `tavro-main` 工作区，未提交或推送，未覆盖已有其他会话的修改。
