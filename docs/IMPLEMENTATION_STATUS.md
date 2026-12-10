# Implementation status

## 2026-12-10 — Refocus on TJ Codely points task automation

TJDaddy's business goal is now explicitly TJ Codely task discovery, daily check-in, claimable reward collection and points-record visibility. WorkDaddy is only the reference for launcher/CDP injection UX and implementation patterns.

### Implemented in repository
- First-run WorkBuddy.exe selection and TJDaddy launcher.
- WorkBuddy startup with a local CDP debugging port and injected floating entry.
- Four-page task center UI: overview, tasks, points, history and settings (five navigation entries).
- Dedicated persistent TJ Codely browser session for login.
- Visible-page task scanner for check-in, claim, continue-processing and manual-completion entry points.
- Daily check-in action with page-state confirmation.
- Claim action for visible, enabled "领取/立即领取" buttons.
- One-click cycle: check-in, continue a pending operation once, claim visible pending rewards, then rescan.
- Daily auto-run switch and local-time setting; TJDaddy must remain running.
- Local operation history and best-effort extraction of visible points ledger rows.

### Known limits / not yet validated
- The scanner is based on current visible DOM text and controls; actual TJ Codely page structure must be validated with a logged-in account.
- "去完成" tasks are surfaced but not auto-completed yet. Each task type needs a real task-specific adapter; no fake completion or undocumented API calls.
- Points records are read only from visible table rows where possible; a confirmed balance/credit reconciliation flow remains outstanding.
- Single TJ Codely session; multi-account profiles and encrypted migration are not implemented.
- WorkBuddy CDP target identification and page navigation reinjection require Windows real-client testing.
- Build workflow is pending; no installer should be described as passed until the latest GitHub Actions run succeeds.
- Real account end-to-end test, including login, check-in, task claims, points record verification and repeated-run idempotence, is outstanding.
