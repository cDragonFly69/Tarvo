# CUA 系统权限引导

## 当前结论

权限引导和发布构建已完成，但新应用签名被环境权限阻塞，尚未生成可安装的新包。添加 CUA 后会提示打开系统设置，已有配置也能再次打开引导；系统开关仍由用户确认。共享工作区的整体门禁尚未通过，代码暂未提交。

## 已完成的能力

在 macOS 添加 Cua Driver 后，Tavro 会显示辅助功能和屏幕录制的授权说明。单个添加与批量添加复用同一完成流程，原有新会话生效提示保留。已有 CUA 可在「设置 / MCP 服务器 / Cua Driver / 设置系统权限」打开相同弹窗。

本机 Mac 桌面端提供「打开辅助功能设置」和「打开屏幕录制设置」。点击时调用已有系统设置入口，等待期间禁用重复操作，调用失败显示明确提示。远程主机与 Web 客户端只显示到执行主机授权的说明。

弹窗使用已有安全表面、按钮、排版和滚动能力。中英文说明区分 Tavro 与独立安装的 CuaDriver；九项文案加入既有保护索引，插件语言包不能改写这些授权说明。

## 尚需用户完成及验证范围

本轮按用户接受的「弹窗跳转」方案实现，没有检测 CUA 的实时授权状态，也不会自动开启系统开关。用户需要在运行 CuaDriver 的 Mac 上确认辅助功能与屏幕录制权限；不以关闭弹窗表示授权成功。

界面检查拦截了打开系统设置与添加服务器的调用，因此不会抢焦点或改动真实 MCP 配置。这些证据证明渲染与交互，不证明 CUA 已能操作桌面。验证实际控制仍需完成系统授权。

整体门禁仍有 26 项失败，涉及其他模块的格式、lint、结构约束、本地化和一个 Bot 提示文案句号断言；本轮没有修补其他会话的代码或绕过提交检查。桌面 Node、Web、CLI 和 Bot 类型检查通过。本轮不提交、不推送。

独立 App 签名尚未完成。两次沙箱外打包请求均被自动审批超时退回；这不是确认操作有风险的安全判定。随后在受限环境中运行既有打包脚本，报错 `No unique stable macOS signing identity`，未能读取并选中固定证书。需要用户明确允许在沙箱外用已有证书完成本次签名；输出仅为独立构建目录，不安装或重启应用。

## 证据

无头浏览器加载实际组件，覆盖明暗主题、本机、远端、Web、错误状态、添加后引导及重复打开。所有十张截图记录了明确视口，没有页面或控制台错误；360×320 视口可滚动到关闭按钮。

- [界面结果与尺寸](assets/2026-12-04-cua-permission-guide/ui-results.json)、[复现脚本](assets/2026-12-04-cua-permission-guide/verify-ui.mjs)、[最终运行记录](assets/2026-12-04-cua-permission-guide/ui-final.txt)。
- [最终整体门禁](assets/2026-12-04-cua-permission-guide/gate-final.txt)：57.217 秒，46 项中 26 项失败，关联单测 112 过、1 失败；本轮检查的源码哈希保持一致。
- [发布构建](assets/2026-12-04-cua-permission-guide/build-javascript.result.json)：39.153 秒通过，桌面、Web、移动 Web 和 CLI 构建验证通过；54 个受检文件在构建期间哈希不变。核对范围包含本轮 MCP 界面、中英文目录、保护索引、权限 IPC、CUA/EgoLite 随包来源及包配置，不代表全仓源码已冻结。
- [冻结构建清单](assets/2026-12-04-cua-permission-guide/build-manifest.json)：记录 7,085 个生成文件的哈希，供签名包完成后比对。生成文件仍在 `out/`，随构建目录清理；清单与验证证据保留在仓内。
- [受限环境打包失败](assets/2026-12-04-cua-permission-guide/package.txt)、[交付状态](assets/2026-12-04-cua-permission-guide/delivery-state.json)：没有把编译成功表述为签名 App 已完成。

前两次界面检查在缩小视口后立即读取了布局，短窗口断言失败。复现脚本已改为等待新视口布局生效再滚动与测量；失败输出保留在 [首次记录](assets/2026-12-04-cua-permission-guide/ui.txt) 和 [诊断记录](assets/2026-12-04-cua-permission-guide/ui-diagnostic.txt)。最终浏览器及夹具服务已关闭。

![添加 CUA 后的权限引导](assets/2026-12-04-cua-permission-guide/after-add.light.png)

![360 像素宽度下的权限引导](assets/2026-12-04-cua-permission-guide/settings__mcp-servers__CuaDriverPermissionSetup--narrow.light.png)

## 自己复核

在仓库根目录，使用已有 Node 24.22.3、pnpm 12.18.0 和本机 Chrome。脚本仅启动无头浏览器，结束时关闭本次调试进程，不调用模型或打开系统设置。

```sh
PATH="$PWD/.dravion/orca-toolchain/node_modules/.bin:$PATH" \
  TAVRO_BACKGROUND_LAUNCH=1 timeout 60 node \
  docs/reports/assets/2026-12-04-cua-permission-guide/verify-ui.mjs
```

在新构建中进入「设置 / MCP 服务器 / Cua Driver / 设置系统权限」，点击对应设置按钮后，为 CuaDriver 确认开关。关闭后可随时从同一入口再打开。

签名权限允许后，继续使用同一条已有打包命令，并以冻结清单核对包内容。该命令不安装或启动 GUI。

```sh
python3 docs/reports/assets/2026-12-03-question-card-app-install/package-app.py \
  --evidence docs/reports/assets/2026-12-04-cua-permission-guide \
  --output .dravion/cua-permission-guide/package
```

## 参考

需求与完成记录分别在 [R97](../requirements.md#r97-cua-permission-guide-20261204) 和 [OT](../milestones/OT-desktop.md#cua-permission-guide-20261204)。本轮延续 [CUA 与 EgoLite 接入报告](2026-12-04-native-codex-cua-ego.md)，复用已有 IPC，没有引入新系统授权实现或复制第三方代码。

核心代码为 `src/renderer/src/components/settings/mcp-servers/CuaDriverPermissionSetup.tsx`，接入 `McpServersAddDialog.tsx` 和 `McpServerPage.tsx`。macOS 跳转沿用 `src/main/ipc/developer-permissions/developer-permissions.ts`。变更保留在当前 `tavro-main` 共享工作区。
