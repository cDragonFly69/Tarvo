---
name: ego-browser
description: >-
  Operate websites in EgoLite through its ego-browser CLI: navigate, inspect pages,
  fill forms, click, extract data and capture screenshots. Use when the user
  selects EgoLite or the target website is in EgoLite.
---

# EgoLite browser

Run on the host where EgoLite and its browser session live. A phone or remote Tavro connection does not move the browser to the local computer.

Before operating the browser, run `ego-browser skill` and follow that installed version's guide. Its final line starts with `[ego-browser:skill] end of guide`. If output is truncated, save it to a temporary file and read the missing parts. Reload the guide after upgrading EgoLite.

If the command is missing, check the host's PATH (`~/.local/bin` on macOS). Install EgoLite from https://lite.ego.app/ for macOS or Windows; Linux is not supported by the official installer. The user completes first-run onboarding and chooses whether to import browser data. Do not automate those choices or report the browser ready before onboarding finishes.

After onboarding, verify `ego-browser skill` and run `ego-browser nodejs` with JavaScript that prints a readiness message before returning to the task. Use the guide's Space and tab lifecycle to isolate task work and close only resources created for the task. Before clearing browser data, read the official clearing-state reference: clearing operations can affect the whole profile.

This is a CLI skill, not an MCP server or a separate model agent. Keep the user's chosen model and respect its tool approval policy.

Adapted from CitroLabs' MIT-licensed bootstrap at commit `1d6c2e61c99f445f97c5ab1e91b47ee86f207ff9` (bootstrap 2.2.1). Official installation and clearing references: https://github.com/citrolabs/ego-lite/tree/1d6c2e61c99f445f97c5ab1e91b47ee86f207ff9/skills/ego-browser/references. License is distributed in Tavro's `resources/licenses/ego-lite/LICENSE`.
