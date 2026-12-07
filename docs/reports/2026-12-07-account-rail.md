# 侧栏账号入口显示修正

## 当前结论

修改已安装并重启。侧栏底部入口统一为账号入口：未登录时显示账号轮廓图标，登录后显示服务端返回的头像；设置保留在账号菜单内。此前的齿轮来自未登录分支的明确实现，不是头像缓存问题。真实GitHub登录仍依赖认证服务，整仓发布门禁未通过。

## 改了什么

入口名称不再随着登录状态切换为“设置”。未登录提示在认证已配置时显示“登录”，尚未配置时显示“账号”；已有登录、重连、退出和设置菜单操作继续复用。GitHub登录成功时继续使用云端身份的 `avatarUrl`，不猜测GitHub用户名，也不使用供应商账号头像代替Tavro身份。

实际登录仍依赖后端认证配置；这次没有模拟登录或生成虚假头像。已登录却缺少照片时，已有头像组件显示该账号的首字母。新的未登录图标不会把本地profile冒充已登录GitHub账号。

## 验证与证据

六张真实组件截图覆盖未登录、未登录展开菜单、GitHub头像展开菜单的明暗两种主题，均无页面异常。GitHub头像场景使用夹具身份，不证明用户已完成真实OAuth登录。[渲染回执](assets/2026-12-07-account-rail/fixtures.json)记录命令结果。

[定向lint](assets/2026-12-07-account-rail/targeted-lint.txt)和[完整桌面资产构建](assets/2026-12-07-account-rail/build.txt)通过；[整仓门禁](assets/2026-12-07-account-rail/gate.txt)54项中28项失败，不能标记发布就绪。未扩展本次范围修复共享工作区的路径基线、翻译、导入边界等问题。

统一候选版本 `1.4.214-local.1796573334002.da337b1a0415` 已通过签名和7092个包内文件比对，ASAR SHA-256 为 `a109cf3cd06001a4632fe8aa50a79225cdd9d084170173e6e62214831617aefe`。[包验证](assets/2026-12-07-account-rail/package-result.json)及[隐藏启动](assets/2026-12-07-account-rail/packaged-smoke.json)确认renderer加载、无页面异常、零可见窗口、测试进程和临时profile清理成功；未公证。

原子安装已完成，旧应用正常退出后替换，备份保存在 `.dravion/account-rail/previous-Tavro.app`。[替换回执](assets/2026-12-07-account-rail/installation.json)、[安装核对](assets/2026-12-07-account-rail/installed-final.json)及[重启后只读复核](assets/2026-12-07-account-rail/restart-readback.json)确认实际版本和ASAR哈希与已验证候选一致，安装版再次通过签名检查。一次性launchd任务及其临时plist已移除，未重复构建或安装。

![未登录账号入口](assets/2026-12-07-account-rail/app-rail__AppRailAccountMenu--signedOut.dark.png)

![账号菜单保留设置](assets/2026-12-07-account-rail/app-rail__AppRailAccountMenu--signedOutOpen.light.png)

## 自行复核

启动当前安装版本后检查左下角账号入口。未登录应为账号轮廓，登录后应为登录身份照片或首字母；展开菜单仍能进入设置。若认证未配置，不能通过更换图标完成真实GitHub登录。

源码为 `src/renderer/src/components/app-rail/AppRailAccountMenu.tsx`，头像组件为 `src/renderer/src/components/tavro-profiles/TavroProfileAvatar.tsx`。本次保留同文件既有环境检测入口等未提交改动，未提交或推送。
