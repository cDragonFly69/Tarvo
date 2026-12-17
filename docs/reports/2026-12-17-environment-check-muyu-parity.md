# Tavro 环境检测与 Muyu 2.1.14 对照

左下角侧栏菜单、紧凑应用栏菜单与高级设置现在打开同一份八项检测。启动时只显示一个检测窗口，沿用已有关闭偏好。聊天与 Agent 设置仍按实际执行主机提供检测、配置预览和还原。

本次依据 [R97](../requirements.md#r97-agent-environment-20261201)，从本机集成分支 `5760257c7c` 开始。只读核对本机 Muyu.app 2.1.14 的主进程、预加载桥和渲染资源。没有引入安装包源码或素材。

## 界面与操作

下图用真实面板、对话框和 Tavro 样式，在 1024 × 900 无头 Chromium 中渲染。固定中文示例使用美国出口和东京时区，模拟五个接口返回 401，便于检查异常展开与正常项折叠。弹窗实测宽 576 px。

![浅色环境检测](assets/2026-12-17-environment-check-muyu-parity/light.png)

![深色环境检测](assets/2026-12-17-environment-check-muyu-parity/dark.png)

点击行标题可展开详情，右侧按钮只刷新相关采集组，路由改变则刷新全部。底部提供重新检测、一键修复和复制报告。复制与逐项重试是本次任务要求的扩展。复制只保留时间、路由类别、判定和匿名接口状态与耗时。

## 检测链路

样本 `app.asar` 的 SHA-256 为 `b81de249da6d905856e3875f2385f4bd9bebebc5bd7014aab32ac1542f5f7ce2`。主进程 `o_n` 采集，`Mmn` 汇总，`d_n` 注册 IPC，渲染入口位于 `App-880xc9xm.js`。主弹窗没有 CLI 版本、登录或 Python 等独立项。

| 检测           | 采集、判定及修复入口                                                                                                       |
| -------------- | -------------------------------------------------------------------------------------------------------------------------- |
| 代理 IP 所在地 | 复用托管路由、系统代理和本机 CONNECT 确认。四个一批探测端口。按出口、地区限制、机房及 DNS 信号判定。                       |
| IP 稳定性      | 常规按 Cloudflare、Anthropic、Cloudflare 采三次，间隔 450 ms，全部无结果再尝试 Cloudflare。主动测试保留六次、间隔 2.5 秒。 |
| DNS 泄漏       | 同时比较解析器和 DoH 地区。修复 bash.ws 的数组响应被对象解析器丢弃的问题。                                                 |
| 定位服务       | 区分关闭、无法读取和地理冲突，提供系统设置入口。                                                                           |
| 时区           | 比较出口时区和本地偏移，结合 HTTP Date 中位数判断超过五分钟的偏差。                                                        |
| 位置与地区     | 按系统地区及坐标信号判定，异常项展开调整建议。                                                                             |
| 系统语言       | 对照首选语言和出口语言，显示设置或修复入口。                                                                               |
| AI 接口        | 匿名请求 Claude、Codex、Antigravity、Grok、Cursor。401 只说明可达。继续检查独立 Claude 客户端、WSL 代理桥和 Shell 覆盖。   |

Shell 仅读四个启动文件各前 64 KiB，最多显示六条文件名和变量名，不执行脚本或回传变量值。WSL 以本机虚拟网卡、镜像模式和本机代理同端口握手判断，属于 Tavro 的适配，不能证明虚拟机内的完整链路。请求使用独立匿名分区，代理凭据与路径不进入报告。

## 验证与边界

六份 Vitest 文件共 33 项通过，覆盖八项汇总、警告、缺失、超时、DNS 数组、敏感值、重测和组件渲染。11 种语言与英文启动目录各有 101 个环境检测键，插值一致。部分语言使用简短的本地化提示，未做母语审校。

`pnpm` 启动器报 ENOEXEC，使用 Node 24 和本地 pnpm 12.18.0 的 JS 入口。运行 `node config/scripts/test-runtime/execution-policy/run-vitest.mjs run --config config/vitest.config.ts src/main/muyu/environment-check src/shared/muyu/environment-check src/renderer/src/components/muyu-environment-check src/renderer/src/components/sidebar/chrome/SidebarTavroAccountMenu.test.tsx src/renderer/src/components/app-rail/AppRailAccountMenu.test.tsx --maxWorkers=2` 可复查测试。

独立工作区依赖下，`npx tsc -p config/tsconfig.node.json --noEmit`、改动文件的 `npx oxfmt --check` 与 `npx oxlint --deny-warnings` 均通过。

Web 默认 composite 会在未修改的 `vendor/openidea/editor/core/cm/gutterDrag.ts:32` 触发 TS4094。按仓库 Web 检查方式运行 `npx tsc -p config/tsconfig.tc.web.json --noEmit --composite false`。英文启动目录通过 `npm run verify:localization-runtime-catalog`，保留 63 个生成器允许冗余的条目。

`pnpm check:changed --base=HEAD` 未全绿。全仓基线中存在移动运行时阻塞调用、布局写入、React Compiler、导入边界及本地化等问题。例如 `appRail.updates.availableHint` 的默认文本冲突来自更新按钮，未改动相关文件或放宽基线。

截图使用合成报告，没有真实联网、登录、系统写入、Windows 或 Linux 实机验证，也没有与 Muyu 窗口做逐像素比对。未打包、推送或更改已安装的 Tavro。
