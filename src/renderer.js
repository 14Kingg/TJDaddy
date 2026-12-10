const $ = id => document.getElementById(id);
let accounts = [];
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function statusLabel(a){
 const s=a.lastStatus||'not_run';
 if(s==='success'||s==='already_done') return ['已完成','success'];
 if(s==='login_required') return ['待登录','warning'];
 if(s==='error'||s==='selector_mismatch'||s==='unconfirmed') return ['需检查','warning'];
 if(s==='pending') return ['处理中','warning'];
 return ['未执行',''];
}
function render(){
 $('stat-accounts').textContent=accounts.length;
 const done=accounts.filter(a=>['success','already_done'].includes(a.lastStatus)&&a.lastRunAt?.slice(0,10)===new Date().toISOString().slice(0,10)).length;
 $('stat-done').textContent=done;
 const latest=accounts.map(a=>a.lastRunAt).filter(Boolean).sort().at(-1);
 $('stat-last').textContent=latest?new Date(latest).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'}):'暂无';
 $('accounts').innerHTML=accounts.length?accounts.map(a=>{const [label,cls]=statusLabel(a);return `<div class="account"><div class="avatar">TJ</div><div class="account-info"><b>${esc(a.name)}</b><small>添加于 ${new Date(a.createdAt).toLocaleDateString('zh-CN')} · ${esc(a.lastMessage||'尚未执行签到')}</small></div><span class="status ${cls}">${label}</span><div class="account-actions"><button data-open="${a.id}">打开</button><button data-check="${a.id}">签到</button></div></div>`}).join(''):'<div class="empty">还没有账号，点击右上角「添加账号」开始。</div>';
 document.querySelectorAll('[data-open]').forEach(b=>b.onclick=()=>window.tjdaddy.openAccount(b.dataset.open));
 document.querySelectorAll('[data-check]').forEach(b=>b.onclick=()=>window.tjdaddy.checkinOne(b.dataset.check));
}
function addLog(entry){
 const logs=$('logs');if(logs.querySelector('.empty'))logs.innerHTML='';
 const row=document.createElement('div');row.className='log';
 const time=new Date(entry.at||Date.now()).toLocaleTimeString('zh-CN');
 row.innerHTML=`<time>${time}</time><b class="${entry.level==='success'?'ok':entry.level==='error'?'err':''}">${esc(entry.status||entry.level)}</b><span>${esc(entry.message)}</span>`;
 logs.prepend(row);
}
$('add-account').onclick=async()=>{
 const name=prompt('给这个 TJ Codely 账号起个名字：','我的 TJ Codely');
 if(name===null)return;
 try{accounts=await window.tjdaddy.addAccount(name);render();addLog({level:'info',message:'已创建独立浏览器配置，请在弹出的窗口完成官方登录。'});}
 catch(e){alert('添加账号失败：'+e.message);}
};
$('check-all').onclick=()=>window.tjdaddy.checkinAll();
$('open-official').onclick=()=>window.tjdaddy.openUrl('https://codely.tuanjie.cn/');
$('clear-log').onclick=()=>$('logs').innerHTML='<div class="empty">暂无运行记录。</div>';
$('save-schedule').onclick=async()=>{
 const enabled=$('schedule-enabled').checked;
 const [h,m]=$('schedule-time').value.split(':').map(Number);
 try{await window.tjdaddy.setSchedule(enabled,`${m} ${h} * * *`,$('schedule-time').value);$('schedule-status').textContent=enabled?'每天 '+$('schedule-time').value+' 自动执行':'未启用';}
 catch(e){alert(e.message);}
};
$('schedule-enabled').onchange=()=>$('schedule-status').textContent=$('schedule-enabled').checked?'待保存':'未启用';
window.tjdaddy.onAccountsUpdated(data=>{accounts=data;render();});
window.tjdaddy.onRunLog(addLog);
(async()=>{accounts=await window.tjdaddy.listAccounts();render();const cfg=await window.tjdaddy.getSchedule();$('schedule-enabled').checked=!!cfg.enabled;$('schedule-time').value=cfg.time||'09:00';$('schedule-status').textContent=cfg.enabled?'每天 '+cfg.time+' 自动执行':'未启用';})();
