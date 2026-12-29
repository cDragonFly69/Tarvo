# 主工作树遗留内容盘点与移植报告

日期：2026-12-29
范围：`tavro-main` 的未提交改动、未合并提交 a8d389121，以及 RUST-03 旧交接
结论：遗漏内容已移到独立分支，尚未合入集成分支

## 1. 一句话结论

主工作树里的功能代码大多早已进入集成分支，不需要再搬。真正漏掉的是临时产物清理脚本及其规则、五条需求记录、一项知识卡片测试和一批历史报告，现已补到独立分支。主工作树本身没有改动。

## 2. 做完了什么

**恢复清理脚本。** 开发规则要求用它分配和清理临时目录，但集成分支没有这个文件，也没有这条规则。脚本在 `config/scripts/development/build-scratch.mjs`。

**补回五条需求。** 包括产物清理、账号模型与项目记忆、同模型切换供应商、SSH 连接并打开，以及多智能体协作（RUST-REQ-013）。RUST-REQ-013 原文写着“仅列入计划”，已改为以 RUST-03 清单为准。

**补回知识卡片 ID 测试。** 形似数字或布尔值的 ID 保存后仍须是文字。集成分支的实现已经正确，这项测试防止以后退步。

**归档历史报告。** 约 24 MB 的旧报告和证据单独成一个提交，不需要时可以不合。它们记录的是当时状态，不代表现状。

## 3. 没做完什么

**没有恢复日期和二进制标签支持。** 主工作树的旧实现能读 `!!timestamp` 和 `!!binary`，集成分支明确拒绝，并有测试约束，因此保留集成分支的做法。

**没有合并两边都有但内容不同的旧文档。** 集成分支的版本更新，用旧版覆盖会让进度倒退。

**RUST-03 只剩外部环境的工作。** 旧交接提到的三个候选对象在本地不存在，清单中第 1 至 9 域已标为完成。剩下的是 Windows/Linux 安装包和三平台真实升级，需要对应机器和签名条件。

## 4. 证据

逐个比对了主工作树文件与集成分支历史中的版本，再按功能符号核对有差异的代码。Codex 403 拦截已在 `native/tavro-rust/crates/tavro-models/src/ccswitch_bridge.rs` 中实现。

清理脚本在 macOS 上实测了创建、预览、拒绝外部目录、拒绝从目标目录内清理和实际删除。知识卡片 ID 的 2 项测试通过。

集成分支原本就有 15 项门禁检查失败。在 91004bbc9 上对同一批翻译文件做无害改动后运行，失败项与翻译修复分支完全相同。

## 6. 怎么自己复核

```sh
artifact_dir=$(node config/scripts/development/build-scratch.mjs create)
node config/scripts/development/build-scratch.mjs clean "$artifact_dir"
node config/scripts/development/build-scratch.mjs clean --apply "$artifact_dir"
cd native/tavro-rust && cargo test -p tavro-knowledge --test id_roundtrip
```

## 7. 参考

`docs/milestones/RUST-03.md`，以及[翻译误报修复报告](2026-12-29-chat-translation-false-placeholder.md)。
