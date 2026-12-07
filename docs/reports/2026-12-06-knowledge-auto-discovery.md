# 知识库自动识别旧库与 macOS 路径修复报告

2026-12-06，用户在 Tavro 知识库页面发现此前 Dravion 的知识库未显示，随后要求不仅完成本机迁入，还应让 Tavro 自动识别旧版知识库，无需用户手动查找文件路径。

## 根因与问题

Tavro 知识库使用独立的 `tavro-tools/knowledge.sqlite`，按此前 ADR-076 约定启动时不自动迁入旧库，导致首次打开时显示为 0 条。同时，在执行旧库导入时暴露出一处 macOS Unicode 路径校验缺陷：旧库中有 3 张卡片文件名含重音符号或日文片假名，`realpath` 返回 NFD 编码而索引记录为 NFC 编码，导致 `readToolFile` 用原始 `relative(target, canonicalTarget)` 比对时误报失败。

## 改动清单

- **修复 macOS Unicode 路径校验**：[tavro-tool-files.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/tavro-tools/tavro-tool-files.ts) 改为复用 `normalizeRuntimePathForComparison`（[cross-platform-path.ts](file:///Users/dragonfly/codeproject/Tavro/src/shared/file-access/cross-platform-path.ts)），在保持边界和防符号链接校验的前提下兼容 macOS NFD/NFC 文件名。
- **自动识别并迁入旧知识库**：新增 [legacy-knowledge-discovery.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/tavro-tools/knowledge/legacy-knowledge-discovery.ts)，当 `knowledge.sqlite` 为空且尚未自动导入过时，按顺序扫描系统 `appData` 下的 `RelayNative/workspace.sqlite`、`RelayNative/knowledge/local/index.sqlite`、`Dravion/workspace.sqlite` 与 `Dravion/knowledge/local/index.sqlite`，找到后自动执行只读校验与原子迁入，并在 `knowledge_meta` 记录完成标记。
- **接入主进程与默认目录**：[tavro-tool-ipc.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/tavro-tools/tavro-tool-ipc.ts) 在首次打开 `knowledge.sqlite` 时自动触发上述发现与迁入；手动「导入旧库」对话框也默认定位到已发现的旧库目录。
- **补充回归测试**：[legacy-knowledge-import.test.ts](file:///Users/dragonfly/codeproject/Tavro/src/main/tavro-tools/knowledge/legacy-knowledge-import.test.ts) 新增自动发现 `RelayNative/workspace.sqlite`、防重复导入与 Unicode 文件名导入用例。

## 验证证据

- **本机真实迁入**：从 `~/Library/Application Support/RelayNative/workspace.sqlite` 迁入 `~/Library/Application Support/Tavro/profiles/local-default/tavro-tools/knowledge.sqlite`，共导入 3,011 张卡片、3,011 条来源与 3,011 条修订（其余 3 条为 `memory` 类型，按设计不迁入），经 `KnowledgeStore.search` 与 `read` 复核通过。
- **单元测试**：`./node_modules/.bin/vitest run src/main/tavro-tools/knowledge/legacy-knowledge-import.test.ts --maxWorkers=2` 通过（2/2）。
- **静态检查与类型检查**：`oxlint`（0 warnings / 0 errors）、`oxfmt --check`（全部匹配）、`node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs --project=config/tsconfig.node.json` 通过。
