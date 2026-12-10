'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const { spawn, execFileSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const WebSocket = require('ws');

const TASKS_URL = 'https://codely.tuanjie.cn/dashboard/points-tasks';
const CDP_HOST = '127.0.0.1';
const CDP_PORT = 9222;
const API_PORT = 47842;
const API_TOKEN = randomBytes(24).toString('hex');
let setupWindow;
let checkinWindow;
let apiServer;
let pollTimer;
let injectedTargets = new Map();
const hasSingleInstanceLock = app.requestSingleInstanceLock();
let config = { workBuddyExe: '' };
let busy = false;

const configPath = () => path.join(app.getPath('userData'), 'config.json');
const accountsPath = () => path.join(app.getPath('userData'), 'accounts.json');
function loadConfig() {
  try { config = { ...config, ...JSON.parse(fs.readFileSync(configPath(), 'utf8')) }; } catch {}
}
function saveConfig() {
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(configPath(), JSON.stringify(config, null, 2), { mode: 0o600 });
}
function accounts() {
  try { return JSON.parse(fs.readFileSync(accountsPath(), 'utf8')); } catch { return []; }
}
function saveAccounts(items) {
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(accountsPath(), JSON.stringify(items, null, 2), { mode: 0o600 });
}
function log(message, status = 'info') {
  const items = accounts();
  items.unshift({ at: new Date().toISOString(), message, status });
  saveAccounts(items.slice(0, 80));
}
function isWorkBuddyRunning() {
  if (process.platform !== 'win32') return false;
  try {
    const name = path.basename(config.workBuddyExe).replace(/'/g, "''");
    const output = execFileSync('powershell.exe', ['-NoProfile','-NonInteractive','-Command',
      "(Get-CimInstance Win32_Process | Where-Object { $_.Name -ieq '" + name + "' }).ProcessId -join ','"],
      { encoding: 'utf8', windowsHide: true, timeout: 8000 });
    return Boolean(output.trim());
  } catch { return false; }
}
function showSetup() {
  if (setupWindow && !setupWindow.isDestroyed()) { setupWindow.focus(); return; }
  setupWindow = new BrowserWindow({
    width: 620, height: 440, resizable: false, title: 'TJDaddy · 首次配置',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  setupWindow.loadFile(path.join(__dirname, '../src/setup.html'));
  setupWindow.on('closed', () => { setupWindow = null; });
}
async function chooseWorkBuddy() {
  const result = await dialog.showOpenDialog(setupWindow, {
    title: '选择 WorkBuddy 主程序',
    properties: ['openFile'],
    filters: [{ name: 'WorkBuddy 程序', extensions: ['exe'] }]
  });
  if (!result.canceled && result.filePaths[0]) return result.filePaths[0];
  return '';
}
async function launchWorkBuddy() {
  if (!config.workBuddyExe || !fs.existsSync(config.workBuddyExe)) {
    showSetup(); return;
  }
  if (isWorkBuddyRunning()) {
    const existingTargets = await cdpTargets();
    if (existingTargets.some(t => t.type === 'page' && /workbuddy/i.test(String((t.title || '') + ' ' + (t.url || ''))))) {
      log('发现已由 CDP 模式启动的 WorkBuddy，直接连接并注入。', 'success');
      startInjectionLoop();
      return;
    }
    dialog.showMessageBox({
      type: 'info', title: '请先退出 WorkBuddy',
      message: '检测到 WorkBuddy 已经运行，但当前实例没有开放 TJDaddy 所需的本地 CDP 端口。',
      detail: '请保存工作并完全退出 WorkBuddy，再重新启动 TJDaddy。TJDaddy 不会强制结束 WorkBuddy，以免丢失工作内容。'
    });
    showSetup();
    return;
  }
  try {
    const child = spawn(config.workBuddyExe, [`--remote-debugging-port=${CDP_PORT}`], {
      detached: true, stdio: 'ignore', windowsHide: true,
      cwd: path.dirname(config.workBuddyExe)
    });
    child.unref();
    log('已通过 CDP 模式启动 WorkBuddy。');
    startInjectionLoop();
  } catch (error) {
    dialog.showErrorBox('启动 WorkBuddy 失败', error.message);
    showSetup();
  }
}
async function cdpTargets() {
  try {
    const response = await fetch(`http://${CDP_HOST}:${CDP_PORT}/json/list`, { signal: AbortSignal.timeout(1800) });
    if (!response.ok) return [];
    return await response.json();
  } catch { return []; }
}
function widgetSource() {
  return fs.readFileSync(path.join(__dirname, '../src/injected-widget.js'), 'utf8')
    .replaceAll('__TJDADDY_API_TOKEN__', API_TOKEN)
    .replaceAll('__TJDADDY_API_PORT__', String(API_PORT));
}
async function injectTarget(target) {
  if (!target.webSocketDebuggerUrl) return;
  const identity = String((target.title || '') + ' ' + (target.url || ''));
  if (!/workbuddy/i.test(identity)) return;
  const lastAttempt = injectedTargets.get(target.id) || 0;
  if (Date.now() - lastAttempt < 8000) return;
  let socketUrl;
  try {
    const parsed = new URL(target.webSocketDebuggerUrl);
    if (parsed.protocol !== 'ws:' || !['127.0.0.1', 'localhost', '[::1]', '::1'].includes(parsed.hostname)) return;
    parsed.hostname = '127.0.0.1';
    socketUrl = parsed.toString();
  } catch { return; }
  const ws = new WebSocket(socketUrl, { handshakeTimeout: 2500 });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('CDP websocket timeout')), 3000);
    ws.once('open', () => { clearTimeout(timer); resolve(); });
    ws.once('error', error => { clearTimeout(timer); reject(error); });
  });
  const source = widgetSource();
  const id = 1;
  const result = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('CDP evaluate timeout')), 4000);
    const onMessage = data => {
      let message;
      try { message = JSON.parse(String(data)); } catch { return; }
      if (message.id === id) {
        clearTimeout(timer); ws.off('message', onMessage);
        if (message.error) reject(new Error(message.error.message));
        else resolve(message.result);
      }
    };
    ws.on('message', onMessage);
    ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: source, awaitPromise: true, returnByValue: true } }));
  });
  ws.close();
  if (!result?.exceptionDetails) {
    injectedTargets.set(target.id, Date.now());
    log('已向 WorkBuddy 页面注入 TJDaddy 悬浮入口。', 'success');
  }
}
async function injectPass() {
  const targets = await cdpTargets();
  for (const target of targets) {
    if (target.type !== 'page' || /^(devtools|chrome|about):/i.test(target.url || '')) continue;
    try { await injectTarget(target); } catch {}
  }
}
function startInjectionLoop() {
  if (pollTimer) clearInterval(pollTimer);
  const startedAt = Date.now();
  pollTimer = setInterval(async () => {
    await injectPass();
    if (Date.now() - startedAt > 120000 && injectedTargets.size === 0) {
      log('暂未发现可注入的 WorkBuddy 页面，请确认 CDP 端口已启用。', 'warning');
    }
  }, 1800);
  void injectPass();
}
function openCheckinWindow() {
  if (checkinWindow && !checkinWindow.isDestroyed()) { checkinWindow.show(); checkinWindow.focus(); return; }
  checkinWindow = new BrowserWindow({
    width: 960, height: 760, show: true, title: 'TJ Codely · 积分签到',
    webPreferences: { partition: 'persist:tjdaddy-codely', contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  checkinWindow.loadURL(TASKS_URL);
  checkinWindow.on('closed', () => { checkinWindow = null; });
}
async function performCheckin() {
  if (busy) return { ok: false, message: '签到任务正在执行，请稍候。' };
  busy = true;
  try {
    openCheckinWindow();
    await new Promise(resolve => {
      if (!checkinWindow.webContents.isLoading()) return resolve();
      checkinWindow.webContents.once('did-finish-load', resolve);
    });
    await new Promise(resolve => setTimeout(resolve, 1800));
    const state = await checkinWindow.webContents.executeJavaScript(`(() => {
      const text = (document.body?.innerText || '').replace(/\\s+/g, ' ');
      if (/已签到|今日已签到|奖励已完成|已领取/.test(text)) return {state:'done',message:'今日已经完成签到。'};
      if (/登录|Sign in|Log in/i.test(text) && !/积分任务/.test(text)) return {state:'login',message:'请先在 TJ Codely 页面登录。'};
      const buttons = [...document.querySelectorAll('button,[role="button"]')];
      const next = buttons.find(x => (x.innerText || x.textContent || '').trim() === '继续处理');
      if (next) { next.click(); return {state:'pending',message:'已点击继续处理，请稍后查看状态。'}; }
      const sign = buttons.find(x => (x.innerText || x.textContent || '').trim() === '签到' && !x.disabled && x.getAttribute('aria-disabled') !== 'true');
      if (sign) { sign.click(); return {state:'clicked',message:'已点击签到，等待页面确认。'}; }
      return {state:'unknown',message:'未找到可用签到按钮，请检查官方页面。'};
    })()`);
    if (state.state === 'login' || state.state === 'unknown') checkinWindow.show();
    if (state.state === 'clicked') {
      await new Promise(resolve => setTimeout(resolve, 2200));
      const after = await checkinWindow.webContents.executeJavaScript("(document.body?.innerText || '').replace(/\\s+/g, ' ')");
      if (/已签到|奖励已完成|签到成功/.test(after)) return { ok: true, message: 'TJ Codely 已确认签到完成。' };
      return { ok: false, message: '已提交签到，但页面尚未确认成功，请核对页面状态。' };
    }
    return { ok: state.state === 'done', message: state.message };
  } catch (error) {
    return { ok: false, message: error.message || String(error) };
  } finally { busy = false; }
}
function startLocalApi() {
  apiServer = http.createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-TJDaddy-Token');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
    if (req.headers['x-tjdaddy-token'] !== API_TOKEN) { res.writeHead(403); res.end('forbidden'); return; }
    if (req.method === 'GET' && req.url === '/api/status') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ app: 'TJDaddy', connected: injectedTargets.size > 0, busy }));
      return;
    }
    if (req.method === 'POST' && req.url === '/api/checkin') {
      const result = await performCheckin();
      res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(result)); return;
    }
    if (req.method === 'POST' && req.url === '/api/open-checkin') {
      openCheckinWindow();
      res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: true })); return;
    }
    res.writeHead(404); res.end('not found');
  });
  apiServer.listen(API_PORT, CDP_HOST);
}
ipcMain.handle('setup:choose', chooseWorkBuddy);
ipcMain.handle('setup:save', async (_event, exe) => {
  if (!exe || !fs.existsSync(exe)) throw new Error('请选择有效的 WorkBuddy.exe 文件。');
  config.workBuddyExe = exe; saveConfig();
  if (setupWindow) setupWindow.close();
  launchWorkBuddy();
  return true;
});
ipcMain.handle('setup:current', () => config.workBuddyExe);
ipcMain.handle('setup:open-folder', () => shell.openPath(path.dirname(config.workBuddyExe)));
app.whenReady().then(() => {
  if (!hasSingleInstanceLock) return;
  loadConfig();
  startLocalApi();
  if (!config.workBuddyExe || !fs.existsSync(config.workBuddyExe)) showSetup();
  else launchWorkBuddy();
});
app.on('before-quit', () => {
  if (pollTimer) clearInterval(pollTimer);
  if (apiServer) apiServer.close();
});
app.on('window-all-closed', () => {
  // TJDaddy remains alive as the CDP bridge while WorkBuddy is running.
});
