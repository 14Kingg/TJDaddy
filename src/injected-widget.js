(() => {
  if (window.__TJDADDY_WIDGET__) return 'already-installed';
  window.__TJDADDY_WIDGET__ = true;
  const API = 'http://127.0.0.1:__TJDADDY_API_PORT__';
  const TOKEN = '__TJDADDY_API_TOKEN__';
  const request = async (path, method='GET') => {
    const response = await fetch(API + path, { method, headers: { 'X-TJDaddy-Token': TOKEN } });
    if (!response.ok) throw new Error('TJDaddy 本地服务连接失败 (' + response.status + ')');
    return response.json();
  };
  const style = document.createElement('style');
  style.id = 'tjdaddy-widget-style';
  style.textContent = `
    #tjdaddy-root{position:fixed;right:22px;bottom:22px;z-index:2147483646;font-family:system-ui,"Microsoft YaHei",sans-serif;color:#eef3ff}
    #tjdaddy-launch{width:54px;height:54px;border:1px solid rgba(255,255,255,.2);border-radius:50%;background:linear-gradient(145deg,#7b8cff,#5367e8);box-shadow:0 8px 28px #0008;color:white;font-size:19px;font-weight:800;cursor:pointer}
    #tjdaddy-panel{display:none;position:absolute;right:0;bottom:66px;width:330px;background:#111a2b;border:1px solid #34445f;border-radius:16px;box-shadow:0 18px 55px #0009;overflow:hidden}
    #tjdaddy-panel.open{display:block}
    #tjdaddy-head{padding:16px 18px;background:linear-gradient(120deg,#202e4b,#18243b);display:flex;justify-content:space-between;align-items:center}
    #tjdaddy-head b{font-size:15px}#tjdaddy-head small{display:block;color:#9eacc5;margin-top:4px;font-size:11px}
    #tjdaddy-close{background:none;border:0;color:#aebbd0;font-size:20px;cursor:pointer}
    #tjdaddy-body{padding:16px 18px}
    #tjdaddy-status{border:1px solid #2d405b;background:#17243a;padding:12px;border-radius:10px;color:#b9c8df;font-size:12px;line-height:1.6;margin-bottom:12px}
    .tjdaddy-btn{width:100%;border:0;border-radius:9px;padding:11px;margin-top:8px;background:#687cff;color:white;font-weight:700;cursor:pointer}
    .tjdaddy-btn.alt{background:#26364e;color:#dce7f8}
    #tjdaddy-foot{font-size:10px;color:#74849c;text-align:center;padding:0 12px 14px}
  `;
  document.documentElement.appendChild(style);
  const root = document.createElement('div');
  root.id = 'tjdaddy-root';
  root.innerHTML = `
    <section id="tjdaddy-panel" role="dialog" aria-label="TJDaddy 签到面板">
      <header id="tjdaddy-head"><div><b>TJDaddy · 积分助手</b><small>TJ Codely 每日签到</small></div><button id="tjdaddy-close" aria-label="关闭">×</button></header>
      <div id="tjdaddy-body">
        <div id="tjdaddy-status">正在连接本地签到服务…</div>
        <button class="tjdaddy-btn" id="tjdaddy-check">立即签到</button>
        <button class="tjdaddy-btn alt" id="tjdaddy-open">打开 TJ Codely 登录 / 签到页</button>
      </div>
      <div id="tjdaddy-foot">本地运行 · 不修改 WorkBuddy 官方文件</div>
    </section>
    <button id="tjdaddy-launch" title="TJDaddy 签到助手" aria-label="打开 TJDaddy">TJ</button>`;
  document.documentElement.appendChild(root);
  const panel = root.querySelector('#tjdaddy-panel');
  const status = root.querySelector('#tjdaddy-status');
  root.querySelector('#tjdaddy-launch').onclick = async () => { panel.classList.toggle('open'); await refresh(); };
  root.querySelector('#tjdaddy-close').onclick = () => panel.classList.remove('open');
  async function refresh() {
    try { const s = await request('/api/status'); status.textContent = s.busy ? '签到任务正在执行…' : '服务已连接。点击「立即签到」检查今日签到状态。'; }
    catch (e) { status.textContent = e.message; }
  }
  root.querySelector('#tjdaddy-check').onclick = async () => {
    status.textContent = '正在检查 TJ Codely 签到状态…';
    try { const r = await request('/api/checkin','POST'); status.textContent = r.message; }
    catch (e) { status.textContent = e.message; }
  };
  root.querySelector('#tjdaddy-open').onclick = async () => {
    try { await request('/api/open-checkin','POST'); status.textContent = '已打开 TJ Codely 页面，请在页面中完成登录。'; }
    catch (e) { status.textContent = e.message; }
  };
  return 'installed';
})()