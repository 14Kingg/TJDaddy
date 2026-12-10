# TJDaddy

**TJDaddy 是团结引擎 TJ Codely 积分任务助手。** WorkDaddy 仅作为产品形态和本地 CDP 注入技术参考；TJDaddy 的业务目标是发现 TJ Codely 当前账号开放的积分任务，自动签到、处理页面明确提供的继续处理入口、领取已达成任务的奖励，并记录执行结果。

## 目标使用流程

1. 首次启动 TJDaddy，选择本机 WorkBuddy.exe。
2. 启动 TJDaddy，由它自动启动 WorkBuddy 并连接本地 CDP。
3. WorkBuddy 页面右下角出现 TJDaddy 悬浮入口。
4. 点击入口打开「积分任务中心」：总览、任务、记录、设置。
5. 在 TJ Codely 官方积分任务页登录账号；TJDaddy 使用独立持久化浏览器会话保存登录状态。
6. 手动点击「一键巡检」，或设置每日自动巡检时间。

## 当前实现范围（0.3.0）

- WorkBuddy 启动器、CDP 注入、右下角悬浮入口。
- TJ Codely 官方积分任务页独立持久化登录会话。
- 扫描页面可见的签到、领取、继续处理、去完成等操作入口，并显示任务摘要。
- 自动执行每日签到（仅在页面出现可用签到按钮时）。
- 自动点击页面明确标记的「领取 / 立即领取」奖励入口。
- 对「继续处理」入口执行一次继续处理操作，再扫描页面确认状态。
- 每日自动巡检开关与本机时间设置。
- 本地执行日志和最近一次任务扫描结果。

## 重要边界

- TJ Codely 的任务种类、奖励、开放状态由官方账号页面决定。页面没有开放的任务不会被虚构出来。
- 当前版本只自动处理页面明确提供的签到与待领取按钮；「去完成」类任务先展示为需要完成的任务，不会伪造完成行为。
- 任务完成与奖励领取是两步；只有官方页面出现待领取入口时才会执行领取。
- 当前任务识别基于页面可见文本和按钮，不调用未公开接口、不伪造请求、不篡改积分。
- 积分是否到账，最终以 TJ Codely 官方积分记录为准；当前版本尚未实现独立的到账明细解析。
- 自动巡检要求 TJDaddy 保持运行，且 TJ Codely 登录会话有效。
- 当前版本使用单个 TJ Codely 持久化会话；多账号切换、账号加密迁移、托盘守护、安装包内自动发现 WorkBuddy 和跨版本兼容性仍在后续计划中。

## 开发运行

Windows 10/11，Node.js 22+：

```powershell
npm install
npm run dev
```

构建 Windows 安装包：

```powershell
npm run dist:win
```

## 安全

- 不修改或重签名 WorkBuddy 官方安装文件。
- CDP 与本地 API 仅绑定 `127.0.0.1`。
- 不将账号密码、Cookie 或登录会话提交到仓库。
- 不调用未公开接口或伪造积分任务完成状态。
- TJDaddy 是非官方社区工具，与团结引擎、TJ Codely、WorkBuddy 均无隶属关系。

官方任务规则以 [TJ Codely 签到与积分任务文档](https://codely-docs.tuanjie.cn/subscription/points-tasks/) 为准。详细设计见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。
