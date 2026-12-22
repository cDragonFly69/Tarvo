# Tavro Shield「完全隔离」网络与体检修复报告（BUG-081）

日期：2026-12-22
范围：Tavro Shield `vm-isolation`（完全隔离）网络链路、DNS、出口鉴权桥与体检探测（`src/main/security/shield/vm/`、`shield-health-probe.ts`）
结论：已修复并在本机 OrbStack 实机验证：隔离容器内可解析并连通 AI 接口，隔离边界未放松，体检不再误报绿灯。

## 1. 一句话结论

开启「完全隔离」后沙箱内无法上网的问题已经修好：隔离容器现在能正常解析域名并连到 AI 接口，同时仍然只有一条带鉴权的出口，外部直连依旧走不通。体检也改为在隔离环境里真实探测能否上网，链路断了会如实显示异常。本机没有做完整 Electron 安装包重装验收，只跑通静态门禁、定向单测与 OrbStack 实机链路。

## 2. 做完了什么

**修复隔离容器完全断网。** 隔离容器的 DNS 解析器原先写成回环地址 `127.0.0.1`，而流量劫持只看得见 `tun0` 入站包，回环上的 DNS 请求根本不会进入隧道，于是域名全部解析失败。现在解析器改为隧道网关地址 `172.19.0.2`；sing-box 配置补上 `route.default_domain_resolver`，消除「代理要解析自己域名又回到同一 DNS」的死循环；给隔离网关新增一个本地代理，把宿主一次性监听凭据自动带在 `CONNECT` 上，再经原有 stdio 桥发到宿主唯一的受管监听。实现在 `src/main/security/shield/vm/shield-vm-net-sidecar.ts` 与新增的 `src/main/security/shield/vm/shield-vm-bridge-proxy.ts`。

**体检改为看隔离环境里的真实连通性。** 原来的体检只检查宿主能不能连代理节点，链路在容器里断了也照样亮绿灯。现在会在隔离命名空间内真实执行一次「解析 AI 域名 + HTTPS 请求」，并且只有当这一步通过时「完全隔离」才算就绪；通过不了就给出大白话原因。实现在 `src/main/security/shield/vm/shield-vm-egress-probe.ts` 与 `src/main/security/shield/shield-health-probe.ts`。

**自动化覆盖。** 新增两组单测（隔离环境探测解析与失败兜底、体检就绪与失败关闭），并更新了原有隔离网络测试的断言，覆盖新的隧道配置、解析器地址与鉴权凭据。

## 3. 没做完什么

**没有做整包重新打包和覆盖 `/Applications/Tavro.app`。** 本任务范围是排查修复与验证，未重跑桌面打包与安装覆盖。若需要让已安装的应用带上这次修复，需要按发布流程重新打包安装。

**本机 6 项 Seatbelt 单测在 unmodified HEAD 上本就失败。** 原因是本执行环境拒绝了 `sandbox-exec`（`sandbox_apply: Operation not permitted`），与本轮改动无关；其余隔离/盾牌单测与 `workbench-render-smoke` 均通过。

## 4. 证据

### 单测与门禁

`tc:node`、`tc:web` 退出 0；改动文件的 `oxlint --deny-warnings` 与 `oxfmt --check` 退出 0；12 个 Shield 测试文件 55 项通过（6 项 Seatbelt 失败为宿主 `sandbox_apply` 环境限制，HEAD 同样失败，见证据）；`workbench-render-smoke.test.tsx` 4/4 通过。

```sh
./node_modules/.bin/vitest run --config config/vitest.config.ts src/main/security/shield --maxWorkers=2
TAVRO_BACKGROUND_LAUNCH=1 ./node_modules/.bin/vitest run --config config/vitest.config.ts \
  src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=1
```

- [Node 类型检查](assets/2026-12-22-shield-full-isolation-network/tc-node.txt)
- [Web 类型检查](assets/2026-12-22-shield-full-isolation-network/tc-web.txt)
- [lint](assets/2026-12-22-shield-full-isolation-network/oxlint.txt)
- [格式检查](assets/2026-12-22-shield-full-isolation-network/oxfmt-check.txt)
- [Shield 单测](assets/2026-12-22-shield-full-isolation-network/shield-tests.txt)
- [Seatbelt 环境基线](assets/2026-12-22-shield-full-isolation-network/seatbelt-env-baseline.txt)
- [构建前渲染冒烟](assets/2026-12-22-shield-full-isolation-network/workbench-render-smoke.txt)

### OrbStack 实机验证

在本机 OrbStack 引擎与正在运行的本机代理（FlClash 监听 7890）下，通过真实 sidecar 容器与共享网络命名空间执行探针：`api.anthropic.com`、`api.openai.com`、`generativelanguage.googleapis.com` 均返回 `{ ok: true }`；上游代理断开时返回 `{ ok: false }`（fail-closed）；隔离容器只有 `lo` 与 `tun0` 两个接口，直连被 `tun0` 捕获后只能走受管出口。

- [OrbStack 验证记录](assets/2026-12-22-shield-full-isolation-network/orbstack-verification.txt)

## 5. 怎么自己复核

在有 OrbStack 或 Docker 引擎、且本机有代理在 127.0.0.1:7890 的 Mac 上执行：

```sh
./node_modules/.bin/vitest run --config config/vitest.config.ts \
  src/main/security/shield/__tests__/shield-vm-net-sidecar.test.ts \
  src/main/security/shield/__tests__/shield-vm-egress-probe.test.ts \
  src/main/security/shield/__tests__/shield-vm-health-egress.test.ts --maxWorkers=1
```

关键行为可对照 `docs/bug-checklist.md` 的 BUG-081 条目逐条核对。
