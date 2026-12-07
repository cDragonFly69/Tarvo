---
name: cua-driver
description: Operate native desktop applications and browsers through the cua.ai open-source Cua Driver MCP or CLI. Use when the user requests CUA or has selected the cua-driver server for computer use.
---

# Cua Driver

Use the `cua-driver` MCP server already connected to the executing host. Inspect its tool schemas before calling tools. Cua Driver performs computer actions; the current agent owns reasoning, so no separate model API key or computer-agent loop is needed.

If the server is absent, Tavro Settings → MCP servers → Add an MCP server → Cua Driver opens the existing command form. The official stdio command is `cua-driver` with arguments `["mcp"]`. Use the installed executable's absolute path if it is not on that host's PATH. For a remote host, install and configure the driver there. Mobile controls the selected host, not the phone's screen.

If the driver is missing, use the official platform installation instructions at https://cua.ai/docs/cua-driver/quickstart. Avoid the installer's automatic connection to every client: use its `--no-connect --no-test --no-modify-path` options on macOS/Linux when preparing a Tavro-only installation. Do not rewrite unrelated Codex or Claude configuration. Verify the executable with `cua-driver --version` and inspect `cua-driver --help` before using version-specific CLI commands.

On macOS, Accessibility and Screen Recording belong to the installed CuaDriver app. A missing OS grant requires the user to enable it; registration alone does not prove desktop access. Keep the driver's normal permission mode and the agent's approvals. Do not enable approval bypasses to make a failing action pass.

Prefer window-scoped background actions when the observed tool supports them. If an action requires foreground focus, follow the user's focus preference. Inspect current state before targeting a window or element; do not reuse stale element references. End the task session and close only browser resources opened for that task.

Official interfaces: https://github.com/trycua/cua/tree/cua-driver-rs-v0.45.4/libs/cua-driver and https://cua.ai/docs/cua-driver/guides/connect-your-agent.
