# 项目隐藏与重复添加修复加固报告

日期：2026-12-15
范围：提交 `82c6e5ae6` 的独立审查加固（P1 1 项、P2 3 项）
结论：四项加固均已实现并通过类型检查、格式、lint 与相关单测，本地已提交，未 push，未打包。

## 1. 一句话结论

隐藏项目重加、子目录独立登记与并发别名去重现在在本地和远程 runtime 两条入口保持一致，残留的未引用翻译键已从全部 locale 目录移除。相关工作只做本地提交，没有推送远端，也没有重新打包应用。`verify-localization-extraction` 仍会因本分支基线已有的其他翻译漂移返回非零，但目标键 `auto.store.slices.repos.a8e4b3af5b` 已不再报出。

## 2. 做完了什么

**清理未引用翻译键。** 已确认 `auto.store.slices.repos.a8e4b3af5b` 在源码和配置中没有任何引用，从 11 个 `src/renderer/src/i18n/locales/*.json` 文件中移除了该键，并验证全部 JSON 仍可解析。

**远程 runtime 注册逻辑与本地一致。** 远程 runtime 的 `repo.add` 现在复用共享的 `resolveProjectRegistrationTarget`，已登记父仓库内选中的真实子目录或符号链接会保留路径与名称并按文件夹登记；重加同主机已有项目时会复用 `restoreProjectOnReopen` 清除 `hiddenAt` 并只解除该主机主工作区的元数据归档。宿主设置路径显式传入 `host-setup` 来源，保持与本地宿主设置一致。实现位于 `src/main/runtime/repositories/runtime-repository-add.ts`，共享逻辑位于 `src/main/workspaces/catalog/project-registration-target.ts` 与 `project-reopen-restoration.ts`。

**并发添加去重保护。** 本地和远程 runtime 的项目添加均通过 `runKeyedSerializedOperation` 串行执行，并在图标元数据探测结束后重新解析真实路径，拦截同一文件夹与其符号链接别名并发添加产生重复记录的竞态。新增本地并发单测与远程 runtime 子目录/恢复单测。

**清单规范化。** `docs/bug-checklist.md` 的 BUG-025 已按既有条目格式补齐状态、分类、现象、根因、修复方案、回归测试与重构注意事项，并记录本次加固内容。

## 3. 验证结果

类型检查、格式、lint 与相关测试均按任务要求执行，结果如下。

```sh
npm run tc:web
npx tsc --noEmit -p config/tsconfig.node.json --composite false
npx oxfmt --check docs/bug-checklist.md src/main/ipc/repos/local-repo-registration.ts src/main/ipc/repos/local-repo-registration.test.ts src/main/ipc/repos/repo-creation-handlers.ts src/main/runtime/construction/runtime-host-services.ts src/main/runtime/repositories/runtime-project-host-setup-controller.ts src/main/runtime/repositories/runtime-repository-registration-controller.ts src/main/runtime/repositories/runtime-repository-add.ts src/main/runtime/repositories/runtime-repository-registration-controller.test.ts src/main/workspaces/catalog/project-registration-target.ts src/main/workspaces/catalog/project-reopen-restoration.ts
npx oxlint src/main/ipc/repos/local-repo-registration.ts src/main/ipc/repos/local-repo-registration.test.ts src/main/ipc/repos/repo-creation-handlers.ts src/main/runtime/construction/runtime-host-services.ts src/main/runtime/repositories/runtime-project-host-setup-controller.ts src/main/runtime/repositories/runtime-repository-registration-controller.ts src/main/runtime/repositories/runtime-repository-add.ts src/main/runtime/repositories/runtime-repository-registration-controller.test.ts src/main/workspaces/catalog/project-registration-target.ts src/main/workspaces/catalog/project-reopen-restoration.ts
node config/scripts/static-analysis/ratchets/source-budget/check-max-lines-ratchet.mjs
npm run test -- src/main/ipc/repos/local-repo-registration.test.ts src/main/runtime/repositories/runtime-repository-registration-controller.test.ts --maxWorkers=2
npm run test -- src/renderer/src/components/sidebar/worktree-list/controls/project-filter-reveal.test.ts --maxWorkers=2
node config/scripts/localization/source-extraction/verify-localization-extraction.mjs
```

- `npm run tc:web` 通过，0 错误。
- `npx tsc --noEmit -p config/tsconfig.node.json --composite false` 通过，0 错误。
- `oxfmt --check` 对全部改动 TS 文件与清单文档通过；`oxlint` 0 warning / 0 error；max-lines ratchet 通过。
- 本地与远程 runtime 两个测试文件共 5 项通过；项目筛选显隐测试 1 项通过。
- `verify-localization-extraction` 已不再列出 `auto.store.slices.repos.a8e4b3af5b`，但脚本因本分支 HEAD 已存在的 21 个未引用键、缺失键与 fallback drift 返回 1，未在本次任务范围内改动这些无关项。

## 4. 怎么自己复核

```sh
git show --stat HEAD
git show HEAD -- src/main docs/bug-checklist.md docs/reports/2026-12-15-hidden-project-hardening.md
npm run test -- src/main/ipc/repos/local-repo-registration.test.ts src/main/runtime/repositories/runtime-repository-registration-controller.test.ts --maxWorkers=2
```

## 5. 参考

- 相关修复提交：`82c6e5ae6`
- 清单条目：`docs/bug-checklist.md` BUG-025
- 呈现规范：`docs/reporting.md`
