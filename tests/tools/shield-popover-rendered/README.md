# Shield ghost button guidance popover

Run `TAVRO_BACKGROUND_LAUNCH=1 node tests/tools/shield-popover-rendered/run.mjs`.
Uses the production TavroShieldChip / TavroShieldGuide / NetworkMonitorPanel and canonical CSS
in a hidden Electron renderer (Playwright `_electron` + CDP screenshots). All windows stay
invisible and unfocused. No dependency install is needed.

The probe clicks the composer shield chip, asserts a guidance popover (`tavro-shield-guide`)
opens while the right sidebar stays closed and the chip tone is a safe state (`protected` or
`stale`), then clicks the "查看实时网络流量与连接" CTA and asserts the popover closes and the
network monitor panel opens. It writes `shield-popover-guide.png`, `shield-network-opened.png`
and `report.json` under `.bench-fixtures/shield-popover-*`.

The fixture supplies a synthetic shield snapshot and a network monitor snapshot; it does not
exercise the host shield IPC, real network probes, or full app shell chrome.
