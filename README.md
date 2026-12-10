# TJDaddy

TJ Codely desktop check-in companion for Windows. Inspired by the product workflow of WorkDaddy, implemented independently for TJ Codely.

> Status: MVP foundation. Browser-profile management and UI-driven daily check-in are being implemented. The TJ Codely web flow is intentionally automated through its visible page rather than undocumented private APIs.

## Features (MVP)
- Local desktop dashboard.
- Multiple isolated browser profiles (one profile per TJ Codely account).
- First-time sign-in through the official TJ Codely website.
- Manual check-in and daily scheduled check-in while TJDaddy is running.
- Per-account result history and diagnostic logs.
- Local-only browser data; no passwords or session tokens are uploaded.

## Requirements
- Windows 10/11
- Node.js 20+
- npm

## Development
```powershell
npm install
npm run dev
```

## Build
```powershell
npm run dist:win
```

## How it works
TJDaddy uses an isolated persistent Electron browser session for each account and opens the official points-task page:
https://codely.tuanjie.cn/dashboard/points-tasks

The user completes the official login in that browser window once. Scheduled runs revisit the page, inspect the visible check-in state, and click the official check-in control only when the page indicates it is available. Already-completed, pending, unavailable, and login-required states are reported separately. The first public build will be considered verified only after a real account completes an end-to-end test.

## Security
- Browser sessions are stored in Electron's per-account persistent session partitions under the current user's application data directory.
- No credentials are sent to TJDaddy servers (there is no TJDaddy server).
- Never commit browser profiles, cookies, screenshots, or local account data.
- TJDaddy is an unofficial community utility and is not affiliated with Unity China or TJ Codely.

## Roadmap
1. Complete browser profile and account dashboard.
2. Verify selectors and state transitions against the live TJ Codely page.
3. Add scheduled execution, retry policy, and persistent history.
4. Add encrypted account export/import and installer signing.
