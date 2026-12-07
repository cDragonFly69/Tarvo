# Tavro Optical Themes

四款原创主题为 Tavro 提供冷暖两组深浅配色与本地几何背景。它们通过 Tavro 官方 data theme 接口加载，不执行插件代码，不访问网络，也不读取用户文件。

## 使用

安装插件后，在设置 → 外观中分别选择浅色与深色主题。聊天或终端背景不透明度低于 100% 时，可以看到主题背景；背景图片随主题切换。

```sh
tavro plugin validate ./resources/plugins/launch/local.tavro-optical-themes --json
tavro plugin install ./resources/plugins/launch/local.tavro-optical-themes --json
```

四款主题分别为 Slate Night、Ember Night、Frost Day 和 Linen Day。最低宿主版本沿用 Tavro format 2 主题 API 的版本门槛；本仓库构建包含该 API。

## 背景与来源

背景采用程序化渐变与静态棱面，生成脚本为 `generate-backgrounds.py`。宿主仅接受 PNG、JPEG 和 WebP 主题背景，因此不使用可包含脚本的 SVG。

配色、背景与生成脚本在本仓库独立编写，使用 MIT 许可。仅参考 Obsidian Prism 的冷暖、深浅、光学材质方向；未复制其 GPL 源码、图像或样式。该主题包不是 Antigravity 插件，也不宣称与上游兼容或由上游发布。

```sh
python3 resources/plugins/launch/local.tavro-optical-themes/generate-backgrounds.py
```

