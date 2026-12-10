# Implementation status

## Confirmed from official TJ Codely documentation
- Points task page: https://codely.tuanjie.cn/dashboard/points-tasks
- Daily check-in is initiated from the visible 「签到」 control.
- A completed check-in should not be submitted again.
- A pending check-in may expose 「继续处理」; the official page should be allowed to finish.
- Weekly / new-user tasks are separate claim flows and are not included in the first MVP.

Source: https://codely-docs.tuanjie.cn/subscription/points-tasks/

## MVP implementation
- Electron desktop shell.
- Isolated persistent Playwright Chromium profile per account.
- First-login through official page.
- Manual and scheduled visible-page check-in.
- Local result history.

## Not yet verified
- Exact live DOM selectors and all page-state labels.
- Real end-to-end check-in on an authorized TJ Codely account.
- Scheduled run behavior after machine sleep/restart.
- Windows installer build and clean-machine installation.

Do not advertise the app as production-ready until the above verification items pass.
