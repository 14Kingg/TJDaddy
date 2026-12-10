(() => {
  if (window.__TJDADDY_WIDGET__) return 'already-installed';
  window.__TJDADDY_WIDGET__ = true;
  const API='http://127.0.0.1:__TJDADDY_API_PORT__', TOKEN='__TJDADDY_API_TOKEN__';
  const req=async(p,m='GET',b)=>{const r=await fetch(API+p,{method:m,headers:{'X-TJDaddy-Token':TOKEN,...(b?{'Content-Type':'application/json'}:{})},body:b?JSON.stringify(b):undefined});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.message||'本地任务服务连接失败');return d;};
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const style=document.createElement('style');
  style.textContent=[
  '#tjdaddy-root{position:fixed;right:22px;bottom:22px;z-index:2147483646;font-family:system-ui,"Microsoft YaHei",sans-serif;color:#eef3ff}',
  '#tjdaddy-launch{width:54px;height:54px;border:1px solid #ffffff33;border-radius:50%;background:linear-gradient(145deg,#7b8cff,#5367e8);box-shadow:0 8px 28px #0008;color:white;font-size:17px;font-weight:850;cursor:pointer}',
  '#tjdaddy-panel{display:none;position:absolute;right:0;bottom:66px;width:390px;max-height:min(650px,calc(100vh - 110px));background:#111a2b;border:1px solid #34445f;border-radius:16px;box-shadow:0 18px 55px #0009;overflow:hidden}',
  '#tjdaddy-panel.open{display:flex;flex-direction:column}',
  '#tjdaddy-head{padding:15px 17px;background:linear-gradient(120deg,#202e4b,#18243b);display:flex;justify-content:space-between;align-items:center}',
  '#tjdaddy-head b{font-size:15px}#tjdaddy-head small{display:block;color:#9eacc5;margin-top:4px;font-size:11px}',
  '#tjdaddy-close{background:none;border:0;color:#aebbd0;font-size:20px;cursor:pointer}',
  '#tjdaddy-tabs{display:flex;gap:4px;padding:8px 10px;background:#141f32;border-bottom:1px solid #2c3b52}',
  '.tjdaddy-tab{flex:1;background:transparent;border:0;border-radius:7px;padding:8px 3px;color:#9eacc5;font-size:12px;cursor:pointer}.tjdaddy-tab.active{background:#293957;color:#fff}',
  '#tjdaddy-body{padding:13px 15px;overflow:auto;min-height:180px}',
  '#tjdaddy-status{border:1px solid #2d405b;background:#17243a;padding:11px;border-radius:10px;color:#b9c8df;font-size:12px;line-height:1.6;margin-bottom:11px}',
  '.td-actions{display:flex;gap:7px}.td-btn{flex:1;border:0;border-radius:9px;padding:10px 8px;margin-top:8px;background:#687cff;color:white;font-weight:700;font-size:12px;cursor:pointer}.td-btn.alt{background:#26364e;color:#dce7f8}',
  '.td-metrics{display:grid;grid-template-columns:repeat(3,1fr);gap:7px;margin:10px 0}.td-metric{padding:10px 8px;background:#1a2940;border:1px solid #2b3e59;border-radius:9px}.td-metric b{display:block;font-size:19px}.td-metric span{font-size:10px;color:#93a4be}',
  '.td-task{padding:10px;margin-bottom:8px;border:1px solid #2c3c55;background:#17243a;border-radius:10px}.td-task b{display:block;font-size:12px;line-height:1.5}.td-task p{margin:5px 0;color:#9cacc4;font-size:11px;line-height:1.5;max-height:50px;overflow:hidden}.td-tag{display:inline-block;margin-top:4px;padding:3px 6px;border-radius:5px;background:#263953;color:#b9c9e2;font-size:10px}',
  '.td-empty{color:#8fa0b9;text-align:center;padding:28px 8px;font-size:12px}.td-setting{display:flex;align-items:center;justify-content:space-between;padding:12px 2px;border-bottom:1px solid #2a3950;font-size:12px}',
  '#tjdaddy-foot{font-size:10px;color:#74849c;text-align:center;padding:9px 12px 12px;border-top:1px solid #26364e}'
  ].join('');
  document.documentElement.appendChild(style);
  const root=document.createElement('div');root.id='tjdaddy-root';
  root.innerHTML='<section id="tjdaddy-panel" role="dialog" aria-label="TJDaddy 积分任务中心"><header id="tjdaddy-head"><div><b>TJDaddy · 积分任务中心</b><small>TJ Codely 自动签到与任务领取</small></div><button id="tjdaddy-close">×</button></header><nav id="tjdaddy-tabs"><button class="tjdaddy-tab active" data-tab="home">总览</button><button class="tjdaddy-tab" data-tab="tasks">任务</button><button class="tjdaddy-tab" data-tab="points">积分</button><button class="tjdaddy-tab" data-tab="history">记录</button><button class="tjdaddy-tab" data-tab="settings">设置</button></nav><div id="tjdaddy-body"></div><div id="tjdaddy-foot">仅处理 TJ Codely 页面提供的任务与奖励入口 · 本地运行</div></section><button id="tjdaddy-launch" title="TJDaddy 积分任务中心">TJ</button>';
  document.documentElement.appendChild(root);
  const panel=root.querySelector('#tjdaddy-panel'),body=root.querySelector('#tjdaddy-body');let tab='home';
  async function action(p,msg){body.innerHTML='<div id="tjdaddy-status">'+esc(msg)+'</div>';try{const d=await req(p,'POST');body.innerHTML='<div id="tjdaddy-status">'+esc(d.message||'操作完成')+'</div><button class="td-btn" id="td-back">返回总览</button>';body.querySelector('#td-back').onclick=()=>{tab='home';render();};}catch(e){body.innerHTML='<div id="tjdaddy-status">'+esc(e.message)+'</div>';}}
  async function home(){body.innerHTML='<div id="tjdaddy-status">正在读取任务状态…</div>';try{let a=await Promise.all([req('/api/status'),req('/api/tasks')]);if(!a[0].scannedAt){await req('/api/tasks/refresh','POST');a=await Promise.all([req('/api/status'),req('/api/tasks')]);}const s=a[0],ts=a[1].tasks||[],claim=ts.filter(x=>x.status==='claimable').length;body.innerHTML='<div id="tjdaddy-status">'+(s.busy?'任务执行中…':'任务引擎已连接')+'<br>最近扫描：'+esc(s.scannedAt?new Date(s.scannedAt).toLocaleString():'尚未扫描')+'</div><div class="td-metrics"><div class="td-metric"><b>'+ts.length+'</b><span>识别任务</span></div><div class="td-metric"><b>'+claim+'</b><span>待领取</span></div><div class="td-metric"><b>'+((s.autoRunEnabled)?'开启':'关闭')+'</b><span>自动巡检</span></div></div><div class="td-actions"><button class="td-btn" id="td-cycle">一键巡检</button><button class="td-btn alt" id="td-scan">刷新任务</button></div><div class="td-actions"><button class="td-btn alt" id="td-sign">立即签到</button><button class="td-btn alt" id="td-claim">领取奖励</button></div><p style="font-size:10px;color:#8192ac;line-height:1.5">自动巡检只会处理页面明确提供的签到、继续处理和待领取入口；需要真实操作的任务不会伪造完成。</p>';body.querySelector('#td-cycle').onclick=()=>action('/api/tasks/run','正在执行任务巡检…');body.querySelector('#td-scan').onclick=()=>action('/api/tasks/refresh','正在扫描任务…');body.querySelector('#td-sign').onclick=()=>action('/api/checkin','正在签到…');body.querySelector('#td-claim').onclick=()=>action('/api/rewards/claim','正在领取待领奖励…');}catch(e){body.innerHTML='<div id="tjdaddy-status">'+esc(e.message)+'</div>';}}
  async function tasks(){body.innerHTML='<div id="tjdaddy-status">正在读取任务列表…</div>';try{const d=await req('/api/tasks'),ts=d.tasks||[];body.innerHTML='<div id="tjdaddy-status">识别到 '+ts.length+' 个任务入口。最近扫描：'+esc(d.scannedAt?new Date(d.scannedAt).toLocaleString():'尚未扫描')+'</div>'+(ts.map(t=>'<article class="td-task"><b>'+esc(t.title)+'</b><p>'+esc(t.description)+'</p><span class="td-tag">'+esc(({claimable:'待领取',claimed:'已领取',done:'已完成',processing:'处理中',in_progress:'进行中',unknown:'待识别'}[t.status]||t.status))+' · '+esc(({claim:'可领取',checkin:'签到入口',continue:'继续处理',manual:'需手动完成'}[t.action]||'任务入口'))+'</span></article>').join('')||'<div class="td-empty">暂无任务缓存，点击扫描。</div>')+'<button class="td-btn" id="td-scan">重新扫描任务</button>';body.querySelector('#td-scan').onclick=()=>action('/api/tasks/refresh','正在扫描任务…');}catch(e){body.innerHTML='<div id="tjdaddy-status">'+esc(e.message)+'</div>';}}
  async function points(){
    try {
      const d=await req('/api/points'), rows=d.records||[];
      body.innerHTML='<div id="tjdaddy-status">识别到 '+rows.length+' 条积分流水记录。<br>最近扫描：'+esc(d.scannedAt?new Date(d.scannedAt).toLocaleString():'尚未扫描')+'</div>'+
        (rows.map(x=>'<article class="td-task"><b>'+esc(x)+'</b></article>').join('')||
        '<div class="td-empty">暂未识别到积分流水。请先刷新任务扫描；积分到账最终以 TJ Codely 官方记录为准。</div>');
    } catch(e) { body.innerHTML='<div id="tjdaddy-status">'+esc(e.message)+'</div>'; }
  }
  async function history(){try{const d=await req('/api/history');body.innerHTML=(d.items||[]).map(x=>'<article class="td-task"><b>'+esc(x.message)+'</b><p>'+esc(new Date(x.at).toLocaleString())+'</p><span class="td-tag">'+esc(x.status||'info')+'</span></article>').join('')||'<div class="td-empty">暂无运行记录。</div>';}catch(e){body.innerHTML='<div id="tjdaddy-status">'+esc(e.message)+'</div>';}}
  async function settings(){try{const s=await req('/api/status');body.innerHTML='<div class="td-setting"><span>每日自动巡检</span><input id="td-enabled" type="checkbox" '+(s.autoRunEnabled?'checked':'')+'></div><div class="td-setting"><span>执行时间（本机时间）</span><input id="td-time" type="time" value="'+esc(s.autoRunTime||'09:00')+'"></div><button class="td-btn" id="td-save">保存设置</button><p style="font-size:10px;color:#8798b1;line-height:1.6">TJDaddy 需要保持运行，定时巡检才会执行。</p>';body.querySelector('#td-save').onclick=async()=>{try{await req('/api/settings','POST',{autoRunEnabled:body.querySelector('#td-enabled').checked,autoRunTime:body.querySelector('#td-time').value});body.querySelector('#td-save').textContent='已保存';}catch(e){alert(e.message);}};}catch(e){body.innerHTML='<div id="tjdaddy-status">'+esc(e.message)+'</div>';}}
  function render(){root.querySelectorAll('.tjdaddy-tab').forEach(b=>b.classList.toggle('active',b.dataset.tab===tab));if(tab==='home')home();else if(tab==='tasks')tasks();else if(tab==='points')points();else if(tab==='history')history();else settings();}
  root.querySelectorAll('.tjdaddy-tab').forEach(b=>b.onclick=()=>{tab=b.dataset.tab;render();});
  root.querySelector('#tjdaddy-launch').onclick=()=>{panel.classList.toggle('open');if(panel.classList.contains('open'))render();};
  root.querySelector('#tjdaddy-close').onclick=()=>panel.classList.remove('open');
  return 'installed';
})()