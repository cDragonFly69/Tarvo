# 远程 Tavro 服务器界面与按钮对齐修复报告

日期：2026-12-06
范围：远程 Tavro 服务器设置页的顶部操作按钮组与空列表 SSH 安装入口
结论：可以直接使用，按钮错位已修复，空状态现在可以直接发起通过 SSH 安装。

## 1. 一句话结论

远程 Tavro 服务器设置页原本就支持通过 SSH 安装服务器，只是该入口之前被折叠在右上角的下拉菜单里，空列表区域也只展示了粘贴访问链接按钮，因此界面看起来不完整。现在空列表已补齐通过 SSH 安装按钮，顶部添加服务器旁的下拉按钮高度错位也已修平，深浅色主题和窄屏宽度均已核验。

## 2. 做完了什么

**修复添加服务器旁的下拉按钮错位。** 原先左侧的添加服务器按钮高度为 32px，右侧的下拉箭头按钮误用了 36px 规格，导致右侧按钮向下凸出 4px。将右侧按钮统一为 32px 的紧凑图标尺寸后，整个拆分按钮组上下边缘齐平，与设置页其他拆分按钮保持一致。改动放在 `src/renderer/src/components/settings/runtime-environments/runtime-servers-header-actions.tsx`。

**在空服务器列表补齐通过 SSH 安装入口。** 当桌面端尚未保存任何远程服务器时，空状态卡片原先只显示粘贴访问链接，用户不容易发现还可以直接部署到 SSH 主机。现在桌面端空状态会并排显示粘贴访问链接和通过 SSH 安装两个按钮，点击后者会直接打开在 SSH 主机上设置 Tavro 的弹窗，弹窗内也可一键跳转到 SSH 主机设置页新增主机；网页端因不支持管理 SSH 主机，仍保持只显示粘贴访问链接。改动放在 `src/renderer/src/components/settings/runtime-environments/server-rows/runtime-server-list.tsx`、`src/renderer/src/components/settings/runtime-environments/catalog/RuntimeEnvironmentsPane.tsx` 和 `src/renderer/src/components/settings/runtime-environments/RuntimeServersSection.fixture.tsx`。

## 3. 没做完什么

**全量 web 类型检查未归零。** 运行整包 web 类型检查时，仓库中已存在一处与本次改动无关的类型报错，位于 `src/renderer/src/components/tavro-tools/ImageStudioPage.tsx` 第 237 行（`sourceReady` 属性不在目标组件 props 中）。本次修改的四个文件本身无任何类型报错、格式问题或 lint 警告；如需整包类型检查全绿，需另行修复 `ImageStudioPage.tsx`。

## 4. 证据

### 检查结果

本次修改的 4 个文件已通过格式检查、静态检查和 web 类型检查过滤确认，0 项告警、0 项错误。

```sh
./node_modules/.bin/oxlint \
  src/renderer/src/components/settings/runtime-environments/runtime-servers-header-actions.tsx \
  src/renderer/src/components/settings/runtime-environments/server-rows/runtime-server-list.tsx \
  src/renderer/src/components/settings/runtime-environments/catalog/RuntimeEnvironmentsPane.tsx \
  src/renderer/src/components/settings/runtime-environments/RuntimeServersSection.fixture.tsx

./node_modules/.bin/oxfmt --check \
  src/renderer/src/components/settings/runtime-environments/runtime-servers-header-actions.tsx \
  src/renderer/src/components/settings/runtime-environments/server-rows/runtime-server-list.tsx \
  src/renderer/src/components/settings/runtime-environments/catalog/RuntimeEnvironmentsPane.tsx \
  src/renderer/src/components/settings/runtime-environments/RuntimeServersSection.fixture.tsx

node config/scripts/typecheck/project-execution/run-typecheck-projects-in-parallel.mjs \
  --project=config/tsconfig.tc.web.json
```

### 截图

以下 4 张截图由组件 fixture 在无头 Chromium 中按 2x 缩放渲染生成。它们证明拆分按钮对齐、深浅色对比度、窄屏折行和下拉菜单展示均符合预期，但不覆盖 Electron 主进程里真实的 SSH 部署 IPC 调用。

![空状态深色主题](assets/2026-12-06-remote-servers-split-button-and-ssh-entry/no-servers-dark.png)

![空状态浅色主题](assets/2026-12-06-remote-servers-split-button-and-ssh-entry/no-servers-light.png)

![空状态窄屏布局](assets/2026-12-06-remote-servers-split-button-and-ssh-entry/minimum-no-servers-dark.png)

![顶部添加服务器下拉菜单](assets/2026-12-06-remote-servers-split-button-and-ssh-entry/add-server-menu-dark.png)

## 5. 怎么自己复核

在仓库根目录执行以下命令，重新渲染本次涉及的组件截图并在 `.cache/fixtures/` 中查看结果。

```sh
node config/scripts/component-fixtures/fixtures-shot.mjs \
  settings/runtime-environments/RuntimeServersSection:noServers --theme both --scale 2

node config/scripts/component-fixtures/fixtures-shot.mjs \
  settings/runtime-environments/RuntimeServersSection:minimumNoServers --theme dark --scale 2

node config/scripts/component-fixtures/fixtures-shot.mjs \
  settings/runtime-environments/RuntimeServersSection:addServerMenu --theme dark --scale 2
```

在桌面应用里打开设置后，进入远程 Tavro 服务器即可看到对齐后的添加服务器按钮组以及空状态中的通过 SSH 安装按钮；如需先管理普通 SSH 主机，可打开左侧同一分组中的 SSH 主机页。

## 6. 参考

- 头部拆分按钮：`src/renderer/src/components/settings/runtime-environments/runtime-servers-header-actions.tsx`
- 空状态服务器列表：`src/renderer/src/components/settings/runtime-environments/server-rows/runtime-server-list.tsx`
- 页面容器与弹窗接线：`src/renderer/src/components/settings/runtime-environments/catalog/RuntimeEnvironmentsPane.tsx`
- 组件视觉样例：`src/renderer/src/components/settings/runtime-environments/RuntimeServersSection.fixture.tsx`
- 呈现规范：`docs/reporting.md`

---

改动保留在当前工作区，未提交，未触碰其他无关文件。
