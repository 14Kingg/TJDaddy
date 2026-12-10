const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const cron = require('node-cron');
const { chromium } = require('playwright');

const TASKS_URL = 'https://codely.tuanjie.cn/dashboard/points-tasks';
let win;
let schedule = null;
let scheduleConfig = { enabled: false, time: '09:00' };
let busy = false;
const contexts = new Map();

function dataDir(...parts) {
  const root = path.join(app.getPath('userData'), 'profiles');
  fs.mkdirSync(root, { recursive: true });
  const target = path.join(root, ...parts);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  return target;
}
function accountsFile() { return path.join(app.getPath('userData'), 'accounts.json'); }
function settingsFile() { return path.join(app.getPath('userData'), 'settings.json'); }
function readSettings() {
  try { return { ...scheduleConfig, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) }; } catch { return { ...scheduleConfig }; }
}
function writeSettings() { fs.writeFileSync(settingsFile(), JSON.stringify(scheduleConfig, null, 2), { mode: 0o600 }); }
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
async function contextFor(account) {
  if (contexts.has(account.id)) return contexts.get(account.id);
  const dir = dataDir(account.id);
  const context = await chromium.launchPersistentContext(dir, {
    headless: false,
    viewport: { width: 1280, height: 900 },
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    args: ['--disable-features=Translate']
  });
  context.on('close', () => contexts.delete(account.id));
  contexts.set(account.id, context);
  return context;
}
async function openAccount(account) {
  const context = await contextFor(account);
  let page = context.pages()[0];
  if (!page) page = await context.newPage();
  await page.goto(TASKS_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  return page;
}
async function inspectAndCheckin(account) {
  const context = await contextFor(account);
  let page = context.pages()[0];
  if (!page) page = await context.newPage();
  await page.goto(TASKS_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(2500);
  const body = (await page.locator('body').innerText({ timeout: 15000 }).catch(() => '')).replace(/\\s+/g, ' ');
  if (/登录|登录后|Sign in|Log in/i.test(body) && !/签到/.test(body)) {
    log(account.id, 'warning', '需要先在打开的 TJ Codely 页面完成登录。', 'login_required');
    return;
  }
  if (/已签到|今日已签到|奖励已完成|已领取/.test(body)) {
    log(account.id, 'success', '页面显示今日已完成签到，无需重复操作。', 'already_done');
    return;
  }
  if (/签到处理中|处理中|继续处理/.test(body)) {
    const continueButton = page.getByText('继续处理', { exact: true }).first();
    if (await continueButton.isVisible().catch(() => false)) {
      await continueButton.click();
      await page.waitForTimeout(2000);
      const after = (await page.locator('body').innerText().catch(() => '')).replace(/\\s+/g, ' ');
      log(account.id, 'info', after.includes('已签到') || after.includes('奖励已完成') ? '签到处理已完成。' : '已触发页面的继续处理，请检查积分任务页状态。', after.includes('已签到') || after.includes('奖励已完成') ? 'success' : 'pending');
      return;
    }
    log(account.id, 'info', '签到仍在处理中；未重复提交。', 'pending');
    return;
  }
  const candidates = [
    page.getByRole('button', { name: '签到', exact: true }).first(),
    page.getByText('签到', { exact: true }).first()
  ];
  let clicked = false;
  for (const locator of candidates) {
    if (await locator.isVisible().catch(() => false)) {
      await locator.click({ timeout: 5000 });
      clicked = true;
      break;
    }
  }
  if (!clicked) {
    log(account.id, 'warning', '没有找到可用的「签到」按钮。页面结构可能已变化，未执行点击。', 'selector_mismatch');
    return;
  }
  await page.waitForTimeout(2500);
  const after = (await page.locator('body').innerText().catch(() => '')).replace(/\\s+/g, ' ');
  if (/已签到|奖励已完成|签到成功/.test(after)) {
    log(account.id, 'success', 'TJ Codely 页面确认签到完成。', 'success');
  } else if (/处理中|继续处理/.test(after)) {
    log(account.id, 'info', '签到请求已提交，页面仍在处理中；稍后可再次检查。', 'pending');
  } else {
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
  app.on('before-quit', async () => {
    for (const context of contexts.values()) await context.close().catch(() => {});
  });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
