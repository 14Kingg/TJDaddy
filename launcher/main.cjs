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
let taskCache = [];
let taskCacheAt = null;
let pointCache = [];
let schedulerTimer = null;

const configPath = () => path.join(app.getPath('userData'), 'config.json');
const accountsPath = () => path.join(app.getPath('userData'), 'accounts.json');
function loadConfig() {
  try { config = { ...config, ...JSON.parse(fs.readFileSync(configPath(), 'utf8')) }; } catch {}
}
function automationDisabledResult() {
  return { ok:false, disabled:true, message:'自动任务开关尚未开启。请先在 TJDaddy 设置中打开「允许自动完成任务」，开启前不会执行签到、继续处理或奖励领取。' };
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
  const title = String(target.title || '');
  const url = String(target.url || '');
  const isWorkBuddyTarget = /^WorkBuddy(\s|$)/i.test(title) ||
    (/^https?:/i.test(url) && /workbuddy\.(cn|ai)/i.test(url)) ||
    /WorkBuddy( AI)?\.app/i.test(url);
  if (!isWorkBuddyTarget) return;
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
async function ensureTaskPage() {
  if (!checkinWindow || checkinWindow.isDestroyed()) {
    checkinWindow = new BrowserWindow({
      width: 1040, height: 820, show: false, title: 'TJ Codely · 积分任务',
      webPreferences: { partition: 'persist:tjdaddy-codely', contextIsolation: true, nodeIntegration: false, sandbox: true }
    });
    checkinWindow.on('closed', () => { checkinWindow = null; });
  }
  if (!checkinWindow.webContents.getURL().startsWith('https://codely.tuanjie.cn/')) {
    await checkinWindow.loadURL(TASKS_URL);
  } else if (checkinWindow.webContents.isLoading()) {
    await new Promise(resolve => checkinWindow.webContents.once('did-finish-load', resolve));
  }
  await new Promise(resolve => setTimeout(resolve, 900));
  return checkinWindow;
}
function taskScanScript() {
  return \`(() => {
    const visible = el => !!(el && (el.offsetWidth || el.offsetHeight || el.getClientRects().length));
    const norm = s => String(s || '').replace(/\\s+/g, ' ').trim();
    const buttons = [...document.querySelectorAll('button,[role="button"],a')].filter(visible);
    const rows = [];
    const seen = new Set();
    for (const button of buttons) {
      const label = norm(button.innerText || button.textContent);
      if (!/^(签到|领取|立即领取|继续处理|去完成|前往完成|已领取|已完成|处理中)$/i.test(label)) continue;
      let card = button;
      for (let i=0; i<6 && card.parentElement; i++) {
        const parent = card.parentElement;
        const text = norm(parent.innerText || parent.textContent);
        if (text.length >= 18 && text.length <= 900 && (/(待领取|已领取|已完成|进行中|任务|签到|积分)/.test(text))) { card = parent; break; }
        card = parent;
      }
      const text = norm(card.innerText || card.textContent).slice(0,900);
      const key = label + '|' + text;
      if (seen.has(key)) continue;
      seen.add(key);
      const lines = text.split(/(?<=[。.!！?？])\\s+|\\n+/).map(norm).filter(Boolean);
      const status = /待领取/.test(text) ? 'claimable' :
        /已领取|奖励已完成/.test(text) ? 'claimed' :
        /已签到/.test(text) ? 'done' :
        /处理中/.test(text) ? 'processing' :
        /进行中/.test(text) ? 'in_progress' : 'unknown';
      const action = /^(领取|立即领取)$/.test(label) ? 'claim' :
        label === '签到' ? 'checkin' :
        label === '继续处理' ? 'continue' :
        /去完成|前往完成/.test(label) ? 'manual' : 'none';
      const reward = (text.match(/[+＋]\\s*\\\\d+\\s*(?:积分|点)/) || [])[0] || '';
      rows.push({ title: (lines.find(x => x.length >= 3 && x.length < 80 && !/待领取|已领取|进行中|已完成/.test(x)) || text.slice(0,55)), description: text, status, action, buttonLabel: label, reward });
    }
    const pointsRecords = [...document.querySelectorAll('tr,[role="row"]')].filter(visible).map(x => norm(x.innerText || x.textContent)).filter(x => x.length > 8 && x.length < 500 && /积分|赠送/.test(x)).slice(0,40);
    const body = norm(document.body?.innerText || '');
    const signed = /已签到|今日已签到/.test(body);
    const loginRequired = /登录后查看|请先登录|登录\\/注册|Sign in|Log in/i.test(body) && !/积分任务/.test(body);
    return { url: location.href, title: document.title, body: body.slice(0,16000), signed, loginRequired, tasks: rows, pointsRecords };
  })()\`;
}
async function scanTasks({ show = false } = {}) {
  const win = await ensureTaskPage();
  if (show) { win.show(); win.focus(); }
  const result = await win.webContents.executeJavaScript(taskScanScript(), true);
  if (result.loginRequired) {
    if (show) win.show();
    return { ok: false, loginRequired: true, message: '请先登录 TJ Codely，再重新扫描任务。', tasks: [] };
  }
  taskCache = (result.tasks || []).map((task, index) => ({ id: 'task-' + index, ...task }));
  pointCache = result.pointsRecords || [];
  taskCacheAt = new Date().toISOString();
  log('扫描到 ' + taskCache.length + ' 个可识别的任务操作入口。');
  return { ok: true, signed: result.signed, tasks: taskCache, scannedAt: taskCacheAt, message: '任务列表已刷新。' };
}
async function performCheckin() {
  if (!config.autoRunEnabled) return automationDisabledResult();
  if (busy) return { ok: false, message: '任务正在执行，请稍候。' };
  busy = true;
  try {
    const win = await ensureTaskPage();
    win.show();
    const before = await win.webContents.executeJavaScript(taskScanScript(), true);
    if (before.loginRequired) return { ok: false, loginRequired: true, message: '请先登录 TJ Codely。' };
    if (before.signed) return { ok: true, message: '今日已经签到。' };
    const clicked = await win.webContents.executeJavaScript(\`(() => {
      const visible = el => !!(el && (el.offsetWidth || el.offsetHeight || el.getClientRects().length));
      const b = [...document.querySelectorAll('button,[role="button"]')].find(x => visible(x) && (x.innerText || x.textContent || '').trim() === '签到' && !x.disabled && x.getAttribute('aria-disabled') !== 'true');
      if (!b) return false; b.click(); return true;
    })()\`, true);
    if (!clicked) return { ok: false, message: '当前页面没有可用的签到按钮，可能尚未开放或已经签到。' };
    await new Promise(resolve => setTimeout(resolve, 1800));
    const after = await win.webContents.executeJavaScript(taskScanScript(), true);
    if (after.signed || /签到成功|奖励已完成/.test(after.body)) {
      log('每日签到已由 TJ Codely 页面确认。', 'success');
      return { ok: true, message: '签到成功，页面已确认状态。' };
    }
    return { ok: false, message: '已点击签到，但页面尚未确认完成；请核对页面提示。' };
  } catch (error) {
    log('签到失败：' + error.message, 'error');
    return { ok: false, message: error.message || String(error) };
  } finally { busy = false; }
}
async function claimReadyRewards() {
  if (!config.autoRunEnabled) return automationDisabledResult();
  if (busy) return { ok: false, message: '任务正在执行，请稍候。' };
  busy = true;
  try {
    const win = await ensureTaskPage({ show: true });
    const pageState = await win.webContents.executeJavaScript(taskScanScript(), true);
    if (pageState.loginRequired) { win.show(); return { ok:false, loginRequired:true, message:'请先登录 TJ Codely，再领取奖励。' }; }
    const result = await win.webContents.executeJavaScript(\`(() => {
      const visible = el => !!(el && (el.offsetWidth || el.offsetHeight || el.getClientRects().length));
      const buttons = [...document.querySelectorAll('button,[role="button"]')].filter(visible);
      const pending = buttons.filter(b => /^(领取|立即领取)$/.test((b.innerText || b.textContent || '').trim()) && !b.disabled && b.getAttribute('aria-disabled') !== 'true');
      let count = 0;
      for (const b of pending) { b.click(); count++; }
      return { count, body: (document.body?.innerText || '').replace(/\\s+/g,' ').slice(0,12000) };
    })()\`, true);
    await new Promise(resolve => setTimeout(resolve, 1500));
    const scan = await scanTasks();
    log('已尝试领取 ' + result.count + ' 项待领取奖励。', result.count ? 'success' : 'info');
    return { ok: true, claimedAttempted: result.count, tasks: scan.tasks, message: result.count ? '已提交 ' + result.count + ' 项领取操作，请核对积分记录。' : '当前没有检测到待领取奖励。' };
  } catch (error) {
    log('领取奖励失败：' + error.message, 'error');
    return { ok: false, message: error.message || String(error) };
  } finally { busy = false; }
}
async function continuePendingTasks() {
  if (!config.autoRunEnabled) return 0;
  const win = await ensureTaskPage();
  const pageState = await win.webContents.executeJavaScript(taskScanScript(), true);
  if (pageState.loginRequired) return 0;
  const count = await win.webContents.executeJavaScript(`(() => {
    const visible = el => !!(el && (el.offsetWidth || el.offsetHeight || el.getClientRects().length));
    const b = [...document.querySelectorAll('button,[role="button"]')].find(x => visible(x) && (x.innerText || x.textContent || '').trim() === '继续处理' && !x.disabled && x.getAttribute('aria-disabled') !== 'true');
    if (!b) return 0; b.click(); return 1;
  })()`, true);
  if (count) await new Promise(resolve => setTimeout(resolve, 1600));
  return count;
}
async function runTaskCycle() {
  if (!config.autoRunEnabled) return automationDisabledResult();
  if (busy) return { ok: false, message: '任务周期正在执行。' };
  const checkin = await performCheckin();
  if (checkin.loginRequired) return { ok:false, checkin, message:checkin.message };
  const continued = await continuePendingTasks().catch(() => 0);
  const claims = await claimReadyRewards();
  const scan = await scanTasks();
  return { ok: checkin.ok || claims.ok || continued > 0, checkin, continued, claims, tasks: scan.tasks, message: '任务巡检完成：' + checkin.message + '；继续处理 ' + continued + ' 项；' + claims.message };
}
function startScheduler() {
  if (schedulerTimer) clearInterval(schedulerTimer);
  schedulerTimer = setInterval(async () => {
    if (!config.autoRunEnabled || busy) return;
    const now = new Date();
    const dateKey = [now.getFullYear(), String(now.getMonth()+1).padStart(2,'0'), String(now.getDate()).padStart(2,'0')].join('-');
    const timeKey = String(now.getHours()).padStart(2,'0') + ':' + String(now.getMinutes()).padStart(2,'0');
    if (timeKey === (config.autoRunTime || '09:00') && config.lastAutoRunDate !== dateKey) {
      config.lastAutoRunDate = dateKey; saveConfig();
      log('开始执行每日自动签到与待领取奖励巡检。');
      await runTaskCycle();
    }
  }, 20000);
}
function startLocalApi() {
  apiServer = http.createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-TJDaddy-Token');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
    if (req.headers['x-tjdaddy-token'] !== API_TOKEN) { res.writeHead(403); res.end('forbidden'); return; }
    const send = (data, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(data)); };
    try {
      if (req.method === 'GET' && req.url === '/api/status') {
        send({ app:'TJDaddy', connected:injectedTargets.size>0, busy, taskCount:taskCache.length, pointsCount:pointCache.length, scannedAt:taskCacheAt, autoRunEnabled:!!config.autoRunEnabled, autoRunTime:config.autoRunTime || '09:00' }); return;
      }
      if (req.method === 'GET' && req.url === '/api/tasks') { send({ tasks:taskCache, scannedAt:taskCacheAt }); return; }
      if (req.method === 'GET' && req.url === '/api/points') { send({ records:pointCache, scannedAt:taskCacheAt }); return; }
      if (req.method === 'GET' && req.url === '/api/history') { send({ items:accounts().slice(0,30) }); return; }
      if (req.method === 'POST' && req.url === '/api/tasks/refresh') { send(await scanTasks({ show:true })); return; }
      if (req.method === 'POST' && req.url === '/api/checkin') { send(await performCheckin()); return; }
      if (req.method === 'POST' && req.url === '/api/rewards/claim') { send(await claimReadyRewards()); return; }
      if (req.method === 'POST' && req.url === '/api/tasks/run') { send(await runTaskCycle()); return; }
      if (req.method === 'POST' && req.url === '/api/open-checkin') { const win=await ensureTaskPage({show:true}); win.show(); send({ok:true}); return; }
      if (req.method === 'POST' && req.url === '/api/settings') {
        let raw=''; req.on('data',chunk=>{raw+=chunk;if(raw.length>4096)throw new Error('payload too large');});
        await new Promise((resolve,reject)=>{req.on('end',resolve);req.on('error',reject);});
        const data=JSON.parse(raw || '{}');
        config.autoRunEnabled=!!data.autoRunEnabled;
        if (/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(String(data.autoRunTime || ''))) config.autoRunTime=data.autoRunTime;
        saveConfig(); send({ok:true,autoRunEnabled:config.autoRunEnabled,autoRunTime:config.autoRunTime || '09:00'}); return;
      }
      send({error:'not found'},404);
    } catch(error) { send({ok:false,message:error.message || String(error)},500); }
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
  startScheduler();
  if (!config.workBuddyExe || !fs.existsSync(config.workBuddyExe)) showSetup();
  else launchWorkBuddy();
});
app.on('before-quit', () => {
  if (pollTimer) clearInterval(pollTimer);
  if (apiServer) apiServer.close();
  if (schedulerTimer) clearInterval(schedulerTimer);
});
app.on('window-all-closed', () => {
  // TJDaddy remains alive as the CDP bridge while WorkBuddy is running.
});
