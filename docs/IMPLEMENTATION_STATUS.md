# Implementation status

## 2026-12-10 — Explicit automation opt-in

### User authorization behavior
- Global switch label: 「允许自动完成任务」.
- Default is OFF for new installations.
- While OFF, TJDaddy may scan/read the visible task page and show task/points information, but it must not check in, continue a pending task, run the task cycle, or claim rewards.
- Server-side guards reject check-in, claim and task-cycle execution when the switch is OFF; this is not only a UI disable state.
- Turning the switch ON immediately persists the user's opt-in. The scheduler only runs while it remains ON.
- Turning it OFF stops future scheduled cycles. The time setting alone never authorizes automation.

### Implemented
- WorkBuddy launcher and CDP floating panel reference flow.
- TJ Codely persistent login session.
- Task discovery and visible status listing.
- Overview, tasks, points, history and settings views.
- Master opt-in switch on overview and settings.
- Check-in, pending continuation and claim operations protected by server-side opt-in checks.
- Daily scheduler gated by the same switch.
- Local run history.

### Not yet validated
- Real TJ Codely account DOM compatibility.
- Per-type adapters for tasks that require actual Codely usage; no fake task completion.
- Reliable points ledger/balance reconciliation.
- Windows installation and end-to-end real account tests.
- Latest GitHub Actions installer build is still pending; do not treat as release-ready.
