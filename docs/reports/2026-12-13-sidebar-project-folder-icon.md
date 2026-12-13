# 侧边栏项目文件夹图标区分展开与折叠状态

此前 Git 项目头部（`kind === 'git'`）无论折叠还是展开都固定显示闭合的 `FolderGit2`，导致展开后与折叠态在图标上没有视觉区分。

## 修改内容

- [project-header-identity.tsx](file:///Users/dragonfly/tavro/workspaces/Tavro/rust-main-integration/src/renderer/src/components/sidebar/worktree-list/rows/project-header-identity.tsx)：
  - 折叠状态（`!expanded`）：Git 项目显示 `FolderGit2`，普通文件夹/分组显示 `Folder`，图标为低对比度 `text-muted-foreground/85`。
  - 展开状态（`expanded`）：所有项目文件夹统一显示打开的 `FolderOpen`，并微调为 `text-foreground/75` 提升辨识度。

## 验证结果

- `./node_modules/.bin/oxfmt` / `oxlint`：0 warnings, 0 errors。
- `npm run tc:web`：本文件无类型错误（同工作树另一会话未完成的 `repo-header-project-actions.tsx(246,7)` 报错与本改动无关）。
