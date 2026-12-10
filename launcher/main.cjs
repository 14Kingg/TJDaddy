'use strict';
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const { randomBytes } = require('node:crypto');

const TASKS_URL = 'https://codely.tuanjie.cn/dashboard/points-tasks';
const API_PORT = 47842;
const API_TOKEN = randomBytes(24).toString('hex');
let checkinWindow;
let apiServer;
let pollTimer;
const hasSingleInstanceLock = app.requestSingleInstanceLock();
let config = { autoRunEnabled: false, autoRunTime: '09:00' };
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
function log(message, status = 'info') {
  const items = accounts();
  items.unshift({ at: new Date().toISOString(), message, status });
  saveAccounts(items.slice(0, 80));
}
function widgetSource() {
  return fs.readFileSync(path.join(__dirname, '../src/injected-widget.js'), 'utf8')
    .replaceAll('__TJDADDY_API_TOKEN__', API_TOKEN)
    .replaceAll('__TJDADDY_API_PORT__', String(API_PORT));
}
async function injectWidget(win) {
  if (!win || win.isDestroyed()) return;
  try {
    await win.webContents.executeJavaScript(widgetSource(), true);
    log('TJDaddy 任务面板已加载到 TJ Codely。', 'success');
  } catch (error) {
    log('TJDaddy 面板注入失败：' + error.message, 'error');
  }
}
function createCodelyWindow(show = true) {
  checkinWindow = new BrowserWindow({
    width: 1180, height: 850, show, title: 'TJDaddy · TJ Codely 积分任务中心',
    minWidth: 900, minHeight: 650,
    webPreferences: { partition: 'persist:tjdaddy-codely', contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  checkinWindow.webContents.on('did-finish-load', () => {
    setTimeout(() => void injectWidget(checkinWindow), 500);
  });
  checkinWindow.on('closed', () => { checkinWindow = null; });
  checkinWindow.loadURL(TASKS_URL);
  return checkinWindow;
}
function openCheckinWindow() {
  if (checkinWindow && !checkinWindow.isDestroyed()) { checkinWindow.show(); checkinWindow.focus(); return; }
  createCodelyWindow(true);
}
async function ensureTaskPage({ show = false } = {}) {
  if (!checkinWindow || checkinWindow.isDestroyed()) createCodelyWindow(show);
  if (show) { checkinWindow.show(); checkinWindow.focus(); }
  if (!checkinWindow.webContents.getURL().startsWith('https://codely.tuanjie.cn/')) {
    await checkinWindow.loadURL(TASKS_URL);
  } else if (checkinWindow.webContents.isLoading()) {
    await new Promise(resolve => checkinWindow.webContents.once('did-finish-load', resolve));
  }
  await new Promise(resolve => setTimeout(resolve, 900));
  return checkinWindow;
}
function taskScanScript() {
  return `(() => {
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
  })()`;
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
    const clicked = await win.webContents.executeJavaScript(`(() => {
      const visible = el => !!(el && (el.offsetWidth || el.offsetHeight || el.getClientRects().length));
      const b = [...document.querySelectorAll('button,[role="button"]')].find(x => visible(x) && (x.innerText || x.textContent || '').trim() === '签到' && !x.disabled && x.getAttribute('aria-disabled') !== 'true');
      if (!b) return false; b.click(); return true;
    })()`, true);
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
    const result = await win.webContents.executeJavaScript(`(() => {
      const visible = el => !!(el && (el.offsetWidth || el.offsetHeight || el.getClientRects().length));
      const buttons = [...document.querySelectorAll('button,[role="button"]')].filter(visible);
      const pending = buttons.filter(b => /^(领取|立即领取)$/.test((b.innerText || b.textContent || '').trim()) && !b.disabled && b.getAttribute('aria-disabled') !== 'true');
      let count = 0;
      for (const b of pending) { b.click(); count++; }
      return { count, body: (document.body?.innerText || '').replace(/\\s+/g,' ').slice(0,12000) };
    })()`, true);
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
        send({ app:'TJDaddy', connected:!!(checkinWindow && !checkinWindow.isDestroyed()), busy, taskCount:taskCache.length, pointsCount:pointCache.length, scannedAt:taskCacheAt, autoRunEnabled:!!config.autoRunEnabled, autoRunTime:config.autoRunTime || '09:00' }); return;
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
  apiServer.listen(API_PORT, '127.0.0.1');
}
app.whenReady().then(() => {
  if (!hasSingleInstanceLock) return;
  loadConfig();
  startLocalApi();
  startScheduler();
  openCheckinWindow();
});
app.on('before-quit', () => {
  if (pollTimer) clearInterval(pollTimer);
  if (apiServer) apiServer.close();
  if (schedulerTimer) clearInterval(schedulerTimer);
});
app.on('window-all-closed', () => {
  // TJDaddy remains alive as the CDP bridge while WorkBuddy is running.
});
