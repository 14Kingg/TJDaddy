# TJDaddy 架构调整：WorkBuddy 启动器 + CDP 注入

## 目标交互

1. 安装/首次配置时选择本机 WorkBuddy.exe。
2. 用户启动 TJDaddy。
3. TJDaddy 检查 WorkBuddy 是否已经运行；若已运行，不强制结束进程，而是提示用户保存工作并完全退出。
4. TJDaddy 以 `--remote-debugging-port=9222` 启动 WorkBuddy。
5. TJDaddy 通过仅绑定 `127.0.0.1` 的 CDP 端口发现 WorkBuddy 页面，并通过 CDP Runtime.evaluate 注入悬浮入口。
6. 点击 WorkBuddy 右下角 TJDaddy 图标，显示签到面板；签到动作由本机 TJDaddy 进程执行。

## 进程职责

- Electron 主进程：启动配置、WorkBuddy 生命周期入口、本地 API、CDP 注入调度。
- CDP 注入组件：WorkBuddy 页面右下角悬浮按钮与签到面板。
- TJ Codely 会话窗口：独立持久化的 Electron session，用于登录及访问官方积分任务页。
- 本地 API：只监听 `127.0.0.1:47842`，使用随机令牌校验调用方。

## 安全边界

- 不修改、不重签名 WorkBuddy 官方安装文件。
- CDP 端口只绑定本机回环地址；不监听局域网网卡。
- 不记录 WorkBuddy 页面内容、账号密码或 Cookie。
- TJDaddy 不上传用户的登录凭据。
- 若 WorkBuddy 已经运行，不自动杀进程或强制重启，避免丢失用户工作。

## 当前实现状态

已提交第一阶段启动器/注入骨架：首次选择 WorkBuddy.exe、TJDaddy 启动 WorkBuddy、CDP 发现页面、注入右下角按钮、按钮打开 TJ Codely 页面及触发页面签到。

尚未完成发布验收：真实 WorkBuddy 安装环境的进程名/启动参数兼容性、CDP target 精确归属识别、不同 WorkBuddy 版本页面兼容性、自动重试与页面导航后重新注入、安装包实机测试，以及真实 TJ Codely 账号端到端验证。不能将当前提交视为已通过实机验证的正式版。
