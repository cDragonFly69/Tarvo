# OT Google 登录账号头像接入报告

日期：2026-12-06
范围：R97 Google 登录账号头像，Gemini／Antigravity 账号显示
结论：源码接入完成，真实账号头像读取成功；安装版尚未替换，仓库整体门禁仍未通过。

同日按用户补充要求，额度外侧圆环已恢复为供应商品牌图标，账号头像只在悬浮卡片中显示；Google 与 GPT／Codex 一致。最新效果及验证见[圆环显示调整报告](2026-12-06-quota-provider-icons.md)。

## 1. 一句话结论

Google 登录账号头像已接入账号设置、模型来源菜单和额度区域。当前真实账号能直接取得头像，本次无需增加授权。功能已完成定向验证，但日常使用的安装版尚未更新，仓库整体检查仍有失败。

## 2. 做完了什么

**按头像辨认账号。** 已保存的 Google 账号在界面读取列表时补充头像，新读取的身份资料也能携带头像。设置列表、Gemini／Antigravity 模型来源菜单与额度悬浮卡片复用同一地址；没有照片或图片损坏时沿用占位显示。额度外侧圆环按用户补充要求保持供应商品牌图标。

**保留原有登录。** 复用已有 Google userinfo 请求和加密账号库，不增加 OAuth 流程。头像查询不占用账号变更队列，不修改访问令牌；会话启动检查仍可按原逻辑离线运行。资料请求失败会保留旧头像，并在账号设置中显示错误。

**避免账号串图。** 返回身份必须与已保存的 Google subject 一致，写回还会核对账号和原凭据。账号被删除或凭据更新后，旧请求不能覆盖当前状态。成功查询缓存 24 小时，失败 60 秒后可重试；相同凭据的并发请求共用结果。

## 3. 没做完什么

安装版没有替换或重启，本次交付停留在源码和隔离构建。用户本轮只要求接入功能；要在日常应用中看到它，还需另行打包安装本轮版本，当前不需要额外操作或重新授权。

仓库整体门禁没有通过。失败包含既有静态规则、迁移边界、翻译与 React Compiler 问题，关联测试批次在 60 秒硬限制结束。本轮没有修改这些无关逻辑，不能据此宣称仓库已具备发布条件；当前无需用户提供信息。

实际账号网络验证在 macOS 完成，Windows、Linux、远端与移动端没有实机证据。组件截图证明显示及图片占位行为，不代表安装版完整登录流程已验收。

## 4. 证据

### 真实 Google 账号

只读当前原生凭据后，生产 userinfo 解析器取得头像，图片请求返回 HTTP 200，内容类型为 `image/png`。原凭据本身没有照片字段，证明已有账号可通过资料接口补充头像。

[脱敏回执](assets/2026-12-06-google-account-avatar/live-profile-result.json)只保留成功状态和图片域名，不包含 token、邮箱、Google subject、完整头像 URL 或实际图片。此凭据缺少 ID-token 身份，因此探针未能做 subject 交叉核对；生产代码的身份拒绝由下述测试覆盖。

### 测试与构建

最终 4 个测试文件共 67 项通过，用时 5.70 秒，设有 60 秒硬超时。验证覆盖图片地址校验、身份不匹配、并发去重、删除账号竞态、凭据保留、重启持久化，以及既有 Windows 令牌解码和来源映射。[测试原始输出](assets/2026-12-06-google-account-avatar/targeted-tests-final.txt)

main、preload、renderer 的桌面隔离构建退出码为 0，产出 2,668 个文件。产物位于 `.cache/google-account-avatar-build`，随构建目录清理；可保留的入口 SHA-256 已写入[验证摘要](assets/2026-12-06-google-account-avatar/verification.json)。[最终构建日志](assets/2026-12-06-google-account-avatar/desktop-build-final.txt)保留一条既有 `node:crypto` 浏览器兼容警告。

首次使用系统临时目录输出时，工作区包解析失败；改用仓库内独立输出目录后构建成功。[首次失败日志](assets/2026-12-06-google-account-avatar/desktop-build.txt)保留供追溯。这是源码构建证据，不是签名安装包或应用安装验证。

### 增量门禁

门禁使用仓库已有的临时比较索引脚本，只把本轮 20 个源文件作为变更集，真实 Git 索引没有改变。42 项检查中 20 项通过、22 项失败，耗时 103.0 秒。格式、oxlint、Node／Web／CLI／Bot eval 类型检查与变更质量检查均通过。

失败的全仓规则仍会扫描其他修改，包括未收集的云账号和 macOS 测试、翻译目录和 React Compiler 问题。圆环栏的 host 读取与定时器诊断对应改动前已有代码，本轮在该文件仅新增头像参数；新增头像模块没有出现在失败诊断中。关联单测超时与单独运行的 67 项通过分别记录。[完整输出](assets/2026-12-06-google-account-avatar/scoped-gate-output.txt) · [范围与索引回执](assets/2026-12-06-google-account-avatar/scoped-gate-result.json)

### 界面截图

六张截图由现有组件 fixture 在隐藏 Chrome 中生成，使用合成邮箱和本地 SVG 头像。账号设置、来源菜单、额度区域分别为 640、400、410 CSS 像素宽，像素密度为 2；每个场景覆盖浅色与深色，验证图片加载成功、损坏图片使用占位且页面无异常。[机器回执](assets/2026-12-06-google-account-avatar/component-results.json)

账号设置浅色效果如下；[深色截图](assets/2026-12-06-google-account-avatar/provider-accounts__GoogleAccountAvatars--settings.dark.png)使用相同数据。

![Google 账号设置头像与占位](assets/2026-12-06-google-account-avatar/provider-accounts__GoogleAccountAvatars--settings.light.png)

模型来源菜单深色效果如下；[浅色截图](assets/2026-12-06-google-account-avatar/provider-accounts__GoogleAccountAvatars--sources.light.png)验证相同入口。

![模型来源菜单中的 Google 头像](assets/2026-12-06-google-account-avatar/provider-accounts__GoogleAccountAvatars--sources.dark.png)

以下额度截图保留首次接入时的效果；用户随后要求外侧圆环恢复供应商品牌图标，最新截图见[圆环显示调整报告](2026-12-06-quota-provider-icons.md)。[原浅色截图](assets/2026-12-06-google-account-avatar/provider-accounts__GoogleAccountAvatars--quota.light.png)保留供追溯。

![额度圆环和账号卡片中的 Google 头像](assets/2026-12-06-google-account-avatar/provider-accounts__GoogleAccountAvatars--quota.dark.png)

本轮差异保存在 [source-changes.patch](assets/2026-12-06-google-account-avatar/source-changes.patch)，源文件 SHA-256 保存在 [source-files.json](assets/2026-12-06-google-account-avatar/source-files.json)。同期其他任务对圆环尺寸的改动已保留，并从本轮头像差异中排除。

## 6. 怎么自己复核

在仓库根目录使用 Node 24、pnpm 12.18.0 和已安装的工作区依赖。当前机器可使用下面的工具链路径；临时工具链被清理后，需要先在 PATH 中准备同版本 Node 和 pnpm。

```sh
cd /Users/dragonfly/codeproject/Tavro
export PATH="/private/tmp/dravion-orca-toolchain/node_modules/node/bin:/private/tmp/dravion-orca-toolchain/node_modules/.bin:$PATH"
export TAVRO_BACKGROUND_LAUNCH=1
node --version
pnpm --version
timeout 60 pnpm test \
  src/main/antigravity/native-account-profiles.test.ts \
  src/main/antigravity/native-account-store.test.ts \
  src/main/antigravity/native-windows-token-decode.test.ts \
  src/renderer/src/components/native-chat/session/options/controls/use-antigravity-provider-sources.test.ts \
  --maxWorkers=2
```

组件复核需要已安装 Chrome，且运行环境允许本地 fixture 服务监听。脚本会重写报告中的合成截图，并在结束时关闭自己启动的浏览器和服务。

```sh
timeout 120 node docs/reports/assets/2026-12-06-google-account-avatar/verify-components.mjs
```

真实账号复核仅适用于当前 macOS 原生登录路径，需要已登录的 Antigravity 账号和可访问 Google 的网络。脚本读取凭据但不改写账号，创建隔离的后台 Electron profile，结束后自动删除；输出指定为临时文件，避免覆盖原始回执。

```sh
timeout 60 node docs/reports/assets/2026-12-06-google-account-avatar/run-live-profile.mjs \
  /private/tmp/tavro-google-avatar-recheck.json
```

## 7. 参考

需求、实现与验证记录可以分别从以下入口追溯。

- [R97 头像需求](../requirements.md#r97-google-account-avatar-20261206)与 [OT 完成记录](../milestones/OT-desktop.md#google-account-avatar-20261206)。
- [头像资料读取与竞态保护](../../src/main/antigravity/native-account-profiles.ts)、[账号服务](../../src/main/antigravity/native-account-service.ts)及[界面 fixture](../../src/renderer/src/components/provider-accounts/GoogleAccountAvatars.fixture.tsx)。
- [源码复用登记](../source-provenance.md)与[呈现规范](../reporting.md)。

改动保留在 `tavro-main` 工作区，未提交、推送或替换安装版；已有其他任务修改保留。
