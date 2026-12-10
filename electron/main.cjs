const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const cron = require('node-cron');


const TASKS_URL = 'https://codely.tuanjie.cn/dashboard/points-tasks';
let win;
let schedule = null;
let scheduleConfig = { enabled: false, time: '09:00' };
let busy = false;
const accountWindows = new Map();

function accountsFile() { return path.join(app.getPath('userData'), 'accounts.json'); }
function settingsFile() { return path.join(app.getPath('userData'), 'settings.json'); }
function readSettings() {
  try { return { ...scheduleConfig, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) }; } catch { return { ...scheduleConfig }; }
}
function writeSettings() {
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify(scheduleConfig, null, 2), { mode: 0o600 });
}
function configureSchedule(enabled, expression, time) {
  if (schedule) { schedule.stop(); schedule = null; }
  scheduleConfig = { enabled: Boolean(enabled), time: time || '09:00' };
  if (scheduleConfig.enabled) {
    if (!cron.validate(expression)) throw new Error('定时表达式无效');
    schedule = cron.schedule(expression, () => void runAll(), { timezone: 'Asia/Shanghai' });
  }
  writeSettings();
  send('schedule-config', scheduleConfig);
  return scheduleConfig;
}
function readAccounts() {
  try { return JSON.parse(fs.readFileSync(accountsFile(), 'utf8')); } catch { return []; }
}
function writeAccounts(accounts) {
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(accountsFile(), JSON.stringify(accounts, null, 2), { mode: 0o600 });
}
function send(channel, payload) { if (win && !win.isDestroyed()) win.webContents.send(channel, payload); }
function log(accountId, level, message, status) {
  const accounts = readAccounts();
  const item = accounts.find(a => a.id === accountId);
  if (item) {
    item.lastRunAt = new Date().toISOString();
    item.lastStatus = status || level;
    item.lastMessage = message;
    item.history = [{ at: item.lastRunAt, level, message, status }, ...(item.history || [])].slice(0, 50);
    writeAccounts(accounts);
  }
  send('run-log', { accountId, level, message, status, at: new Date().toISOString() });
  send('accounts-updated', accounts);
}
function accountWindow(account, show = false) {
  let browser = accountWindows.get(account.id);
  if (browser && !browser.isDestroyed()) {
    if (show) browser.show();
    return browser;
  }
  browser = new BrowserWindow({
    width: 1180, height: 860, show,
    title: `TJ Codely · ${account.name}`,
    webPreferences: {
      partition: `persist:tjdaddy-${account.id}`,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  browser.on('closed', () => accountWindows.delete(account.id));
  accountWindows.set(account.id, browser);
  return browser;
}
async function openAccount(account) {
  const browser = accountWindow(account, true);
  await browser.loadURL(TASKS_URL);
  return browser;
}
async function inspectAndCheckin(account) {
  const browser = accountWindow(account, false);
  if (browser.webContents.getURL() !== TASKS_URL) {
    await browser.loadURL(TASKS_URL);
  } else if (browser.webContents.isLoading()) {
    await new Promise(resolve => browser.webContents.once('did-finish-load', resolve));
  }
  await new Promise(resolve => setTimeout(resolve, 2600));
  const inspect = () => {
    const body = (document.body?.innerText || '').replace(/\s+/g, ' ');
    if (/已签到|今日已签到|奖励已完成|已领取/.test(body)) return { state: 'already_done', message: '页面显示今日已完成签到，无需重复操作。' };
    if (/登录|登录后|Sign in|Log in/i.test(body) && !/积分任务/.test(body)) return { state: 'login_required', message: '需要先在打开的 TJ Codely 页面完成登录。' };
    if (/签到处理中|处理中|继续处理/.test(body)) {
      const buttons = [...document.querySelectorAll('button,[role="button"]')];
      const next = buttons.find(el => (el.innerText || el.textContent || '').trim() === '继续处理');
      if (next) { next.click(); return { state: 'continue_clicked', message: '已触发页面的继续处理。' }; }
      return { state: 'pending', message: '签到仍在处理中；未重复提交。' };
    }
    const buttons = [...document.querySelectorAll('button,[role="button"]')];
    const sign = buttons.find(el => (el.innerText || el.textContent || '').trim() === '签到' && !el.disabled && el.getAttribute('aria-disabled') !== 'true');
    if (sign) { sign.click(); return { state: 'clicked', message: '已点击官方签到按钮，等待页面确认。' }; }
    return { state: 'not_found', message: '没有找到可用的「签到」按钮。页面结构可能已变化，未执行点击。' };
  };
  let result = await browser.webContents.executeJavaScript(`(${inspect.toString()})()`);
  if (result.state === 'already_done') { log(account.id, 'success', result.message, 'already_done'); return; }
  if (result.state === 'login_required') { browser.show(); log(account.id, 'warning', result.message, 'login_required'); return; }
  if (result.state === 'pending') { log(account.id, 'info', result.message, 'pending'); return; }
  if (result.state === 'not_found') { browser.show(); log(account.id, 'warning', result.message, 'selector_mismatch'); return; }
  await new Promise(resolve => setTimeout(resolve, 2600));
  const after = await browser.webContents.executeJavaScript(`(document.body?.innerText || '').replace(/\\s+/g, ' ')`);
  if (/已签到|奖励已完成|签到成功/.test(after)) {
    log(account.id, 'success', 'TJ Codely 页面确认签到完成。', 'success');
  } else if (/处理中|继续处理/.test(after)) {
    log(account.id, 'info', '签到请求已提交，页面仍在处理中；稍后可再次检查。', 'pending');
  } else {
    browser.show();
    log(account.id, 'warning', '已点击签到，但页面未明确确认成功。请在官方页面核对状态。', 'unconfirmed');
  }
}
async function runAll() {
  if (busy) return;
  busy = true;
  send('scheduler-state', { busy: true });
  try {
    for (const account of readAccounts()) {
      try { await inspectAndCheckin(account); }
      catch (error) { log(account.id, 'error', error.message || String(error), 'error'); }
    }
  } finally {
    busy = false;
    send('scheduler-state', { busy: false });
  }
}
function createWindow() {
  win = new BrowserWindow({
    width: 1080, height: 760, minWidth: 900, minHeight: 640,
    backgroundColor: '#0b1220',
    title: 'TJDaddy',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  win.loadFile(path.join(__dirname, '../src/index.html'));
}
app.whenReady().then(() => {
  createWindow();
  ipcMain.handle('accounts:list', () => readAccounts());
  ipcMain.handle('accounts:add', async (_e, name) => {
    const accounts = readAccounts();
    const account = { id: randomUUID(), name: String(name || 'TJ Codely 账号').trim().slice(0, 40), createdAt: new Date().toISOString(), history: [] };
    accounts.push(account); writeAccounts(accounts);
    await openAccount(account);
    return accounts;
  });
  ipcMain.handle('accounts:open', async (_e, id) => {
    const account = readAccounts().find(a => a.id === id);
    if (!account) throw new Error('账号不存在');
    await openAccount(account); return true;
  });
  ipcMain.handle('checkin:one', async (_e, id) => {
    const account = readAccounts().find(a => a.id === id);
    if (!account) throw new Error('账号不存在');
    await inspectAndCheckin(account); return true;
  });
  ipcMain.handle('checkin:all', async () => { void runAll(); return true; });
  ipcMain.handle('schedule:set', (_e, enabled, expression, time) => configureSchedule(enabled, expression, time));
  ipcMain.handle('app:get-schedule', () => scheduleConfig);
  ipcMain.handle('app:open-url', (_e, url) => shell.openExternal(url));
  scheduleConfig = readSettings();
  if (scheduleConfig.enabled) {
    const [hour, minute] = scheduleConfig.time.split(':').map(Number);
    configureSchedule(true, `${minute} ${hour} * * *`, scheduleConfig.time);
  }

});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
