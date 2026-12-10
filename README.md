# TJDaddy

**TJDaddy 是 WorkBuddy 的 TJ Codely 签到增强工具。** 它不是一个需要用户日常单独操作的签到大窗口：用户启动 TJDaddy 后，由它启动 WorkBuddy，并通过本机 Chrome DevTools Protocol (CDP) 将签到入口注入 WorkBuddy 页面右下角。

> 当前状态：WorkBuddy 启动器与 CDP 注入第一阶段已提交；尚未完成真实 Windows / WorkBuddy / TJ Codely 账号端到端验收。

## 预期使用流程

1. 首次启动 TJDaddy，选择本机的 `WorkBuddy.exe`。
2. 保存后 TJDaddy 自动以 CDP 模式启动 WorkBuddy。
3. TJDaddy 发现 WorkBuddy 页面后注入悬浮按钮。
4. 点击 WorkBuddy 右下角的「TJ」按钮，打开签到面板。
5. 在面板中打开 TJ Codely 登录/积分任务页并执行签到。

以后直接启动 TJDaddy 即可，不需要先手动启动 WorkBuddy。

## 开发运行

Windows 10/11，Node.js 22+：

```powershell
npm install
npm run dev
```

## 构建安装包

```powershell
npm run dist:win
```

## 当前实现

- 首次配置选择 WorkBuddy.exe 并保存本地路径。
- TJDaddy 启动后通过 `--remote-debugging-port=9222` 启动 WorkBuddy。
- 使用 CDP 连接 WorkBuddy 页面，注入右下角 TJDaddy 悬浮入口。
- 注入面板通过随机令牌调用只绑定 `127.0.0.1` 的本地 API。
- 签到页使用独立持久化 Electron session，TJ Codely 登录状态保存在本机。
- 支持打开官方积分任务页，以及基于可见页面状态执行一次签到检查。

## 重要限制

- 如果 WorkBuddy 已经运行，当前版本不会强制结束它；请保存工作并完全退出，再重新启动 TJDaddy。后续会改进成更友好的状态检测与引导。
- WorkBuddy 的实际可执行文件名称、CDP 参数是否被当前版本接受、页面 target 结构和注入兼容性，都需要在真实 Windows 环境验证。
- 当前注入逻辑仍是第一阶段通用页面注入，尚未完成 WorkBuddy 页面身份的严格校验和导航后自动重注入测试。
- 定时签到、多账号策略、托盘生命周期、安装器内自动探测 WorkBuddy、错误恢复和真实账号端到端测试尚未完成。
- 当前仓库代码提交不代表已生成或验证可用的正式安装包。

## 安全

- 不修改或重签名 WorkBuddy 官方安装文件。
- CDP 与本地 API 均限制在 `127.0.0.1`。
- 不把账号密码、Cookie 或会话数据提交到仓库。
- TJDaddy 是非官方社区工具，与 WorkBuddy / TJ Codely 无隶属关系。

详细设计见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。
