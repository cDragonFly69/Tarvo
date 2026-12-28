# 右侧文件树与搜索

## 一句话结论

右侧文件面板可以在同一个搜索框内切换文件名和内容搜索，文件树在浅色、深色模式下都能直接辨认文件类型和修改状态。

## 做完了什么

项目名旁增加新建文件和新建文件夹，操作目标是面板当前显示的根目录。搜索框保留两种模式各自的输入，区分大小写、全字匹配、正则表达式和路径选项仍在内容搜索中可用。结果达到上限时会显示提示。

树行高 28 像素，层级间距 14 像素。图标优先使用已选插件主题，默认复用 Tavro 的语言图标和 Lucide。文件右侧显示 Git 状态字母，文件夹用同色圆点表示子项变化。

## 验证范围

本机 Kettu 的布局参数和任务文字是本次视觉参考，未收到图 3 原图，无法逐像素核对。未导入 Kettu 源码或图标资源。实机验证运行在 macOS 本地工作区，没有在远程主机执行，也没有删除或重命名真实项目文件。

## 证据

隐藏 Electron 窗口使用 1520 × 1420 视口，截图仅截取右侧文件面板。两种主题均测得 28 像素行高、13 像素字号，当前展示的名称无截断。可查看[浅色截图](assets/2026-12-28-kettu-files-tree/01-files-tree-light.png)和[深色截图](assets/2026-12-28-kettu-files-tree/02-files-tree-dark.png)。

Playwright 通过真实项目入口打开当前工作区，验证两种搜索及切换后保留输入、目录展开与折叠、全部折叠、选中文件后编辑器打开、修改标记、新建与右键重命名后取消。未观察到 pageerror、ErrorBoundary 或 React #185。验证保持 HOME 不变，使用独立用户数据目录和模拟钥匙串。

组件和隐藏条目测试 24 项通过，四视图冒烟 4 项通过。冒烟期间模型目录和配对服务器读取分别输出 `entry.state.models.length` 和 `envelope.ok` 警告，未触发渲染错误。桌面构建、两项类型检查和改动文件的格式、严格 lint 检查均通过。

仓库增量检查 `timeout 900 pnpm check:changed --base=HEAD` 还报告了面板以外的问题，包括系统浏览器调用、定时器、国际化覆盖和目录及提取、安装脚本测试收集、额度环样式、进程导入和 React 编译器兼容性。任务限定仅改右侧文件面板，未修改这些模块或放宽基线。

## 怎么自己复核

使用 Node 24.22.3 和 pnpm 12.18.0，在装好依赖的工作区根目录运行以下命令。

```sh
export TAVRO_BACKGROUND_LAUNCH=1
timeout 900 pnpm test src/renderer/src/components/right-sidebar/file-explorer/panel/FileExplorer.test.tsx src/renderer/src/components/right-sidebar/file-explorer/tree/file-explorer-hidden-root-entries.test.tsx src/renderer/src/app-shell/workbench-render-smoke.test.tsx --maxWorkers=2
timeout 900 pnpm tc:web
timeout 900 pnpm tc:node
```

在文件面板筛选 `FileExplorerRow.tsx`，切换到内容模式搜索 `getExplorerDisplayRootOptions`，切回后检查原筛选词。清空筛选并展开 `src`，选中 `electron.vite.config.ts`，即可核对截图中的状态。

## 参考

本次变更对应 [R97 的桌面阶段记录](../milestones/OT-desktop.md)，入口是 [FileExplorer.tsx](../../src/renderer/src/components/right-sidebar/file-explorer/panel/FileExplorer.tsx)。
