# Antigravity 内联文件图标去除外边框

将 Tavro 中 Antigravity 聊天界面使用的 `TS` 与 `JS` 文件类型图标改为无外边框的纯粗体字母字形，与参考截图中的内联文件徽章风格保持一致。

## 改动内容

- `src/renderer/src/components/native-chat/antigravity/AntigravityFileIcon.tsx`：移除 `ts`/`mts`/`cts` 与 `js`/`mjs`/`cjs` 图标外层的 `<rect>` 描边方框，改为无边框的纯填充粗体 `TS` 与 `JS` 矢量字形；`tsx`/`jsx` 的 React 原子图标原本即无外边框，保持不变。

## 验证证据

- `./node_modules/.bin/oxfmt --write src/renderer/src/components/native-chat/antigravity/AntigravityFileIcon.tsx`：通过。
- `./node_modules/.bin/oxlint src/renderer/src/components/native-chat/antigravity/AntigravityFileIcon.tsx`：0 warnings, 0 errors。
