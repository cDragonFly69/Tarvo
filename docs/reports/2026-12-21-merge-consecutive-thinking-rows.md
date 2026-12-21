# 工作组历史思考合并

R97 原生聊天工作组在隐藏已通过步骤后，会将相邻历史思考合并为一行。单段也显示首句，多段增加计数并按原顺序展开。摘要从最新一段向前寻找可读文本，跳过空白和围栏代码，展开时仍保留代码。

## 复核方式

在 Antigravity 工作组中让六段思考与六次成功调用交替出现，另保留一次失败和一个实时尾行。收起已通过步骤时应看到「思考过程 6 段」和第六段首句，点击能读到第 1 至 6 段。展开已通过步骤后，工具行重新分隔六段，实时尾行始终独立。

分组在可见行投影后通过 useMemo 完成。沿用工作组的 liveReasoningId、静态图标和单段正文，未修改 store selector、工具计时或动画时钟。

## 验证证据

Node 26.12.1 下，pnpm 切换到 12.18.0 报 ENOEXEC，完整 check:changed 未启动。按任务要求使用本地命令，依赖取自同一基线 6af10f95b 的集成工作树。首次构建 process-host 时通过 npm_config_manage_package_manager_versions=false 使用宿主 pnpm 10.33.0。

| 检查                                          | 结果                                        |
| --------------------------------------------- | ------------------------------------------- |
| native-chat-history-activity.test.tsx         | 12/12                                       |
| merged-thinking.test.tsx                      | 6/6，含中英文、四种模型、折叠切换和实时尾行 |
| workbench-render-smoke.test.tsx               | 4/4，无 React #185                          |
| tc:web、oxlint --deny-warnings、oxfmt --check | 均退出 0                                    |

以下命令可在装好依赖的工作树复核。smoke 的 stderr 有模型目录和 Bot RPC 空响应错误，四个挂载断言均通过。验证使用 happy-dom，未实测桌面像素布局和帧率，未打包或替换应用。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
timeout 60 ./node_modules/.bin/vitest run --config config/vitest.config.ts --maxWorkers=2 native-chat-history-activity.test.tsx merged-thinking.test.tsx workbench-render-smoke.test.tsx
timeout 900 node config/scripts/workspace-package-build/build-workspace-packages.mjs
timeout 900 node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.tc.web.json
timeout 900 ./node_modules/.bin/oxlint --deny-warnings $(git diff --name-only 6af10f95b)
timeout 900 ./node_modules/.bin/oxfmt --check $(git diff --name-only 6af10f95b)
```
