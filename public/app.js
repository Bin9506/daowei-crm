const TABS = [['home','工作台'],['list','客户'],['proj','订单交付'],['issues','售后'],['warn','待办'],['stats','统计'],['finance','财务'],['admin','人事与设置']];
const NAV = [['业务',['home','list','proj','issues','warn']],['分析',['stats']],['财务',['finance']],['系统',['admin']]];
const POOLTAG = {'正常':'','待跟进':'s2','蓄水池':'s1','无效':'s4'};
const poolTag = p => POOLTAG[p] || '';
/* 图表/状态色统一从设计变量取（门店换主题色时图表跟着变）；JS 里不再散落写死的色值 */
const cssVar = (k, fb) => (getComputedStyle(document.body).getPropertyValue(k).trim() || fb);
const C = {
  get pri(){ return cssVar('--acc', '#2563EB'); }, get ok(){ return cssVar('--ok', '#16A34A'); }, get warn(){ return cssVar('--warn', '#F59E0B'); }, get bad(){ return cssVar('--bad', '#DC2626'); },
  get violet(){ return cssVar('--cat-violet', '#7A2FD6'); },
  get priSoft(){ return cssVar('--acc-soft', '#EAF1FE'); }, get okSoft(){ return cssVar('--ok-soft', '#EAF7EE'); }, get warnSoft(){ return cssVar('--warn-soft', '#FFF6E5'); },
  get badSoft(){ return cssVar('--bad-soft', '#FEEEEE'); }, get violetSoft(){ return cssVar('--cat-violet-soft', '#F3E9FF'); },
};

const phead = (t, sub, right) => `<div class="phead"><div><h1>${t}</h1>${sub?`<p>${sub}</p>`:''}</div>${right?`<div class="pact">${right}</div>`:''}</div>`;
const viewSwitch = (cur)=>`<div class="seg"><button class="${cur==='list'?'pri':''}" onclick="go('list')">列表</button><button class="${cur==='board'?'pri':''}" onclick="go('board')">看板</button></div>`;

function buildNav(){
  const tabs = navTabs();
  const act = S.tab==='board' ? 'list' : S.tab;
  const od = (S.dash && S.dash.overdue) ? S.dash.overdue.length : 0;
  const badge = k => (k==='warn' && od) ? `<span class="nbd">${od}</span>` : '';
  const ico = k => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">${ICON[k]||ICON.list}</svg>`;
  const nav = $('#nav');
  if(nav) nav.innerHTML = NAV.map(([sec, ks])=>{
    const items = tabs.filter(([k])=>ks.includes(k));
    if(!items.length) return '';
    return `<div class="navsec">${sec}</div>` + items.map(([k,n])=>
      `<button class="${act===k?'on':''}" onclick="go('${k}')" title="${n}">${ico(k)}<span>${n}</span>${badge(k)}</button>`).join('');
  }).join('');
  const bn = $('#bnav');
  if(bn){
    const primary = tabs.length > 4 ? tabs.slice(0, 4) : tabs;
    const rest = tabs.length > 4 ? tabs.slice(4) : [];
    bn.innerHTML = primary.map(([k,n])=>`<button class="${act===k?'on':''}" onclick="go('${k}')" title="${n}">${ico(k)}<span>${n}</span>${badge(k)}</button>`).join('')
      + (rest.length ? `<button class="${rest.some(([k])=>k===act)?'on':''}" onclick="openMoreNav()">${ico('admin')}<span>更多</span></button>` : '');
  }
  const fab = $('#fab'); if(fab) fab.style.display = hasPerm('cust.create') ? '' : 'none';
  // 顶栏「新客户」与客户搜索只对能进客户列表的岗位显示（人事等非业务岗位隐藏）
  const nb = $('#btnNew'); if(nb) nb.style.display = hasPerm('cust.create') ? '' : 'none';
  const ts = document.querySelector('.tsearch'); if(ts) ts.style.display = navTabs().some(t=>t[0]==='list') ? '' : 'none';
}
function go(t){ const ok=[...navTabs().map(x=>x[0]),'board']; if(!ok.includes(t)) t='home'; S.tab=t; buildNav(); render(); window.scrollTo(0,0); }

async function viewHome(v){
  let d = S.dash;
  if(!d) v.innerHTML=loadingBox();
  try{ if(!d){ const md = await api('/me?dash=1'); d = md.dash || md; } }
  catch(e){
    d = await api('/customers').then(()=>({today:'',mine:0,goal:0,todoDue:[],overdue:[],staleQuote:[],receivable:[],trend:[],rank:[],stageDist:[],poolDist:[],flow:[],month:{},cash:{},installs:0}))
      .catch(()=>null);
    if(!d){ v.innerHTML = `<div class="err">工作台加载失败：${esc(e.message)}</div>`; return; }
  }
  // S.dash 可能来自 /dashboard 或 /customers 兜底（不含设计任务数据），补一次 /me?dash=1
  if(d && !Array.isArray(d.myDesign) && !Array.isArray(d.myVisits) && !Array.isArray(d.myTasks)){
    try{ const md = await api('/me?dash=1'); if(md && md.dash) d = Object.assign({}, d, md.dash); }catch(e){}
  }
  const today = d.today || '';
  const week = ['日','一','二','三','四','五','六'][new Date().getDay()];
  const mine = d.mine || 0, goal = d.goal || 0;
  // 数据范围由权限决定（能否看全店）；工作台模板由角色/模板决定（HOME_RECIPE），两者不再混用
  const seeAll = hasPerm('cust.view_all');
  // 看全店的角色才显示客户大图表；岗位员工（销售/方案/深化/后端/交付等）只看自己的待办
  const showCharts = seeAll && S.cache.chartsOpen === true;

  const od = d.overdue || [], td = d.todoDue || [];
  const STG = S.stages || [];

  /* ---------- 图形工具：环形 / 比例 ---------- */
  const R1 = 46, C1 = 2*Math.PI*R1;
  const pc = (a,b)=> b ? Math.round(a/b*1000)/10 : 0;
  const ring = (p, color, big, sub) => {
    const q = Math.max(0, Math.min(100, Number(p)||0));
    const len = Math.round(C1*q/100*100)/100;
    return `<div class="dwrap"><svg viewBox="0 0 112 112" aria-hidden="true">
      <circle class="dtrack" cx="56" cy="56" r="${R1}"></circle>
      <circle class="dval" cx="56" cy="56" r="${R1}" stroke="${color}" stroke-dasharray="${len} ${Math.round((C1-len)*100)/100}"></circle>
    </svg><div class="dc"><b style="color:${color}">${big}</b><span>${sub}</span></div></div>`;
  };
  const donut = (p,color,label,sub) => `<div class="donut">${ring(p,color,pc(p,100)+'%',label)}<div class="ds">${sub}</div></div>`;

  /* 本月 / 收款 / 阶段 / 池子 */
  const mo = d.month || {}, cash = d.cash || {};
  const mWin = mo.win || 0;
  const myDeal = Number(cash.deal||0);
  const goalPct = goal ? Math.min(100, Math.round(myDeal/goal*100)) : 0;
  const sd = {}, pdm = {};
  (d.stageDist||[]).forEach(r=>{ sd[r.stage] = r.n; });
  (d.poolDist||[]).forEach(r=>{ pdm[r.pool] = r.n; });
  const totalC = (d.stageDist||[]).reduce((a,r)=>a+r.n,0);
  const wonC = STG.slice(5).reduce((a,x)=>a+(sd[x]||0),0);
  const validC = Math.max(0, totalC - (pdm['无效']||0));
  const recv = d.receivable.reduce((a,r)=>a+(r.deal_amount-r.paid_amount),0);

  const sbar = STG.map((s,i)=>{ const n = sd[s]||0;
    return n ? `<i style="flex:${n} 1 0;background:${STAGEHEX[i]||'#cbd5e1'}" title="${esc(s)} ${n} 户"></i>` : '';
  }).join('') || '<i style="flex:1;background:#eef0f4"></i>';
  const slegend = STG.map((s,i)=>{ const n = sd[s]||0;
    return `<div class="sl"><i style="background:${STAGEHEX[i]||'#cbd5e1'}"></i><span>${esc(s)}</span><b>${n}</b><em>${pc(n,totalC)}%</em></div>`;
  }).join('');
  const poolDonuts = ['正常','待跟进','蓄水池','无效'].map(k=>
    donut(pc(pdm[k]||0,totalC), POOLC[k]||'#c9cdd4', k, `<em>${pdm[k]||0}</em> 户 · ${pc(pdm[k]||0,totalC)}%`)).join('');

  /* 近 14 天跟进量 */
  const fmap = {}; (d.flow||[]).forEach(r=>{ fmap[r.d] = r.n; });
  const dd = [];
  if(today){ const b0 = new Date(today + 'T00:00:00Z');
    for(let k=13;k>=0;k--) dd.push(new Date(b0.getTime() - k*86400e3).toISOString().slice(0,10));
  }
  const fv = dd.map(x=>fmap[x]||0);
  const fMax = Math.max(1, ...fv);
  const fTotal = fv.reduce((a,b)=>a+b,0);
  const last7 = fv.slice(7).reduce((a,b)=>a+b,0), prev7 = fv.slice(0,7).reduce((a,b)=>a+b,0);
  const fDelta = prev7>=3 ? `${last7>=prev7?'+':''}${Math.round((last7-prev7)/prev7*100)}%` : '';
  const spark = dd.length ? `<div class="spk">${dd.map((x,k)=>{ const n = fv[k];
      return `<div class="sb${x===today?' today':''}${n?'':' z'}" title="${x} 跟进 ${n} 条"><i style="height:${n?Math.max(6,Math.round(n/fMax*74)):3}px"></i><u>${(k%2===0||x===today)? x.slice(8) : ''}</u></div>`;
    }).join('')}</div>` : '<p class="hint">暂无跟进记录</p>';

  /* 近 12 个月新增：面积折线 */
  const tr = d.trend || [];
  const TW = 480, TH = 148, PL = 30, PR = 14, PT = 18, PB = 26;
  const trMax = Math.max(1, ...tr.map(t=>t.n));
  const iw = TW - PL - PR, ih = TH - PT - PB;
  const stepX = tr.length > 1 ? iw/(tr.length-1) : 0;
  const P = tr.map((t,k)=>[PL + k*stepX, PT + ih - (t.n/trMax)*ih]);
  const line = P.map(p=>`${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
  const areaD = P.length ? `M${P[0][0].toFixed(1)},${(PT+ih).toFixed(1)} ` + P.map(p=>`L${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ') + ` L${P[P.length-1][0].toFixed(1)},${(PT+ih).toFixed(1)} Z` : '';
  const gx = tr.length>1 ? Math.ceil(tr.length/6) : 1;
  const trSvg = tr.length ? `<svg class="tsvg" viewBox="0 0 ${TW} ${TH}" role="img">
    <defs><linearGradient id="hg1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.pri}" stop-opacity=".26"/><stop offset="1" stop-color="${C.pri}" stop-opacity="0"/></linearGradient></defs>
    ${[0,.5,1].map(f=>{ const y = PT + ih*f; return `<line class="gl" x1="${PL}" y1="${y}" x2="${TW-PR}" y2="${y}"></line><text class="ax" x="${PL-6}" y="${y+3.5}" text-anchor="end">${Math.round(trMax*(1-f))}</text>`; }).join('')}
    <path d="${areaD}" fill="url(#hg1)"></path>
    <polyline points="${line}" fill="none" stroke="${C.pri}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"></polyline>
    ${P.map((p,k)=>`<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="${k===P.length-1?4.2:2.6}" fill="${k===P.length-1?C.ok:'#fff'}" stroke="${k===P.length-1?C.ok:C.pri}" stroke-width="2"><title>${esc(tr[k].ym||'')}：${tr[k].n} 户</title></circle>`).join('')}
    ${P.map((p,k)=> (k%gx===0||k===P.length-1) ? `<text class="ax" x="${p[0].toFixed(1)}" y="${TH-8}" text-anchor="middle">${esc((tr[k].ym||'').slice(5))}月</text>` : '').join('')}
    <text class="vl" x="${(P[P.length-1][0]-2).toFixed(1)}" y="${(P[P.length-1][1]-10).toFixed(1)}" text-anchor="end">${tr[tr.length-1].n}</text>
  </svg>` : '<p class="hint">暂无趋势数据</p>';
  const trN = tr.map(t=>t.n), curN = trN.length?trN[trN.length-1]:0, preN = trN.length>1?trN[trN.length-2]:0;
  const mom = preN ? `${curN>=preN?'+':''}${Math.round((curN-preN)/preN*100)}%` : '';

  /* 业绩排行：横条 + 奖牌 */
  const rk = (d.rank||[]).slice();
  const rMax = Math.max(1, ...rk.map(r=>Number(r.deal)||0));
  const rankHtml = rk.length ? rk.map((r,i)=>`<div class="prank"><span class="rk">${['🥇','🥈','🥉'][i]||(i+1)}</span>
      <span class="nm">${esc(r.name||'未分配')}</span>
      <div class="pb"><div style="width:${Math.max(2, Math.round((Number(r.deal)||0)/rMax*100))}%;background:${i===0?'linear-gradient(90deg,#0c9d3f,#34c759)':'linear-gradient(90deg,#2f6bff,#6b97ff)'}"></div></div>
      <span class="pv">¥${money(r.deal)}</span><span class="pc">${r.n} 户</span></div>`).join('')
    : '<p class="hint">暂无成交数据</p>';

  let nx;
  if(od.length){
    const c = od[0];
    nx = `<div class="next"><div class="nt"><b>先把 ${od.length} 个逾期的客户跟掉</b>
      <span>拖得最久的是 ${esc(c.name)}（原定 ${esc(dt(c.next_follow_at).slice(5))} 跟进）。再不理，系统会自动把他放进蓄水池。</span></div>
      <button class="pri sm" onclick="openCust(${c.id},'follow')">跟进 ${esc(c.name)}</button></div>`;
  } else if(td.length){
    const c = td[0];
    nx = `<div class="next"><div class="nt"><b>今天还有 ${td.length} 位客户要跟进</b>
      <span>第一位：${esc(c.name)} · ${esc(c.stage)} · ${esc(c.owner_name||'未分配')}</span></div>
      <button class="pri sm" onclick="openCust(${c.id},'follow')">开始跟进</button></div>`;
  } else {
    nx = `<div class="next"><div class="nt"><b>今天的跟进都做完了</b>
      <span>可以去蓄水池看看有没有值得认领的老客户，或者翻一翻「报价超 7 天未签」。</span></div>
      <button class="sm" onclick="go('warn')">看蓄水池</button></div>`;
  }

  const custVisible = navTabs().some(t=>t[0]==='list');   // 人事等非业务岗位不显示客户跟进提醒
  v.innerHTML = `
  <div class="hello">
    <div><h1>${greet()}，${esc(S.me.name)}</h1>
      <p>${custVisible ? `${esc(today)} 星期${week} · 今天有 <b style="color:var(--acc)">${td.length}</b> 位客户要跟进${od.length?`，<b style="color:var(--bad)">${od.length}</b> 位已逾期`:''}` : `${esc(today)} 星期${week} · 员工档案、账号与权限的变动会在这里提醒`}</p></div>
  </div>
  ${custVisible ? nx : ''}

  <div class="kpis">
    ${kpiCard(td.length, '今日待跟进', KIC.users, C.pri, C.priSoft)}
    ${kpiCard(od.length, '已逾期未跟进', KIC.warn, C.bad, C.badSoft)}
    ${kpiCard(mine, '本月新增客户', KIC.quote, C.violet, C.violetSoft)}
    ${kpiCard('¥'+money(recv), '待收款', KIC.cash, C.warn, C.warnSoft)}
  </div>

  <div class="card hm-ov">
    <h3>客户概况 <span class="hint" style="font-weight:400">当前阶段状态 · ${seeAll?'全店':'我的客户'}（不限时间）</span></h3>
    <div class="hm-ovg">
      <div class="donut hm-goal">${ring(goalPct, goal?C.pri:'#c9cdd4', goalPct+'%', '目标达成')}
        <div class="ds">${goal ? `已成交 <em>¥${money(myDeal)}</em><br>目标 ¥${money(goal)}${goalPct>=100?' · 已达成 🎉':''}` : ((hasPerm('role.manage')||hasPerm('user.manage')) ? '还没设目标，去 管理 → 系统设置 填' : '还没设目标')}</div></div>
      <div class="donuts hm-3">
        ${donut(pc(cash.paid||0, cash.deal||0), C.ok, '收款进度', `已收 <em>¥${money(cash.paid||0)}</em><br>合同 ¥${money(cash.deal||0)}`)}
        ${donut(pc(wonC, totalC), C.violet, '成交转化率', `成交 <em>${wonC}</em> / 全部 ${totalC} 户`)}
        ${donut(pc(validC, totalC), C.warn, '有效客户', `有效 <em>${validC}</em> / 全部 ${totalC} 户`)}
      </div>
    </div>
    <div class="chips">
      <span class="chip">近 7 天进场 <b>${d.installs||0}</b> 次</span>
      <span class="chip">近 14 天跟进 <b>${fTotal}</b> 条${fDelta?` <em style="font-style:normal;font-weight:700;color:${last7>=prev7?C.ok:C.bad}">${fDelta}</em>`:''}</span>
      <span class="chip">本月成交 <b>${mWin}</b> 户</span>
      <span class="chip">蓄水池 <b>${pdm['蓄水池']||0}</b> 户</span>
      <span class="chip">已逾期 <b style="color:#dc3227">${od.length}</b> 位</span>
      <span class="chip">报价超 7 天 <b>${(d.staleQuote||[]).length}</b> 户</span>
    </div>
  </div>

  <div class="todo-grid" style="margin-top:14px">
    <div class="todo"><h4><i style="background:#2f6bff"></i>今日待跟进<b>${td.length}</b></h4>
      ${todoList(td, c=>`<div class="ti" onclick="openCust(${c.id},'follow')"><b>${esc(c.name)}</b>
        <span>${esc(c.stage)} · ${esc(c.owner_name||'未分配')}</span></div>`, GO_LIST_FOLLOW)}</div>
    <div class="todo"><h4><i style="background:#dc3227"></i>逾期未跟进<b>${od.length}</b></h4>
      ${todoList(od, c=>`<div class="ti" onclick="openCust(${c.id},'follow')"><b>${esc(c.name)}</b>
        <span><em>${esc(dt(c.next_follow_at).slice(5))}</em> 该跟了</span></div>`, GO_LIST_FOLLOW)}</div>
    <div class="todo"><h4><i style="background:#d97706"></i>报价超 7 天未签<b>${d.staleQuote.length}</b></h4>
      ${todoList(d.staleQuote, c=>`<div class="ti" onclick="openCust(${c.id})"><b>${esc(c.name)}</b>
        <span>¥${money(c.quote_amount)} · ${esc(c.owner_name||'')}</span></div>`, GO_LIST_FOLLOW)}</div>
    <div class="todo"><h4><i style="background:#7a2fd6"></i>应收未收<b>${d.receivable.length}</b></h4>
      ${todoList(d.receivable, c=>`<div class="ti" onclick="openCust(${c.id})"><b>${esc(c.name)}</b>
        <span>还差 <em>¥${money(c.deal_amount-c.paid_amount)}</em></span></div>`, GO_LIST_FOLLOW)}</div>
  </div>

  ${seeAll ? `<div style="margin-top:12px;display:flex;justify-content:flex-end"><button class="sm ghost" onclick="S.cache.chartsOpen=S.cache.chartsOpen!==true;viewHome(\$('#view'))">${S.cache.chartsOpen?'收起数据图表':'展开数据图表'}</button></div>` : ''}
  ${showCharts ? `<div class="two" style="margin-top:12px">
    <div class="card"><h3>客户阶段分布 <span class="hint" style="font-weight:400">共 ${totalC} 户 · 从新增到结案</span></h3>
      <div class="sbar">${sbar}</div>
      <div class="slegend">${slegend}</div></div>
    <div class="card"><h3>近 14 天跟进量 <span class="hint" style="font-weight:400">共 ${fTotal} 条 · 日均 ${(fTotal/14).toFixed(1)} 条</span></h3>${spark}</div>
  </div>

  <div class="two" style="margin-top:12px">
    <div class="card"><h3>客户池分布 <span class="hint" style="font-weight:400">无效客户不算有效转化</span></h3>
      <div class="donuts p4">${poolDonuts}</div></div>
    <div class="card"><h3>近 12 个月新增客户${preN?` <span class="hint" style="font-weight:400">本月 ${curN} 位 · 环比 ${mom}</span>`:''}</h3>${trSvg}</div>
  </div>

  <div class="card" style="margin-top:12px"><h3>业绩排行 <span class="hint" style="font-weight:400">按成交额</span></h3>${rankHtml}</div>` : ''}`;
  const showCust = ['cust.view_all','cust.create','cust.edit','fu.other','cust.assign','cust.pool','cust.phone','cust.claim'].some(k=>hasPerm(k));
  if(!showCust){ v.querySelectorAll('.kpis,.hm-ov,.todo-grid').forEach(e=>e.remove()); }
  // 老板首页：订单实时动态（有本店视图权限者可见），12 秒轮询增量
  if(seeAll){
    const feedWrap=document.createElement('div'); feedWrap.innerHTML=renderFeedCard();
    const kp=v.querySelector('.kpis'); if(kp&&kp.nextSibling) v.insertBefore(feedWrap,kp.nextSibling); else v.appendChild(feedWrap);
    FEED_SINCE=0; startFeed();
  } else stopFeed();
  // 我的待办（异步补充，所有角色可见）
  if((S.template || S.me.role) === 'hr') renderHrHome(v);
  const w = d;
  const wbHtml = (typeof renderDesignWorkbench === 'function') ? renderDesignWorkbench(w) : '';
  renderWorkbench(wbHtml).then(html=>{ if(html && S.tab==='home'){ const wrap=document.createElement('div'); wrap.innerHTML=html; const kp=v.querySelector('.kpis'); if(kp&&kp.nextSibling) v.insertBefore(wrap,kp.nextSibling); else v.appendChild(wrap); } }).catch(()=>{});
}

async function viewBoard(v){
  v.innerHTML=loadingBox();
  const r = await api('/customers');
  const rows = r.rows.filter(x=>x.pool!=='无效');
  S.cache.boardRows = rows;
  const today = new Date().toISOString().slice(0,10);
  const todayLbl = new Date().toLocaleDateString('zh-CN',{month:'long',day:'numeric',weekday:'long'});
  let h = phead('经营看板', `${esc(S.me.name)}，${todayLbl} · 共 ${rows.length} 户在跟`, viewSwitch('board')) + `<div class="pools">` + ['正常','待跟进','蓄水池','无效'].map(p=>{
    const n = r.rows.filter(x=>x.pool===p).length;
    return `<div class="pool" style="--pc:${POOLC[p]||'#c9cdd4'}"><b>${n}</b><span>${p}</span></div>`;
  }).join('') + `</div>
  <div class="card"><h3>八段流程看板
    <span class="hint" style="font-weight:400">电脑直接拖卡片改阶段 · 手机长按卡片选阶段 · 左右滑动看列</span></h3><div class="kanban">`;
  for(const st of S.stages){
    const cs = rows.filter(x=>x.stage===st);
    const hex = stageHex(st);
    const sum = cs.reduce((a,x)=>a+(Number(x.quote_amount)||0),0);
    h += `<div class="col" style="--c:${hex}" ondragover="dragOver(event,'${st}')" ondrop="dropStage(event,'${st}')" ondragleave="this.classList.remove('over')">
      <h4><span><i class="dot"></i>${esc(st)}</span><span>${cs.length}</span></h4>
      ${sum?`<div class="csum">报价 ¥${money(sum)}</div>`:''}`;
    for(const c of cs.slice(0,15)){
      const od = c.next_follow_at && dt(c.next_follow_at) < today;
      h += `<div class="mini" draggable="true" ondragstart="dragStart(event,${c.id})" ondragend="dragEnd(event)"
        ontouchstart="pressStart(event,${c.id})" ontouchend="pressEnd()" ontouchmove="pressEnd()"
        onclick="if(!window.__pressed){openCust(${c.id})} window.__pressed=false">
        <div class="mh"><b>${esc(c.name)}</b>${c.grade?`<span class="grade ${esc(c.grade)}">${esc(c.grade)}</span>`:''}</div>
        ${c.community||c.address?`<span class="m">${esc(c.community||c.address)}</span>`:''}
        <div class="mf"><span class="av">${esc((c.owner_name||'?').slice(0,1))}</span>${esc(c.owner_name||'未分配')}
          ${moneyOr(c.quote_amount)?`<span style="margin-left:auto">¥${money(c.quote_amount)}</span>`:''}
          ${c.next_follow_at?`<span class="due ${od?'od':''}">${od?'逾期 ':''}${esc(dt(c.next_follow_at).slice(5))}</span>`:''}</div>
      </div>`;
    }
    if(cs.length>15) h += `<div class="hint">还有 ${cs.length-15} 个…</div>`;
    if(!cs.length) h += `<div class="hint" style="padding:4px 0 6px">拖到这里</div>`;
    h += `</div>`;
  }
  h += `</div></div>`;
  const watch = rows.filter(x=>x.pool==='待跟进'||x.pool==='蓄水池');
  if(watch.length){
    h += `<div class="card"><h3>需要关注 · ${watch.length}<span class="hint" style="font-weight:400">在待跟进池或蓄水池里的客户</span></h3><div class="watch">` + watch.slice(0,10).map(c=>
      `<button class="wchip" onclick="openCust(${c.id})"><i style="background:${POOLC[c.pool]}"></i>${esc(c.name)}
        <span>${esc(c.pool)} · ${esc(c.owner_name||'未分配')}</span></button>`).join('') + `</div></div>`;
  }
  v.innerHTML=h;
}

/* ---------- 客户列表：常用筛选 / 自定义列（localStorage 按账号隔离） ---------- */
const LIST_COLS = ['小区/户型','渠道','阶段','方案','深化','意向','负责人','报价','下次跟进'];
const LS_FILTERS = () => 'kf_filters_' + ((S.me && S.me.id) || '');
const LS_COLS = () => 'kf_cols_' + ((S.me && S.me.id) || '');
function savedFilters(){
  try{ const a = JSON.parse(localStorage.getItem(LS_FILTERS()) || '[]'); return Array.isArray(a) ? a.filter(x => x && x.name) : []; }
  catch(e){ return []; }
}
function writeSavedFilters(list){ try{ localStorage.setItem(LS_FILTERS(), JSON.stringify(list)); }catch(e){} }
function savedFilterOptions(cur){
  return '<option value="">常用筛选…</option>' + savedFilters().map((x,i)=>
    `<option value="${i}" ${x.name===cur?'selected':''}>${esc(x.name)}</option>`).join('');
}
function syncSavedFilterBar(){
  const s = $('#lfSaved'), b = $('#lfDelBtn');
  if(s) s.innerHTML = savedFilterOptions(S.cache.listFilterName || '');
  if(b) b.disabled = !s || !s.value;
}
function openSaveFilter(){
  const d = new Date(), p = n => String(n).padStart(2,'0');
  const def = `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  openModal(`<div class="mhead"><h3>保存常用筛选</h3></div>
  <label>名称</label><input id="sfName" value="${esc(def)}" onkeydown="if(event.key==='Enter')saveFilterGo()">
  <p class="hint" style="margin:6px 0 0">保存当前的筛选与排序条件，之后可从「常用筛选」下拉一键套用。</p>
  <div style="margin-top:16px;display:flex;gap:8px"><button class="pri" onclick="saveFilterGo()">保存</button><button class="ghost" onclick="closeModal()">取消</button></div>`);
  const el = $('#sfName'); if(el){ el.focus(); el.select(); }
}
function saveFilterGo(){
  const el = $('#sfName'), name = ((el && el.value) || '').trim();
  if(!name){ toast('请填写筛选名称', 'warn'); return; }
  const list = savedFilters();
  const i = list.findIndex(x => x.name === name);
  const item = { name, filter: JSON.parse(JSON.stringify(S.cache.listFilter || {})) };
  if(i >= 0) list[i] = item; else list.push(item);
  writeSavedFilters(list);
  S.cache.listFilterName = name;
  closeModal();
  toast(i >= 0 ? '已覆盖「'+name+'」' : '已保存「'+name+'」', 'ok');
  syncSavedFilterBar();
}
function applySavedFilter(v){
  const it = v === '' ? null : savedFilters()[Number(v)];
  if(!it){ syncSavedFilterBar(); return; }
  S.cache.listFilter = JSON.parse(JSON.stringify(it.filter || {}));
  S.cache.listFilterName = it.name;
  if(S.tab === 'list') viewList($('#view'));
}
function delSavedFilter(){
  const s = $('#lfSaved'), v = s ? s.value : '';
  const list = savedFilters(), it = list[Number(v)];
  if(!v || !it){ toast('请先选择要删除的常用筛选', 'warn'); return; }
  const name = it.name;
  list.splice(Number(v), 1);
  writeSavedFilters(list);
  if(S.cache.listFilterName === name) S.cache.listFilterName = '';
  syncSavedFilterBar();
  toast('已删除「'+name+'」', 'ok');
}
function hiddenCols(){
  try{
    const a = JSON.parse(localStorage.getItem(LS_COLS()) || '[]');
    return Array.isArray(a) ? a.filter(x => LIST_COLS.includes(x)) : [];
  }catch(e){ return []; }
}
function writeHiddenCols(list){ try{ localStorage.setItem(LS_COLS(), JSON.stringify(list)); }catch(e){} }
function applyColVis(){
  const t = document.querySelector('#listBody table'); if(!t) return;
  const h = hiddenCols();
  t.querySelectorAll('th[data-l],td[data-l]').forEach(el=>{
    el.style.display = h.includes(el.getAttribute('data-l')) ? 'none' : '';
  });
}
function openColPicker(){
  const h = hiddenCols();
  openModal(`<div class="mhead"><h3>自定义显示列</h3></div>
  <div class="colpick">${LIST_COLS.map((c,i)=>`<label class="ck"><input type="checkbox" ${h.includes(c)?'':'checked'} onchange="toggleCol(${i},this.checked)"><span>${esc(c)}</span></label>`).join('')}</div>
  <p class="hint" style="margin:8px 0 0">取消勾选即隐藏该列，改动立即生效并自动保存；「客户」列始终显示。</p>
  <div style="margin-top:16px;display:flex;gap:8px"><button class="pri" onclick="closeModal()">完成</button></div>`);
}
function toggleCol(i,on){
  const c = LIST_COLS[i]; if(!c) return;
  let h = hiddenCols();
  if(on) h = h.filter(x => x !== c);
  else if(!h.includes(c)) h.push(c);
  writeHiddenCols(h);
  applyColVis();
}

async function viewList(v){
  const f = S.cache.listFilter || (S.cache.listFilter={});
  // 当前筛选与已套用的常用筛选不一致时（如全局搜索改了条件），下拉不再冒充该筛选
  if(S.cache.listFilterName){
    const it = savedFilters().find(x => x.name === S.cache.listFilterName);
    if(!it || JSON.stringify(it.filter||{}) !== JSON.stringify(f)) S.cache.listFilterName = '';
  }
  const qs = new URLSearchParams(Object.entries(f).filter(([,x])=>x)).toString();
  v.innerHTML=phead('客户', null, viewSwitch('list')) + `<div class="card">
    <div class="filters">
      <div class="fw"><input id="lfq" placeholder="搜姓名 / 电话 / 小区" value="${esc(f.q||'')}" oninput="setF('q',this.value)"></div>
      <select onchange="setF('stage',this.value)"><option value="">全部阶段</option>${S.stages.map(s=>`<option ${f.stage===s?'selected':''}>${s}</option>`).join('')}</select>
      <select onchange="setF('pool',this.value)"><option value="">全部池</option>${S.pools.map(s=>`<option ${f.pool===s?'selected':''}>${s}</option>`).join('')}</select>
      <select onchange="setF('grade',this.value)"><option value="">全部意向</option>${['A','B','C'].map(g=>`<option ${f.grade===g?'selected':''}>${g}</option>`).join('')}</select>
      <select onchange="setF('channel',this.value)"><option value="">全部渠道</option>${(S.channels||[]).map(c=>`<option ${f.channel===c?'selected':''}>${c}</option>`).join('')}</select>
      <select id="lfOwner" onchange="setF('owner',this.value)" title="按销售负责人筛选"><option value="">全部负责人</option></select>
      <select id="lfScheme" onchange="setF('scheme',this.value)" title="按方案负责人筛选"><option value="">全部方案</option></select>
      <select id="lfDetail" onchange="setF('detail',this.value)" title="按深化负责人筛选"><option value="">全部深化</option></select>
      <select onchange="setF('sort',this.value)" title="排序方式">
        ${[['','按阶段'],['updated','最近更新'],['follow','最近跟进'],['follow_asc','最久没跟进'],['grade','意向等级 A→C'],['quote','报价从高到低'],['deal','成交额从高到低'],['created','录入时间最新'],['name','姓名排序']].map(([k,t])=>`<option value="${k}" ${(f.sort||'')===k?'selected':''}>${t}</option>`).join('')}
      </select>
    </div>
    <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap;align-items:center">
      <select id="lfSaved" class="lf-sel" title="常用筛选" onchange="applySavedFilter(this.value)">${savedFilterOptions(S.cache.listFilterName || '')}</select>
      <button class="sm ghost" id="lfDelBtn" title="删除选中的常用筛选" onclick="delSavedFilter()" ${savedFilters().some(x=>x.name===S.cache.listFilterName)?'':'disabled'}>✕</button>
      <button class="sm" onclick="openSaveFilter()">保存筛选</button>
      <button class="sm" onclick="openColPicker()">列</button>
      <button class="sm" onclick="exportCsv()">导出 CSV</button>
      ${hasPerm('cust.create')?`<button class="sm" onclick="askImport()">批量导入</button>`:''}
      <button class="sm ghost" onclick="resetFilter()">清空筛选</button>
      <span class="hint" id="listHint" style="margin-left:auto"></span>
    </div></div><div id="listBody" class="card">${loadingBox()}</div>`;
  // 负责人 / 方案 / 深化三个下拉的人员列表（在职、有账号），选中值保留
  api('/assignees').then(a => { S.cache.assignees = a.rows || []; const f2 = S.cache.listFilter || {};
    const fill = (id, key, label) => { const el = $('#' + id); if(!el) return; el.innerHTML = `<option value="">全部${label}</option>` + (S.cache.assignees).map(u => `<option value="${u.id}" ${String(f2[key] || '') === String(u.id) ? 'selected' : ''}>${esc(u.name)}</option>`).join(''); };
    fill('lfOwner', 'owner', '负责人'); fill('lfScheme', 'scheme', '方案'); fill('lfDetail', 'detail', '深化'); }).catch(() => {});
  const r = await api('/customers?'+qs);
  const rows = r.rows; LAST_ROWS = rows;
  const hint = $('#listHint'); if(hint) hint.textContent = `当前 ${rows.length} 条`;
  $('#listBody').innerHTML = `<h3><b style="color:var(--fg)">${rows.length}</b> 个客户
    <span style="color:var(--line);margin:0 4px">|</span>报价 <b style="color:var(--fg)">¥${money(r.sum.quote)}</b>
    <span style="color:var(--line);margin:0 4px">|</span>已收 <b style="color:var(--acc)">¥${money(r.sum.paid)}</b></h3>
  <table class="mob"><thead><tr><th>客户</th>${LIST_COLS.map(c=>`<th data-l="${c}">${c}</th>`).join('')}</tr></thead><tbody>
  ${rows.map(c=>{const od=c.next_follow_at&&dt(c.next_follow_at)<new Date().toISOString().slice(0,10);
    return `<tr onclick="openCust(${c.id})" style="--sc:${stageHex(c.stage)};cursor:pointer">
    <td class="t" data-l="客户"><b>${esc(c.name)}</b>
      <span class="sub">${esc(c.phone||'')}${c.address?' · '+esc(c.address):''}</span>
      <span class="sub">${[esc(c.owner_name||'未分配'), moneyOr(c.quote_amount), '跟进 '+(dt(c.last_follow_at)||'—')].filter(Boolean).join(' · ')}</span></td>
    <td class="hm" data-l="小区/户型">${esc(c.community||'—')}${c.house_type?' · '+esc(c.house_type):''}${c.area?' · '+esc(c.area)+'㎡':''}</td>
    <td class="hm" data-l="渠道"><span class="chan">${esc(c.channel||'—')}</span></td>
    <td data-l="阶段"><span class="tag ${stageCls(c.stage)}">${esc(c.stage)}</span></td>
    <td class="hm" data-l="方案">${c.scheme_name ? person(c.scheme_name, 22, c.scheme_avatar) : '<span class="hint">—</span>'}</td>
    <td class="hm" data-l="深化">${c.detail_name ? person(c.detail_name, 22, c.detail_avatar) : '<span class="hint">—</span>'}</td>
    <td class="hm" data-l="意向">${c.grade?`<span class="grade ${esc(c.grade)}">${esc(c.grade)}</span>`:'<span class="hint">—</span>'}</td>
    <td class="hm" data-l="负责人">${person(c.owner_name||'未分配', 22, c.owner_avatar)}</td>
    <td class="hm" data-l="报价">${moneyOr(c.quote_amount) ? '¥'+money(c.quote_amount) : '<span class="hint">—</span>'}</td>
    <td class="hm" data-l="下次跟进" ${od?'style="color:var(--bad);font-weight:600"':''}>${c.next_follow_at?(od?'逾期 ':'')+dt(c.next_follow_at):'—'}</td></tr>`;}).join('')}
  </tbody></table>
  ${rows.length?'':emptyBox('没有符合条件的客户')}`;
  applyColVis();
}
function resetFilter(){ S.cache.listFilter = {}; S.cache.listFilterName = ''; if(S.tab==='list') viewList($('#view')); }

async function viewWarn(v){
  v.innerHTML=loadingBox();
  let res;
  try{ res = await api('/reservoir'); }
  catch(e){ v.innerHTML=`<div class="err">加载失败：${esc(e.message)}</div>`; return; }
  S.cache.resRows = res.rows;
  S.cache.resLoad = res.load || [];
  S.cache.resHot = res.hotDays || 14;
  const wd = res.warnDays || 6;
  const due = res.due || [];
  const h = phead('待跟进 / 蓄水池', `${wd} 天不跟进自动进蓄水池，谁都能认领`,
    (hasPerm('cust.pool')||hasPerm('cust.assign'))?`<button class="sm" onclick="runPools()">立即跑一次流转规则</button>`:'') + `
  <div class="card"><h3>快进蓄水池 · ${due.length}
    <span class="hint" style="font-weight:400">${wd} 天没跟进就自动进蓄水池，赶紧跟一下</span></h3>
    ${due.length?`<table class="mob"><thead><tr><th>客户</th><th>负责人</th><th>已空闲</th><th>操作</th></tr></thead><tbody>
    ${due.map(c=>`<tr style="--sc:#d97706"><td class="t" data-l="客户"><b>${esc(c.name)}</b>
        <span class="sub">${[esc(c.community||''), esc(c.stage||''), esc(c.owner_name||'未分配')].filter(Boolean).join(' · ')}</span></td>
      <td class="hm" data-l="负责人">${person(c.owner_name||'未分配', 22, c.owner_avatar)}</td>
      <td class="hm" data-l="已空闲"><b style="${c.idle_days>=wd-1?'color:var(--bad)':''}">${c.idle_days||0}</b> 天 / ${wd} 天</td>
      <td class="hm" data-l="操作"><button class="sm pri" onclick="openCust(${c.id})">去跟进</button></td></tr>`).join('')}</tbody></table>`
    :emptyBox('没有快到期要进蓄水池的客户')}
  </div>
  <div class="card"><h3>蓄水池 · ${res.rows.length}
    <span class="hint" style="font-weight:400">${res.canClaim?'看到好客户可以直接认领，先到先得':'当前角色只看不能领（需老板开「认领蓄水池客户」权限）'}</span></h3>
    ${res.rows.length?`<table class="mob"><thead><tr><th>客户</th><th>空闲</th><th>原负责人</th><th>报价</th><th>操作</th></tr></thead><tbody>
    ${res.rows.map(c=>{
      const hot = (c.idle_days||0) >= (S.cache.resHot||14);
      return `<tr style="--sc:#2f6bff"><td class="t" data-l="客户"><b class="pool-name" onclick="openCust(${c.id})" style="cursor:pointer">${esc(c.name)}</b>
        <span class="sub hm">${esc(c.community||'')}${c.house_type?' · '+esc(c.house_type):''}${c.grade?' · 意向'+esc(c.grade):''} · 空闲 ${c.idle_days||0} 天${hot?'（很久没人管）':''}</span>
        <span class="sub">${[esc(c.channel||'渠道未填'), esc(c.owner_name||'原未分配'), moneyOr(c.quote_amount)].filter(Boolean).join(' · ')}</span></td>
      <td class="hm" data-l="空闲"><b style="${hot?'color:var(--bad)':''}">${c.idle_days||0}</b> 天</td>
      <td class="hm" data-l="原负责人">${esc(c.owner_name||'—')}</td><td class="hm" data-l="报价">${moneyOr(c.quote_amount) ? '¥'+money(c.quote_amount) : '<span class="hint">—</span>'}</td>
      <td class="hm" data-l="操作"><span style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">
        ${res.canClaim?`<button class="sm pri" onclick="poolAct(${c.id},'claim')">认领给我</button>`:''}
        ${hasPerm('cust.assign')?`<button class="sm" onclick="askPoolAssign(${c.id})">分配给…</button>`:''}
        ${hasPerm('cust.pool')?`<button class="sm" onclick="askPoolTag(${c.id},'normal')">回正常</button>
        <button class="sm danger" onclick="askPoolTag(${c.id},'invalid')">判无效</button>`:''}
      </span></td></tr>`;}).join('')}</tbody></table>`
    :emptyBox('蓄水池是空的')}
  </div>`;
  v.innerHTML = h;
  if (typeof renderTasksSection === 'function') { const taskBox = document.createElement('div'); v.appendChild(taskBox); renderTasksSection(taskBox); }
}

function donutPool(items, total){
  const R1 = 46, C1 = 2*Math.PI*R1;
  return `<div class="donuts">${items.map(([n,col,label,sub])=>{
    const p = total? Math.max(0, Math.min(100, Math.round(n/total*1000)/10)) : 0;
    const len = Math.round(C1*p/100*100)/100;
    return `<div class="donut"><div class="dwrap"><svg viewBox="0 0 112 112" aria-hidden="true">
      <circle class="dtrack" cx="56" cy="56" r="${R1}"></circle>
      ${len>0?`<circle class="dval" cx="56" cy="56" r="${R1}" stroke="${col}" stroke-dasharray="${len} ${Math.round((C1-len)*100)/100}"></circle>`:''}
    </svg><div class="dc"><b style="color:${col}">${n}</b><span>${p}%</span></div></div>
    <div class="ds"><b style="color:var(--fg)">${label}</b> · ${sub}</div></div>`;}).join('')}</div>`;
}

async function viewStats(v){
  const f = S.cache.statFilter || (S.cache.statFilter={range:'this_month'});
  const qs = new URLSearchParams(Object.entries(f).filter(([,x])=>x)).toString();
  const PRESETS = [['7d','近7天'],['30d','近30天'],['90d','近90天'],['this_month','本月'],['last_month','上月'],['this_quarter','本季度'],['this_year','今年'],['','全部']];
  const custom = !!(f.from || f.to);                 // 手填了起止日期 = 自定义区间，预设按钮一律不高亮
  const activeKey = custom ? '__custom' : (f.range || '');
  v.innerHTML=phead('统计') + `<div class="card" style="padding-bottom:14px">
    <div class="seg">${PRESETS.map(([k,t])=>`<button class="${activeKey===k?'pri':''}" onclick="setRange('${k}')">${t}</button>`).join('')}</div>
    <div class="rangebar${custom?' on':''}"><span class="rb-k">自定义</span> <input type="date" value="${f.from||''}" onchange="setSF('from',this.value)"> 至
      <input type="date" value="${f.to||''}" onchange="setSF('to',this.value)"></div>
  </div><div id="statBody">${loadingBox()}</div>`;
  let s;
  try{ s = await api('/stats?'+qs); }catch(e){ $('#statBody').innerHTML=`<div class="err">加载失败：${esc(e.message)}</div>`; return; }

  const c = s.conv || {n:0,touch:0,quote:0,dep:0,win:0,touchRate:0,quoteRate:0,depRate:0,winRate:0,winRateValid:0,valid:0};
  const up = (cur,prev)=>{ if(prev===undefined||prev===null||!prev) return ''; const d=Math.round((cur-prev)/prev*1000)/10;
    return `<span class="delta ${d>=0?'up':'down'}">${d>=0?'▲':'▼'} ${Math.abs(d)}%</span>`; };
  const pctTxt = (a,b)=> b? `${Math.round(a/b*1000)/10}%` : '—';

  /* 环形比例：SVG 描边环形，百分比写在圆心 */
  const R1 = 46, C1 = 2*Math.PI*R1;
  const ring = (pct, color, big, sub) => {
    const p = Math.max(0, Math.min(100, Number(pct)||0));
    const len = Math.round(C1 * p / 100 * 100)/100;
    return `<div class="dwrap"><svg viewBox="0 0 112 112" aria-hidden="true">
      <circle class="dtrack" cx="56" cy="56" r="${R1}"></circle>
      <circle class="dval" cx="56" cy="56" r="${R1}" stroke="${color}" stroke-dasharray="${len} ${Math.round((C1-len)*100)/100}"></circle>
    </svg><div class="dc"><b style="color:${color}">${big}</b><span>${sub}</span></div></div>`;
  };
  const donut = (pct, color, label, sub, big) => `<div class="donut">${ring(pct, color, big, label)}<div class="ds">${sub}</div></div>`;

  /* 阶段漏斗（人工 + 比例）*/
  const maxN = Math.max(1, ...s.funnel.map(x=>x.n));
  const funnelRow = (label, n, prevN, color, mx = maxN) => `<div class="frow"><span class="fl"><i style="background:${color}"></i>${label}</span>
      <div class="fbar"><div style="width:${Math.round(n/mx*100)}%;background:${color}"></div></div>
      <span class="fn">${n}</span></div>
      ${prevN?`<div class="hint" style="margin:-4px 0 6px 94px;font-size:11.5px">本步转化 <b style="color:${color}">${pctTxt(n,prevN)}</b></div>`:''}`;
  /* 九段漏斗按负责人筛选：只在前端切数据，不重复请求 */
  const fnStages = s.stages, fnByOwner = s.funnelByOwner || [];
  S.renderFunnel = (val) => {
    const box = $('#fnBody'); if(!box) return;
    let f = s.funnel;
    if(val){ const o = fnByOwner.find(x=>(x.owner_id==null?'null':String(x.owner_id))===String(val)); if(o) f = o.funnel; }
    const mx = Math.max(1, ...f.map(x=>x.n));
    box.innerHTML = fnStages.map((st,i)=>{ const n=(f.find(x=>x.stage===st)||{}).n||0; const pv=i?((f.find(x=>x.stage===fnStages[i-1])||{}).n||0):0; return funnelRow(st, n, pv, stageHex(st), mx); }).join('');
  };
  window.renderFunnel = S.renderFunnel;

  const people = (s.people||[]).slice().sort((a,b)=> (b.win-a.win) || (b.n-a.n));
  const maxDeal = Math.max(1, ...people.map(p=>p.deal||0));
  const hasDeal = people.some(p => (p.deal||0) > 0);   // 全部成交金额为零时不渲染排名（避免出现 ¥0 的虚假排行）

  /* 设计 / 交付 / 售后分析：横向条 + 一行汇总（数据来自 /stats 的 design / delivery / issues） */
  const D = s.design || {}, DL = s.delivery || {}, IS = s.issues || {};
  const ST = { todo:'待接单', accepted:'已接单', in_progress:'进行中', revision:'修改中', confirm_pending:'待确认', confirmed:'已确认', done:'已完成', open:'处理中', pending:'待派单', review:'待复核', closed:'已关闭' };
  const bars = (rows, color, nameOf) => { const mx = Math.max(1, ...(rows||[]).map(r => r.n)); return (rows||[]).length ? rows.map(r => `<div class="frow"><span class="fl"><i style="background:${color}"></i>${esc(nameOf(r))}</span>
      <div class="fbar"><div style="width:${Math.round((r.n||0)/mx*100)}%;background:${color}"></div></div><span class="fn">${r.n||0}</span></div>`).join('') : '<p class="hint">区间内暂无数据</p>'; };
  const sumN = a => (a||[]).reduce((x, r) => x + (r.n||0), 0);
  const designHtml = bars(D.by_status, C.violet, r => ST[r.status]||r.status)
    + `<p class="hint" style="margin:10px 0 0">超期任务 <b style="color:${D.overdue?C.bad:'var(--mut)'}">${D.overdue||0}</b> · 平均出图周期 ${D.avg_days==null?'—':D.avg_days+' 天'} · 区间内完成量房 ${D.visits_done||0} 次</p>`;
  const deliveryHtml = bars(DL.by_stage, C.pri, r => r.stage)
    + `<p class="hint" style="margin:10px 0 0">逾期项目 <b style="color:${DL.overdue?C.bad:'var(--mut)'}">${DL.overdue||0}</b> · 区间内安装 ${sumN(DL.install_month)} 次 · 验收 ${sumN(DL.accept_month)} 次</p>`;
  const issueHtml = bars(IS.by_type, C.warn, r => r.type)
    + `<p class="hint" style="margin:10px 0 0">未关闭 <b>${IS.open||0}</b> · 平均处理 ${IS.avg_days==null?'—':IS.avg_days+' 天'}</p>`;
  $('#statBody').innerHTML = `
  <div class="rangebar" style="margin:0 0 12px">统计区间：<b>${esc(s.range.label)}</b>${s.range.from?` <span class="hint">${s.range.from} ~ ${s.range.to}</span>`:' <span class="hint">不限时间</span>'}
    <span class="hint">· 口径：客户类指标按录入日期；有生效合同时另给「按合同签订日期」的成交</span>
    <span class="hint">· 上一周期成交 ¥${money(s.prev.deal)}／${s.prev.n} 户 · 去年同期 ¥${money(s.yoy.deal)}／${s.yoy.n} 户</span></div>

  <div class="kpis">
    ${kpiCard(s.amt.n, '客户数', KIC.users, C.pri, C.priSoft)}
    ${kpiCard('¥'+money(s.amt.quote), '报价', KIC.quote, C.violet, C.violetSoft)}
    ${kpiCard('¥'+money(s.amt.deal), '成交', KIC.deal, C.ok, C.okSoft)}
    ${kpiCard('¥'+money(s.amt.paid), '已收款', KIC.cash, C.warn, C.warnSoft)}
    ${s.contracts && s.contracts.n ? kpiCard('¥'+money(s.contracts.deal), `成交（按合同签订）· ${s.contracts.n} 份`, KIC.deal, C.pri, C.priSoft) : ''}
  </div>
  ${s.cash ? `<p class="hint" style="margin:-10px 0 16px">区间内实际回款 <b>¥${money(s.cash.paid_in_range)}</b> · 退款 ¥${money(s.cash.refund_in_range)} · 净回款 <b>¥${money(s.cash.net)}</b>（按收款 / 退款实际日期）</p>` : ''}
  ${s.contracts && s.contracts.n ? `<p class="hint" style="margin:-4px 0 16px">按合同签订日期：${(s.contracts.by_month||[]).map(x=>`${esc(x.ym)} ¥${money(x.deal)}／${x.n} 份`).join(' · ')}</p>` : ''}
  <p class="hint" style="margin:-4px 0 16px">成交金额环比：${up(s.amt.deal, s.prev.deal)||'<span class="hint">上一周期没有成交，无法对比</span>'}
    ${s.yoy&&s.yoy.from?` · 同比（${s.yoy.from} ~ ${s.yoy.to}）：${up(s.amt.deal, s.yoy.deal)||'<span class="hint">去年同期没有成交</span>'}`:''}</p>

  <div class="card"><h3>整体转化 <span class="hint" style="font-weight:400">意向、定金、成交各占新增客户的比例</span></h3>
    <div class="donuts">
      ${donut(c.intentRate, C.pri, '意向率', `意向客户 <em>${c.intent}</em> / ${c.n} 户新增`, pctTxt(c.intent, c.n))}
      ${donut(c.depRate, C.warn, '定金率', `已交定金 <em>${c.dep}</em> / ${c.n} 户新增`, pctTxt(c.dep, c.n))}
      ${donut(c.winRate, C.ok, '成交率', `成交 <em>${c.win}</em> / ${c.n} 户新增`, pctTxt(c.win, c.n))}
    </div>
    <p class="hint" style="margin:12px 0 0">净成交率（剔除无效客户）<b>${c.winRateValid}%</b> · 有效客户 ${c.valid} 户 · 无效 ${Math.max(0,c.n-c.valid)} 户 · 定金 → 成交 <b>${pctTxt(c.win,c.dep)}</b> · 报价 → 成交 <b>${pctTxt(c.win,c.quote)}</b></p>
  </div>

  <div class="card"><h3>关键四步 <span class="hint" style="font-weight:400">每步之间掉了多少人</span></h3>
    <div class="stats-steps">
      ${[['录入', c.n, C.pri], ['跟进', c.touch, C.pri], ['报价', c.quote, C.violet], ['成交', c.win, C.ok]].map(([t,n,col],i,arr)=>
        `<div class="st"><div class="dot" style="background:${col}">${n}</div><div class="nlab">${t}${i?`<b>${pctTxt(n, arr[i-1][1])}</b>`:'<b>&nbsp;</b>'}</div></div>`).join('')}
    </div>
  </div>

  <div class="card"><h3>每个负责人的转换率 <span class="hint" style="font-weight:400">录入 → 到报价 → 到定金 → 成交（含转化率与收款）</span></h3>
  ${people.length?`<table class="mob"><thead><tr><th>负责人</th><th>录入</th><th>到报价</th><th>到定金</th><th>成交</th><th>成交率</th><th>净成交率</th><th>成交额</th><th>已收</th><th>收款进度</th><th>无效</th><th>进场</th></tr></thead><tbody>
    ${people.map(p=>`<tr style="--sc:#0c9d3f"><td class="t" data-l="负责人"><b>${esc(p.name||'未分配')}${p.deleted?' <span class="hint" style="color:var(--mut)">已离职</span>':''}</b><span class="sub hm">成交率 ${p.winRate}%</span></td>
      <td data-l="录入">${p.n}</td>
      <td data-l="到报价">${p.quote} <span class="hint">${p.quoteRate}%</span></td>
      <td data-l="到定金">${p.dep} <span class="hint">${p.depRate}%</span></td>
      <td data-l="成交">${p.win}</td>
      <td data-l="成交率" class="hm"><b style="color:#0c9d3f">${p.winRate}%</b> <span class="hint">${p.win}/${p.n}</span></td>
      <td data-l="净成交率">${p.winRateValid}%</td>
      <td data-l="成交额">¥${money(p.deal)}</td>
      <td data-l="已收">¥${money(p.paid)}</td>
      <td data-l="收款进度"><div style="display:flex;align-items:center;gap:6px"><div class="hbar" style="flex:1"><div style="width:${Math.min(100,p.collectRate)}%;background:${p.collectRate>=99?C.ok:'#f0a020'}"></div></div><span class="hint">${p.collectRate}%</span></div>
        ${p.unpaid?`<span class="sub">未收 ¥${money(p.unpaid)}</span>`:''}</td>
      <td data-l="无效">${p.void?`<span style="color:var(--bad)">${p.void}</span>`:'0'}</td>
      <td data-l="进场">${p.deliv||0} 次</td></tr>`).join('')}
  </tbody></table>
  <p class="hint" style="margin:10px 0 0">成交率＝成交 / 录入（含无效客户）；净成交率＝成交 / 剔除无效后的客户数，更能看出业务员真实水平。</p>`:emptyBox('这个时间段内还没有个人数据')}</div>

  <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:16px;margin:0 0 16px">
    <div class="card" style="margin:0"><h3>设计分析 <span class="hint" style="font-weight:400">任务状态 · 超期 · 出图周期</span></h3>${designHtml}</div>
    <div class="card" style="margin:0"><h3>交付分析 <span class="hint" style="font-weight:400">进行中项目 · 逾期 · 安装 / 验收</span></h3>${deliveryHtml}</div>
    <div class="card" style="margin:0"><h3>售后分析 <span class="hint" style="font-weight:400">未关闭 · 原因分布 · 处理时长</span></h3>${issueHtml}</div>
  </div>

  <div class="two">
    <div class="card"><h3>成交额排行 <span class="hint" style="font-weight:400">谁撑起了这个月的业绩</span></h3>
    ${hasDeal?people.map((p,i)=>`<div class="prank"><span class="rk">${i+1}</span><span class="nm">${esc(p.name||'未分配')}</span>
      <div class="pb"><div style="width:${Math.max(2,Math.round((p.deal||0)/maxDeal*100))}%;background:${i===0?C.ok:C.pri}"></div></div>
      <span class="pv">¥${money(p.deal)}</span><span class="pc">${p.win} 单</span></div>`).join(''):emptyBox('所选区间内还没有成交金额')}</div>

    <div class="card"><h3>九段漏斗 <span class="hint" style="font-weight:400">累计到达该阶段及以上的人数 · 括号内是相对上一步的转化</span></h3>
    ${(s.funnelByOwner||[]).length?`<div style="margin-bottom:12px;max-width:340px">
      <select id="fnOwner" onchange="renderFunnel(this.value)" style="width:100%">
        <option value="">全部负责人（团队）</option>
        ${s.funnelByOwner.map(o=>`<option value="${o.owner_id==null?'null':o.owner_id}">${esc(o.name)} · ${o.funnel[s.stages.length-1].n} 人</option>`).join('')}
      </select>
    </div>`:''}
    <div id="fnBody">${s.stages.map((st,i)=>{const n=(s.funnel.find(x=>x.stage===st)||{}).n||0;
      const pv=i?((s.funnel.find(x=>x.stage===s.stages[i-1])||{}).n||0):0;
      return funnelRow(st, n, pv, stageHex(st));}).join('')}</div></div>
  </div>

  <div class="card"><h3>渠道转化率 <span class="hint" style="font-weight:400">哪个渠道来的人最能成单</span></h3>
  ${s.chans.length?`<table class="mob"><thead><tr><th>渠道</th><th>录入</th><th>到报价</th><th>成交</th><th>成交额</th><th>成交率</th></tr></thead><tbody>
    ${s.chans.map(x=>`<tr style="--sc:#2f6bff"><td class="t" data-l="渠道"><b>${esc(x.ch)}</b><span class="sub hm">成交率 ${x.winRate}%</span></td>
      <td data-l="录入">${x.n}</td><td data-l="到报价">${x.quote} <span class="hint">${x.quoteRate}%</span></td>
      <td data-l="成交">${x.win}</td><td data-l="成交额">¥${money(x.deal)}</td>
      <td data-l="成交率" class="hm"><div style="display:flex;align-items:center;gap:6px"><div class="hbar" style="flex:1"><div style="width:${Math.min(100,x.winRate)}%;background:#0c9d3f"></div></div><b>${x.winRate}%</b></div></td></tr>`).join('')}
  </tbody></table>`:emptyBox('这个时间段内还没有渠道数据')}</div>
  ${(typeof renderChannelsSection === 'function') ? renderChannelsSection() : ''}

  <div class="two">
    <div class="card"><h3>走势 <span class="hint" style="font-weight:400">${s.trend.length&&s.trend[0].k.length===10?'按天':'按月'} · 蓝=录入 绿=成交</span></h3>
    ${s.trend.length?`<div class="trend">${(()=>{const mx=Math.max(1,...s.trend.map(t=>t.n));
      return s.trend.slice(-24).map(t=>`<div class="tb" title="${t.k} 录入${t.n} 成交${t.win}">
        <div class="bars"><div class="bar" style="height:${Math.max(3,Math.round(t.n/mx*80))}px"></div>
        <div class="bar win" style="height:${Math.max(1,Math.round(t.win/mx*80))}px"></div></div>
        <i>${t.k.length===10?t.k.slice(5):t.k.slice(2)}</i></div>`).join('');})()}</div>`:emptyBox('这个时间段内没有数据')}</div>

    <div class="card"><h3>同期群转化 <span class="hint" style="font-weight:400">按录入月份，达到过该段才算</span></h3>
    ${s.cohort.length?`<table><thead><tr><th>月份</th><th>新增</th><th>意向+</th><th>报价+</th><th>定金+</th><th>成交+</th></tr></thead><tbody>
    ${s.cohort.map(x=>`<tr><td>${x.ym}</td><td>${x.n}</td>
      ${[x.r2,x.r3,x.r4,x.r6].map(v=>`<td style="white-space:nowrap">${v}
        <span class="hint" style="margin-left:4px">${Math.round(v/x.n*100)}%</span></td>`).join('')}</tr>`).join('')}
    </tbody></table>`:emptyBox('这个时间段内还没有数据')}</div>
  </div>

  <div class="two" style="margin-top:14px">
    <div class="card"><h3>按负责人金额</h3>
    <table><thead><tr><th>负责人</th><th>客户</th><th>报价</th><th>成交</th><th>已收</th></tr></thead><tbody>
    ${s.byOwner.slice().sort((a,b)=>b.deal-a.deal).map((o,i)=>`<tr><td>${i===0?'🥇 ':i===1?'🥈 ':i===2?'🥉 ':''}${esc(o.name||'未分配')}</td><td>${o.n}</td><td>¥${money(o.quote)}</td><td>¥${money(o.deal)}</td><td>¥${money(o.paid)}</td></tr>`).join('')}
    </tbody></table></div>

    <div class="card"><h3>风险提示 <span class="hint" style="font-weight:400">客户都压在哪些池子里</span></h3>
    ${donutPool([
      [s.warn.due||0, C.warn, '即将逾期', '该跟进了'],
      [s.warn.pending||0, '#c2410c', '待跟进', '放着没动'],
      [s.warn.reservoir||0, C.violet, '蓄水池', '在公海里'],
      [Math.max(0,(c.n||0)-(s.warn.due||0)-(s.warn.pending||0)-(s.warn.reservoir||0)), C.ok, '正常在跟', '健康客户'],
    ], c.n)}
    </div>
  </div>`;
}

async function viewAdmin(v){
  v.innerHTML = loadingBox();
  const canUser = hasPerm('user.manage'), canRole = hasPerm('role.manage'), canLog = hasPerm('audit.view');
  const [u, a, tr, emp] = await Promise.all([
    canUser ? api('/users') : Promise.resolve({ rows: [] }),
    canLog ? api('/audit') : Promise.resolve({ rows: [], total: 0, actions: [], actors: [] }),
    api('/trash').catch(() => ({ rows: [], total: 0, batches: [], days: 30, live: {} })),
    canUser ? api('/employees') : Promise.resolve({ rows: [] })
  ]);
  S.cache.employees = emp.rows || [];
  let st = {};
  if (canUser || canRole) { try { st = (await api('/settings')).rows || {}; } catch (e) { } }
  S.cache.admUsers = u.rows || [];
  S.cache.trash = tr;
  S.logF = S.logF || {};
  const brand = S.brand || { name: 'keflow', sub: '客户全流程', login_sub: '', color: 'blue', logo: '' };
  S.cache.color = brand.color || 'blue'; S.cache.logo = undefined;
  const HEX = { blue: C.pri, green: C.ok, purple: '#7c3aed', red: '#d92d20', black: '#1f2937' };
  const CNAME = { blue: '蓝', green: '绿', purple: '紫', red: '红', black: '黑' };
  const logoMark = brand.logo ? `<img src="${brand.logo}" alt="">` : `<svg viewBox="0 0 24 24">${CUBE_SVG}</svg>`;
  const isBoss = S.me.role === 'owner' || S.me.role === 'admin';

  const brandCard = (S.me.role === 'admin') ? `<div class="card"><h3>门店外观 <span class="hint" style="font-weight:400">店名、主题色、Logo 改完全店生效</span></h3>
  <label>店名</label><input id="bdName" value="${esc(brand.name)}" maxlength="20">
  <div class="row"><div><label>侧栏小字</label><input id="bdSub" value="${esc(brand.sub || '')}" maxlength="20"></div>
  <div><label>登录页介绍</label><input id="bdLogin" value="${esc(brand.login_sub || '')}" maxlength="60"></div></div>
  <label>主题色</label>
  <div class="swatches">${Object.keys(HEX).map(k => `<button class="swatch ${brand.color === k ? 'on' : ''}" data-c="${k}" style="background:${HEX[k]}" title="${CNAME[k]}" onclick="pickColor('${k}')"></button>`).join('')}</div>
  <label>店铺 Logo</label>
  <div class="logoPick"><div class="pvw" id="bdPvw">${logoMark}</div>
  <button class="sm ghost" onclick="$('#bdLogo').click()">上传图片</button>
  <button class="sm ghost" onclick="clearLogo()">恢复默认图标</button>
  <input id="bdLogo" type="file" accept="image/*" style="display:none" onchange="pickLogo(this)"></div>
  <div style="margin-top:14px"><button class="sm pri" onclick="saveBrand()">保存门店外观</button></div></div>` : '';

  const people = canUser ? `<div class="card"><h3>人员 <span class="hint" style="font-weight:400">${(u.rows || []).length} 个账号</span></h3>
  <table class="mob"><thead><tr><th>账号</th><th>角色</th><th>名下</th><th>最近登录</th><th>状态</th><th>操作</th></tr></thead><tbody>
  ${(u.rows || []).filter(x => x.username !== 'admin').map(x => {
    const mine = x.id === S.me.id;
    const can = !mine && ((S.roles[x.role] && ({ sales: 1, manager: 2, owner: 3, admin: 4 })[x.role] || 2) < (S.myrank || 0));
    return `<tr style="--sc:${x.active ? 'var(--acc)' : '#c9cdd4'}">
    <td class="t" data-l="账号"><span class="psn">${avatar(x.name,26,x.avatar)}<span style="display:flex;flex-direction:column;line-height:1.25"><b>${esc(x.name)}</b><span class="sub">${esc(x.username)}</span></span></span></td>
    <td data-l="角色">${esc(S.roles[x.role] || x.role)}</td>
    <td data-l="名下">${x.cust_n || 0} 户</td>
    <td data-l="最近登录" class="hint">${x.last_login ? esc(x.last_login.slice(5, 16).replace('T', ' ')) : '从未'}</td>
    <td data-l="状态">${x.active ? '正常' : '<span style="color:var(--bad)">已停用</span>'}${x.must_change ? ' · 待改密' : ''}${mine ? ' · 我' : ''}</td>
    <td data-l="操作">${can ? `<span style="display:flex;gap:6px;flex-wrap:wrap">
      <button class="sm" onclick="askEditUser(${x.id},'${esc(x.username)}','${esc(x.name)}','${esc(x.role)}')">编辑</button>
      <button class="sm" onclick="askResetPw(${x.id},'${esc(x.username)}')">改密码</button>
      <button class="sm" onclick="askToggleUser(${x.id},${x.active ? 1 : 0},'${esc(x.username)}',${x.cust_n || 0})">${x.active ? '停用' : '启用'}</button>
      <button class="sm danger" onclick="askDelUser(${x.id},'${esc(x.username)}',${x.cust_n || 0})">删除</button></span>` : '<span class="hint">—</span>'}</td></tr>`;
  }).join('')}</tbody></table>
  <div style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap"><button class="sm pri" onclick="askAddUser()">增加员工</button>
  <button class="sm" onclick="askPassword(false)">改我的密码</button></div></div>` : '';

  const roleCard = canRole ? `<div class="card"><h3>角色与权限 <span class="hint" style="font-weight:400">老板固定全部权限；其他角色都可以点「分配权限」改</span></h3>
  <table class="mob"><thead><tr><th>角色</th><th>权限</th><th>类型</th><th>操作</th></tr></thead><tbody>
  ${(S.rolesMeta || []).map(r => `<tr><td data-l="角色"><b>${esc(r.name)}</b><span class="sub">${esc(r.key)}</span></td>
    <td data-l="权限">${r.nperm || 0}/${(S.permDef || []).length || 0} 项${r.locked ? ' <span class="hint">全开</span>' : ''}</td>
    <td data-l="类型">${r.builtin ? '内置' : '<span style="color:var(--acc)">自定义</span>'}</td>
    <td data-l="操作">${r.locked ? '<span class="hint">—</span>' : `<span style="display:flex;gap:6px;flex-wrap:wrap">
      <button class="sm" onclick="askPermRole('${r.key}')">分配权限</button>
      ${r.builtin ? '' : `<button class="sm danger" onclick="delRole('${r.key}','${esc(r.name)}')">删除</button>`}</span>`}</td></tr>`).join('')}
  </tbody></table>
  <div style="margin-top:14px"><button class="sm pri" onclick="askAddRole()">新增角色</button>
  <span class="hint" style="margin-left:8px">例如「交付交付」「设计师」「实习销售」</span></div></div>` : '';

  const rulesCard = (canUser || canRole) ? `<div class="card"><h3>规则 <span class="hint" style="font-weight:400">销售目标 · 蓄水池 · 渠道字典</span></h3>
  <div class="row"><div><label>本月销售目标（元）</label><input id="setGoal" type="number" inputmode="decimal" placeholder="如 300000"></div>
  <div><label>几天不跟进自动进蓄水池</label><input id="setWarn" type="number" min="1" max="60"></div>
  <div><label>蓄水池空闲多少天标红</label><input id="setRec" type="number" min="1" max="120"></div>
  <div><label>每人最多持有多少户（0=不限）</label><input id="setCap" type="number" min="0" max="999"></div></div>
  <label>渠道字典（一行一个，新增客户和筛选都用它）</label>
  <textarea id="setCh" rows="4" placeholder="验房渠道&#10;小区渠道">${esc((S.channels || []).join('\n'))}</textarea>
  <div style="margin-top:14px"><button class="sm pri" onclick="saveSettings()">保存规则</button></div></div>` : '';

  const isAdminAcc = S.me.role === 'admin';
const dataCard = (canUser || isAdminAcc) ? `<div class="card"><h3>数据导出与备份 <span class="hint" style="font-weight:400">Excel 可直接打开；备份每天 09:10 自动做一份</span></h3>
  <div style="display:flex;gap:8px;flex-wrap:wrap">
    <button class="sm" onclick="dlExport('customers')">导出客户清单</button>
    <button class="sm" onclick="dlExport('followups')">导出跟进记录</button>
    <button class="sm" onclick="dlExport('payments')">导出收款记录</button>
    <button class="sm" onclick="dlExport('deliveries')">导出交付进场</button>
  </div>
${isAdminAcc ? `<div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap;align-items:center">
    <button class="sm pri" onclick="dlBackup()">下载最新备份</button>
    <button class="sm ghost" onclick="doBackup()">立即备份一份</button>
    <span class="hint" id="bkInfo"></span>
</div>` : ''}</div>` : '';
  const dangerCard = isAdminAcc ? `<div class="card" style="border-color:#f3c6c2"><h3 style="color:var(--bad)">危险操作 <span class="hint" style="font-weight:400">仅系统管理员</span></h3>
    <div class="danger-zone"><div><b>清空全部数据</b><span>交店前把演示/模拟数据清干净。账号、店名和规则保留；客户、跟进、收款、交付项目全部进回收站，30 天内可整批恢复；旧备份一并清掉。</span></div>
    <button class="sm danger" onclick="askWipe()">清空全部数据</button></div></div>` : '';

  const trashRows = (tr.rows || []).map(r => `<tr>
    <td class="t" data-l="客户"><b>${esc(r.name)}</b><span class="sub">${esc(r.community || '')}${r.code ? ' · ' + esc(r.code) : ''}</span></td>
    <td data-l="阶段">${esc(r.stage || '')}</td>
    <td data-l="谁删的" class="hint">${esc(r.del_by || '')}${r.del_batch ? ' · 整批' : ''}</td>
    <td data-l="删除时间" class="hint">${esc((r.deleted_at || '').slice(5, 16).replace('T', ' '))}</td>
    <td data-l="还能放">${r.days_left} 天</td>
    <td data-l="操作"><span style="display:flex;gap:6px;flex-wrap:wrap">
      <button class="sm" onclick="trashRestore(${r.id})">恢复</button>
      <button class="sm danger" onclick="trashPurge(${r.id})">彻底删除</button></span></td></tr>`).join('');
  const batchBar = (tr.batches || []).map(b => `<div style="display:flex;align-items:center;gap:10px;justify-content:space-between;flex-wrap:wrap;padding:8px 10px;border:1px dashed var(--line);border-radius:8px;margin-bottom:8px">
    <span style="font-size:12.5px">整批清空 · ${b.n} 户 · ${esc((b.at || '').slice(5, 16).replace('T', ' '))} · ${esc(b.by || '')}</span>
    <span style="display:flex;gap:6px"><button class="sm pri" onclick="trashRestoreBatch('${esc(b.batch)}')">整批恢复</button>
    <button class="sm danger" onclick="trashPurgeBatch('${esc(b.batch)}')">整批彻底删除</button></span></div>`).join('');
  const trashCard = `<div class="card"><h3>回收站 <span class="hint" style="font-weight:400">${tr.total || 0} 户 · 保留 ${tr.days || 30} 天，到期自动彻底删除</span></h3>
  ${batchBar}${trashRows ? `<div class="logwrap"><table class="mob"><thead><tr><th>客户</th><th>阶段</th><th>谁删的</th><th>删除时间</th><th>还能放</th><th>操作</th></tr></thead><tbody>${trashRows}</tbody></table></div>` : '<p class="hint" style="padding:6px 2px">回收站是空的</p>'}</div>`;

  const logCard = canLog ? `<div class="card"><h3>操作日志 <span class="hint" id="logMeta" style="font-weight:400">共 ${a.total || (a.rows || []).length} 条</span></h3>
  <div class="row"><div><label>谁</label><select id="lfActor" onchange="admLogSet('actor',this.value)"><option value="">全部</option>${(a.actors || []).map(x => `<option value="${esc(x)}"${S.logF.actor === x ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select></div>
  <div><label>动作</label><select id="lfAction" onchange="admLogSet('action',this.value)"><option value="">全部</option>${(a.actions || []).map(x => `<option value="${esc(x)}"${S.logF.action === x ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select></div>
  <div><label>关键词</label><input id="lfQ" value="${esc(S.logF.q || '')}" placeholder="客户名 / 备注" onkeydown="if(event.key==='Enter')admLogSet('q',this.value)"></div></div>
  <div class="row"><div><label>从</label><input id="lfFrom" type="date" value="${esc(S.logF.from || '')}" onchange="admLogSet('from',this.value)"></div>
  <div><label>到</label><input id="lfTo" type="date" value="${esc(S.logF.to || '')}" onchange="admLogSet('to',this.value)"></div></div>
  <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px"><button class="sm" onclick="admLogSet('q',$('#lfQ').value)">筛选</button>
  <button class="sm ghost" onclick="admLogClear()">清空筛选</button><button class="sm ghost" onclick="dlAudit()">导出 CSV</button></div>
  <div class="logwrap" id="logBox" style="margin-top:10px">${logRowsHtml(a.rows || [])}</div></div>` : '';

  const hrCard = canUser ? `<div class="card"><h3>员工档案 <span class="hint" style="font-weight:400">${(S.cache.employees||[]).length} 人 · 在职员工可选为负责人</span></h3>
    <div style="margin-bottom:10px"><button class="sm pri" onclick="empEdit()">＋ 新增员工</button></div>
    <div class="logwrap"><table class="mob"><thead><tr><th>工号</th><th>姓名</th><th>部门</th><th>岗位</th><th>直属负责人</th><th>状态</th><th>账号</th><th>角色</th><th>操作</th></tr></thead><tbody>
    ${(S.cache.employees||[]).map(e=>`<tr>
      <td data-l="工号">${esc(e.employee_no)}</td>
      <td data-l="姓名"><span class="psn">${avatar(e.name, 26, e.avatar)}<b>${esc(e.name)}</b></span>${(e.cust_n||e.proj_n||e.issue_n)?`<span class="sub">名下 客户${e.cust_n||0} · 项目${e.proj_n||0} · 工单${e.issue_n||0}</span>`:''}</td>
      <td data-l="部门">${esc(e.department||'—')}</td>
      <td data-l="岗位">${esc(e.position||'—')}</td>
      <td data-l="直属负责人">${esc(e.manager_name||'—')}</td>
      <td data-l="状态">${e.status==='active'?'在职':e.status==='leave'?'停用':'<span style="color:var(--bad)">离职</span>'}</td>
      <td data-l="账号">${e.has_account?esc(e.username):'<span class="hint">未开通</span>'}</td>
      <td data-l="角色">${(e.roles||[]).map(k=>esc(S.roles[k]||k)).join('、')||'—'}${e.has_account?`<span class="sub">范围：${esc(SCOPE_NAME[e.data_scope]||'仅本人')}${e.data_scope==='users'?`（${(e.scope_user_ids||[]).length} 人）`:''}</span>`:''}</td>
      <td data-l="操作"><span style="display:flex;gap:6px;flex-wrap:wrap">
        <button class="sm" onclick="empEdit(${e.id})">编辑</button>
        <button class="sm" onclick="empAccount(${e.id})">${e.has_account?'账号/角色':'开通账号'}</button>
        ${(e.cust_n||e.proj_n||e.issue_n)?`<button class="sm" onclick="empTransfer(${e.user_id},'${esc(e.name)}')">转交</button>`:''}
        ${e.status==='active'?`<button class="sm danger" onclick="empSetStatus(${e.id},'resigned')">离职</button>`:`<button class="sm" onclick="empSetStatus(${e.id},'active')">复职</button>`}
      </span></td></tr>`).join('') || '<tr><td colspan="9" class="hint">还没有员工档案</td></tr>'}
    </tbody></table></div></div>` : '';

  const ADM_TABS = [
    ['shop', '门店设置', brandCard],
    ['hr', '人事档案', hrCard],
    ['people', '人员与权限', people + roleCard],
    ['rules', '业务规则', rulesCard],
    ['data', '数据与备份', dataCard + trashCard + dangerCard],
    ['log', '操作日志', logCard],
  ].filter(([, , html]) => html);
  if (!ADM_TABS.some(([k]) => k === S.cache.adminTab)) S.cache.adminTab = ADM_TABS.length ? ADM_TABS[0][0] : '';
  const activeTab = S.cache.adminTab;
  const tabsHtml = ADM_TABS.length > 1
    ? `<div class="ctabs" style="margin:0 0 12px;flex-wrap:wrap">${ADM_TABS.map(([k, n]) => `<button class="${activeTab === k ? 'on' : ''}" onclick="S.cache.adminTab='${k}';viewAdmin($('#view'))">${n}</button>`).join('')}</div>`
    : '';
  const activeHtml = (ADM_TABS.find(([k]) => k === activeTab) || [,'', ''])[2] || '';
  v.innerHTML = phead('管理', null, `<button class="sm ghost" onclick="doLogout()">退出登录</button>`)
    + tabsHtml + activeHtml;
  const g = $('#setGoal');
  if (g) {
    const ym = new Date().toISOString().slice(0, 7);
    g.value = st['goal:' + ym] || ''; $('#setWarn').value = st.pool_days_warn || 6; $('#setRec').value = st.pool_days_reclaim || 14;
    if ($('#setCap')) $('#setCap').value = st.claim_max || 0;
  }
  if (canUser && activeTab === 'data') loadBk();
}

async function openCust(id, tab){
  openModal(loadingBox());
  let c;
  try{ c = (await api('/customers/'+id)).customer; }catch(e){ $('#modal').innerHTML=`<div class="err">${esc(e.message)}</div>`; return; }
  const prev = S.cache.cust;
  S.cache.cust = c;
  if(!prev || prev.id !== c.id) S.cache.designOpen = 0;
  S.cache.custTimeline = null;
  await loadCustExtra(c.id);
  if(tab) S.cache.custTab = tab;
  const keep = S.cache.custTab && S.cache.custTab !== 'new' ? S.cache.custTab : 'overview';
  await custTab(keep);
}
/* 客户详情页的合同 / 量房 / 设计任务：打开客户时一起拉取，供页签角标和列表使用 */
async function loadCustExtra(cid){
  const get = p => api(p).then(r => (r && r.rows) || []).catch(() => []);
  const [contracts, visits, tasks] = await Promise.all([
    get('/contracts?customer_id=' + cid),
    get('/measure-visits?customer_id=' + cid),
    get('/design-tasks?customer_id=' + cid)
  ]);
  S.cache.custExtra = { cid: Number(cid), contracts, visits, tasks };
}

async function custTab(t){
  const c = S.cache.cust; if(!c) return;
  S.cache.custTab = t;
  const isMgr = hasPerm('cust.assign') || hasPerm('user.manage');
  const canDel = hasPerm('cust.del');
  const canFu = hasPerm('fu.other') || hasPerm('cust.edit_other') || c.owner_id === (S.me && S.me.id);
  const canDeliver = hasPerm('deal.deliver');
  const canQuote = hasPerm('deal.quote'), canPay = hasPerm('deal.pay');
  const canEd = hasPerm('cust.edit') || hasPerm('project.create');
  const ex = (S.cache.custExtra && S.cache.custExtra.cid === c.id) ? S.cache.custExtra : { contracts: [], visits: [], tasks: [] };
  const openTasks = ex.tasks.filter(x => x.status !== 'done').length;
  const tlCache = S.cache.custTimeline && S.cache.custTimeline.cid === c.id ? S.cache.custTimeline : null;
  const TABS2 = [['overview','概览',0],['follow','跟进',c.followups.length],['quote','报价',c.quotes.length],
    ['pay','收款',c.payments.length],['contract','合同',ex.contracts.length],['design','设计',openTasks],
    ['dlv','交付',c.deliveries.length],['log','记录',c.audit.length],['timeline','时间轴',tlCache ? tlCache.rows.length : 0]];

  const head = `
  <div class="mhead">
    <div style="display:flex;align-items:flex-start;gap:12px">
      <div class="avlg">${esc((c.name||'客').slice(0,1))}</div>
      <div style="flex:1;min-width:0">
        <h3 style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">${esc(c.name)}
          ${c.grade?`<span class="grade ${esc(c.grade)}">${esc(c.grade)}</span>`:''}</h3>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:7px">
          <span class="tag ${stageCls(c.stage)}">${esc(c.stage)}</span>
          <span class="tag ${poolTag(c.pool)}">${esc(c.pool)}</span>
          ${c.channel?`<span class="tag">${esc(c.channel)}</span>`:''}
        </div>
      </div>
      <button class="ghost" style="flex:0 0 auto;width:36px;height:36px;padding:0;border-radius:9px;color:var(--mut);font-size:16px;line-height:1" onclick="closeModal()">✕</button>
    </div>
    <p class="hint" style="margin:10px 0 0;line-height:1.7">${esc(c.phone||'未填电话')}${c.address?' · '+esc(c.address):''}<br>销售 ${person(c.owner_name||'未分配', 22, c.owner_avatar)} · 录入 ${dt(c.created_at)}${c.next_follow_at?' · 下次跟进 '+dt(c.next_follow_at):''}</p>
    <div class="kpis money" style="margin:12px 0 0">
      <div class="kpi"><div class="l">报价</div><div class="v">¥${money(c.quote_amount)}</div></div>
      <div class="kpi"><div class="l">成交</div><div class="v">¥${money(c.deal_amount)}</div></div>
      <div class="kpi"><div class="l">已收</div><div class="v">¥${money(c.paid_amount)}</div></div>
      <div class="kpi"><div class="l">跟进</div><div class="v">${c.followups.length}</div></div>
    </div>
    <div class="ctabs">${TABS2.map(([k,n,cnt])=>`<button class="${t===k?'on':''}" onclick="custTab('${k}')">${n}${cnt?`<i>${cnt}</i>`:''}</button>`).join('')}</div>
  </div>`;

  let body = '';
  if(t==='overview'){
    const zone = canDel
      ? `<div class="danger-zone"><div><b>删除这个客户（项目）</b>
          <span>连同报价 ${c.quotes.length} 条、收款 ${c.payments.length} 笔、跟进 ${c.followups.length} 条一起删除，无法恢复。</span></div>
          <button class="sm danger" onclick="delCust(${c.id},'${esc(c.name)}')">删除</button></div>`
      : `<p class="hint" style="margin:16px 0 0;font-size:12px">当前角色没有「删除客户」权限。要删的话，请老板在 管理 → 角色与权限 里打开。</p>`;
    body = `
    ${custFlowCard(c)}
    <div class="card" style="margin-bottom:12px"><h3 style="justify-content:space-between"><span>客户档案</span>
        ${hasPerm('cust.edit')?`<button class="sm" style="margin-left:auto" onclick='editProfile(${c.id}, ${JSON.stringify(c).replace(/'/g,"&#39;")})'>编辑档案</button>`:''}</h3>
      <div class="kv">
        <div class="k"><label>小区/楼盘</label><b>${esc(c.community||'—')}</b></div>
        <div class="k"><label>户型</label><b>${esc(c.house_type||'—')}</b></div>
        <div class="k"><label>面积</label><b>${c.area?esc(c.area)+' ㎡':'—'}</b></div>
        <div class="k"><label>风格偏好</label><b>${esc(c.style||'—')}</b></div>
        <div class="k"><label>装修阶段</label><b>${esc(c.decorate_stage||'—')}</b></div>
        <div class="k"><label>预算</label><b>${c.budget?'¥'+money(c.budget):'—'}</b></div>
        <div class="k"><label>量尺日期</label><b>${esc(c.measure_at||'—')}</b></div>
        <div class="k"><label>微信</label><b>${esc(c.wechat||'—')}</b></div>
        <div class="k"><label>标签</label><b>${esc(c.tags||'—')}</b></div>
      </div>
      ${c.note?`<p class="hint" style="margin:12px 0 0;padding-top:10px;border-top:1px solid var(--line2)">备注：${esc(c.note)}</p>`:''}
    </div>
    <div class="card" style="margin-bottom:12px"><h3>阶段 / 池 / 负责人</h3>
      <div class="row"><div><label>主阶段</label><select id="sStage" onchange="chStage(${c.id},this.value)">
        ${S.stages.map(s=>`<option ${c.stage===s?'selected':''}>${s}</option>`).join('')}</select></div>
        <div><label>池状态</label><select id="sPool" onchange="chPool(${c.id},this.value)">
        ${S.pools.map(s=>`<option ${c.pool===s?'selected':''}>${s}</option>`).join('')}</select></div>
        ${isMgr?`<div><label>改负责人</label><select id="sOwner" onchange="chOwner(${c.id},this.value)"><option value="">—</option></select></div>`:''}
      </div>
    </div>${zone}`;
  } else if(t==='follow'){
    body = `
    <div class="card" style="margin-bottom:12px"><h3>写一条跟进</h3>
      <div class="row"><div><label>方式</label><select id="fMethod"><option>微信</option><option>电话</option><option>到店</option><option>到家量房</option></select></div>
        <div><label>下次跟进</label><input id="fNext" type="date"></div></div>
      <label>跟进内容 *</label><textarea id="fContent" rows="3" placeholder="例：客户说周六来看方案，重点看厨房动线"></textarea>
      <label>下一步动作</label><input id="fAct" placeholder="例：周六 10 点带方案到店">
      <div style="margin-top:12px"><button class="pri sm" onclick="addFollow(${c.id})">提交跟进</button></div>
    </div>
    <div class="card"><h3>跟进记录 · ${c.followups.length}</h3>
      ${c.followups.slice(0,30).map(f=>`<div class="tl-item">
        <div class="th"><b>${dt(f.at)}</b>${f.method?`<span class="tag">${esc(f.method)}</span>`:''}<span>${esc(f.uname||'')}</span></div>
        <p class="tc">${esc(f.content||'')}</p>
        ${f.next_action?`<div class="tn">下一步：${esc(f.next_action)}</div>`:''}
        ${canFu?`<div class="ta"><button class="sm ghost" onclick="delSub(${c.id},'followups',${f.id},'${dt(f.at)} 的跟进')">删除这条</button></div>`:''}
      </div>`).join('')||emptyBox('还没有跟进记录')}
    </div>`;
  } else if(t==='quote'){
    body = `
    <div class="card"><h3>报价明细 <span class="hint" style="font-weight:400">合计 ¥${money(c.quote_amount)}</span></h3>
      ${c.quotes.length?`<table><thead><tr><th>项目</th><th>数量</th><th>单价</th><th>金额</th>${canQuote?'<th></th>':''}</tr></thead><tbody>
        ${c.quotes.map(q=>`<tr><td>${esc(q.category||'')} ${esc(q.name||'')}</td><td>${q.qty}</td><td>${money(q.price)}</td><td>¥${money(q.amount)}</td>${canQuote?`<td style="text-align:right"><button class="sm danger" onclick="delSub(${c.id},'quotes',${q.id},'报价 ${esc(q.name||'')}')">删</button></td>`:''}</tr>`).join('')}
      </tbody></table>`:emptyBox('暂无报价')}
      <div class="row" style="margin-top:14px;padding-top:12px;border-top:1px solid var(--line2)">
        <div><label>项目</label><input id="qName" placeholder="如 主卧衣柜"></div>
        <div><label>金额</label><input id="qAmt" type="number" inputmode="decimal"></div>
        <div class="btncell"><button class="sm pri" onclick="addQuote(${c.id})"${canQuote?'':' disabled'}>${canQuote?'加一行':'无报价权限'}</button></div>
      </div>
    </div>
    ${(typeof renderQuoteSheetsSection==='function') && hasPerm('deal.quote') ? renderQuoteSheetsSection(c.id) : ''}`;
  } else if(t==='pay'){
    body = `
    <div class="card"><h3>收款记录 <span class="hint" style="font-weight:400">已收 ¥${money(c.paid_amount)}${c.deal_amount?' / 成交 ¥'+money(c.deal_amount):''}</span></h3>
      ${c.payments.length?`<table><thead><tr><th>日期</th><th>金额</th><th>方式</th><th>类型</th><th>凭证</th>${canPay?'<th></th>':''}</tr></thead><tbody>
      ${c.payments.map(p=>`<tr><td>${dt(p.pay_date)}</td><td>¥${money(p.amount)}</td><td>${esc(p.method||'')}</td><td>${esc(p.kind||'')}</td>
        <td>${p.proof_key?`<a href="/api/file?key=${encodeURIComponent(p.proof_key)}" target="_blank">查看</a>`:'<span class="hint">无</span>'}</td>${canPay?`<td style="text-align:right"><button class="sm danger" onclick="delSub(${c.id},'payments',${p.id},'${esc(p.kind||'收款')} ¥${money(p.amount)}')">删</button></td>`:''}</tr>`).join('')}
      </tbody></table>`:emptyBox('暂无收款')}
      <div class="row" style="margin-top:14px;padding-top:12px;border-top:1px solid var(--line2)">
        <div><label>金额</label><input id="pAmt" type="number" inputmode="decimal"></div>
        <div><label>类型</label><select id="pKind"><option>定金</option><option>进度款</option></select></div>
        <div><label>方式</label><select id="pMethod"><option>银行转账</option><option>微信支付宝</option><option>POS刷卡</option></select></div>
        <div><label>收款凭证（可选，微信/支付宝截图也行）</label><input id="pFile" type="file" accept="image/*"></div>
        <div class="btncell"><button class="sm pri" onclick="addPay(${c.id})"${canPay?'':' disabled'}>${canPay?'登记收款':'无收款权限'}</button></div>
      </div>
    </div>`;
  } else if(t==='dlv'){
body = custProjCard(c) + `
    <div class="card"><h3>交付留档 · ${c.deliveries.length} 次</h3>
      ${c.deliveries.map(d=>`<div class="tl-item">
        <div class="th"><b>第 ${d.times} 次 · ${esc(d.kind||'')}</b><span>${dt(d.at)} · ${esc(d.checker||'')}</span></div>
        <p class="tc">${esc(d.note||'')}</p>
        ${d.photo_key?`<a href="/api/file?key=${encodeURIComponent(d.photo_key)}" target="_blank"><img class="thumb" src="/api/file?key=${encodeURIComponent(d.photo_key)}"></a>`:''}
        ${canDeliver?`<div class="ta"><button class="sm ghost" onclick="delSub(${c.id},'deliveries',${d.id},'第 ${d.times} 次进场记录')">删除这条</button></div>`:''}
      </div>`).join('')||emptyBox('尚未进场')}
      <div class="row" style="margin-top:14px;padding-top:12px;border-top:1px solid var(--line2)">
        <div><label>进场日期</label><input id="dAt" type="date"></div>
        <div><label>情况说明（第二次起必填）</label><input id="dNote"></div>
        <div><label>现场照片 *（手机可直接拍，也可从相册选）</label><input id="dFile" type="file" accept="image/*" capture="environment"></div>
        <div class="btncell"><button class="sm pri" onclick="addDelivery(${c.id})"${hasPerm('deal.deliver')?'':' disabled'}>${hasPerm('deal.deliver')?'登记进场':'无交付权限'}</button></div>
      </div>
    </div>`;
  } else if(t==='contract'){
    const rows = ex.contracts;
    const stTag = s => s==='draft' ? '<span class="tag">草稿</span>'
      : s==='active' ? '<span class="tag acc">生效</span>'
      : s==='changed' ? '<span class="tag s2">变更</span>'
      : s==='done' ? '<span class="tag ok">完成</span>'
      : '<span class="tag risk">已取消</span>';
    const acts = r => {
      if(!canEd) return '';
      if(r.status==='draft') return `<button class="sm" onclick="openContractModal(${c.id},${r.id})">编辑</button>
        <button class="sm pri" onclick="contractStatus(${r.id},'active')">生效</button>
        <button class="sm danger" onclick="delContract(${c.id},${r.id},'${esc(r.code||'')}')">删除</button>`;
      if(r.status==='active'||r.status==='changed') return `<button class="sm pri" onclick="contractStatus(${r.id},'done')">完成</button>
        <button class="sm danger" onclick="openContractCancel(${c.id},${r.id},'${esc(r.code||'')}')">取消</button>`;
      return '';
    };
    body = `
    <div class="card"><h3 style="justify-content:space-between"><span>合同 · ${rows.length}</span>
      ${canEd?`<button class="sm pri" style="margin-left:auto" onclick="openContractModal(${c.id})">＋ 新增合同</button>`:''}</h3>
      ${rows.length?`<table class="mob"><thead><tr><th>编号</th><th>金额</th><th>签订日期</th><th>状态</th><th>备注</th>${canEd?'<th>操作</th>':''}</tr></thead><tbody>
        ${rows.map(r=>`<tr>
          <td data-l="编号"><b>${esc(r.code||'—')}</b></td>
          <td data-l="金额">¥${money(r.amount)}</td>
          <td data-l="签订日期">${esc(dt(r.sign_date)||'—')}</td>
          <td data-l="状态">${stTag(r.status)}</td>
          <td data-l="备注">${esc(r.note||'—')}${r.cancel_reason?`<span class="hint">（${esc(r.cancel_reason)}）</span>`:''}</td>
          ${canEd?`<td data-l="操作" style="text-align:right;white-space:nowrap">${acts(r)}</td>`:''}
        </tr>`).join('')}
      </tbody></table>`:emptyBox('暂无合同')}
    </div>`;
  } else if(t==='design'){
    const vs = ex.visits, ts = ex.tasks;
    const vTag = s => s==='done' ? '<span class="tag ok">已完成</span>'
      : s==='cancelled' ? '<span class="tag risk">已取消</span>' : '<span class="tag s2">待量房</span>';
    const tTag = s => s==='todo' ? '<span class="tag">待接单</span>'
      : s==='accepted' ? '<span class="tag acc">已接单</span>'
      : s==='in_progress' ? '<span class="tag s1">进行中</span>'
      : s==='revision' ? '<span class="tag s2">待修改</span>'
      : s==='confirm_pending' ? '<span class="tag s2">待确认</span>'
      : s==='confirmed' ? '<span class="tag ok">已确认</span>'
      : '<span class="tag ok">已完成</span>';
    const taskActs = x => {
      // 设计师本人可以处理自己的任务（后端同样允许），不要求有客户编辑权限
      if(!canEd && x.designer_id !== S.me.id) return '';
      const b = (label, act, cls) => `<button class="sm ${cls||''}" onclick="taskAction(${x.id},'${act}')">${label}</button>`;
      if(x.status==='todo') return b('接单','accept','pri');
      if(x.status==='accepted') return b('开始','start','pri');
      if(x.status==='in_progress') return b('提交确认','submit','pri');
      if(x.status==='revision') return b('开始（重新修改）','start','pri') + b('提交','submit');
      if(x.status==='confirm_pending') return b('确认','confirm','pri');
      if(x.status==='confirmed') return b('完成','finish','pri');
      return '';
    };
    body = `
    <div class="card" style="margin-bottom:12px"><h3 style="justify-content:space-between"><span>量房记录 · ${vs.length}</span>
      ${canEd?`<button class="sm pri" style="margin-left:auto" onclick="openVisitModal(${c.id})">＋ 预约量房</button>`:''}</h3>
      ${vs.length?`<table class="mob"><thead><tr><th>时间</th><th>地址</th><th>量房人</th><th>状态</th>${(canEd || vs.some(v=>v.measurer_id===S.me.id))?'<th>操作</th>':''}</tr></thead><tbody>
        ${vs.map(v=>`<tr>
          <td data-l="时间">${esc(String(v.visit_at||'').replace('T',' ').slice(0,16)||'—')}</td>
          <td data-l="地址">${esc(v.address||'—')}</td>
          <td data-l="量房人">${esc(v.measurer_name||'—')}</td>
          <td data-l="状态">${vTag(v.status)}</td>
          ${(canEd || v.measurer_id===S.me.id)?`<td data-l="操作" style="text-align:right;white-space:nowrap">${v.status==='planned'?`<button class="sm pri" onclick="visitDone(${v.id})">标记完成</button>`:''}</td>`:''}
        </tr>`).join('')}
      </tbody></table>`:emptyBox('暂无量房记录')}
    </div>
    <div class="card"><h3 style="justify-content:space-between"><span>设计任务 · ${ts.length}</span>
      ${canEd?`<button class="sm pri" style="margin-left:auto" onclick="openTaskModal(${c.id})">＋ 新建任务</button>`:''}</h3>
      ${ts.length?`<table class="mob"><thead><tr><th>编号</th><th>标题</th><th>设计师</th><th>截止</th><th>状态</th><th>操作</th></tr></thead><tbody>
        ${ts.map(x=>{
          const open = S.cache.designOpen === x.id;
          return `<tr>
          <td data-l="编号">${esc(x.code||'—')}</td>
          <td data-l="标题"><b style="cursor:pointer" onclick="toggleVersions(${x.id})">${esc(x.title)}</b>${x.version_count?`<span class="hint"> · ${x.version_count} 版</span>`:''}</td>
          <td data-l="设计师">${esc(x.designer_name||'—')}</td>
          <td data-l="截止">${esc(dt(x.due_at)||'—')}</td>
          <td data-l="状态">${tTag(x.status)}</td>
          <td data-l="操作" style="text-align:right;white-space:nowrap">${taskActs(x)}<button class="sm ghost" onclick="toggleVersions(${x.id})">版本</button></td>
        </tr>
        <tr class="versrow" id="vers-${x.id}" style="display:${open?'':'none'}"><td colspan="6" data-l="方案版本" style="background:#fafbfd">
          <div class="vlist"><p class="hint">加载中…</p></div>
          ${(canEd || x.designer_id===S.me.id)?`<div class="row" style="margin-top:10px;padding-top:10px;border-top:1px solid var(--line2)">
            <div><label>上传新版本（图片 / PDF / DWG / DXF）</label><input id="vfile-${x.id}" type="file" accept="image/*,.pdf,.dwg,.dxf"></div>
            <div><label>版本备注（可选）</label><input id="vnote-${x.id}" placeholder="比如：按客户意见调整了厨房"></div>
            <div class="btncell"><button class="sm pri" onclick="uploadVersion(${x.id},${c.id})">上传新版本</button></div>
          </div>`:''}
        </td></tr>`;
        }).join('')}
      </tbody></table>`:emptyBox('暂无设计任务')}
    </div>`;
  } else if(t==='timeline'){
    const tl = S.cache.custTimeline && S.cache.custTimeline.cid === c.id ? S.cache.custTimeline : null;
    if(!tl) body = `<div class="card"><h3>全流程时间轴</h3>${loadingBox('正在加载时间轴…')}</div>`;
    else if(tl.error) body = `<div class="card"><h3>全流程时间轴</h3><div class="err">${esc(tl.error)} <button class="sm" onclick="S.cache.custTimeline=null;custTab('timeline')">重试</button></div></div>`;
    else body = timelineHtml(tl.rows);
  } else {
    body = `<div class="card"><h3>变更记录 · ${c.audit.length}</h3>
      ${c.audit.map(a=>`<div class="tl-item" style="padding:9px 0">
        <div class="th"><b>${esc((a.at||'').slice(5,16).replace('T',' '))}</b><span>${esc(a.actor_name||'')}</span><span>${esc(a.action)}</span></div>
        <p class="tc" style="font-size:12.5px">${esc(a.from_val||'')}${a.to_val?' → '+esc(a.to_val):''}${a.reason?`<span class="hint">（${esc(a.reason)}）</span>`:''}</p>
      </div>`).join('')||'<p class="hint">无变更记录</p>'}</div>`;
  }

  $('#modal').innerHTML = head + body;
  if(t==='timeline' && (!S.cache.custTimeline || S.cache.custTimeline.cid !== c.id)) loadCustTimeline(c.id);
  if(t==='design' && S.cache.designOpen) loadVersions(S.cache.designOpen);
  if(t==='accept' && $('#cbOwner')){ api('/assignees').then(r=>{ const sel=$('#cbOwner'); if(!sel) return; sel.innerHTML='<option value="">—</option>'+r.rows.map(x=>`<option value="${x.id}" ${p.close_balance_owner_id===x.id?'selected':''}>${esc(x.name)}</option>`).join(''); }).catch(()=>{}); }
  if($('#mask')) $('#mask').scrollTop = 0;
  if($('#modal')) $('#modal').scrollTop = 0;
  if(t==='overview' && isMgr){
    try{
      const u = await api('/assignees');
      const sel = $('#sOwner');
      if(sel) sel.innerHTML = '<option value="">—</option>' + u.rows.map(x=>`<option value="${x.id}" ${x.id===c.owner_id?'selected':''}>${esc(x.name)}</option>`).join('');
    }catch(e){}
  }
}

/* ---------- 客户详情：全流程时间轴 ---------- */
const TL_NAME = { stage:'阶段', followup:'跟进', quote:'报价', payment:'收款', contract:'合同', measure:'量房', design:'设计', install:'交付', acceptance:'验收', issue:'售后', transfer:'转交', system:'系统' };
function timelineHtml(rows){
  const head = `<h3 style="justify-content:space-between"><span>全流程时间轴</span><span class="hint" style="font-weight:400">从录入到交付，一户一档</span></h3>`;
  if(!rows || !rows.length) return `<div class="card">${head}${emptyBox('暂无记录')}</div>`;
  return `<div class="card">${head}<div class="ctl">${rows.map(e=>`
    <div class="ctl-row ${esc(e.type)}">
      <div class="ctl-head"><b>${esc(dt(e.at))}</b><span class="tag">${esc(TL_NAME[e.type]||e.type||'记录')}</span>${e.actor?`<span>${esc(e.actor)}</span>`:'<span>—</span>'}</div>
      <div class="ctl-title">${esc(e.title)}</div>
      ${e.desc?`<p class="ctl-desc">${esc(e.desc)}</p>`:''}
    </div>`).join('')}</div></div>`;
}
async function loadCustTimeline(cid){
  try{
    const r = await api('/customers/' + cid + '/timeline');
    S.cache.custTimeline = { cid: Number(cid), rows: (r && r.rows) || [] };
  }catch(e){
    S.cache.custTimeline = { cid: Number(cid), rows: [], error: e.message };
  }
  if(S.cache.cust && S.cache.cust.id === Number(cid) && S.cache.custTab === 'timeline') custTab('timeline');
}

/* ---------- 客户详情：项目流程与负责人（销售可指派 / 更改方案、深化） ---------- */
function custFlowCard(c){
  if(!document.getElementById('cfStyle')){
    const st = document.createElement('style'); st.id = 'cfStyle';
    st.textContent = `.cf-steps .st{min-width:0;padding:0 2px;font-size:12px}.cf-steps .st .cf-p{display:block;margin-top:2px;font-size:10.5px;color:var(--fg2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}.cf-steps .st .cf-p em{color:var(--warn);font-style:normal}.cf-proj{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:12px 0 0;padding-top:10px;border-top:1px solid var(--line2);font-size:13px;color:var(--fg2)}.cf-proj b{color:var(--fg)}.cf-assign{display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;margin-top:10px}.cf-assign label{display:block;font-size:12px;color:var(--fg2);margin-bottom:3px}.cf-assign select{min-width:150px;height:34px;padding:0 8px;border:1px solid var(--line);border-radius:7px;background:var(--c-card);color:var(--fg)}`;
    document.head.appendChild(st);
  }
  setTimeout(() => loadCustFlow(c.id), 30);
  return `<div class="card" style="margin-bottom:12px" id="custFlow"><h3>项目进度与负责人 <span class="hint" style="font-weight:400">客户走到哪一步、每一步谁负责</span></h3>${loadingBox()}</div>`;
}
async function loadCustFlow(cid){
  const el = $('#custFlow'); if(!el) return;
  try{
    const r = await api('/customers/' + cid + '/flow');
    const step = (s, i) => `<div class="st ${s.status === 'done' ? 'done' : s.status === 'current' ? 'cur' : ''}"><i>${s.status === 'done' ? '✓' : i + 1}</i>${esc(s.name)}<span class="cf-p" title="${esc(s.users.length ? s.users.map(u => u.name).join(' / ') : '待安排' + (s.hint ? '（' + s.hint + '）' : ''))}">${s.users.length ? esc(s.users.map(u => u.name).join(' / ')) : `<em>待安排</em>`}</span></div>`;
    const canEd = hasPerm('cust.edit') || hasPerm('cust.assign');
    el.innerHTML = `<h3>项目进度与负责人 <span class="hint" style="font-weight:400">客户走到哪一步、每一步谁负责</span></h3>
      <div class="steps cf-steps">${(r.stages || []).map(step).join('')}</div>
      <p class="hint" style="margin:10px 0 0">当前：<b style="color:var(--fg)">${esc((r.stages || []).find(x => x.status === 'current')?.name || '—')}</b>${r.project ? ` · 交付项目「${esc(r.project.name)}」在 <b style="color:var(--fg)">${esc(r.project.stage || '—')}</b>${r.project.user ? '，负责人 ' + esc(r.project.user.name) : ''}` : ' · 还没有创建交付项目'}</p>
      ${canEd ? `<div class="cf-assign">
        <div><label>方案负责人</label><select id="cfScheme"></select></div>
        <div><label>深化负责人</label><select id="cfDetail"></select></div>
        <button class="sm pri" onclick="saveCustDesign(${cid})">保存</button>
        <span class="hint" style="align-self:center">销售可直接指派或更改，更改会记入记录</span>
      </div>` : ''}`;
    if(!canEd) return;
    const people = S.cache.assignees || (await api('/assignees').catch(() => ({ rows: [] }))).rows || [];
    S.cache.assignees = people;
    const opt = (sel, curId) => { sel.innerHTML = '<option value="">— 未指派（按交接自动分配）</option>' + people.map(u => `<option value="${u.id}" ${Number(curId) === Number(u.id) ? 'selected' : ''}>${esc(u.name)}</option>`).join(''); };
    opt($('#cfScheme'), r.customer.scheme_user_id); opt($('#cfDetail'), r.customer.detail_user_id);
  }catch(e){
    el.innerHTML = `<h3>项目进度与负责人</h3><div class="err">${esc(e.message)} <button class="sm" onclick="loadCustFlow(${cid})">重试</button></div>`;
  }
}
async function saveCustDesign(cid){
  const body = { scheme_user_id: $('#cfScheme').value, detail_user_id: $('#cfDetail').value };
  try{
    const r = await api(`/customers/${cid}/assign-design`, { method: 'POST', body: JSON.stringify(body) });
    toast(r.changed ? '已更新：' + (r.log || []).join('；') : '没有变化');
    const el = $('#custFlow'); if(el) delete el.dataset.loaded;
    try{ S.cache.cust = (await api('/customers/' + cid)).customer; }catch(e){}
    custTab('overview');
  }catch(e){ toast(e.message, 'bad'); }
}

/* ---------- 客户详情：合同 ---------- */
function openContractModal(cid, id){
  const c = S.cache.cust || {};
  const r = id ? ((S.cache.custExtra && S.cache.custExtra.contracts) || []).find(x => Number(x.id) === Number(id)) : null;
  const ps = c.projects || [];
  const pid = r && r.project_id ? Number(r.project_id) : 0;
  openModal(`<div class="mhead"><h3>${r?'编辑合同':'新增合同'}</h3></div>
  <div class="row"><div><label>合同金额（元）*</label><input id="ctAmt" type="number" inputmode="decimal" value="${r?esc(r.amount):''}"></div>
    <div><label>签订日期 *</label><input id="ctDate" type="date" value="${esc(r?dt(r.sign_date):'')}"></div></div>
  <div class="row"><div><label>关联项目（可空）</label><select id="ctProj"><option value="">—</option>${ps.map(p=>`<option value="${p.id}" ${Number(p.id)===pid?'selected':''}>${esc(p.name)}</option>`).join('')}</select></div></div>
  <label>备注</label><textarea id="ctNote" rows="2" placeholder="付款方式、优惠、特殊约定…">${esc(r?r.note||'':'')}</textarea>
  <div style="margin-top:16px;display:flex;gap:8px"><button class="pri" onclick="saveContract(${cid},${r?r.id:0})">保存</button>
  <button class="ghost" onclick="custTab('contract')">取消</button></div>`);
}
async function saveContract(cid, id){
  const amount = Number($('#ctAmt').value)||0;
  if(!(amount>0)){ toast('合同金额必须大于 0','bad'); return; }
  const sign_date = $('#ctDate').value;
  if(!sign_date){ toast('请选择签订日期','bad'); return; }
  const b = { amount, sign_date, note: ($('#ctNote').value||'').trim() };
  const pid = Number($('#ctProj').value)||0;
  b.project_id = pid || null;
  try{
    if(id) await api('/contracts/'+id, {method:'PATCH', body:JSON.stringify(b)});
    else await api('/contracts', {method:'POST', body:JSON.stringify(Object.assign({customer_id:cid, status:'draft'}, b))});
    toast(id?'已保存':'已新增合同', 'ok');
    await openCust(cid, 'contract');
  }catch(e){ toast(e.message, 'bad'); }
}
async function contractStatus(id, st){
  try{
    await api('/contracts/'+id, {method:'PATCH', body:JSON.stringify({status:st})});
    toast(st==='active'?'合同已生效':st==='done'?'合同已完成':'已更新', 'ok');
    await openCust(S.cache.cust.id, 'contract');
  }catch(e){ toast(e.message, 'bad'); }
}
function openContractCancel(cid, id, code){
  openModal(`<div class="mhead"><h3>取消合同</h3></div>
  <p class="hint" style="margin:0 0 12px">取消「${esc(code)}」后合同为终态，不能再修改。</p>
  <label>取消原因 *</label><input id="ctCancelReason" placeholder="比如：客户放弃 / 重复签订">
  <div style="margin-top:16px;display:flex;gap:8px"><button class="danger" onclick="doCancelContract(${cid},${id})">确认取消</button>
  <button class="ghost" onclick="custTab('contract')">返回</button></div>`);
}
async function doCancelContract(cid, id){
  const reason = ($('#ctCancelReason').value||'').trim();
  if(!reason){ toast('必须填写取消原因','bad'); return; }
  try{
    await api('/contracts/'+id, {method:'PATCH', body:JSON.stringify({status:'cancelled', cancel_reason:reason})});
    toast('合同已取消','ok'); await openCust(cid, 'contract');
  }catch(e){ toast(e.message, 'bad'); }
}
function delContract(cid, id, code){
  openModal(`<div class="mhead"><h3>删除合同</h3></div>
  <p class="hint" style="margin:0 0 12px">即将删除草稿合同「${esc(code)}」，删除后无法恢复。</p>
  <div style="margin-top:16px;display:flex;gap:8px"><button class="danger" onclick="doDelContract(${cid},${id})">确认删除</button>
  <button class="ghost" onclick="custTab('contract')">返回</button></div>`);
}
async function doDelContract(cid, id){
  try{ await api('/contracts/'+id, {method:'DELETE'}); toast('已删除','ok'); await openCust(cid, 'contract'); }
  catch(e){ toast(e.message, 'bad'); }
}

/* ---------- 客户详情：设计中心 ---------- */
async function openVisitModal(cid){
  await projUsers();
  const c = S.cache.cust || {};
  const us = S.cache.projUsers || [];
  openModal(`<div class="mhead"><h3>预约量房</h3></div>
  <div class="row"><div><label>量房时间 *</label><input id="mvAt" type="datetime-local"></div>
    <div><label>量房人 *</label><select id="mvUser">${us.map(u=>`<option value="${u.id}">${esc(u.name)}</option>`).join('')}</select></div></div>
  <label>量房地址</label><input id="mvAddr" value="${esc(c.address||c.community||'')}">
  <label>备注</label><textarea id="mvNote" rows="2" placeholder="联系人、上门时间、特殊要求…"></textarea>
  <div style="margin-top:16px;display:flex;gap:8px"><button class="pri" onclick="saveVisit(${cid})">保存</button>
  <button class="ghost" onclick="custTab('design')">取消</button></div>`);
}
async function saveVisit(cid){
  const at = $('#mvAt').value;
  if(!at){ toast('请选择量房时间','bad'); return; }
  const uid = Number($('#mvUser').value)||0;
  if(!uid){ toast('请选择量房人','bad'); return; }
  try{
    await api('/measure-visits', {method:'POST', body:JSON.stringify({
      customer_id:cid, visit_at:at, address:($('#mvAddr').value||'').trim(), measurer_id:uid, note:($('#mvNote').value||'').trim()
    })});
    toast('已预约量房','ok'); await openCust(cid, 'design');
  }catch(e){ toast(e.message, 'bad'); }
}
async function visitDone(id){
  try{
    await api('/measure-visits/'+id, {method:'PATCH', body:JSON.stringify({status:'done'})});
    toast('已标记完成','ok'); await openCust(S.cache.cust.id, 'design');
  }catch(e){ toast(e.message, 'bad'); }
}
async function openTaskModal(cid){
  await projUsers();
  const c = S.cache.cust || {};
  const us = S.cache.projUsers || [];
  const ps = c.projects || [];
  openModal(`<div class="mhead"><h3>新建设计任务</h3></div>
  <div class="row"><div><label>任务标题 *</label><input id="tkTitle" placeholder="如：全屋方案 V1"></div>
    <div><label>设计师 *</label><select id="tkUser">${us.map(u=>`<option value="${u.id}">${esc(u.name)}</option>`).join('')}</select></div></div>
  <div class="row"><div><label>截止日</label><input id="tkDue" type="date"></div>
    <div><label>关联项目（可空）</label><select id="tkProj"><option value="">—</option>${ps.map(p=>`<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></div></div>
  <label>备注</label><textarea id="tkNote" rows="2" placeholder="设计要求、客户偏好…"></textarea>
  <div style="margin-top:16px;display:flex;gap:8px"><button class="pri" onclick="saveTask(${cid})">创建</button>
  <button class="ghost" onclick="custTab('design')">取消</button></div>`);
}
async function saveTask(cid){
  const title = ($('#tkTitle').value||'').trim();
  if(!title){ toast('请填写任务标题','bad'); return; }
  const did = Number($('#tkUser').value)||0;
  if(!did){ toast('请选择设计师','bad'); return; }
  const b = { customer_id:cid, designer_id:did, title, due_at:$('#tkDue').value||null, note:($('#tkNote').value||'').trim() };
  const pid = Number($('#tkProj').value)||0;
  if(pid) b.project_id = pid;
  try{
    await api('/design-tasks', {method:'POST', body:JSON.stringify(b)});
    toast('已创建设计任务','ok'); S.cache.designOpen = 0; await openCust(cid, 'design');
  }catch(e){ toast(e.message, 'bad'); }
}
async function taskAction(id, act){
  try{
    await api('/design-tasks/'+id+'/'+act, {method:'POST', body:'{}'});
    toast('已更新','ok'); await openCust(S.cache.cust.id, 'design');
  }catch(e){ toast(e.message, 'bad'); }
}
async function toggleVersions(id){
  const el = document.getElementById('vers-'+id);
  if(!el) return;
  const show = el.style.display === 'none';
  el.style.display = show ? '' : 'none';
  S.cache.designOpen = show ? id : 0;
  if(show) await loadVersions(id);
}
async function loadVersions(id){
  const el = document.getElementById('vers-'+id);
  const box = el && el.querySelector('.vlist');
  if(!box) return;
  box.innerHTML = '<p class="hint">加载中…</p>';
  try{
    const r = await api('/design-tasks/'+id+'/versions');
    const rows = r.rows || [];
    const metas = await Promise.all(rows.map(v => api('/file?key='+encodeURIComponent(v.file_key)+'&meta=1').catch(()=>null)));
    const kind = (m) => {
      const mime = (m && m.mime) || '', name = (m && m.name) || '';
      if(/dwg|dxf/i.test(mime) || /\.(dwg|dxf)$/i.test(name)) return 'dwg';
      if(mime === 'application/pdf') return 'pdf';
      if(/^image\//.test(mime)) return 'img';
      return 'other';
    };
    box.innerHTML = rows.length ? `<table><thead><tr><th>版本</th><th>文件</th><th>时间</th><th>备注</th></tr></thead><tbody>${
      rows.map((v,i)=>{
        const m = metas[i], href = '/api/file?key='+encodeURIComponent(v.file_key);
        const k = kind(m);
        const file = k==='dwg' ? `<span class="hint">${esc((m&&m.name)||'图纸文件')}</span> <a href="${href}" download>下载</a>`
          : k==='pdf' ? `<a href="${href}" target="_blank">预览</a>`
          : k==='img' ? `<a href="${href}" target="_blank"><img class="thumb" src="${href}" alt="方案 V${v.version}"></a>`
          : `<a href="${href}" target="_blank">查看</a>`;
        return `<tr><td>V${v.version}</td><td>${file}</td>
        <td>${esc(String(v.created_at||'').replace('T',' ').slice(0,16)||'—')}</td><td>${esc(v.note||'—')}</td></tr>`;
      }).join('')
    }</tbody></table>` : '<p class="hint">还没有方案版本</p>';
  }catch(e){ box.innerHTML = `<div class="err">${esc(e.message)}</div>`; }
}
async function uploadVersion(tid, cid){
  const inp = document.getElementById('vfile-'+tid);
  const file = inp && inp.files[0];
  if(!file){ toast('请选择方案文件','bad'); return; }
  try{
    toast('上传中…');
    const fd = new FormData();
    fd.append('file', file);
    if(cid) fd.append('cid', String(cid));
    const up = await api('/upload', {method:'POST', body:fd, headers:{'x-sid':S.sid||''}});
    const noteEl = document.getElementById('vnote-'+tid);
    await api('/design-tasks/'+tid+'/versions', {method:'POST', body:JSON.stringify({file_key:up.key, note:(noteEl?noteEl.value:'').trim()})});
    toast('新版本已上传','ok');
    S.cache.designOpen = tid;
    await openCust(cid, 'design');
  }catch(e){ toast(e.message, 'bad'); }
}

function setF(k, val){
  S.cache.listFilter = S.cache.listFilter || {};
  S.cache.listFilterName = '';
  S.cache.listFilter[k] = val;
  clearTimeout(window.__ft);
  window.__ft = setTimeout(()=>{ if(S.tab==='list') viewList($('#view')); }, 250);
}
function setRange(k){ S.cache.statFilter = Object.assign({}, S.cache.statFilter||{}, {range:k, from:'', to:''}); if(S.tab==='stats') viewStats($('#view')); }
function setSF(k, val){ const f=Object.assign({}, S.cache.statFilter||{}); f[k]=val; if(k==='from'||k==='to') f.range=''; S.cache.statFilter=f; if(S.tab==='stats') viewStats($('#view')); }

async function openNew(){
  openModal(`<div class="mhead"><h3>新增客户</h3></div>
  <div class="row"><div><label>姓名 *</label><input id="nName" autofocus></div>
    <div><label>手机号</label><input id="nPhone" inputmode="tel" maxlength="11"></div>
    <div><label>渠道</label><select id="nChan">${['','验房渠道','小区渠道','设计师渠道','异业渠道','自然客流','线上渠道','老带新'].map(c=>`<option value="${c}">${c||'—'}</option>`).join('')}</select></div></div>
  <div class="row"><div><label>小区/楼盘</label><input id="nComm"></div>
    <div><label>户型</label><input id="nType" placeholder="如 三室两厅"></div>
    <div><label>面积（㎡）</label><input id="nArea" type="number" inputmode="decimal"></div></div>
  <div class="row"><div><label>阶段</label><select id="nStage">${S.stages.map(s=>`<option>${s}</option>`).join('')}</select></div>
    <div><label>意向</label><select id="nGrade"><option value="">—</option><option>A</option><option>B</option><option>C</option></select></div>
    <div><label>下次跟进</label><input id="nNext" type="date"></div></div>
  <label>备注</label><textarea id="nNote" rows="2" placeholder="客户关注点、预算、特殊情况…"></textarea>
  <div style="margin-top:16px;display:flex;gap:8px"><button class="pri" onclick="createCust()">创建</button><button class="ghost" onclick="closeModal()">取消</button></div>`);
}
async function createCust(){
  const body = {
    name: ($('#nName').value||'').trim(), phone: ($('#nPhone').value||'').trim(),
    channel: $('#nChan').value, community: ($('#nComm').value||'').trim(),
    house_type: ($('#nType').value||'').trim(), area: Number($('#nArea').value)||null,
    stage: $('#nStage').value, grade: $('#nGrade').value||null, next_follow_at: $('#nNext').value||null,
    note: ($('#nNote').value||'').trim()
  };
  if(!body.name){ toast('姓名必填', 'bad'); return; }
  try{
    const r = await api('/customers', {method:'POST', body:JSON.stringify(body)});
    closeModal(); toast('已创建', 'ok'); S.dash = null;
    if(S.tab==='list') viewList($('#view')); else go('list');
    if(r.id) setTimeout(()=>openCust(r.id), 400);
  }catch(e){ toast(e.message, 'bad'); }
}

async function addFollow(id){
  const content = ($('#fContent').value||'').trim();
  if(!content){ toast('跟进内容必填', 'bad'); return; }
  const next = $('#fNext').value || '';
  try{
    await api('/customers/'+id+'/followups', {method:'POST', body:JSON.stringify({
      method: $('#fMethod').value, content, next_follow_at: next||null, next_action: ($('#fAct').value||'').trim()
    })});
    toast(next ? `已记录，下次跟进 ${next}` : '已记录（未设下次跟进）', 'ok');
    S.dash = null;
    await openCust(id, 'follow');
    if(S.tab==='home') viewHome($('#view')); // 刷新待办数/逾期数
  }catch(e){ toast(e.message, 'bad'); }
}
async function addQuote(id){
  const name = ($('#qName').value||'').trim(), amount = Number($('#qAmt').value)||0;
  if(!name){ toast('项目名称必填', 'bad'); return; }
  try{
    await api('/customers/'+id+'/quotes', {method:'POST', body:JSON.stringify({name, amount, qty:1, price:amount})});
    toast('已添加', 'ok'); await openCust(id); custTab('quote');
  }catch(e){ toast(e.message, 'bad'); }
}
// 照片压缩：长边不超过 maxEdge，转 JPEG。手机 4000px 原图压到 200KB 左右才传得动
function shrinkImg(file, maxEdge, q){
  return new Promise((res, rej)=>{
    if(!file) return rej(new Error('未选择照片'));
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(1, (maxEdge||1400)/Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width*s)), h = Math.max(1, Math.round(img.height*s));
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      cv.getContext('2d').drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      res(cv.toDataURL('image/jpeg', q||0.78));
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('照片读不出来，换一张试试')); };
    img.src = url;
  });
}
async function upPhoto(file, cid){
  if(!file) throw new Error('未选择照片');
  if(file.size > 25*1024*1024) throw new Error('照片太大（超过 25MB）');
  const data = await shrinkImg(file, 1400, 0.78);
  const r = await api('/upload', {method:'POST', body: JSON.stringify({data, cid: cid||null})});
  return r.key;
}
async function addPay(id){
  const amount = Number($('#pAmt').value)||0;
  if(!amount){ toast('金额必填', 'bad'); return; }
  const pf = $('#pFile') && $('#pFile').files[0];
  try{
    let proof_key = null;
    if(pf){ toast('凭证上传中…'); proof_key = await upPhoto(pf, id); }
    await api('/customers/'+id+'/payments', {method:'POST', body:JSON.stringify({
      amount, kind: $('#pKind').value, method: $('#pMethod').value, pay_date: new Date().toISOString().slice(0,10), proof_key
    })});
    toast('已登记', 'ok'); await openCust(id); custTab('pay');
  }catch(e){ toast(e.message, 'bad'); }
}
async function addDelivery(id){
  const at = $('#dAt').value;
  if(!at){ toast('请选进场日期', 'bad'); return; }
  const df = $('#dFile') && $('#dFile').files[0];
  if(!df){ toast('现场照片必须上传', 'bad'); return; }
  try{
    toast('照片上传中…');
    const photo_key = await upPhoto(df, id);
    await api('/customers/'+id+'/deliveries', {method:'POST', body:JSON.stringify({
      at, note: ($('#dNote').value||'').trim(), photo_key
    })});
    toast('已登记', 'ok'); await openCust(id); custTab('dlv');
  }catch(e){ toast(e.message, 'bad'); }
}

async function chStage(id, st){
  try{ await api('/customers/'+id, {method:'PATCH', body:JSON.stringify({stage:st, reason:'详情页改阶段'})});
    toast('阶段已改为「'+st+'」', 'ok'); S.dash = null; await openCust(id);
  }catch(e){ toast(e.message, 'bad'); }
}
async function chPool(id, p){
  try{ await api('/customers/'+id, {method:'PATCH', body:JSON.stringify({pool:p, reason:'详情页改池'})});
    toast('已改为「'+p+'」', 'ok'); S.dash = null; await openCust(id);
  }catch(e){ toast(e.message, 'bad'); }
}
async function chOwner(id, uid){
  if(!uid) return;
  try{ await api('/customers/'+id, {method:'PATCH', body:JSON.stringify({owner_id:Number(uid), reason:'详情页改负责人'})});
    toast('负责人已改', 'ok'); S.dash = null; await openCust(id);
  }catch(e){ toast(e.message, 'bad'); }
}

async function editProfile(id, c){
  openModal(`<div class="mhead"><h3>编辑档案</h3></div>
  <div class="row"><div><label>小区/楼盘</label><input id="eComm" value="${esc(c.community||'')}"></div>
    <div><label>户型</label><input id="eType" value="${esc(c.house_type||'')}"></div>
    <div><label>面积（㎡）</label><input id="eArea" type="number" value="${c.area||''}"></div></div>
  <div class="row"><div><label>风格偏好</label><input id="eStyle" value="${esc(c.style||'')}"></div>
    <div><label>装修阶段</label><input id="eDec" value="${esc(c.decorate_stage||'')}"></div>
    <div><label>预算（元）</label><input id="eBudget" type="number" value="${c.budget||''}"></div></div>
  <div class="row"><div><label>量尺日期</label><input id="eMeasure" type="date" value="${esc(c.measure_at||'')}"></div>
    <div><label>微信</label><input id="eWechat" value="${esc(c.wechat||'')}"></div>
    <div><label>标签</label><input id="eTags" value="${esc(c.tags||'')}"></div></div>
  <label>备注</label><textarea id="eNote" rows="2">${esc(c.note||'')}</textarea>
  <div style="margin-top:16px;display:flex;gap:8px"><button class="pri" onclick="saveProfile(${id})">保存</button><button class="ghost" onclick="openCust(${id})">取消</button></div>`);
}
async function saveProfile(id){
  const body = {
    community: $('#eComm').value.trim(), house_type: $('#eType').value.trim(),
    area: Number($('#eArea').value)||null, style: $('#eStyle').value.trim(),
    decorate_stage: $('#eDec').value.trim(), budget: Number($('#eBudget').value)||null,
    measure_at: $('#eMeasure').value||null, wechat: $('#eWechat').value.trim(),
    tags: $('#eTags').value.trim(), note: $('#eNote').value.trim()
  };
  try{ await api('/customers/'+id, {method:'PATCH', body:JSON.stringify(body)}); toast('已保存', 'ok'); await openCust(id); }
  catch(e){ toast(e.message, 'bad'); }
}

function delSub(cid, tbl, subId, label){
  openModal(`<div class="mhead"><h3>删除记录</h3></div>
  <p class="hint" style="margin:0 0 12px">即将删除「${esc(label)}」，删除后无法恢复。</p>
  <label>删除原因 *</label><input id="delReason" placeholder="比如：录错了 / 客户重复">
  <div style="margin-top:16px;display:flex;gap:8px"><button class="danger" onclick="doDelSub(${cid},'${tbl}',${subId})">确认删除</button>
    <button class="ghost" onclick="openCust(${cid})">取消</button></div>`);
}
async function doDelSub(cid, tbl, subId){
  const reason = ($('#delReason').value||'').trim();
  if(!reason){ toast('必须填写删除原因', 'bad'); return; }
  try{ await api('/customers/'+cid+'/'+tbl+'/'+subId+'?reason='+encodeURIComponent(reason), {method:'DELETE'});
    toast('已删除', 'ok'); await openCust(cid);
  }catch(e){ toast(e.message, 'bad'); }
}
function delCust(id, name){
  openModal(`<div class="mhead"><h3>删除客户</h3></div>
  <div class="err" style="margin-bottom:12px">即将删除「${esc(name)}」及其全部报价、收款、跟进、交付记录，无法恢复。</div>
  <label>删除原因 *</label><input id="delReason" placeholder="比如：客户放弃 / 重复录入">
  <div style="margin-top:16px;display:flex;gap:8px"><button class="danger" onclick="doDelCust(${id})">确认删除</button>
    <button class="ghost" onclick="closeModal()">取消</button></div>`);
}
async function doDelCust(id){
  const reason = ($('#delReason').value||'').trim();
  if(!reason){ toast('必须填写删除原因', 'bad'); return; }
  try{ await api('/customers/'+id+'?reason='+encodeURIComponent(reason), {method:'DELETE'});
    toast('已删除', 'ok'); closeModal(); S.dash = null; render();
  }catch(e){ toast(e.message, 'bad'); }
}

async function poolAct(id, act){
  try{ await api('/customers/'+id+'/pool', {method:'POST', body:JSON.stringify({action:act})});
    toast(act==='claim'?'已认领，客户现在归你':'已处理', 'ok'); S.dash = null; viewWarn($('#view'));
  }catch(e){ toast(e.message, 'bad'); }
}
function askPoolAssign(id){
  const load = S.cache.resLoad || [];
  openModal(`<div class="mhead"><h3>分配给谁</h3></div>
  <label>选一个负责人</label>
  <select id="asOwner">${load.map(x=>`<option value="${x.id}">${esc(x.name)}（在跟 ${x.n} 户）</option>`).join('')}</select>
  <div style="margin-top:16px;display:flex;gap:8px"><button class="pri" onclick="poolAssignGo(${id})">分配</button>
    <button class="ghost" onclick="closeModal()">取消</button></div>`);
}
async function poolAssignGo(id){
  const uid = $('#asOwner').value;
  try{ await api('/customers/'+id+'/pool', {method:'POST', body:JSON.stringify({action:'assign', owner_id:Number(uid)})});
    toast('已分配', 'ok'); closeModal(); viewWarn($('#view'));
  }catch(e){ toast(e.message, 'bad'); }
}
function askPoolTag(id, tag){
  const lbl = tag==='normal'?'回正常':'判无效';
  openModal(`<div class="mhead"><h3>${lbl}</h3></div>
  <label>原因 *</label><input id="poolReason" placeholder="${tag==='normal'?'比如：客户又联系上了':'比如：电话空号 / 已在他家成交'}">
  <div style="margin-top:16px;display:flex;gap:8px"><button class="${tag==='normal'?'pri':'danger'}" onclick="poolTagGo(${id},'${tag}')">确认</button>
    <button class="ghost" onclick="closeModal()">取消</button></div>`);
}
async function poolTagGo(id, tag){
  const reason = ($('#poolReason').value||'').trim();
  if(!reason){ toast('必须填写原因', 'bad'); return; }
  try{ await api('/customers/'+id+'/pool', {method:'POST', body:JSON.stringify({action:'tag', tag, reason})});
    toast('已处理', 'ok'); closeModal(); viewWarn($('#view'));
  }catch(e){ toast(e.message, 'bad'); }
}
async function runPools(){
  try{ const r = await api('/pools/run', {method:'POST'});
    toast(`已执行：${r.warned} 个进蓄水池、${r.reclaimed||0} 个标记空闲`, 'ok'); S.dash = null; viewWarn($('#view'));
  }catch(e){ toast(e.message, 'bad'); }
}

/* ================= 头像库（管理员维护，供员工选择） ================= */
function askAddUser(){
  openModal(`<div class="mhead"><h3>增加员工</h3></div>
  <div class="row"><div><label>登录账号 *</label><input id="auName" autocapitalize="none" placeholder="拼音，如 zhaoliu"></div>
    <div><label>姓名 *</label><input id="auReal" placeholder="赵六"></div>
    <div><label>角色</label><select id="auRole">${roleOptions()}</select></div></div>
  <label>初始密码（默认 123456，可改）</label><div style="display:flex;gap:8px"><input id="auPw" value="${genPw()}" style="flex:1"><button class="sm" onclick="regenPw()">随机</button><button class="sm" onclick="copyPw()">复制</button></div>
  <p class="hint" style="margin-top:8px">账号密码请当面告知员工。</p>
  <div style="margin-top:16px;display:flex;gap:8px"><button class="pri" onclick="addUserGo()">创建</button><button class="ghost" onclick="closeModal()">取消</button></div>`);
}
function genPw(){ return '123456'; }
function regenPw(){ const el=$('#auPw'); if(el) el.value=genPw(); }
function copyPw(){ const v=$('#auPw').value; (navigator.clipboard?navigator.clipboard.writeText(v):Promise.reject()).then(()=>toast('口令已复制','ok')).catch(()=>{ $('#auPw').select(); toast('请长按选中后复制','warn'); }); }
/* 可分配的角色：排除老板/管理员(锁定)，且只列出权限低于自己的（后端同规则，防止越权建号） */
const ROLE_RANK_FE = { sales: 1, manager: 2, owner: 3, admin: 4 };
function roleOptions(selected){
  const my = S.myrank || 0;
  return (S.rolesMeta||[]).filter(r => !r.locked && (ROLE_RANK_FE[r.key] ?? 2) < my)
    .map(r => `<option value="${r.key}"${r.key===selected?' selected':''}>${esc(r.name)}</option>`).join('');
}
async function addUserGo(){
  const username = ($('#auName').value||'').trim().toLowerCase(), name = ($('#auReal').value||'').trim();
  const pw = ($('#auPw').value||'').trim();
  const role = $('#auRole') ? $('#auRole').value : '';
  if(!username||!name){ toast('账号和姓名都要填', 'bad'); return; }
  if(pw.length<6){ toast('密码至少 6 位', 'bad'); return; }
  if(!role){ toast('请选择角色（当前账号可分配的角色为空，请先在角色权限里配置）', 'bad'); return; }
  const btn = [...document.querySelectorAll('#modal button')].find(b=>b.textContent.trim()==='创建');
  if(btn) btn.disabled = true;
  try{ await api('/users', {method:'POST', body:JSON.stringify({username, name, role, password:pw})});
    toast('已创建：' + username + '（初始密码 ' + pw + '）', 'ok'); closeModal();
    try{ await refreshMeta(); }catch(e){}
    viewAdmin($('#view'));
  }catch(e){
    toast(e.message === '请先登录' ? '登录已过期，请重新登录后再操作' : e.message, 'bad');
    if(btn) btn.disabled = false;
  }
}

function askEditUser(id, username, name, role){
  openModal(`<div class="mhead"><h3>编辑 ${esc(username)}</h3></div>
  <label>姓名</label><input id="euName" value="${esc(name)}">
  <label>角色</label><select id="euRole">${roleOptions(role)}</select>
  <div style="margin-top:16px;display:flex;gap:8px"><button class="pri" onclick="editUserGo(${id})">保存</button><button class="ghost" onclick="closeModal()">取消</button></div>`);
}
async function editUserGo(id){
  try{ await api('/users/'+id, {method:'PATCH', body:JSON.stringify({name:$('#euName').value.trim(), role:$('#euRole').value})});
    toast('已保存', 'ok'); closeModal(); viewAdmin($('#view'));
  }catch(e){ toast(e.message, 'bad'); }
}
function askResetPw(id, username){
  openModal(`<div class="mhead"><h3>修改 ${esc(username)} 的密码</h3></div>
  <label>新密码（至少 6 位）</label><input id="rpPw" value="${genPw()}">
  <p class="hint" style="margin-top:8px">保存后立即生效，员工用新密码登录。</p>
  <div style="margin-top:16px;display:flex;gap:8px"><button class="pri" onclick="resetPwGo(${id})">保存</button><button class="ghost" onclick="closeModal()">取消</button></div>`);
}
async function resetPwGo(id){
  const pw = ($('#rpPw').value||'').trim();
  if(pw.length < 6){ toast('密码至少 6 位', 'bad'); return; }
  try{ await api('/users/'+id+'/password', {method:'POST', body:JSON.stringify({password:pw})});
    toast('密码已修改', 'ok'); closeModal();
  }catch(e){ toast(e.message, 'bad'); }
}
function userOpts(exclude){
  return (S.cache.admUsers||[]).filter(x=>x.active && x.id!==exclude)
    .map(x=>`<option value="${x.id}">${esc(x.name)}（现有 ${x.cust_n||0} 户）</option>`).join('');
}
/* 停用/删除前先交接客户 */
function askToggleUser(id, active, username, n){
  if(active && n>0){
    openModal(`<div class="mhead"><h3>停用 ${esc(username)}</h3></div>
    <p class="hint" style="margin-top:4px">名下还有 ${n} 户正常客户，停用前先转给别人，不然会变成没人跟的单。</p>
    <label>转给谁</label><select id="hUser">${userOpts(id)}</select>
    <div style="margin-top:16px;display:flex;gap:8px"><button class="pri" onclick="toggleUser(${id},1,'${esc(username)}',${n})">停用并交接</button>
    <button class="ghost" onclick="closeModal()">取消</button></div>`);
    return;
  }
  toggleUser(id, active, username, n);
}
async function toggleUser(id, active, username, n){
  const body = {active: active?0:1};
  if(active && n>0){ const el=$('#hUser'); if(!el){ askToggleUser(id,active,username,n); return; } body.owner_id = Number(el.value)||0; }
  try{ const r = await api('/users/'+id, {method:'PATCH', body:JSON.stringify(body)});
    toast((active?'已停用 ':'已启用 ')+username+(r.moved?`，${r.moved} 户已交接`:''), 'ok'); closeModal(); viewAdmin($('#view'));
  }catch(e){ toast(e.message, 'bad'); }
}
function askDelUser(id, username, n){
  if(n>0){
    openModal(`<div class="mhead"><h3>删除 ${esc(username)}</h3></div>
    <p class="hint" style="margin-top:4px">名下还有 ${n} 户正常客户，删号前先转给别人。</p>
    <label>转给谁</label><select id="hUser">${userOpts(id)}</select>
    <div style="margin-top:16px;display:flex;gap:8px"><button class="danger" onclick="delUser(${id},'${esc(username)}',true)">删除并交接</button>
    <button class="ghost" onclick="closeModal()">取消</button></div>`);
    return;
  }
  delUser(id, username, false);
}
async function delUser(id, username, viaModal){
  if(!confirm('确定删除账号 '+username+'？')) return;
  const body = {};
  if(viaModal && $('#hUser')) body.owner_id = Number($('#hUser').value)||0;
  try{ const r = await api('/users/'+id, {method:'DELETE', body:JSON.stringify(body)});
    toast('已删除'+(r.moved?`，${r.moved} 户转给 ${r.to}`:''), 'ok'); closeModal(); viewAdmin($('#view'));
  }catch(e){ toast(e.message, 'bad'); }
}
function askPassword(mine){
  openModal(`<div class="mhead"><h3>改密码</h3></div>
  <label for="opPw">原密码</label><input id="opPw" type="password" autocomplete="current-password">
  <label for="npPw">新密码</label><input id="npPw" type="password" autocomplete="new-password">
  <div style="margin-top:16px;display:flex;gap:8px"><button class="pri" onclick="changePw()">确认修改</button><button class="ghost" onclick="closeModal()">取消</button></div>`);
}
async function changePw(){
  try{ await api('/me/password', {method:'POST', body:JSON.stringify({old_password:$('#opPw').value, new_password:$('#npPw').value})});
    toast('密码已修改', 'ok'); closeModal();
  }catch(e){ toast(e.message, 'bad'); }
}
async function saveSettings(){
  const ch = ($('#setCh').value||'').split(/[\n,，]+/).map(x=>x.trim()).filter(Boolean);
  if(!ch.length){ toast('渠道至少留一个', 'bad'); return; }
  try{ await api('/settings', {method:'POST', body:JSON.stringify({
      goal: Number($('#setGoal').value)||0, pool_days_warn: Number($('#setWarn').value)||6,
      pool_days_reclaim: Number($('#setRec').value)||14, claim_max: Number($('#setCap').value)||0, channels: ch
  })}); S.channels = ch; toast('规则已保存', 'ok'); S.dash = null; viewAdmin($('#view')); }
  catch(e){ toast(e.message, 'bad'); }
}
/* 头像功能已移除：person 仅输出姓名（保留函数名以兼容调用点） */
function avatar(){ return ''; }
function person(name){
  if(!name) return '<span class="hint">—</span>';
  return '<span class="psn">'+esc(name)+'</span>';
}
const ROLE_TPL_OPTS = [['','默认(按角色标识)'],['sales','销售工作台'],['scheme','方案工作台'],['detail','深化工作台'],['hw','后端工作台'],['butler','交付工作台'],['finance','财务工作台'],['hr','人事工作台'],['manager','店长/管理台']];
const ROLE_STG_OPTS = [['','不指定'],['sales','销售（待交接）'],['scheme','方案（方案阶段）'],['detail','深化（深化/图纸/下单）'],['hw','后端（待到货/已到货）'],['butler','交付（安装/验收）'],['owner','老板（结案）']];
const roleOptHtml = (opts, cur) => opts.map(([v,t])=>'<option value="'+v+'" '+(v===(cur||'')?'selected':'')+'>'+esc(t)+'</option>').join('');
function askAddRole(){
  openModal(`<div class="mhead"><h3>新建角色</h3></div>
  <label>角色名称 *</label><input id="nrName" placeholder="如 项目经理">
  <label>英文标识 *</label><input id="nrKey" placeholder="如 butler" autocapitalize="none">
  <label style="margin-top:8px">工作台模板（首页待办按哪个岗位的模板显示）</label><select id="nrTpl">${roleOptHtml(ROLE_TPL_OPTS,'')}</select>
  <label>流程阶段默认岗位（可作为哪个流程阶段的默认匹配岗位）</label><select id="nrStg">${roleOptHtml(ROLE_STG_OPTS,'')}</select>
  <p class="hint" style="margin-top:8px">创建后去「分配权限」勾选该角色能用的功能。</p>
  <div style="margin-top:16px;display:flex;gap:8px"><button class="pri" onclick="addRoleGo()">创建</button><button class="ghost" onclick="closeModal()">取消</button></div>`);
}
async function addRoleGo(){
  const name = ($('#nrName').value||'').trim(), key = ($('#nrKey').value||'').trim().toLowerCase();
  if(!name||!key){ toast('名称和标识都要填', 'bad'); return; }
  try{ await api('/roles', {method:'POST', body:JSON.stringify({name, key, template:$('#nrTpl').value||'', workflow_role:$('#nrStg').value||''})});
    toast('已创建', 'ok'); closeModal(); await refreshMeta(); viewAdmin($('#view'));
  }catch(e){ toast(e.message, 'bad'); }
}
async function askPermRole(key){
  let cur = [], r0 = null;
  try{ const r = await api('/roles/'+key); cur = Object.keys(r.perms||{}).filter(k=>(r.perms||{})[k]); r0 = r.role; }catch(e){}
  const groups = {};
  (S.permDef||[]).forEach(p=>{ (groups[p.group||'其他'] = groups[p.group||'其他']||[]).push(p); });
  const isCustom = r0 && !r0.builtin;
  openModal(`<div class="mhead"><h3>分配权限 · ${esc(S.roles[key]||key)}</h3></div>
  ${isCustom?`<div class="row"><div><label>工作台模板</label><select id="prTpl">${roleOptHtml(ROLE_TPL_OPTS, r0.template||'')}</select></div>
  <div><label>流程阶段默认岗位</label><select id="prStg">${roleOptHtml(ROLE_STG_OPTS, r0.workflow_role||'')}</select></div></div>`:''}
  <div class="perms">${Object.entries(groups).map(([g,ps])=>`<div class="pg"><div class="pgt">${esc(g)}</div>
    ${ps.map(p=>`<label class="pn"><input type="checkbox" value="${p.key}" ${cur.includes(p.key)?'checked':''}>
      <span><b>${esc(p.name)}</b>${p.desc?`<i>${esc(p.desc)}</i>`:''}</span></label>`).join('')}</div>`).join('')}</div>
  <div style="margin-top:16px;display:flex;gap:8px"><button class="pri" onclick="savePerms('${key}')">保存</button><button class="ghost" onclick="closeModal()">取消</button></div>`);
}
async function savePerms(key){
  const perms = [...document.querySelectorAll('.perms input:checked')].map(x=>x.value);
  const body = { perms };
  if($('#prTpl')) body.template = $('#prTpl').value;
  if($('#prStg')) body.workflow_role = $('#prStg').value;
  try{ await api('/roles/'+key, {method:'PATCH', body:JSON.stringify(body)});
    toast('权限已保存', 'ok'); closeModal(); await refreshMeta(); viewAdmin($('#view'));
  }catch(e){ toast(e.message, 'bad'); }
}
async function delRole(key, name){
  if(!confirm('确定删除角色「'+name+'」？该角色下的员工需要重新分配。')) return;
  try{ await api('/roles/'+key, {method:'DELETE'}); toast('已删除', 'ok'); await refreshMeta(); viewAdmin($('#view')); }
  catch(e){ toast(e.message, 'bad'); }
}
async function refreshMeta(){
  try{ const me = await api('/me');
    S.roles = me.roles||S.roles;
    S.rolesMeta = (me.roles_meta||[]).map(r=>({key:r.key, name:r.name, builtin:!!r.builtin,
      locked:!!r.locked, nperm:Object.keys(r.perms||{}).filter(k=>(r.perms||{})[k]).length}));
    S.permDef = (me.perm_def||[]).map(p=>({key:p.k, name:p.n, group:p.g, desc:p.d||''}));
    S.perms = Object.keys(me.my_perms||{}).filter(k=>(me.my_perms||{})[k]);
    S.template = me.my_template || null;
    S.myrank = me.my_rank||S.myrank;
  }catch(e){}
}

function dragStart(e, id){ e.dataTransfer.setData('text/plain', id); e.dataTransfer.effectAllowed='move'; }
function dragEnd(e){}
function dragOver(e, st){ e.preventDefault(); e.currentTarget.classList.add('over'); }
async function dropStage(e, st){
  e.preventDefault(); e.currentTarget.classList.remove('over');
  const id = Number(e.dataTransfer.getData('text/plain')); if(!id) return;
  try{ await api('/customers/'+id, {method:'PATCH', body:JSON.stringify({stage:st, reason:'看板拖拽改阶段'})});
    toast('已移到「'+st+'」', 'ok'); viewBoard($('#view'));
  }catch(e2){ toast(e2.message, 'bad'); }
}
function pressStart(e, id){
  window.__pt = setTimeout(()=>{ window.__pressed = true; pickStage(id); }, 550);
}
function pressEnd(){ clearTimeout(window.__pt); }

function pickStage(id){
  openModal(`<div class="mhead"><h3>改阶段</h3></div>
  <div class="stagelist">${S.stages.map((s,i)=>`<button onclick="moveStage(${id},'${s}')">
    <i style="background:${STAGEHEX[i]||'#c9cdd4'}"></i>${esc(s)}</button>`).join('')}</div>
  <div style="margin-top:14px"><button class="ghost" onclick="closeModal()">取消</button></div>`);
}
async function moveStage(id, st){
  try{ await api('/customers/'+id, {method:'PATCH', body:JSON.stringify({stage:st, reason:'看板改阶段'})});
    toast('已移到「'+st+'」', 'ok'); closeModal(); viewBoard($('#view'));
  }catch(e){ toast(e.message, 'bad'); }
}

function exportCsv(){
  const rows = LAST_ROWS || [];
  if(!rows.length){ toast('没有可导出的数据', 'warn'); return; }
  const cols = [['name','姓名'],['phone','电话'],['community','小区'],['house_type','户型'],['area','面积'],['style','风格'],
    ['decorate_stage','装修阶段'],['budget','预算'],['channel','渠道'],['stage','阶段'],['pool','池'],['grade','意向'],
    ['owner_name','负责人'],['quote_amount','报价'],['deal_amount','成交'],['paid_amount','已收'],['next_follow_at','下次跟进'],
    ['last_follow_at','最近跟进'],['created_at','录入时间'],['measure_at','量尺'],['wechat','微信'],['tags','标签'],['note','备注']];
  const csv = '\ufeff' + [cols.map(c=>c[1]).join(','), ...rows.map(r=>cols.map(c=>{
    const v = r[c[0]]==null?'':String(r[c[0]]).replace(/"/g,'""');
    return /[",\n]/.test(v) ? `"${v}"` : v;
  }).join(','))].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], {type:'text/csv;charset=utf-8'}));
  a.download = 'keflow-客户-'+new Date().toISOString().slice(0,10)+'.csv';
  a.click(); URL.revokeObjectURL(a.href);
  toast(`已导出 ${rows.length} 条`, 'ok');
}

/* 导出 / 备份 */
function dlExport(t){ window.location.href = '/api/export?t=' + encodeURIComponent(t); }
function dlBackup(){ window.location.href = '/api/backups/latest'; }
async function doBackup(){
  try{ const r = await api('/backups', {method:'POST'}); toast('已备份 ' + Math.round((r.bytes||0)/1024) + ' KB', 'ok'); loadBk(); }
  catch(e){ toast(e.message, 'bad'); }
}
async function loadBk(){
  const el = $('#bkInfo'); if(!el) return;
  try{
    const r = await api('/backups'); const b = (r.rows||[])[0];
    el.textContent = b ? `最近备份 ${(b.at||'').slice(5,16).replace('T',' ')} · ${Math.round((b.raw||b.bytes||0)/1024)} KB · 共 ${r.rows.length} 份` : '还没有备份，点「立即备份一份」';
  }catch(e){ el.textContent = ''; }
}


/* ================= 门店外观 ================= */
const BRAND_HEX = { blue:C.pri, green:C.ok, purple:'#7c3aed', red:'#d92d20', black:'#1f2937' };
function pickColor(k){
  S.cache.color = k;
  document.querySelectorAll('.swatch').forEach(b => b.classList.toggle('on', b.dataset.c === k));
  document.body.setAttribute('data-brand', k);
}
function pickLogo(inp){
  const f = inp.files && inp.files[0]; if(!f) return;
  if(!/^image\//.test(f.type)){ toast('请选一张图片', 'bad'); return; }
  const rd = new FileReader();
  rd.onload = () => {
    const img = new Image();
    img.onload = () => {
      const SZ = 256, cv = document.createElement('canvas'); cv.width = SZ; cv.height = SZ;
      const g = cv.getContext('2d'), side = Math.min(img.width, img.height);
      g.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, SZ, SZ);
      const out = cv.toDataURL('image/png');
      if(out.length > 380000){ toast('这张图太大，换一张小一点的', 'bad'); return; }
      S.cache.logo = out;
      const pv = $('#bdPvw'); if(pv) pv.innerHTML = '<img src="' + out + '" alt="">';
      toast('Logo 已选好，点「保存门店外观」生效', 'ok');
    };
    img.onerror = () => toast('这张图片读不出来，换一张试试', 'bad');
    img.src = rd.result;
  };
  rd.readAsDataURL(f);
}
function clearLogo(){
  S.cache.logo = '';
  const pv = $('#bdPvw'); if(pv) pv.innerHTML = '<svg viewBox="0 0 24 24">' + CUBE_SVG + '</svg>';
}
async function saveBrand(){
  const name = ($('#bdName').value || '').trim();
  if(!name){ toast('店名不能空着', 'bad'); return; }
  const body = { brand_name: name, brand_sub: ($('#bdSub').value || '').trim(),
    login_sub: ($('#bdLogin').value || '').trim(), brand_color: S.cache.color || 'blue' };
  if(S.cache.logo !== undefined) body.brand_logo = S.cache.logo;
  try{
    await api('/settings', { method:'POST', body: JSON.stringify(body) });
    applyBrand({ name: body.brand_name, sub: body.brand_sub, login_sub: body.login_sub,
      color: body.brand_color, logo: body.brand_logo !== undefined ? body.brand_logo : ((S.brand && S.brand.logo) || '') });
    toast('门店外观已保存', 'ok');
  }catch(e){ toast(e.message, 'bad'); }
}

/* ================= 回收站 ================= */
async function trashRestore(id){
  try{ await api('/trash/' + id + '/restore', { method:'POST' }); toast('已恢复到客户池', 'ok'); viewAdmin($('#view')); }
  catch(e){ toast(e.message, 'bad'); }
}
async function trashPurge(id){
  if(!confirm('彻底删除这条客户？连同跟进、收款、照片一起删掉，不能恢复。')) return;
  try{ await api('/trash/' + id, { method:'DELETE' }); toast('已彻底删除', 'ok'); viewAdmin($('#view')); }
  catch(e){ toast(e.message, 'bad'); }
}
async function trashRestoreBatch(batch){
  try{ const r = await api('/trash/restore-batch', { method:'POST', body: JSON.stringify({ batch }) });
    toast(`已整批恢复 ${r.n} 户`, 'ok'); viewAdmin($('#view'));
  }catch(e){ toast(e.message, 'bad'); }
}
async function trashPurgeBatch(batch){
  if(!confirm('整批彻底删除？这批客户不能恢复。')) return;
  try{ const r = await api('/trash/purge', { method:'POST', body: JSON.stringify({ batch }) });
    toast(`已彻底删除 ${r.n} 户`, 'ok'); viewAdmin($('#view'));
  }catch(e){ toast(e.message, 'bad'); }
}

/* ================= 清空全部数据 ================= */
function askWipe(){
  const live = (S.cache.trash && S.cache.trash.live) || {};
  const items = [['客户', live.customers], ['跟进记录', live.followups], ['收款记录', live.payments],
    ['报价明细', live.quotes], ['交付进场', live.deliveries]].filter(r => r[1]);
  openModal(`<div class="mhead"><h3 style="color:var(--bad)">清空全部数据</h3>
    <span class="hint">交店前用 · 账号和门店设置不受影响</span></div>
  <div style="background:#fff0ee;border:1px solid #ffd5d0;border-radius:10px;padding:10px 12px;font-size:12.5px;color:#8f1710;line-height:1.8">
    将清空：${items.length ? items.map(r => `${r[0]} ${r[1]} 条`).join('、') : '当前没有业务数据'}。<br>
    数据全部进回收站，30 天内可以整批恢复；旧备份会一起清掉，建议先下载一份留档。</div>
  <label>输入「清空」两个字确认</label><input id="wipeOk" autocomplete="off" placeholder="清空">
  <label>你的登录密码</label><input id="wipePw" type="password" autocomplete="current-password">
  <div style="margin-top:16px;display:flex;gap:8px;flex-wrap:wrap">
    <button class="danger" id="wipeBtn" onclick="wipeGo()" disabled>确认清空</button>
    <button class="ghost" onclick="closeModal()">取消</button>
    <button class="ghost" onclick="dlBackup()">先下载备份</button></div>
  <p class="hint" style="margin-top:10px">清空后其他人会被踢下线，你自己保持登录。</p>`);
  const sync = () => { const b = $('#wipeBtn'); if(b) b.disabled = !($('#wipeOk').value.trim() === '清空' && $('#wipePw').value); };
  $('#wipeOk').addEventListener('input', sync);
  $('#wipePw').addEventListener('input', sync);
}
async function wipeGo(){
  const btn = $('#wipeBtn'); btn.disabled = true; btn.textContent = '正在清空…';
  try{
    const r = await api('/wipe', { method:'POST', body: JSON.stringify({ confirm:'清空', password:$('#wipePw').value }) });
    closeModal(); toast(`已清空 ${r.n} 户，可在回收站整批恢复`, 'ok');
    S.dash = null; S.cache.trash = null; viewAdmin($('#view'));
  }catch(e){ toast(e.message, 'bad'); btn.disabled = false; btn.textContent = '确认清空'; }
}

/* ================= 日志筛选 / 导出 ================= */
function logRowsHtml(rows){
  if(!rows || !rows.length) return '<p class="hint" style="padding:10px 2px">没有符合条件的记录</p>';
  return `<table class="mob"><thead><tr><th>时间</th><th>谁</th><th>动作</th><th>从→到</th><th>原因</th></tr></thead><tbody>
  ${rows.map(x => `<tr><td data-l="时间" class="hint">${esc((x.at||'').slice(5,16).replace('T',' '))}</td>
    <td data-l="谁">${esc(x.actor_name||'')}</td><td data-l="动作">${esc(x.action)}</td>
    <td data-l="从→到">${esc(x.from_val||'')}${x.to_val?' → '+esc(x.to_val):''}</td>
    <td data-l="原因" class="hint">${esc(x.reason||'')}</td></tr>`).join('')}</tbody></table>`;
}
function logQS(){
  const f = S.logF || {}, q = new URLSearchParams();
  Object.keys(f).forEach(k => { if(f[k]) q.set(k, f[k]); });
  return q.toString();
}
function admLogSet(k, v){ S.logF = S.logF || {}; S.logF[k] = v || ''; admLogLoad(); }
function admLogClear(){
  S.logF = {};
  ['lfActor','lfAction','lfQ','lfFrom','lfTo'].forEach(i => { const el = $('#'+i); if(el) el.value = ''; });
  admLogLoad();
}
async function admLogLoad(){
  try{
    const a = await api('/audit' + (logQS() ? '?' + logQS() : ''));
    const box = $('#logBox'); if(box) box.innerHTML = logRowsHtml(a.rows);
    const m = $('#logMeta'); if(m) m.textContent = `共 ${a.total} 条`;
  }catch(e){ toast(e.message, 'bad'); }
}
function dlAudit(){ const q = logQS(); window.location.href = '/api/audit/export' + (q ? '?' + q : ''); }

/* 第三批：提醒铃铛 / 批量导入 */

/* ---------- 提醒铃铛 ---------- */
function bellGroups(){
  const d = S.dash || {};
  const od = d.overdue || [], td = d.todoDue || [], sq = d.staleQuote || [], rc = d.receivable || [];
  const g = [];
  if (od.length) g.push({ t: '逾期未跟进', c: 'var(--bad)', tab: 'follow', items: od.map(x => ({ id: x.id, name: x.name,
    sub: `原定 ${dt(x.next_follow_at)} 跟进 · ${x.stage || ''}${x.owner_name ? ' · ' + x.owner_name : ''}` })) });
  if (td.length) g.push({ t: '今天要跟进', c: 'var(--acc)', tab: 'follow', items: td.map(x => ({ id: x.id, name: x.name,
    sub: `${x.stage || ''}${x.owner_name ? ' · ' + x.owner_name : ''}` })) });
  if (sq.length) g.push({ t: '报价超 7 天未签', c: 'var(--warn)', items: sq.map(x => ({ id: x.id, name: x.name,
    sub: `报价 ¥${money(x.quote_amount)}${x.owner_name ? ' · ' + x.owner_name : ''}` })) });
  if (rc.length) g.push({ t: '应收未收', c: C.violet, tab: 'pay', items: rc.map(x => ({ id: x.id, name: x.name,
    sub: `还差 ¥${money((x.deal_amount || 0) - (x.paid_amount || 0))}` })) });
  return g;
}
function bellCount(){
  const d = S.dash || {};
  return (d.overdue || []).length + (d.staleQuote || []).length + (d.receivable || []).length;
}
function paintBell(){
  const b = document.getElementById('bellN');
  if (!b) return;
  const n = bellCount();
  b.textContent = n > 99 ? '99+' : n;
  b.classList.toggle('zero', !n);
}
async function openBell(){
  if (!S.dash) { try { S.dash = await api('/dashboard'); } catch (e) {} }
  const g = bellGroups();
  const n = bellCount();
  openModal(`<div class="mhead"><h3 style="display:flex;align-items:center;gap:8px">提醒
      <span class="hint" style="font-weight:400">${n ? n + ' 项要处理' : '今天都清空了'}</span></h3>
    <button class="ghost" style="flex:0 0 auto;width:36px;height:36px;padding:0;border-radius:9px;color:var(--mut);font-size:16px;line-height:1" onclick="closeModal()">✕</button></div>
    ${g.length ? g.map(x => `<div class="bsec"><h4><i style="background:${x.c}"></i>${x.t}<span class="hint" style="font-weight:400">${x.items.length}</span></h4>
      ${x.items.map(it => `<button class="blt" onclick="closeModal();openCust(${it.id},'${x.tab||""}')"><b>${esc(it.name)}</b><span>${esc(it.sub)}</span></button>`).join('')}</div>`).join('')
    : `<p class="hint" style="padding:14px 0 6px">没有逾期、没有拖着的报价、没有欠款，今天挺清爽。</p>`}
    <div style="margin-top:16px;display:flex;gap:8px">
      <button class="sm pri" onclick="closeModal();go('home')">去工作台</button>
      <button class="sm" onclick="closeModal();go('warn')">看蓄水池</button>
    </div>`);
}

/* ---------- 批量导入 ---------- */
let IMP_ROWS = null;
const IMP_MAP = {
  '姓名': 'name', '客户': 'name', '客户姓名': 'name', 'name': 'name',
  '电话': 'phone', '手机': 'phone', '手机号': 'phone', '联系电话': 'phone', '电话/微信': 'phone', 'phone': 'phone',
  '小区': 'community', '楼盘': 'community', '小区/楼盘': 'community', '小区名称': 'community', 'community': 'community',
  '地址': 'address', '详细地址': 'address', 'address': 'address',
  '渠道': 'channel', '来源': 'channel', 'channel': 'channel',
  '阶段': 'stage', '当前阶段': 'stage', 'stage': 'stage',
  '意向': 'grade', '意向等级': 'grade', '等级': 'grade', 'grade': 'grade',
  '户型': 'house_type', '面积': 'area', '风格': 'style', '预算': 'budget', '微信': 'wechat', '备注': 'note', 'note': 'note'
};
function parseCsvText(t) {
  t = String(t || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const first = (t.split('\n')[0] || '');
  const tabs = (first.match(/\t/g) || []).length, commas = (first.match(/,/g) || []).length;
  const delim = tabs > commas ? '\t' : (commas === 0 && first.includes(';') ? ';' : ',');
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) { if (ch === '"') { if (t[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === delim) { row.push(cur); cur = ''; }
    else if (ch === '\n') { row.push(cur); cur = ''; if (row.some(x => x.trim() !== '')) rows.push(row); row = []; }
    else cur += ch;
  }
  row.push(cur); if (row.some(x => x.trim() !== '')) rows.push(row);
  return rows;
}
function parseImp(t) {
  const raw = parseCsvText(t);
  if (raw.length < 2) return { rows: [], bad: 0, msg: '至少要有一行表头 + 一行数据' };
  const head = raw[0].map(h => String(h || '').trim().replace(/\s+/g, ''));
  const keys = head.map(h => IMP_MAP[h] || IMP_MAP[h.toLowerCase()] || '');
  if (!keys.includes('name')) return { rows: [], bad: 0, msg: '第一行（表头）里找不到「姓名」列' };
  const rows = [];
  for (let i = 1; i < raw.length; i++) {
    const o = {}; keys.forEach((k, j) => { if (k) o[k] = String(raw[i][j] || '').trim(); });
    rows.push(o);
  }
  return { rows, bad: rows.filter(r => !r.name).length, msg: '' };
}
function askImport() {
  IMP_ROWS = null;
  openModal(`<div class="mhead"><h3>批量导入客户</h3>
    <button class="ghost" style="flex:0 0 auto;width:36px;height:36px;padding:0;border-radius:9px;color:var(--mut);font-size:16px;line-height:1" onclick="closeModal()">✕</button></div>
    <p class="hint" style="line-height:1.8;margin:0 0 12px">Excel 里「另存为 → CSV」后选文件；也可以直接在 Excel 里选中整块（含表头）复制，粘贴到下面的框里。第一行必须是表头，至少要有<b>「姓名」</b>列。</p>
    <div class="row"><div><label>选择 CSV 文件</label><input type="file" id="impFile" accept=".csv,.txt,text/csv" onchange="impFile(this)"></div>
      <div class="btncell"><button class="sm" onclick="dlImportTpl()">下载模板</button></div></div>
    <label>或粘贴表格内容</label>
    <textarea id="impText" placeholder="姓名,电话,小区,渠道,阶段,意向,备注" oninput="impPreview()" style="min-height:110px"></textarea>
    <p class="hint" style="margin-top:8px">可用列：姓名、电话、小区、地址、渠道、阶段、意向(A/B/C)、户型、面积、风格、预算、微信、备注。电话重复的会跳过并提示，不会覆盖已有客户。</p>
    <div id="impPrev" style="margin-top:12px"></div>
    <div style="margin-top:16px;display:flex;gap:8px"><button class="pri" id="impGo" onclick="importGo()">确认导入</button>
      <button class="ghost" onclick="closeModal()">取消</button></div>`);
}
function dlImportTpl() {
  const csv = '\uFEFF姓名,电话,小区,渠道,阶段,意向,备注\r\n张三,13800001111,某某小区,自然客流,新增客户,A,朋友介绍\r\n李四,13800002222,另一小区,线上渠道,意向客户,B,\r\n';
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = 'keflow-客户导入模板.csv'; a.click(); URL.revokeObjectURL(a.href);
}
function impFile(inp) {
  const f = inp.files && inp.files[0]; if (!f) return;
  const rd = new FileReader();
  rd.onload = () => { const el = document.getElementById('impText'); if (el) el.value = String(rd.result || ''); impPreview(); };
  rd.readAsText(f, 'utf-8');
}
function impPreview() {
  const box = document.getElementById('impPrev'); if (!box) return;
  const p = parseImp((document.getElementById('impText') || {}).value || '');
  IMP_ROWS = p.rows.length ? p.rows : null;
  if (p.msg) { box.innerHTML = `<div class="err">${esc(p.msg)}</div>`; return; }
  box.innerHTML = `<div class="hint" style="margin-bottom:8px">识别到 <b style="color:var(--fg)">${p.rows.length}</b> 行客户${p.bad ? `，其中 <b style="color:var(--bad)">${p.bad}</b> 行没有姓名（会被跳过）` : ''}</div>
    <table><thead><tr><th>姓名</th><th>电话</th><th>小区</th><th>渠道</th><th>阶段</th><th>意向</th></tr></thead><tbody>
    ${p.rows.slice(0, 6).map(r => `<tr><td><b>${esc(r.name || '—')}</b></td><td>${esc(r.phone || '')}</td><td>${esc(r.community || '')}</td>
      <td>${esc(r.channel || '')}</td><td>${esc(r.stage || '')}</td><td>${esc(r.grade || '')}</td></tr>`).join('')}
    </tbody></table>${p.rows.length > 6 ? `<p class="hint" style="margin-top:6px">…还有 ${p.rows.length - 6} 行</p>` : ''}`;
}
async function importGo() {
  if (!IMP_ROWS || !IMP_ROWS.length) { toast('先选文件或粘贴表格内容', 'bad'); return; }
  const btn = document.getElementById('impGo'); if (btn) { btn.disabled = true; btn.textContent = '导入中…'; }
  try {
    const r = await api('/customers/import', { method: 'POST', body: JSON.stringify({ rows: IMP_ROWS }) });
    const box = document.getElementById('impPrev');
    if (box) box.innerHTML = `<div class="card" style="margin:0"><h3>导入完成</h3>
      <p style="margin:0 0 8px">成功 <b style="color:var(--ok)">${r.ok}</b> 条 · 重复跳过 <b>${r.dup}</b> 条 · 失败 <b style="color:var(--bad)">${r.fail}</b> 条</p>
      ${r.errors && r.errors.length ? `<div class="hint" style="white-space:pre-wrap;line-height:1.8">${esc(r.errors.join('\n'))}</div>` : ''}
      <div style="margin-top:12px"><button class="pri sm" onclick="closeModal();S.dash=null;go('list')">去看客户列表</button></div></div>`;
    toast(`导入完成：成功 ${r.ok} 条`, r.ok ? 'ok' : 'warn');
    IMP_ROWS = null; S.dash = null;
  } catch (e) {
    toast(e.message, 'bad');
    if (btn) { btn.disabled = false; btn.textContent = '确认导入'; }
  }
}

/* ================= 交付项目 ================= */
const projUsers = async () => { if(!S.cache.projUsers){ try{ S.cache.projUsers = (await api('/assignees')).rows; }catch(e){ S.cache.projUsers = []; } } return S.cache.projUsers; };
const userSel = (id, sel, roles) => { const us = S.cache.projUsers||[]; const fit = roles ? us.filter(u=>(u.roles||[]).some(r=>roles.includes(r))) : us; const list = fit.length ? fit : us;
  return `<select id="${id}">${list.map(u=>`<option value="${u.id}" ${u.id===sel?'selected':''}>${esc(u.name)}</option>`).join('')}</select>`; };
const projStage = (wf,k) => (wf&&wf.stages||[]).find(s=>s.key===k)?.name || k;

async function viewProj(v){
  const canAll = hasPerm('project.view_all');
  // 有「看全部项目」权限的角色默认看本店全部（避免老板/店长一进来看到 0 个）
  const f = S.cache.projF = S.cache.projF || { scope: canAll ? 'all' : 'mine', q: '', stage: '' };
  const qs = new URLSearchParams({ scope: f.scope }); if (f.q) qs.set('q', f.q); if (f.stage) qs.set('stage', f.stage);
  let d; try { d = await api('/projects?' + qs); } catch(e){ v.innerHTML = `<div class="err">${esc(e.message)}</div>`; return; }
  S.workflow = d.workflow;
  const wf = d.workflow, rows = d.rows || [];
  const pview = S.cache.projView || 'list';
  const viewSeg = `<div class="projseg">
    ${canAll ? `<div class="seg"><button class="${f.scope==='mine'?'pri':''}" onclick="S.cache.projF.scope='mine';viewProj($('#view'))">我的进行中</button><button class="${f.scope==='all'?'pri':''}" onclick="S.cache.projF.scope='all';viewProj($('#view'))">全店全部</button></div>` : ''}
    <div class="seg"><button class="${pview==='list'?'pri':''}" onclick="S.cache.projView='list';viewProj($('#view'))">列表</button><button class="${pview==='board'?'pri':''}" onclick="S.cache.projView='board';viewProj($('#view'))">阶段看板</button><button class="${pview==='schedule'?'pri':''}" onclick="S.cache.projView='schedule';viewProj($('#view'))">安装排期</button></div>
  </div>`;
  const boardHtml = `<div class="kboard">${wf.stages.map(st => {
    const list = rows.filter(r => r.stage === st.key);
    return `<div class="kcol"><h4><span>${esc(st.name)}</span><b>${list.length}</b></h4>${
      list.length ? list.map(r => {
        const overdue = r.overdue || (r.due_date && String(r.due_date).slice(0,10) < today);
        const plan = r.next_plan ? String(r.next_plan).slice(0,10) : '';
        return `<div class="kcard" onclick="openProj(${r.id})">
          <div class="kt">${esc(r.cname||'')} · ${esc(r.name)}</div>
          <div class="ks">${person(r.owner_name, 18, r.owner_avatar)}<span>→</span>${person(r.assignee_name, 18, r.assignee_avatar)}</div>
          <div class="ks">${r.due_date ? '<span' + (overdue?' class="risk"':'') + '>约定 ' + esc(r.due_date) + ' ' + (overdue?'· 逾期':'') + '</span>' : ''}${plan ? '<span' + (r.overdue?' class="risk"':'') + '>计划 ' + esc(plan) + '</span>' : ''}${r.open_issues ? '<span class="risk">问题 ' + r.open_issues + '</span>' : ''}</div>
        </div>`;
      }).join('') : '<div class="kempty">暂无订单</div>'
    }</div>`;
  }).join('')}</div>`;
  const today = new Date(Date.now()+8*3600e3).toISOString().slice(0,10);
  const row = r => `<button class="prow" onclick="openProj(${r.id})">
    <div class="l1"><b>${esc(r.cname)} · ${esc(r.name)}</b><span class="tag acc">${esc(r.stage_name)}</span></div>
    <div class="l2"><span>阶段人 ${person(r.assignee_name||r.owner_name)}</span>${r.due_date?`<span>约定 ${esc(r.due_date)}</span>`:''}${r.next_plan?`<span class="${r.overdue?'tag risk':''}">计划 ${esc(String(r.next_plan).slice(0,10))}</span>`:''}${r.open_issues?`<span class="tag risk">${r.open_parts?'待补件 · ':''}${r.open_issues} 个未关闭问题</span>`:''}</div>
    <div class="nx">下一步：${esc(r.next_step||'—')}<span>${r.assignee_name?' · '+esc(r.assignee_name):''}</span></div>
  </button>`;
  const scopeTxt = f.scope === 'all' ? '本店全部' : '我的进行中';
  const emptyHtml = !rows.length
    ? (f.q || f.stage
        ? emptyBox('当前筛选条件下没有项目，试试清空搜索或阶段')
        : (canAll && f.scope === 'mine'
            ? `<div class="card"><p class="hint" style="margin:0 0 10px">当前范围「我的进行中」没有项目。可以切到本店全部看看。</p><button class="sm pri" onclick="S.cache.projF.scope='all';viewProj($('#view'))">查看本店全部</button></div>`
            : emptyBox(f.scope === 'all' ? '本店暂无进行中的交付项目' : '你名下暂无进行中的交付项目')))
    : rows.map(row).join('');
  v.innerHTML = phead('交付项目', `${rows.length} 个进行中 · 当前范围：${scopeTxt}`, hasPerm('project.create')?`<button class="sm pri" onclick="askNewProject()">＋ 新建项目</button>`:'')
    + viewSeg
    + `<div class="card" style="margin-bottom:12px"><div class="row">
        <div><label>搜索客户 / 项目 / 参考号</label><input id="pq" value="${esc(f.q)}" placeholder="输入后回车" onkeydown="if(event.key==='Enter'){S.cache.projF.q=this.value.trim();viewProj(\$('#view'))}" onchange="S.cache.projF.q=this.value.trim();viewProj(\$('#view'))"></div>
        <div><label>阶段</label><select onchange="S.cache.projF.stage=this.value;viewProj(\$('#view'))"><option value="">全部</option>${wf.stages.map(s=>`<option value="${s.key}" ${f.stage===s.key?'selected':''}>${esc(s.name)}</option>`).join('')}</select></div>
      </div></div>`
    + (pview === 'board' ? (rows.length ? boardHtml : emptyHtml) : pview === 'schedule' ? ((typeof renderScheduleSection === 'function') ? renderScheduleSection() : emptyHtml) : emptyHtml);
}

async function openProj(id){
  openModal(loadingBox());
  let d; try { d = await api('/projects/'+id); } catch(e){ $('#modal').innerHTML = `<div class="err">${esc(e.message)}</div>`; return; }
  S.cache.proj = d; await projTab(S.cache.projTab || 'info');
}
async function projTab(t){
  const d = S.cache.proj; if(!d) return; S.cache.projTab = t;
  const p = d.project, wf = d.workflow, st = wf.stages, ci = p.stage_index;
  const active = p.status === 'active';
  const head = `<div class="mhead">
    <div style="display:flex;align-items:flex-start;gap:12px">
      <div class="avlg">${esc((p.cname||'客').slice(0,1))}</div>
      <div style="flex:1;min-width:0"><h3>${esc(p.name)}</h3>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px"><span class="tag">${esc(p.cname)}</span><span class="tag acc">${esc(p.stage_name)}</span>${active?'':'<span class="tag risk">已取消</span>'}${p.drawing_version?`<span class="tag ok">图纸 V${p.drawing_version}</span>`:''}${d.issues.filter(i=>i.status!=='closed').length?`<span class="tag risk">${d.issues.filter(i=>i.status!=='closed').some(i=>/补件/.test(i.type))?'待补件 · ':''}${d.issues.filter(i=>i.status!=='closed').length} 个未关闭问题</span>`:''}</div></div>
      <button class="ghost" style="flex:0 0 auto;width:36px;height:36px;padding:0;border-radius:9px;color:var(--mut);font-size:16px;line-height:1" onclick="closeModal()">✕</button>
    </div>
    <div class="steps">${st.map((s,i)=>`<div class="st ${i<ci?'done':i===ci?'cur':''}"><i>${i<ci?'✓':i+1}</i>${esc(s.name)}</div>`).join('')}</div>
    <p class="hint" style="margin:6px 0 0;line-height:1.7">负责人 ${esc(p.owner_name||'—')}${p.owner_emp_status==='resigned'?'（已离职）':p.owner_emp_status==='leave'?'（已停用）':''} · 下一步 ${esc(p.next_step||'—')}${p.assignee_name?' · '+esc(p.assignee_name)+(p.assignee_status==='resigned'?'（已离职）':p.assignee_status==='leave'?'（已停用）':''):''}${p.due_date?' · 约定交付 '+esc(p.due_date):''}</p>
    <div class="ctabs">${[['info','订单概况'],['log','进度记录',d.nodes.length],['draw','图纸与附件',d.attachments.length],['issue','问题单',d.issues.length],['accept','验收与结案',d.acceptances?d.acceptances.length:0],['hand','交接',d.handovers?d.handovers.length:0],['pay','收款',(d.payments||[]).length],['prod','工厂订单']].map(([k,n,c])=>`<button class="${t===k?'on':''}" onclick="projTab('${k}')">${n}${c?`<i>${c}</i>`:''}</button>`).join('')}</div>
  </div>`;
  let body = '';
  if (t === 'info') {
    const canEdit = hasPerm('project.edit') && active, canCancel = hasPerm('project.cancel') && active;
    body = `<div class="card" style="margin-bottom:12px"><div class="kv">
        <div class="k"><label>安装地址</label><b>${esc(p.install_address||'—')}</b></div>
        <div class="k"><label>安装师傅</label><b>${esc(p.installer_name||'—')}${p.installer_phone?' '+esc(p.installer_phone):''}</b></div>
        <div class="k"><label>进场时间</label><b>${p.install_at?esc(p.install_at):'待安排'}</b></div>
        <div class="k"><label>签约参考号</label><b>${esc(p.ref_no||'—')}</b></div>
        <div class="k"><label>约定交付日期</label><b>${esc(p.due_date||'待确认')}</b></div>
        <div class="k"><label>交付负责人</label><b>${esc(p.owner_name||'—')}</b></div>
        <div class="k"><label>当前确认图纸</label><b>${p.drawing_version?`V${p.drawing_version}`:'<span class="tag risk">尚无确认图纸</span>'}</b></div>
      </div>${p.handover_note?`<p class="hint" style="margin:12px 0 0;padding-top:10px;border-top:1px solid var(--line2)">交接备注：${esc(p.handover_note)}</p>`:''}
      ${p.cancel_reason?`<p class="hint" style="margin:10px 0 0;color:#b42318">取消原因：${esc(p.cancel_reason)}</p>`:''}
      <div class="ta" style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap">${canEdit?`<button class="sm" onclick="editProj()">编辑资料</button>`:''}${canCancel?`<button class="sm danger" onclick="askCancelProj()">取消项目</button>`:''}</div>
    </div>`;
  } else if (t === 'log') {
    const canAdv = hasPerm('project.advance') && active, canCorr = hasPerm('project.correct') && active, canEdit = hasPerm('project.edit') && active;
    const next = st[ci+1];
    const KIND = { create: '创建', shipping: '送货', install: '安装', note: '备注', drawing: '图纸', stage: '阶段推进', correct: '阶段更正' };
    body = `<div class="card" style="margin-bottom:12px">
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        ${canAdv&&next?`<button class="sm pri" onclick="askAdvance()">推进到「${esc(next.name)}」</button>`:''}
        ${canCorr?`<button class="sm" onclick="askCorrect()">更正阶段</button>`:''}
        ${canEdit?`<button class="sm ghost" onclick="askNode('shipping')">登记送货</button><button class="sm ghost" onclick="askNode('install')">登记安装</button><button class="sm ghost" onclick="askNode('note')">写备注</button>`:''}
      </div>
      ${!canAdv&&!canEdit?'<p class="hint" style="margin:10px 0 0">当前角色没有推进或登记权限。</p>':''}
    </div>
    ${p.stage_due_at?`<div class="card" style="margin-bottom:12px"><h3>本阶段截止 <span class="hint" style="font-weight:400">${esc(p.stage_due_at)}</span></h3>${p.stage_due_reason?`<p class="hint">调整原因：${esc(p.stage_due_reason)}</p>`:''}${active&&hasPerm('project.advance')?`<div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap"><input id="sdDue" type="date" value="${esc(p.stage_due_at)}" style="max-width:160px"><input id="sdReason" placeholder="调整截止的原因"><button class="sm" onclick="saveStageDue(${p.id})">调整截止</button></div>`:''}</div>`:''}
    <div class="card" style="margin-bottom:12px"><h3>安装安排 <span class="hint" style="font-weight:400">师傅 / 进场时间</span></h3>
      ${p.installer_name||p.install_at ? `<p class="hint" style="margin:0 0 8px">当前：${esc(p.installer_name||'未指定师傅')} ${esc(p.installer_phone||'')}${p.install_at?' · 进场 '+esc(p.install_at):''}</p>` : '<p class="hint" style="margin:0 0 8px">尚未安排师傅和进场时间</p>'}
      ${active&&(hasPerm('project.advance')||hasPerm('project.edit')||hasPerm('project.close')) ? `<div class="row">
        <div><label>安装师傅</label><input id="ipName" value="${esc(p.installer_name||'')}" placeholder="师傅姓名"></div>
        <div><label>师傅电话</label><input id="ipPhone" value="${esc(p.installer_phone||'')}" placeholder="联系电话"></div>
        <div><label>进场时间</label><input id="ipAt" type="datetime-local" value="${esc((p.install_at||'').slice(0,16))}"></div>
        <div class="btncell"><button class="sm pri" onclick="saveInstallPlan(${p.id})">保存安装安排</button></div>
      </div>` : ''}
    </div>
    <div class="card"><h3>记录 · ${d.nodes.length}</h3>${d.nodes.map(n=>`<div class="tl-item">
        <div class="th"><b>${KIND[n.kind]||esc(n.kind)}</b><span>${dt(n.created_at)} · ${esc(n.actor_name||'')}</span></div>
        ${n.from_stage?`<p class="tc">${esc(projStage(wf,n.from_stage))} → ${esc(projStage(wf,n.to_stage))}${n.reason?` <span class="hint">（${esc(n.reason)}）</span>`:''}</p>`:''}
        ${(n.planned_at||n.done_at)?`<p class="tc">计划 ${esc(n.planned_at||'—')}${n.done_at?` · 实际完成 ${esc(n.done_at)}`:' · <span class="tag">未完成</span>'}</p>`:''}
        ${n.note?`<p class="tc">${esc(n.note)}</p>`:''}
      </div>`).join('')||emptyBox('还没有记录')}</div>`;
  } else if (t === 'draw') {
    const canDraw = hasPerm('project.drawing') && active;
    body = `<div class="card" style="margin-bottom:12px"><h3>确认图纸 · 当前 V${p.drawing_version||0}</h3>
      ${d.attachments.map(a=>`<div class="tl-item"><div class="th"><b>V${a.version}</b><span>${dt(a.created_at)} · ${esc(a.uploaded_name||'')}</span></div>
        <p class="tc">${esc(a.note||'')}</p><a href="/api/file?key=${encodeURIComponent(a.key)}" target="_blank"><img class="thumb" src="/api/file?key=${encodeURIComponent(a.key)}"></a></div>`).join('')||emptyBox('尚未上传确认图纸')}
      ${canDraw?`<div class="row" style="margin-top:12px;padding-top:12px;border-top:1px solid var(--line2)">
        <div><label>${p.drawing_version?'上传新版本（变更原因必填）':'上传确认图纸'}</label><input id="dwFile" type="file" accept="image/*"></div>
        <div><label>变更原因 / 说明</label><input id="dwNote" placeholder="${p.drawing_version?'如：柜体深度改为 550':'如：首版确认图'}"></div>
        <div class="btncell"><button class="sm pri" onclick="uploadDrawing()">发布</button></div>
      </div>`:''}
    </div>`;
  } else if (t === 'hand') {
    const hos = d.handovers || [];
    const canHo = (hasPerm('project.advance') || hasPerm('project.edit')) && active;
    const curChecklist = d.workflow && d.workflow.stages ? null : null;
    const nextStage = st[ci+1];
    body = `<div class="card" style="margin-bottom:12px"><h3>交接 ${nextStage?`· 下一阶段「${esc(nextStage.name)}」`:''}</h3>
      ${canHo&&nextStage?`<div style="margin-top:6px"><button class="sm pri" onclick="askHandover()">发起交接</button></div>`:''}
      ${!nextStage?'<p class="hint">已是最后阶段，无需交接。</p>':''}
    </div>
    <div class="card"><h3>交接记录 · ${hos.length}</h3>${hos.map(h=>`<div class="tl-item">
        <div class="th"><b>${esc(projStage(wf,h.from_stage))} → ${esc(projStage(wf,h.to_stage))}</b><span>${dt(h.created_at)} · ${esc(h.from_name||'')} → ${esc(h.to_name||'')}</span></div>
        <p class="tc">状态：${h.status==='confirmed'?'已确认':h.status==='rejected'?'已退回':'待接收'}${h.reject_note?'（'+esc(h.reject_note)+'）':''}${h.status==='pending'&&h.to_user_id===S.me.id?` · <button class="sm pri" onclick="handoverDecide(${h.id},'confirm')">确认接收</button> <button class="sm danger" onclick="handoverDecide(${h.id},'reject')">退回</button>`:''}</p>
        ${(h.checklist||[]).length?`<div class="hint">${(h.checklist||[]).map(i=>`${i.checked?'✓':(i.na?'○':'✗')}${esc(i.label)}${i.na&&i.na_reason?'（不适用：'+esc(i.na_reason)+'）':''}`).join(' · ')}</div>`:''}
      </div>`).join('')||emptyBox('还没有交接')}</div>`;
  } else if (t === 'pay') {
    const paid = Number(d.order_paid || 0), contract = Number(p.contract_amount || 0);
    const bal = contract > 0 ? Math.max(0, contract - paid) : 0;
    body = `<div class="card" style="margin-bottom:12px"><h3>订单收款 <span class="hint" style="font-weight:400">按订单汇总（不含未归属历史收款）</span></h3>
      <div class="kpis money">
        <div class="kpi"><div class="l">合同额</div><div class="v">${contract ? '¥' + money(contract) : '未设置'}</div></div>
        <div class="kpi"><div class="l">已收</div><div class="v">¥${money(paid)}</div></div>
        <div class="kpi"><div class="l">待收</div><div class="v" style="${bal > 0.5 ? 'color:var(--bad)' : ''}">¥${money(bal)}</div></div>
      </div>
      <p class="hint" style="margin:10px 0 0">仅统计已归属本订单的收款；历史未归属收款由财务在「财务」页归属后计入。</p>
      ${(d.payments || []).length ? (d.payments || []).map(x => `<div class="tl-item"><div class="th"><b>¥${money(x.amount)}</b><span>${esc(String(x.pay_date || '').slice(0,10))} · ${esc(x.method || '')} · ${esc(x.kind || '')}</span></div>${x.note ? '<p class="tc">' + esc(x.note) + '</p>' : ''}</div>`).join('') : emptyBox('本订单暂无收款')}
    </div>`;
  } else if (t === 'prod') {
    body = (typeof renderProductionSection === 'function') ? renderProductionSection(p) : '<div class="card"><h3>工厂订单</h3><p class="hint">生产模块未加载</p></div>';
  } else if (t === 'accept') {
    const acs = d.acceptances || [];
    const canAcc = (hasPerm('project.edit') || hasPerm('project.close')) && active;
    const canPrep = canAcc;
    // 归档逐项状态
    let ai = {}; try { ai = p.archive_items ? JSON.parse(p.archive_items) : {}; } catch (e) { ai = {}; }
    const ARCHIVE = [['contract','合同资料'],['drawing','确认图纸'],['handover','交接记录'],['acceptance','验收记录'],['payment','收款/欠款记录']];
    const archiveRows = ARCHIVE.map(([k,label])=>{
      const cur = ai[k] || {}; const st = cur.status || '';
      return `<div class="kv" style="border-bottom:1px solid var(--line2);padding:6px 0"><div class="k" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <b style="min-width:110px">${label}</b>
        <select class="arcSt" data-key="${k}"><option value="" ${st===''?'selected':''}>未确认</option><option value="done" ${st==='done'?'selected':''}>已完成</option><option value="na" ${st==='na'?'selected':''}>不适用</option></select>
        <input class="arcRs" data-key="${k}" placeholder="不适用原因（选不适用必填）" value="${esc(cur.reason||'')}" style="flex:1;min-width:160px">
      </div></div>`;
    }).join('');
    // 结案缺项提示（逐项告诉用户缺什么）
    const openIss = (d.issues || []).filter(i => i.status !== 'closed');
    const noFollow = openIss.filter(i => !i.follow_owner_id || !i.follow_due_at);
    const missingClose = [];
    if (!acs.length) missingClose.push('验收记录');
    if (noFollow.length) missingClose.push(noFollow.length + ' 个遗留问题未指定后续负责人/截止');
    for (const [k, label] of ARCHIVE) {
      const cur = ai[k] || {};
      if (!cur.status || (cur.status === 'na' && !String(cur.reason || '').trim())) missingClose.push('归档：' + label + (cur.status === 'na' ? '（不适用未填原因）' : ''));
    }
    const outstandingAmt = Math.max(0, Number(p.contract_amount || 0) - Number(d.order_paid || 0));
    if (outstandingAmt > 0.5) {
      if (!(Number(p.close_balance_amount || 0) > 0)) missingClose.push('欠款未收金额');
      if (!String(p.close_balance_reason || '').trim()) missingClose.push('欠款原因');
      if (!p.close_balance_owner_id) missingClose.push('欠款跟进人');
      if (!p.close_next_follow_at) missingClose.push('欠款下次跟进日期');
    }
    const closeHintHtml = `<div class="hint" style="margin-top:10px;line-height:1.7">` +
      (missingClose.length ? `<span style="color:var(--bad)">结案还缺：${esc(missingClose.join('、'))}</span>` : `<span style="color:var(--ok)">验收 / 归档 / 欠款资料已齐</span>`) +
      (openIss.length ? `<br><b>遗留问题（${openIss.length}）：</b>` + openIss.map(i => `<br>· ${esc(i.type)}：${esc(i.descr)} — ` + (i.follow_owner_id && i.follow_due_at ? `已安排后续（截止 ${esc(String(i.follow_due_at).slice(0,10))}）` : `<span style="color:var(--bad)">未安排后续（去「问题单」指定负责人和截止）</span>`)).join('') : '') +
      `</div>`;
    const prepCard = canPrep ? `<div class="card" style="margin-bottom:12px"><h3>结案准备 <span class="hint" style="font-weight:400">欠款 / 归档（结案前逐项校验）</span></h3>
      <div class="row"><div><label>未收金额（元）</label><input id="cbAmt" type="number" value="${p.close_balance_amount||''}"></div>
      <div><label>欠款原因</label><input id="cbReason" value="${esc(p.close_balance_reason||'')}" placeholder="如：尾款约定验收后 30 天付"></div></div>
      <div class="row"><div><label>跟进人（欠款&gt;0时必填，须在职）</label><select id="cbOwner"><option value="">—</option></select></div>
      <div><label>下次跟进（欠款&gt;0时必填）</label><input id="cbNext" type="date" value="${esc(p.close_next_follow_at||'')}"></div></div>
      <label style="margin-top:12px;display:block"><b>归档逐项确认</b></label>${archiveRows}
      ${closeHintHtml}
      <div style="margin-top:10px"><button class="sm pri" onclick="saveClosePrep(${p.id})">保存结案准备</button></div>
    </div>` : '';
    body = prepCard + `<div class="card" style="margin-bottom:12px"><h3>验收记录 · ${acs.length}</h3>
      ${acs.map(a=>`<div class="tl-item"><div class="th"><b>${esc(a.result)}</b><span>${esc(a.at||'')} · ${esc(a.confirmed_by||'')}</span></div>
        ${a.has_legacy?`<p class="tc" style="color:#b42318">遗留问题：${esc(a.legacy_note||'')}</p>`:''}
        ${a.photo_key?`<a href="/api/file?key=${encodeURIComponent(a.photo_key)}" target="_blank"><img class="thumb" src="/api/file?key=${encodeURIComponent(a.photo_key)}"></a>`:''}
      </div>`).join('')||emptyBox('还没有验收记录')}
      ${(d.issues||[]).filter(i=>i.status!=='closed').length?`<p class="hint" style="margin-top:10px;color:var(--bad)">还有 ${(d.issues||[]).filter(i=>i.status!=='closed').length} 个未关闭问题：结案前需关闭，或在问题单里为其指定「后续负责人+截止」</p>`:''}
      ${canAcc?`<div class="row" style="margin-top:12px;padding-top:12px;border-top:1px solid var(--line2)">
        <div><label>验收时间</label><input id="acAt" type="date"></div>
        <div><label>确认人</label><input id="acBy" placeholder="客户/签字人"></div>
        <div><label>验收结果 *</label><input id="acResult" placeholder="如：整体验收通过"></div>
        <div><label>凭证照片</label><input id="acFile" type="file" accept="image/*"></div>
      </div>
      <label style="display:flex;align-items:center;gap:6px;margin-top:8px"><input type="checkbox" id="acLegacy" onchange="$('#acLegacyNote').style.display=this.checked?'':'none'"> 带遗留问题</label>
      <input id="acLegacyNote" placeholder="遗留问题说明（带遗留时必填）" style="display:none">
      <div style="margin-top:10px"><button class="sm pri" onclick="addAcceptance()">登记验收</button></div>`:''}
      ${!active?'<p class="hint" style="margin-top:8px">项目已取消，不能登记验收。</p>':''}
    </div>`;
  } else {
    body = (typeof issueListHtml === 'function') ? issueListHtml(d) : '<div class="card"><h3>问题单</h3><p class="hint">问题单组件未加载，请刷新页面。</p></div>';
  }
  $('#modal').innerHTML = head + body;
}

function custProjCard(c){
  const ps = c.projects || [];
  return `<div class="card" style="margin-bottom:12px"><h3 style="justify-content:space-between"><span>交付项目 · ${ps.length}</span>${hasPerm('project.create')?`<button class="sm pri" style="margin-left:auto" onclick="askNewProject(${c.id})">＋ 创建交付项目</button>`:''}</h3>
    ${ps.map(p=>`<button class="prow" onclick="openProj(${p.id})"><div class="l1"><b>${esc(p.name)}</b><span class="tag ${p.status==='active'?'acc':'risk'}">${p.status==='active'?esc(projStage(S.workflow,p.stage)):'已取消'}</span></div><div class="l2"><span class="tag acc">${esc(p.stage_name||'')}</span>${person(p.current_name||p.owner_name, 20, p.current_avatar||p.owner_avatar)}<span>下一步 ${esc(p.next_step||'—')}</span></div></button>`).join('')||'<p class="hint">签约后在这里创建交付项目，接手的人不用翻微信群。</p>'}
  </div>`;
}
async function askNewProject(cid){
  await projUsers();
  let custOpts = `<option value="${cid||''}">${cid?'当前客户':'请选择客户'}</option>`;
  if(!cid){ let rows=[]; try{ rows=(await api('/customers?q=&sort=updated')).rows.filter(c=>c.stage!=='已结案').slice(0,200); }catch(e){}
    custOpts = `<option value="">请选择客户</option>` + rows.map(c=>`<option value="${c.id}">${esc(c.name)}${c.community?' · '+esc(c.community):''}</option>`).join(''); }
  openModal(`<div class="mhead"><h3>创建交付项目</h3></div>
    <div class="row"><div><label>客户 *</label><select id="npCid" ${cid?'disabled':''}>${custOpts}</select></div>
      <div><label>项目名称 *</label><input id="npName" placeholder="如：厨房订单 / 全屋"></div>
      <div><label>交付负责人 *</label>${userSel('npOwner')}</div></div>
    <label>安装地址 *</label><input id="npAddr" placeholder="${cid?'默认带入客户地址，可改':''}">
    <div class="row"><div><label>签约参考号</label><input id="npRef"></div><div><label>约定交付日期（可留空待确认）</label><input id="npDue" type="date"></div></div>
    <label>交接备注</label><input id="npNote" placeholder="电梯、楼梯、超长板、卸货位置、现场条件等">
    <p class="hint" style="margin-top:8px">创建后进入「${esc((S.workflow&&S.workflow.stages[0]||{}).name||'待交接')}」，交付负责人会收到待办。</p>
    <div style="margin-top:16px;display:flex;gap:8px"><button class="pri" id="npGo" onclick="newProjectGo(${cid||0})">创建</button><button class="ghost" onclick="closeModal()">取消</button></div>`);
  if(cid){ try{ const c=(await api('/customers/'+cid)).customer; const a=$('#npAddr'); a.value=c.address||c.community||''; const o=$('#npOwner'); if(c.owner_id&&o.querySelector(`option[value="${c.owner_id}"]`)) o.value=c.owner_id; }catch(e){} }
}
async function newProjectGo(cid){
  const body = { name:$('#npName').value.trim(), install_address:$('#npAddr').value.trim(), owner_id:Number($('#npOwner').value), ref_no:$('#npRef').value.trim(), due_date:$('#npDue').value, handover_note:$('#npNote').value.trim() };
  const id = cid || Number($('#npCid').value);
  if(!id){ toast('请选择客户','bad'); return; }
  const btn=$('#npGo'); btn.disabled=true;
  try{ const r=await api('/customers/'+id+'/projects',{method:'POST',body:JSON.stringify(body),headers:{'idem-key':'np-'+Date.now()+'-'+Math.random().toString(36).slice(2,8)}});
    toast(r.duplicate?'这个项目已经创建过了':'已创建，已交给交付负责人','ok'); closeModal(); if(S.tab==='proj') viewProj($('#view')); if(S.cache.cust&&S.cache.cust.id===id){ await openCust(id); custTab('dlv'); } else if(S.tab==='proj'){} 
  }catch(e){ toast(e.message,'bad'); btn.disabled=false; }
}
function editProj(){ const p=S.cache.proj.project; openModal(`<div class="mhead"><h3>编辑资料</h3></div>
  <div class="row"><div><label>项目名称</label><input id="epName" value="${esc(p.name)}"></div><div><label>交付负责人</label>${userSel('epOwner',p.owner_id)}</div></div>
  <label>安装地址</label><input id="epAddr" value="${esc(p.install_address||'')}">
  <div class="row"><div><label>签约参考号</label><input id="epRef" value="${esc(p.ref_no||'')}"></div><div><label>约定交付日期</label><input id="epDue" type="date" value="${esc(p.due_date||'')}"></div></div>
  <label>交接备注</label><input id="epNote" value="${esc(p.handover_note||'')}">
  <div style="margin-top:16px;display:flex;gap:8px"><button class="pri" onclick="saveProj()">保存</button><button class="ghost" onclick="projTab('info')">返回</button></div>`); }
async function saveProj(){ const p=S.cache.proj.project; try{ await api('/projects/'+p.id,{method:'PATCH',body:JSON.stringify({name:$('#epName').value,install_address:$('#epAddr').value,owner_id:Number($('#epOwner').value),ref_no:$('#epRef').value,due_date:$('#epDue').value,handover_note:$('#epNote').value})}); toast('已保存','ok'); await openProj(p.id); projTab('info'); }catch(e){ toast(e.message,'bad'); } }
function askCancelProj(){ const p=S.cache.proj.project; openModal(`<div class="mhead"><h3>取消项目</h3></div><p class="hint">取消后保留全部历史记录，不能再推进。</p><label>取消原因 *</label><input id="cpReason"><div style="margin-top:16px;display:flex;gap:8px"><button class="pri" onclick="cancelProjGo()">确认取消</button><button class="ghost" onclick="projTab('info')">返回</button></div>`); }
async function cancelProjGo(){ const p=S.cache.proj.project; try{ await api('/projects/'+p.id+'/cancel',{method:'POST',body:JSON.stringify({reason:$('#cpReason').value})}); toast('项目已取消','ok'); await openProj(p.id); }catch(e){ toast(e.message,'bad'); } }
function askAdvance(){ const d=S.cache.proj, p=d.project, next=d.workflow.stages[p.stage_index+1]; const isLast=p.stage_index+1===d.workflow.stages.length-1;
  const toArrival = next.role==='hw';  // 进入「到货类」阶段：自动双推（交付+后端）
  openModal(`<div class="mhead"><h3>推进到「${esc(next.name)}」</h3></div>
    ${isLast?'<p class="hint">这是最后一个阶段。结案前须验收完成且无未关闭问题。</p>':`<div class="row">${hasPerm('project.assign')?`<div><label>下一步责任人（可指定，也可留空按「${esc(next.name)}」岗位自动分配）</label>${userSel('adAssignee',0,toArrival?[]:[next.role].filter(Boolean))}</div>`:`<div><label>下一步责任人</label><input value="按「${esc(next.name)}」岗位自动分配" disabled></div>`}<div><label>下一步要做什么</label><input id="adStep" value="${esc(next.name)}"></div></div>`}
    ${toArrival?`<div class="row"><div><label>同时派给的「后端」（跟到货/五金）*</label>${userSel('adHw',0,['hw'])}</div></div><p class="hint" style="margin:-4px 0 8px">下单完成后，交付接送装、后端接「到货/五金」工单，两边同时亮起。</p>`:''}
    <label>备注</label><input id="adNote" placeholder="可填交接说明、现场情况">
    <div style="margin-top:16px;display:flex;gap:8px"><button class="pri" onclick="advanceGo()">确认推进</button><button class="ghost" onclick="projTab('log')">返回</button></div>`); }
async function advanceGo(){ const p=S.cache.proj.project, d=S.cache.proj, next=d.workflow.stages[p.stage_index+1]; const isLast=p.stage_index+1===d.workflow.stages.length-1; const toArrival=next.role==='hw';
  try{ const r=await api('/projects/'+p.id+'/stage',{method:'POST',body:JSON.stringify({to:next.key,assignee_id:(isLast||!hasPerm('project.assign'))?0:Number($('#adAssignee')?.value||0),hw_assignee_id:toArrival?Number($('#adHw')?.value||0):0,next_step:$('#adStep')?.value,note:$('#adNote').value})}); toast(r.auto_issue_id?'已推进，已同时派给后端跟到货':'已推进','ok'); await openProj(p.id); projTab('log'); }catch(e){ toast(e.message,'bad'); } }
function askCorrect(){ const d=S.cache.proj, p=d.project; openModal(`<div class="mhead"><h3>更正阶段</h3></div><p class="hint">跳阶或回退会记入记录，必须写原因。</p>
  <div class="row"><div><label>改为</label><select id="coTo">${d.workflow.stages.map(s=>`<option value="${s.key}" ${s.key===p.stage?'selected':''}>${esc(s.name)}</option>`).join('')}</select></div><div><label>下一步责任人</label>${userSel('coAssignee',p.assignee_id)}</div></div>
  <label>原因 *</label><input id="coReason"><div style="margin-top:16px;display:flex;gap:8px"><button class="pri" onclick="correctGo()">确认更正</button><button class="ghost" onclick="projTab('log')">返回</button></div>`); }
async function correctGo(){ const p=S.cache.proj.project; try{ await api('/projects/'+p.id+'/stage',{method:'POST',body:JSON.stringify({to:$('#coTo').value,assignee_id:Number($('#coAssignee').value),reason:$('#coReason').value,note:''})}); toast('已更正','ok'); await openProj(p.id); projTab('log'); }catch(e){ toast(e.message,'bad'); } }
function askNode(kind){ const N={shipping:['送货','计划送货日期'],install:['安装','计划安装日期'],note:['备注','']}; const [t,lab]=N[kind];
  openModal(`<div class="mhead"><h3>登记${t}</h3></div>${kind!=='note'?`<div class="row"><div><label>${lab}</label><input id="ndPlan" type="date"></div><div><label>实际完成日期</label><input id="ndDone" type="date"></div></div>`:''}<label>${kind==='note'?'备注 *':'说明'}</label><input id="ndNote" placeholder="${kind==='install'?'电梯、楼梯、超长板、卸货位置、现场是否具备施工条件':''}">
  <div style="margin-top:16px;display:flex;gap:8px"><button class="pri" onclick="nodeGo('${kind}')">保存</button><button class="ghost" onclick="projTab('log')">返回</button></div>`); }
async function nodeGo(kind){ const p=S.cache.proj.project; try{ await api('/projects/'+p.id+'/nodes',{method:'POST',body:JSON.stringify({kind,planned_at:$('#ndPlan')?.value,done_at:$('#ndDone')?.value,note:$('#ndNote').value})}); toast('已登记','ok'); await openProj(p.id); projTab('log'); }catch(e){ toast(e.message,'bad'); } }
async function uploadDrawing(){ const p=S.cache.proj.project; const f=$('#dwFile').files[0]; if(!f){ toast('请选择图纸图片','bad'); return; }
  try{ toast('上传中…'); const key=await upPhoto(f,p.customer_id); await api('/projects/'+p.id+'/drawings',{method:'POST',body:JSON.stringify({key,note:$('#dwNote').value})}); toast('图纸已发布','ok'); await openProj(p.id); projTab('draw'); }catch(e){ toast(e.message,'bad'); } }
async function addAcceptance(){ const p=S.cache.proj.project; const result=($('#acResult').value||'').trim();
  if(!result){ toast('请填验收结果','bad'); return; }
  const has_legacy=$('#acLegacy').checked, legacy_note=has_legacy?($('#acLegacyNote').value||'').trim():'';
  if(has_legacy&&!legacy_note){ toast('带遗留问题请写明说明','bad'); return; }
  const f=$('#acFile').files[0];
  try{ let photo_key=null; if(f){ toast('上传凭证…'); photo_key=await upPhoto(f,p.customer_id); }
    await api('/projects/'+p.id+'/acceptance',{method:'POST',body:JSON.stringify({at:$('#acAt').value,confirmed_by:$('#acBy').value.trim(),result,has_legacy,legacy_note,photo_key})});
    toast('验收已登记','ok'); await openProj(p.id); projTab('accept');
  }catch(e){ toast(e.message,'bad'); } }

/* ================= 站内消息中心 ================= */
async function paintMsgBell(){
  const el=document.getElementById('msgBellN'); if(!el) return;
  try{ const r=await api('/messages/unread'); const n=r.unread||0; el.textContent=n>99?'99+':n; el.classList.toggle('zero',!n); }catch(e){}
}
async function openMsgCenter(){
  let d; try{ d=await api('/messages'); }catch(e){ toast(e.message,'bad'); return; }
  const rows=d.rows||[];
  const row=m=>`<button class="blt" onclick="msgOpen(${m.id},${m.project_id||0},${!!m.read_at},'${esc(m.kind||"")}')">
    <b>${esc(m.title)}${m.read_at?'':' <i style="display:inline-block;width:6px;height:6px;border-radius:50%;background:var(--bad);vertical-align:middle"></i>'}</b>
    <span>${esc(m.cname?m.cname+' · ':'')}${esc(m.project_name||'')}${m.next_step?' · 下一步：'+esc(m.next_step):''} · ${esc((m.created_at||'').slice(5,16).replace('T',' '))}</span></button>`;
  openModal(`<div class="mhead"><h3>消息 <span class="hint" style="font-weight:400">${rows.filter(m=>!m.read_at).length} 条未读</span></h3>
    <button class="ghost" style="flex:0 0 auto;width:36px;height:36px;padding:0;border-radius:9px;color:var(--mut);font-size:16px;line-height:1" onclick="closeModal()">✕</button></div>
    ${rows.length?rows.map(row).join(''):'<p class="hint" style="padding:14px 0 6px">没有新消息。轮到你的活会出现在这里。</p>'}
    ${rows.length?'<div style="margin-top:16px"><button class="sm" onclick="msgReadAll()">全部标为已读</button></div>':''}`);
}
async function msgOpen(id,pid,read,kind){
  try{ if(!read) await api('/messages/read',{method:'POST',body:JSON.stringify({id})}); }catch(e){}
  paintMsgBell();
  if(kind==='transfer_request'){ closeModal(); go('home'); return; }
  if(kind==='handover_pending'){ closeModal(); await openProj(pid); projTab('hand'); return; }
  if(pid){ closeModal(); openProj(pid); } else { openMsgCenter(); }
}
async function msgReadAll(){ try{ await api('/messages/read',{method:'POST',body:JSON.stringify({all:true})}); toast('已全部标为已读','ok'); paintMsgBell(); openMsgCenter(); }catch(e){ toast(e.message,'bad'); } }

/* ================= 老板首页：订单实时动态 ================= */
const EVT_ICON={create:'＋',stage:'→',correct:'⇄',drawing:'图',node_shipping:'车',node_install:'装',node_note:'注',issue_create:'!',issue_assign:'派',issue_transfer:'派',issue_accept:'接',issue_submit:'核',issue_review:'核',issue_return:'↩',issue_close:'✓',issue_reopen:'↻',issue_pending:'!'};
function evtLine(e){
  const risk=e.risk?' style="border-left-color:var(--bad)"':'';
  const who=e.actor_name?(e.actor_name+(e.actor_role?' · '+esc(e.actor_role):'')):'';
  const proj=e.project_name?(esc(e.cname||'')+' · '+esc(e.project_name)):(e.cname||'');
  const next=e.next_step?`<span class="nx">下一步：${esc(e.next_step)}${e.assignee_name?' · '+esc(e.assignee_name):''}</span>`:'';
  const pid=e.project_id?` onclick="openProj(${e.project_id})"`:'';
  return `<div class="evt${e.risk?' risk':''}"${risk}${pid}>
    <span class="ei">${EVT_ICON[e.action]||'·'}</span>
    <div style="flex:1;min-width:0"><div class="et"><b>${esc(proj)}</b><span>${esc((e.created_at||'').slice(11,16))}</span></div>
    <div class="ed">${esc(e.summary||e.action)}${who?' — '+esc(who):''}</div>${next}</div></div>`;
}
function renderFeedCard(){
  const open = S.cache.feedOpen !== false;
  return `<div class="card" id="feedCard"><h3><span>订单实时动态</span><span class="hint" id="feedSync" style="font-weight:400">同步中…</span>
    <span style="margin-left:auto;display:flex;gap:6px">
      <button class="sm pri" onclick="openEventsAll()">查看全部</button>
      <button class="sm ghost" onclick="toggleFeed()">${open?'收起':'展开'}</button>
    </span></h3>
    <div class="feed" id="feed" style="${open?'':'display:none'}">${loadingBox()}</div></div>`;
}
function toggleFeed(){ S.cache.feedOpen = S.cache.feedOpen === false; const f=document.getElementById('feed'); const card=document.getElementById('feedCard'); if(f){ f.style.display = S.cache.feedOpen ? '' : 'none'; } const b=card&&card.querySelector('h3 button'); if(b) b.textContent = S.cache.feedOpen ? '收起' : '展开'; }
let FEED_TIMER=null, FEED_SINCE=0;
async function feedPoll(){
  try{
    const r=await api('/events?since='+FEED_SINCE);
    const feed=document.getElementById('feed'); if(!feed){ stopFeed(); return; }
    if(r.rows&&r.rows.length){
      FEED_SINCE=r.since||FEED_SINCE;
      const html=r.rows.map(evtLine).join('');
      // 首次有数据直接铺；后续追加到顶部不打断（记录滚动位置）
      if(feed.dataset.init!=='1'){ feed.innerHTML=html; feed.dataset.init='1'; }
      else { feed.querySelector('.feed-empty')?.remove(); feed.insertAdjacentHTML('afterbegin',html); }
      // 列表只保留最近 12 条，避免卡片过长
      const evts=feed.querySelectorAll('.evt'); if(evts.length>12) for(let i=12;i<evts.length;i++) evts[i].remove();
    } else if(feed.dataset.init!=='1'){ feed.innerHTML='<p class="hint feed-empty" style="padding:8px 2px">暂无动态。员工正常开展业务，这里会自动出现。</p>'; feed.dataset.init='1'; }
    const s=document.getElementById('feedSync'); if(s) s.textContent='最近同步 '+new Date().toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
  }catch(e){ const s=document.getElementById('feedSync'); if(s) s.textContent='同步失败，稍后重试'; }
}
function startFeed(){ stopFeed(); feedPoll(); FEED_TIMER=setInterval(feedPoll,4000); }
function stopFeed(){ if(FEED_TIMER){ clearInterval(FEED_TIMER); FEED_TIMER=null; } }

/* ================= 我的待办（交付项目 + 问题单，按岗位差异化） ================= */
/* 岗位配方：每个角色决定看哪几段、标题文案、以及项目段按阶段关键词过滤（空=不过滤） */
const HOME_RECIPE = {
  owner:    { order:['overdue','proj','issue','review','pending'], projTitle:'待推进的交付（全店）', issueTitle:'待处理工单' },
  admin:    { order:['overdue','proj','issue','review','pending'], projTitle:'待推进的交付（全店）', issueTitle:'待处理工单' },
  manager:  { order:['overdue','proj','issue','review','pending'], projTitle:'待推进的交付（本店）', issueTitle:'待处理工单' },
  gm:       { order:['overdue','proj','issue','review','pending'], projTitle:'待推进的交付', issueTitle:'待处理工单' },
  sales:    { order:['overdue','proj','issue'],                    projTitle:'我要交接/跟进的单', issueTitle:'我的工单' },
  scheme:   { order:['overdue','proj','issue'], projKw:['方案'],    projTitle:'待我出/确认方案',  issueTitle:'设计类问题' },
  detail:   { order:['overdue','proj','issue'], projKw:['深化','图纸','下单'], projTitle:'待我深化/出图/下单', issueTitle:'工厂/木作问题' },
  hw:       { order:['overdue','issue','proj'], projKw:['到货','发货','下单'], projTitle:'待跟进的到货/下单', issueTitle:'五金/补件问题' },
  butler:   { order:['overdue','overdueProj','review','proj','issue','submitted'], projTitle:'待我送装/验收', issueTitle:'待我处理的售后', reviewTitle:'待我复核', submittedTitle:'我提交的售后' },
  finance:  { order:['overdue'] },
  hr:       { order:[] },
};
/* 人事工作台：只用员工档案数据（不碰客户/经营数据），组件随后续阶段补充 */
async function renderHrHome(v){
  let r; try{ r = await api('/employees'); }catch(e){ return; }
  if(S.tab!=='home') return;
  const rows = r.rows || [];
  const active = rows.filter(e=>e.status==='active').length, noAcc = rows.filter(e=>!e.has_account).length, other = rows.length - active;
  const kpi = (l, n) => `<div class="kpi"><div class="l">${l}</div><div class="v">${n}</div></div>`;
  const wrap = document.createElement('div');
  wrap.innerHTML = `<div class="card" style="margin-top:12px"><h3>人事概览 <span class="hint" style="font-weight:400">员工档案实时统计，不含客户与经营数据</span></h3>
    <div class="kpis" style="margin:0">${kpi('在职员工', active)}${kpi('离职 / 停用', other)}${kpi('未开通账号', noAcc)}</div>
    <div style="margin-top:14px"><button class="sm pri" onclick="go('admin')">人员管理</button></div></div>`;
  v.appendChild(wrap);
}
async function renderWorkbench(designHtml){
  let w; try{ w=await api('/workbench'); }catch(e){ return designHtml || ''; }
  const role = S.me.role || 'sales';
  const recipeKey = S.template || role;
  const rec = HOME_RECIPE[recipeKey] || HOME_RECIPE.sales;
  const projRows = rec.projKw ? (w.projects||[]).filter(p=> rec.projKw.some(kw=>String(p.stage||'').includes(kw))) : (w.projects||[]);
  const sec=(title,color,rows,fn)=> rows&&rows.length
    ? `<div class="todo"><h4><i style="background:${color}"></i>${title}<b>${rows.length}</b></h4>${rows.slice(0,6).map(fn).join('')}</div>` : '';
  const projFn=p=>{ const today=new Date(Date.now()+8*3600e3).toISOString().slice(0,10); const od=p.stage_due_at&&String(p.stage_due_at).slice(0,10)<today; return `<div class="ti" onclick="openProj(${p.id})"><b>${esc(p.cname||'')} · ${esc(p.name)}</b><span>${esc(p.stage)}${p.next_step?' · '+esc(p.next_step):''}${p.due_date?' · 约定 '+esc(p.due_date):''}${p.stage_due_at?' · 截止 <span style="'+(od?'color:var(--bad);font-weight:600':'')+'">'+esc(String(p.stage_due_at).slice(0,10))+(od?'（逾期）':'')+'</span>':''}${p.plan_at?' · 计划 '+esc(p.plan_at):''}</span></div>`; };
  const issueFn=i=>`<div class="ti" onclick="openProj(${i.project_id})"><b>${esc(i.cname||'')} · ${esc(i.project_name||'')}</b><span>${esc(i.type)}：${esc(i.descr||'')}${i.due_at?' · 期限 '+esc(i.due_at):''}</span></div>`;
  const handoverFn=h=>`<div class="ti" onclick="openProj(${h.project_id});projTab('hand')"><b>${esc(h.cname||'')} · ${esc(h.project_name||'')}</b><span>${esc(h.from_name||'')} 发起交接 → ${esc(projStage(S.workflow,h.from_stage))} → ${esc(projStage(S.workflow,h.to_stage))}</span></div>`;
  const transferFn=t=>`<div class="ti" onclick="openTransfer(${t.id})"><b>${esc(t.from_name||'')} → ${esc(t.to_name||'')}</b><span>${esc(t.summary||'')}${t.reason?' · '+esc(t.reason):''}</span></div>`;
  const finFn=f=>`<div class="ti" onclick="go('finance')"><b>${esc(f.cname||'')} · ${esc(f.name)}</b><span>合同 ¥${money(f.contract_amount)} · 已收 ¥${money(f.paid)} · 欠 ¥${money((f.contract_amount||0)-(f.paid||0))}</span></div>`;
  const refundFn=r=>`<div class="ti" onclick="go('finance')"><b>${esc(r.customer_name||'')}${r.project_name?' · '+esc(r.project_name):''}</b><span>退款 ¥${money(r.amount)} · ${esc(r.reason||'')} · ${esc(r.requested_name||'')}</span></div>`;
  const pool = {
    helper:      sec('我协同的售后', C.violet, w.helperIssues, issueFn),
    handovers:   sec('待我确认的交接', C.pri, w.handoversPending, handoverFn),
    transfers:   sec('待我确认的转交', '#0d9488', w.transfers, transferFn),
    refunds:     sec('待审批退款', C.bad, w.refundsPending, refundFn),
    finance:     sec('待收款/对账', '#0d9488', w.finance, finFn),
    overdue:     sec('逾期待处理', C.bad, w.overdue, issueFn),
    overdueProj: sec('逾期未完成的计划', C.bad, w.overdueProjects, projFn),
    proj:        sec(rec.projTitle||'待推进的交付', C.pri, projRows, projFn),
    issue:       sec(rec.issueTitle||'待处理工单', C.warn, w.issues, issueFn),
    review:      sec(rec.reviewTitle||'待我复核', C.violet, w.review, issueFn),
    pending:     sec('待派单', C.bad, w.pending, issueFn),
    submitted:   sec(rec.submittedTitle||'我提交的', '#0d9488', w.submitted, issueFn),
  };
  /* 待办类与交付类分两张卡：设计工作台（含我的任务）插在「待办之后、交付项目之前」 */
  const DELIVERY = ['proj','issue'];
  const todoBlocks = rec.order.filter(k=>!DELIVERY.includes(k)).map(k=>pool[k]).filter(Boolean).join('');
  const deliveryBlocks = rec.order.filter(k=>DELIVERY.includes(k)).map(k=>pool[k]).filter(Boolean).join('');
  const dh = designHtml || '';
  if(!todoBlocks && !dh && !deliveryBlocks) return '';
  const todoCard = todoBlocks ? `<div class="card" style="margin-top:12px"><h3>我的待办 <span class="hint" style="font-weight:400">轮到你的活，办完自动消失</span></h3><div class="todo-grid">${todoBlocks}</div></div>` : '';
  const deliveryCard = deliveryBlocks ? `<div class="card" style="margin-top:12px"><h3>交付项目 / 工单 <span class="hint" style="font-weight:400">${esc(rec.projTitle||'按岗位筛选')}</span></h3><div class="todo-grid">${deliveryBlocks}</div></div>` : '';
  return todoCard + dh + deliveryCard;
}

/* ================= 人事档案 ================= */
function empList(){ return S.cache.employees||[]; }
/* 数据范围（规划 17.3）：all 全店 / users 指定人员 / team 所属团队 / dept 所属部门 / self 仅本人 */
const SCOPE_NAME = { all: '全店', users: '指定人员', team: '所属团队', dept: '所属部门', self: '仅本人' };
function empScopePick(){ const el=$('#eaUsers'); if(el) el.style.display=$('#eaScope').value==='users'?'block':'none'; }
async function empEdit(id){
  const e = id ? empList().find(x=>x.id===id) : null;
  const mgrOpts = empList().filter(x=>!e||x.id!==e.id).map(x=>`<option value="${x.id}" ${e&&e.manager_id===x.id?'selected':''}>${esc(x.name)}（${esc(x.employee_no)}）</option>`).join('');
  openModal(`<div class="mhead"><h3>${e?'编辑员工':'新增员工'}</h3></div>
    <div class="row"><div><label>姓名 *</label><input id="emName" value="${e?esc(e.name):''}"></div>
    <div><label>工号（留空自动生成）</label><input id="emNo" value="${e?esc(e.employee_no):''}" ${e?'disabled':''}></div></div>
    <div class="row"><div><label>部门</label><input id="emDept" value="${e?esc(e.department||''):''}" placeholder="如 销售部"></div>
    <div><label>岗位（多个用逗号分隔）</label><input id="emPos" value="${e?esc(e.position||''):''}" placeholder="如 销售,方案"></div></div>
    <div class="row"><div><label>直属负责人</label><select id="emMgr"><option value="">无</option>${mgrOpts}</select></div>
    <div><label>入职日期</label><input id="emHire" type="date" value="${e?esc(e.hire_date||''):''}"></div>
    <div><label>电话</label><input id="emPhone" value="${e?esc(e.phone||''):''}"></div></div>
    <div style="margin-top:16px;display:flex;gap:8px"><button class="pri" onclick="empSave(${id||0})">保存</button><button class="ghost" onclick="closeModal()">取消</button></div>`);
}
async function empSave(id){
  const nm = $('#emName').value.trim();
  const body = { name: nm, department:$('#emDept').value.trim(), position:$('#emPos').value.trim(), manager_id:Number($('#emMgr').value)||0, hire_date:$('#emHire').value, phone:$('#emPhone').value.trim() };
  try{
    if(id) await api('/employees/'+id,{method:'PATCH',body:JSON.stringify(body)});
    else { const no=$('#emNo').value.trim(); if(no) body.employee_no=no; await api('/employees',{method:'POST',body:JSON.stringify(body)}); }
    toast('已保存','ok'); closeModal(); viewAdmin($('#view'));
  }catch(e){ toast(e.message,'bad'); }
}
async function empAccount(id){
  const e = empList().find(x=>x.id===id); if(!e) return;
  const roles = S.rolesMeta||[]; const cur = new Set(e.roles||[]);
  // 数据范围：指定人员时列出其它在职、已开通账号的人员（/assignees 已排除离职与 admin）
  const sc = e.data_scope||'self', fixedAll = sc==='all';
  let people=[]; if(!fixedAll){ try{ people=(await api('/assignees')).rows.filter(x=>x.id!==e.user_id); }catch(err){} }
  openModal(`<div class="mhead"><h3>${e.has_account?'账号与角色':'开通账号'} · ${esc(e.name)}</h3></div>
    ${e.has_account?'':`<label>登录账号 *</label><input id="eaUser" placeholder="拼音，如 zhaoliu" autocapitalize="none">`}
    <label>${e.has_account?'修改密码（留空不改）':'初始密码 *'}</label><input id="eaPw" placeholder="至少 6 位" value="${e.has_account?'':'123456'}">
    <label style="margin-top:10px">系统角色（可多选）</label>
    <div style="display:flex;gap:8px;flex-wrap:wrap">${roles.map(r=>`<label class="tag" style="cursor:pointer"><input type="checkbox" class="eaRole" value="${r.key}" ${cur.has(r.key)?'checked':''} style="width:auto;margin-right:4px">${esc(r.name)}</label>`).join('')}</div>
    <label style="margin-top:10px">数据范围</label>
    <select id="eaScope" onchange="empScopePick()" ${fixedAll?'disabled':''}>${fixedAll?'<option>全店（由角色「看全店客户」权限决定）</option>':['self','team','dept','users'].map(k=>`<option value="${k}" ${sc===k?'selected':''}>${SCOPE_NAME[k]}</option>`).join('')}</select>
    <div class="hint" style="margin-top:4px;line-height:1.6">所属团队 / 部门由角色的「看团队数据」「看部门数据」权限决定；指定人员 = 本人 + 所选人员名下的客户，不再叠加团队 / 部门。</div>
    <div id="eaUsers" style="display:${sc==='users'?'block':'none'};margin-top:8px;max-height:220px;overflow:auto;border:1px solid var(--line);border-radius:8px;padding:6px 8px">
      <div style="display:flex;gap:8px;flex-wrap:wrap">${people.map(x=>`<label class="tag" style="cursor:pointer;max-width:100%"><input type="checkbox" class="eaUser" value="${x.id}" ${(e.scope_user_ids||[]).includes(x.id)?'checked':''} style="width:auto;margin-right:4px">${esc(x.name)}${x.department?` · ${esc(x.department)}`:''}</label>`).join('')||'<span class="hint">没有其它在职人员可选</span>'}</div>
    </div>
    <div style="margin-top:16px;display:flex;gap:8px"><button class="pri" onclick="empAccountSave(${id})">保存</button><button class="ghost" onclick="closeModal()">取消</button></div>`);
}
async function empAccountSave(id){
  const e = empList().find(x=>x.id===id); if(!e) return;
  const body = { roles: [...document.querySelectorAll('.eaRole:checked')].map(x=>x.value) };
  const sel = $('#eaScope');
  if(sel && !sel.disabled){
    body.data_scope = sel.value;
    if(body.data_scope==='users'){ body.scope_user_ids=[...document.querySelectorAll('.eaUser:checked')].map(x=>Number(x.value)); if(!body.scope_user_ids.length){ toast('指定人员范围至少选择一人','bad'); return; } }
  }
  const pw = $('#eaPw').value; if(pw) body.password = pw;
  if(!e.has_account){ body.username = $('#eaUser').value.trim(); }
  try{ await api('/employees/'+id+'/account',{method:'POST',body:JSON.stringify(body)}); toast('已保存','ok'); closeModal(); viewAdmin($('#view')); }
  catch(err){ toast(err.message,'bad'); }
}
async function empSetStatus(id, status){
  if(status==='resigned' && !confirm('确认办理离职？将停用账号并禁止新分配；历史记录保留。')) return;
  try{ await api('/employees/'+id,{method:'PATCH',body:JSON.stringify({status})}); toast('已更新','ok'); viewAdmin($('#view')); }
  catch(e){ toast(e.message,'bad'); }
}

/* ================= 责任转交 ================= */
async function empTransfer(uid, name){
  let as=[]; try{ as=(await api('/assignees')).rows.filter(x=>x.id!==uid); }catch(e){}
  openModal(`<div class="mhead"><h3>发起转交 · ${esc(name)}</h3></div>
    <label>转交给（在职员工）*</label><select id="trTo"><option value="">请选择</option>${as.map(x=>`<option value="${x.id}">${esc(x.name)}（${esc(x.employee_no||'')}）</option>`).join('')}</select>
    <div id="trPreview" class="hint" style="margin-top:10px;line-height:1.7">选择接收人后显示将转交的内容</div>
    <label>转交原因</label><input id="trReason" placeholder="如：离职交接 / 调岗">
    <p class="hint">接收人确认后才生效；确认前原负责人仍是当前责任人。由角色/状态推导的待办不批量转交。</p>
    <div style="margin-top:16px;display:flex;gap:8px"><button class="pri" id="trGo" onclick="empTransferGo(${uid})">发起转交</button><button class="ghost" onclick="closeModal()">取消</button></div>`);
  const sel=$('#trTo'); if(sel) sel.onchange=async()=>{ const to=sel.value; const box=$('#trPreview'); if(!box) return; if(!to){ box.textContent='选择接收人后显示将转交的内容'; return; }
    try{ const r=await api('/transfers/preview?from='+uid+'&to='+to); const sc=r.scope||{};
      box.innerHTML = '<b>'+esc(r.summary)+'</b>' + (sc.customers_detail?.length?'<br>客户：'+sc.customers_detail.map(x=>esc(x.name)).join('、'):'') + (sc.project_owners_detail?.length?'<br>项目负责人：'+sc.project_owners_detail.map(x=>esc(x.name)).join('、'):'') + (sc.project_assignees_detail?.length?'<br>项目下一步责任人：'+sc.project_assignees_detail.map(x=>esc(x.name)).join('、'):'') + (sc.issues_detail?.length?'<br>未关闭工单：'+sc.issues_detail.map(x=>esc(x.type+' '+x.descr)).join('；'):'') + (sc.unresolved?.length?'<br><span style="color:var(--bad)">无法自动归属（需人工处理）：'+sc.unresolved.map(x=>esc(x.name)).join('、')+'</span>':'') + (sc.derived_note?'<br>'+esc(sc.derived_note):'');
    }catch(e){ box.textContent=e.message; }
  };
}
async function empTransferGo(uid){
  const to=Number($('#trTo').value)||0; if(!to){ toast('请选择接收人','bad'); return; }
  const btn=$('#trGo'); btn.disabled=true;
  try{ await api('/transfers',{method:'POST',body:JSON.stringify({from_user_id:uid,to_user_id:to,reason:$('#trReason').value.trim()})});
    toast('已发起转交，等待接收人确认','ok'); closeModal(); viewAdmin($('#view'));
  }catch(e){ toast(e.message,'bad'); btn.disabled=false; }
}
async function openTransfer(id){
  let d; try{ const r=await api('/transfers?scope=mine'); d=(r.rows||[]).find(x=>x.id===id); }catch(e){ toast(e.message,'bad'); return; }
  if(!d){ toast('转交申请不存在','bad'); return; }
  const sc=d.scope||{};
  const lists = [
    sc.customers_detail?.length?'客户：'+sc.customers_detail.map(x=>esc(x.name)).join('、'):'',
    sc.project_owners_detail?.length?'项目负责人：'+sc.project_owners_detail.map(x=>esc(x.name)).join('、'):'',
    sc.project_assignees_detail?.length?'项目下一步责任人：'+sc.project_assignees_detail.map(x=>esc(x.name)).join('、'):'',
    sc.issues_detail?.length?'未关闭工单：'+sc.issues_detail.map(x=>esc(x.type+' '+x.descr)).join('；'):'',
    sc.unresolved?.length?'<span style="color:var(--bad)">无法自动归属（需管理员人工处理）：'+sc.unresolved.map(x=>esc(x.name)).join('、')+'</span>':'',
    sc.derived_note?esc(sc.derived_note):'',
  ].filter(Boolean).join('<br>');
  const pending = d.status==='pending';
  openModal(`<div class="mhead"><h3>责任转交确认</h3></div>
    <p class="hint" style="line-height:1.8">${esc(d.from_name)} 的责任转交给 <b>${esc(d.to_name)}</b>${d.reason?'（原因：'+esc(d.reason)+'）':''}<br>${lists}</p>
    ${pending?`<label>拒绝原因（拒绝时填）</label><input id="trRejectNote" placeholder="如：当前工作量已满">
      <div style="margin-top:16px;display:flex;gap:8px"><button class="pri" onclick="transferDecide(${id},'confirm')">确认接收</button><button class="sm danger" onclick="transferDecide(${id},'reject')">拒绝</button><button class="ghost" onclick="closeModal()">稍后</button></div>`
    :`<p class="hint">该申请状态：${esc(d.status)}${d.decide_note?'（'+esc(d.decide_note)+'）':''}</p>`}`);
}
async function transferDecide(id, act){
  const note = act==='reject' ? (($('#trRejectNote')&&$('#trRejectNote').value)||'').trim() : '';
  if(act==='reject' && !note){ toast('拒绝请写明原因','bad'); return; }
  try{ await api('/transfers/'+id+'/'+act,{method:'POST',body:JSON.stringify(act==='reject'?{note}:{})});
    toast(act==='confirm'?'已确认接收，责任已转交':'已拒绝转交','ok'); closeModal();
    if(S.tab==='home'){ S.dash=null; viewHome($('#view')); } else if(S.tab==='admin') viewAdmin($('#view'));
  }catch(e){ toast(e.message,'bad'); }
}

async function saveStageDue(id){
  const due=$('#sdDue').value, reason=($('#sdReason').value||'').trim();
  if(!due){ toast('请选择截止日期','bad'); return; }
  try{ await api('/projects/'+id,{method:'PATCH',body:JSON.stringify({stage_due_at:due, stage_due_reason:reason})}); toast('已调整截止','ok'); await openProj(id); projTab('log'); }
  catch(e){ toast(e.message,'bad'); }
}
async function askHandover(){
  const d=S.cache.proj; if(!d) return;
  let as=[]; try{ as=(await api('/assignees')).rows; }catch(e){}
  const wf=d.workflow, next=wf.stages[d.project.stage_index+1]; if(!next){ toast('已是最后阶段','bad'); return; }
  const roleUsers = as.filter(x=>(x.roles||[]).includes(next.role));
  const list = roleUsers.length?roleUsers:as;
  // 用后端返回的当前阶段清单模板（不再写死第一阶段）
  const base = (d.stage_checklist||[]).length ? d.stage_checklist : [];
  if(!base.length){ toast('当前阶段没有配置交接清单','bad'); return; }
  openModal(`<div class="mhead"><h3>发起交接 · ${esc(wf.stages[d.project.stage_index].name)} → ${esc(next.name)}</h3></div>
    <label>接收人（下一岗位）*</label><select id="hoTo">${list.map(x=>`<option value="${x.id}">${esc(x.name)}（${esc(x.position||'')}）</option>`).join('')}</select>
    <label style="margin-top:10px">交接资料清单</label>
    <div>${base.map(c=>`<div style="display:flex;align-items:center;gap:8px;margin:5px 0;flex-wrap:wrap">
      <label style="display:flex;align-items:center;gap:5px;cursor:pointer;min-width:150px"><input type="checkbox" class="hoChk" data-key="${c.key}" style="width:auto"> ${esc(c.label)}${c.required?' *':''}</label>
      <label style="display:flex;align-items:center;gap:4px;font-size:12px;color:var(--mut)"><input type="checkbox" class="hoNa" data-key="${c.key}" style="width:auto"> 不适用</label>
      <input class="hoNaReason" data-key="${c.key}" placeholder="不适用原因（选不适用必填）" style="flex:1;min-width:140px">
    </div>`).join('')}</div>
    <p class="hint">必填资料全部核对后才能完成交接；缺项可「暂存草稿」，接收人也可退回。</p>
    <label>备注</label><input id="hoNote" placeholder="交接说明">
    <div style="margin-top:16px;display:flex;gap:8px"><button class="pri" onclick="handoverGo(false)">发起交接</button><button class="sm" onclick="handoverGo(true)">暂存草稿</button><button class="ghost" onclick="projTab('hand')">取消</button></div>`);
}
function collectHandoverItems(){
  const chk = {}; document.querySelectorAll('.hoChk').forEach(x=>chk[x.dataset.key]=x.checked);
  const na = {}; document.querySelectorAll('.hoNa').forEach(x=>na[x.dataset.key]=x.checked);
  const rs = {}; document.querySelectorAll('.hoNaReason').forEach(x=>rs[x.dataset.key]=x.value.trim());
  return Object.keys({...chk,...na}).map(k=>({ key:k, checked:!!chk[k], na:!!na[k], na_reason:rs[k]||'' }));
}
async function handoverGo(draft){
  const d=S.cache.proj, p=d.project;
  const to=Number($('#hoTo').value)||0; if(!to){ toast('请选择接收人','bad'); return; }
  const items=collectHandoverItems();
  const naBad = items.filter(x=>x.na && !x.na_reason);
  if(naBad.length){ toast('标为「不适用」的项请填写原因','bad'); return; }
  try{ await api('/projects/'+p.id+'/handover',{method:'POST',body:JSON.stringify({to_user_id:to,items,note:($('#hoNote').value||'').trim(),draft:!!draft})});
    toast(draft?'已暂存草稿':'已发起交接，等待接收人确认','ok'); await openProj(p.id); projTab('hand');
  }catch(e){ toast(e.message,'bad'); }
}
async function handoverDecide(hid, act){
  const d=S.cache.proj, p=d.project;
  if(act==='reject'){
    openModal(`<div class="mhead"><h3>退回交接</h3></div><label>退回原因（缺项）*</label><input id="hoRej"><div style="margin-top:16px;display:flex;gap:8px"><button class="pri" onclick="handoverRejectGo(${hid})">确认退回</button><button class="ghost" onclick="projTab('hand')">取消</button></div>`);
    return;
  }
  try{ await api('/projects/'+p.id+'/handover/'+hid+'/confirm',{method:'POST',body:JSON.stringify({})}); toast('已确认接收，交接完成','ok'); await openProj(p.id); projTab('hand'); }
  catch(e){ toast(e.message,'bad'); }
}
async function handoverRejectGo(hid){
  const d=S.cache.proj, p=d.project; const note=($('#hoRej').value||'').trim();
  if(!note){ toast('请写明退回原因','bad'); return; }
  try{ await api('/projects/'+p.id+'/handover/'+hid+'/reject',{method:'POST',body:JSON.stringify({reject_note:note})}); toast('已退回','ok'); await openProj(p.id); projTab('hand'); }
  catch(e){ toast(e.message,'bad'); }
}
async function saveClosePrep(id){
  const items=[...document.querySelectorAll('.arcSt')].map(sel=>({ key:sel.dataset.key, status:sel.value, reason:((document.querySelector('.arcRs[data-key="'+sel.dataset.key+'"]')||{}).value||'').trim() }));
  const naBad = items.filter(x=>x.status==='na' && !x.reason);
  if(naBad.length){ toast('标为「不适用」的项请填写原因','bad'); return; }
  const body={ balance_amount:Number($('#cbAmt').value)||0, balance_reason:($('#cbReason').value||'').trim(), balance_owner_id:Number($('#cbOwner').value)||0, next_follow_at:$('#cbNext').value, archive_items:items };
  try{ await api('/projects/'+id+'/close-prep',{method:'POST',body:JSON.stringify(body)}); toast('已保存结案准备','ok'); await openProj(id); projTab('accept'); }
  catch(e){ toast(e.message,'bad'); }
}

/* ================= 财务 ================= */
const FIN_TABS = [['overview','总览'],['receivables','应收账款'],['recon','收款对账'],['refunds','退款报表']];
function finTabsHtml(active){
  return `<div class="ctabs" style="margin:0 0 16px;flex-wrap:wrap">${FIN_TABS.map(([k,n]) => `<button class="${active===k?'on':''}" onclick="S.cache.finTab='${k}';viewFinance($('#view'))">${n}</button>`).join('')}</div>`;
}
function finHead(active){ return phead('财务', '应收 / 收款 / 退款（最小可见字段）') + finTabsHtml(active); }
function finMonthRange(){
  const n = new Date(), p = x => String(x).padStart(2, '0');
  const y = n.getFullYear(), m = n.getMonth();
  return { from: `${y}-${p(m+1)}-01`, to: `${y}-${p(m+1)}-${p(new Date(y, m+1, 0).getDate())}` };
}
function finRangeBar(key){
  const f = S.cache[key] || {};
  return `<div class="rangebar${(f.from||f.to)?' on':''}" style="margin:0 0 12px">
    <span class="rb-k">区间</span>
    <input type="date" value="${esc(f.from||'')}" onchange="S.cache.${key}.from=this.value;viewFinance($('#view'))"> 至
    <input type="date" value="${esc(f.to||'')}" onchange="S.cache.${key}.to=this.value;viewFinance($('#view'))">
    ${(f.from||f.to)?`<button class="sm ghost" onclick="S.cache.${key}.from='';S.cache.${key}.to='';viewFinance($('#view'))">清除</button>`:''}
  </div>`;
}
async function viewFinance(v){
  const tab = FIN_TABS.some(([k]) => k === S.cache.finTab) ? S.cache.finTab : 'overview';
  if (tab === 'receivables') return viewFinReceivables(v);
  if (tab === 'recon') return viewFinRecon(v);
  if (tab === 'refunds') return viewFinRefunds(v);
  v.innerHTML = loadingBox();
  let d; try{ d = await api('/finance/overview' + (S.cache.finUnQ ? ('?un_q=' + encodeURIComponent(S.cache.finUnQ)) : '')); }catch(e){ v.innerHTML = `<div class="err">${esc(e.message)}</div>`; return; }
  S.cache.finUn = { rows: d.unassigned || [], total: d.unassigned_total || { count: (d.unassigned || []).length, amount: 0 } };
  const canApprove = hasPerm('finance.approve'), canReq = hasPerm('finance.refund') || canApprove;
  const canPay = hasPerm('finance.write_payment'), canContract = hasPerm('finance.write_contract'), canAssign = hasPerm('finance.assign_payment');
  const sm = d.summary || {};
  const m2 = n => '¥' + money(n || 0);
  const projRow = p => `<tr style="--sc:#2f6bff"><td class="t" data-l="客户/订单"><b>${esc(p.customer_name)} · ${esc(p.name)}</b><span class="sub">${p.status==='active'?'进行中':'已取消'}</span></td>
    <td data-l="合同额">${p.contract_amount?m2(p.contract_amount):'<span class="hint">未设</span>'}</td>
    <td data-l="已收">${m2(p.paid)}</td>
    <td data-l="欠款">${p.balance?`<b style="color:var(--bad)">${m2(p.balance)}</b>`:'—'}</td>
    <td data-l="操作"><span style="display:flex;gap:6px;flex-wrap:wrap">
      ${canContract?`<button class="sm" onclick="finSetContract(${p.id},${p.contract_amount||0})">合同额</button>`:''}
      ${canPay?`<button class="sm pri" onclick="finPayment(${p.id},${p.customer_id})">登记收款</button>`:''}
      ${canReq?`<button class="sm" onclick="finRefund(${p.id},${p.customer_id})">退款申请</button>`:''}
      <button class="sm ghost" onclick="finPayments(${p.id})">流水</button></span></td></tr>`;
  const unRow = u => `<tr style="--sc:#d97706"><td class="t" data-l="客户"><b>${esc(u.customer_name)}</b><span class="sub">${esc(String(u.pay_date||'').slice(0,10))} · ${esc(u.kind||'')} · ${esc(u.method||'')}</span></td>
    <td data-l="金额">${m2(u.amount)}</td>
    <td data-l="操作">${canAssign?`<button class="sm" onclick="finAssign(${u.id},${u.customer_id})">归属到订单</button>`:'<span class="hint">无权限</span>'}</td></tr>`;
  const rfRow = r => `<tr style="--sc:#7a2fd6"><td class="t" data-l="客户/订单"><b>${esc(r.customer_name||'')}${r.project_name?' · '+esc(r.project_name):''}</b><span class="sub">${esc(r.requested_name||'')} · ${esc((r.created_at||'').slice(5,16).replace('T',' '))}</span></td>
    <td data-l="金额">${m2(r.amount)}</td>
    <td data-l="原因">${esc(r.reason||'')}</td>
    <td data-l="状态">${r.status==='pending'?'待审批':r.status==='approved'?'已批准':r.status==='rejected'?'已拒绝':r.status==='executed'?'已执行':esc(r.status)}</td>
    <td data-l="操作"><span style="display:flex;gap:6px;flex-wrap:wrap">
      ${r.status==='pending'&&canApprove?`<button class="sm pri" onclick="finRefundAct(${r.id},'approve')">批准</button><button class="sm danger" onclick="finRefundAct(${r.id},'reject')">拒绝</button>`:''}
      ${r.status==='approved'&&(canApprove||canReq)?`<button class="sm pri" onclick="finRefundAct(${r.id},'execute')">执行退款</button>`:''}
    </span></td></tr>`;
  v.innerHTML = finHead('overview')
    + `<div class="kpis">
      ${kpiCard(m2(sm.contracts), '合同总额', KIC.quote, C.pri, C.priSoft)}
      ${kpiCard(m2(sm.paid), '已收款', KIC.cash, C.ok, C.okSoft)}
      ${kpiCard(m2(sm.balance), '欠款', KIC.warn, C.bad, C.badSoft)}
      ${kpiCard((sm.pendingRefunds||0)+(sm.approvedRefunds||0), '待处理退款', KIC.deal, C.warn, C.warnSoft)}
    </div>
    <div class="card" id="finUnCard" style="margin-bottom:12px"><h3>未归属收款 <span class="hint" style="font-weight:400">共 ${(S.cache.finUn.total.count||0)} 笔 · ¥${money(S.cache.finUn.total.amount||0)}，历史收款未关联订单，不自动猜测，请明确归属</span></h3>
      <div class="finbar"><input id="finUnQ" value="${esc(S.cache.finUnQ||'')}" placeholder="搜索客户 / 类别 / 方式 / 备注（回车）" onkeydown="if(event.key==='Enter'){S.cache.finUnQ=this.value.trim();viewFinance($('#view'))}">
        <button class="sm" onclick="S.cache.finUnQ=($('#finUnQ').value||'').trim();viewFinance($('#view'))">搜索</button>${S.cache.finUnQ?'<button class="sm ghost" onclick="S.cache.finUnQ=\'\';viewFinance($(\'#view\'))">清除</button>':''}</div>
      <div id="finUnBody">${finUnTableHtml()}</div>
      ${(S.cache.finUn.rows.length < S.cache.finUn.total.count)?`<div style="margin-top:10px"><button class="sm" id="finUnMoreBtn" onclick="finUnMore()">加载更多（已显示 ${S.cache.finUn.rows.length}/${S.cache.finUn.total.count}）</button></div>`:''}
    </div>
    ${(d.refunds||[]).length?`<div class="card" style="margin-bottom:12px"><h3>退款申请 <span class="hint" style="font-weight:400">申请 → 审批 → 执行（冲销收款）</span></h3>
      <div class="logwrap"><table class="mob"><thead><tr><th>客户/订单</th><th>金额</th><th>原因</th><th>状态</th><th>操作</th></tr></thead><tbody>${d.refunds.map(rfRow).join('')}</tbody></table></div></div>`:''}
    <div class="card"><h3>订单应收 <span class="hint" style="font-weight:400">${(d.projects||[]).length} 单</span></h3>
      ${(d.projects||[]).length?`<div class="logwrap"><table class="mob"><thead><tr><th>客户/订单</th><th>合同额</th><th>已收</th><th>欠款</th><th>操作</th></tr></thead><tbody>${d.projects.map(projRow).join('')}</tbody></table></div>`:emptyBox('还没有交付项目')}
    </div>`;
}
/* 应收账款：合同额 / 已收 / 未收 / 逾期额 + 账龄，支持只看逾期与负责人筛选 */
async function viewFinReceivables(v){
  v.innerHTML = loadingBox();
  const f = S.cache.finAr = S.cache.finAr || { overdue: 0, owner: 0 };
  const qs = new URLSearchParams();
  if (f.overdue) qs.set('overdue_only', '1');
  if (f.owner) qs.set('owner_id', f.owner);
  let d, owners = [];
  try {
    d = await api('/finance/receivables' + (qs.toString() ? '?' + qs.toString() : ''));
    owners = (await api('/owners').catch(() => ({ rows: [] }))).rows || [];
  } catch(e){ v.innerHTML = finHead('receivables') + `<div class="err">${esc(e.message)}</div>`; return; }
  const t = d.totals || { contract_amount: 0, paid: 0, unpaid: 0, overdue_amount: 0 };
  const rows = d.rows || [];
  const m2 = n => '¥' + money(n || 0);
  const AGING = { '未约定': 'p1', '0-30': 'p3', '31-60': 's2', '61-90': 'p4', '90+': 'risk' };
  const rowHtml = r => `<tr style="--sc:#2f6bff">
    <td class="t" data-l="客户 / 项目"><b>${esc(r.customer_name)} · ${esc(r.project_name)}</b><span class="sub">${esc(r.customer_code||'')}${r.stage?' · '+esc(r.stage):''}${r.base_date?' · 基准日 '+esc(r.base_date)+'（'+esc(r.base_source||'')+'）':''}</span></td>
    <td data-l="合同额">${m2(r.contract_amount)}</td>
    <td data-l="已收">${m2(r.paid)}</td>
    <td data-l="未收"><b style="${r.unpaid>0?'color:var(--bad)':''}">${m2(r.unpaid)}</b></td>
    <td data-l="账龄"><span class="tag ${AGING[r.aging]||'p1'}">${esc(r.aging||'未约定')}</span></td>
    <td data-l="逾期天数">${r.overdue_days>0?`<span style="color:var(--bad)"><b>${r.overdue_days}</b> 天</span>`:'—'}</td>
    <td data-l="负责人">${esc(r.owner_name||'—')}</td>
  </tr>`;
  v.innerHTML = finHead('receivables')
    + `<div class="finbar" style="margin-bottom:12px">
      <label style="display:flex;align-items:center;gap:6px;margin:0;font-size:12.5px;color:var(--fg2);white-space:nowrap"><input type="checkbox" ${f.overdue?'checked':''} onchange="S.cache.finAr.overdue=this.checked?1:0;viewFinance($('#view'))" style="flex:0 0 auto;width:16px;height:16px;min-width:0;margin:0;accent-color:var(--acc)">只看逾期</label>
      <select style="flex:0 1 200px;max-width:220px" onchange="S.cache.finAr.owner=Number(this.value)||0;viewFinance($('#view'))"><option value="0">全部负责人</option>${owners.map(o=>`<option value="${o.id}"${Number(f.owner)===Number(o.id)?' selected':''}>${esc(o.name)}</option>`).join('')}</select>
      <span class="hint" style="margin-left:auto">${rows.length} 个项目</span>
    </div>
    <div class="kpis">
      ${kpiCard(m2(t.contract_amount), '合同额', KIC.quote, C.pri, C.priSoft)}
      ${kpiCard(m2(t.paid), '已收', KIC.cash, C.ok, C.okSoft)}
      ${kpiCard(m2(t.unpaid), '未收', KIC.warn, C.warn, C.warnSoft)}
      ${kpiCard(m2(t.overdue_amount), '逾期额', KIC.warn, C.bad, C.badSoft)}
    </div>
    <div class="card"><h3>应收账款 <span class="hint" style="font-weight:400">账龄自验收 / 安装 / 到期基准日起算</span></h3>
      ${rows.length?`<div class="logwrap"><table class="mob"><thead><tr><th>客户 / 项目</th><th>合同额</th><th>已收</th><th>未收</th><th>账龄</th><th>逾期天数</th><th>负责人</th></tr></thead><tbody>${rows.map(rowHtml).join('')}</tbody></table></div>`:emptyBox('当前筛选下没有应收记录')}
    </div>`;
}
/* 收款对账：区间收款合计 vs 客户累计已收，只列不一致客户 */
async function viewFinRecon(v){
  v.innerHTML = loadingBox();
  const f = S.cache.finRc = S.cache.finRc || finMonthRange();
  const qs = new URLSearchParams();
  if (f.from) qs.set('from', f.from);
  if (f.to) qs.set('to', f.to);
  let d; try{ d = await api('/finance/reconciliation' + (qs.toString() ? '?' + qs.toString() : '')); }catch(e){ v.innerHTML = finHead('recon') + `<div class="err">${esc(e.message)}</div>`; return; }
  const rows = d.rows || [], t = d.totals || { count: 0, pay_sum: 0, paid_amount: 0, diff: 0 };
  const m2 = n => '¥' + money(n || 0);
  const diffHtml = n => `<b style="color:${n>0?'var(--bad)':(n<0?'var(--ok)':'var(--fg)')}">${n>0?'+':''}${m2(n)}</b>`;
  const rowHtml = r => `<tr style="--sc:#0ea5e9">
    <td class="t" data-l="客户"><b>${esc(r.customer_name)}</b><span class="sub">${esc(r.customer_code||'')}</span></td>
    <td data-l="区间收款合计">${m2(r.pay_sum)}</td>
    <td data-l="客户累计已收">${m2(r.paid_amount)}</td>
    <td data-l="差额">${diffHtml(r.diff)}</td>
  </tr>`;
  v.innerHTML = finHead('recon') + finRangeBar('finRc')
    + `<div class="card"><h3>收款对账 <span class="hint" style="font-weight:400">区间内收款合计 vs 客户累计已收，仅列出不一致客户</span></h3>
      <div style="display:flex;gap:16px;flex-wrap:wrap;font-size:12.5px;color:var(--mut);margin:0 0 10px">
        <span>客户 <b style="color:var(--fg)">${t.count||0}</b></span>
        <span>区间收款合计 <b style="color:var(--fg)">${m2(t.pay_sum)}</b></span>
        <span>累计已收 <b style="color:var(--fg)">${m2(t.paid_amount)}</b></span>
        <span>差额 ${diffHtml(t.diff)}</span>
      </div>
      ${rows.length?`<div class="logwrap"><table class="mob"><thead><tr><th>客户</th><th>区间收款合计</th><th>客户累计已收</th><th>差额</th></tr></thead><tbody>${rows.map(rowHtml).join('')}</tbody></table></div>`:emptyBox('区间内全部一致')}
    </div>`;
}
/* 退款报表：状态合计小卡 + 区间退款明细 */
async function viewFinRefunds(v){
  v.innerHTML = loadingBox();
  const f = S.cache.finRf = S.cache.finRf || finMonthRange();
  const qs = new URLSearchParams();
  if (f.from) qs.set('from', f.from);
  if (f.to) qs.set('to', f.to);
  let d; try{ d = await api('/finance/refunds' + (qs.toString() ? '?' + qs.toString() : '')); }catch(e){ v.innerHTML = finHead('refunds') + `<div class="err">${esc(e.message)}</div>`; return; }
  const rows = d.rows || [], bs = d.by_status || {};
  const m2 = n => '¥' + money(n || 0);
  const stCard = (st, label, ic, color, bg) => { const b = bs[st] || { count: 0, amount: 0 }; return kpiCard(String(b.count||0), `${label} · ${m2(b.amount)}`, ic, color, bg); };
  const RF = { pending: ['待审批','s2'], approved: ['已批准','ok'], rejected: ['已驳回','risk'], executed: ['已执行','acc'], cancelled: ['已取消','p1'] };
  const rowHtml = r => {
    const st = RF[r.status] || [r.status||'—', 'p1'];
    return `<tr style="--sc:#7a2fd6">
    <td class="t" data-l="客户 / 订单"><b>${esc(r.customer_name||'')}${r.project_name?' · '+esc(r.project_name):''}</b></td>
    <td data-l="金额">${m2(r.amount)}</td>
    <td data-l="原因">${esc(r.reason||'—')}</td>
    <td data-l="状态"><span class="tag ${st[1]}">${esc(st[0])}</span></td>
    <td data-l="申请人 / 时间">${esc(r.requested_name||'—')}<span class="sub">${esc(dt(r.requested_at||r.created_at))}</span></td>
    <td data-l="审批人 / 备注">${r.approved_name?esc(r.approved_name):'—'}${r.approve_note?`<span class="sub">${esc(r.approve_note)}</span>`:''}</td>
  </tr>`; };
  v.innerHTML = finHead('refunds') + finRangeBar('finRf')
    + `<div class="kpis">
      ${stCard('pending', '待审批', KIC.warn, C.warn, C.warnSoft)}
      ${stCard('approved', '已批准', KIC.deal, C.ok, C.okSoft)}
      ${stCard('rejected', '已驳回', KIC.warn, C.bad, C.badSoft)}
      ${stCard('executed', '已执行', KIC.cash, C.pri, C.priSoft)}
    </div>
    <div class="card"><h3>退款记录 <span class="hint" style="font-weight:400">共 ${rows.length} 笔 · ¥${money((d.totals||{}).amount||0)}</span></h3>
      ${rows.length?`<div class="logwrap"><table class="mob"><thead><tr><th>客户 / 订单</th><th>金额</th><th>原因</th><th>状态</th><th>申请人 / 时间</th><th>审批人 / 备注</th></tr></thead><tbody>${rows.map(rowHtml).join('')}</tbody></table></div>`:emptyBox('所选区间内没有退款记录')}
    </div>`;
}
function finUnTableHtml(){
  const st = S.cache.finUn || { rows: [], total: { count: 0, amount: 0 } };
  const rows = st.rows || [];
  const canAssign = hasPerm('finance.assign_payment');
  if (!rows.length) return '<p class="hint" style="padding:6px 2px">当前筛选下没有未归属收款</p>';
  const rowHtml = u => `<tr style="--sc:#d97706"><td class="t" data-l="客户"><b>${esc(u.customer_name)}</b><span class="sub">${esc(String(u.pay_date||'').slice(0,10))} · ${esc(u.kind||'')} · ${esc(u.method||'')}</span></td>
    <td data-l="金额">¥${money(u.amount)}</td>
    <td data-l="备注">${esc(u.note||'')}</td>
    <td data-l="操作">${canAssign ? `<button class="sm" onclick="finAssign(${u.id},${u.customer_id})">归属到订单</button>` : '<span class="hint">无权限</span>'}</td></tr>`;
  return `<div class="logwrap"><table class="mob"><thead><tr><th>客户</th><th>金额</th><th>备注</th><th>操作</th></tr></thead><tbody>${rows.map(rowHtml).join('')}</tbody></table></div>`;
}
async function finUnMore(){
  const st = S.cache.finUn; if (!st) return;
  const page = Math.ceil(st.rows.length / 100);
  const qs = '?un_page=' + page + (S.cache.finUnQ ? ('&un_q=' + encodeURIComponent(S.cache.finUnQ)) : '');
  try {
    const d = await api('/finance/overview' + qs);
    st.rows = st.rows.concat(d.unassigned || []);
    if (d.unassigned_total) st.total = d.unassigned_total;
    const body = document.getElementById('finUnBody'); if (body) body.innerHTML = finUnTableHtml();
    const btn = document.getElementById('finUnMoreBtn');
    if (btn) { if (st.rows.length >= st.total.count) btn.remove(); else btn.textContent = '加载更多（已显示 ' + st.rows.length + '/' + st.total.count + '）'; }
  } catch (e) { toast(e.message, 'bad'); }
}
function finSetContract(id, cur){
  openModal(`<div class="mhead"><h3>设置合同金额</h3></div><label>合同金额（元）</label><input id="fcAmt" type="number" value="${cur||''}">
    <div style="margin-top:16px;display:flex;gap:8px"><button class="pri" onclick="finSetContractGo(${id})">保存</button><button class="ghost" onclick="closeModal()">取消</button></div>`);
}
async function finSetContractGo(id){
  try{ await api('/finance/contract',{method:'POST',body:JSON.stringify({project_id:id, contract_amount:Number($('#fcAmt').value)||0})}); toast('已保存','ok'); closeModal(); viewFinance($('#view')); }
  catch(e){ toast(e.message,'bad'); }
}
function finPayment(pid, cid){
  openModal(`<div class="mhead"><h3>登记收款</h3></div>
    <div class="row"><div><label>金额（元）*</label><input id="fpAmt" type="number"></div>
    <div><label>日期</label><input id="fpDate" type="date" value="${new Date(Date.now()+8*3600e3).toISOString().slice(0,10)}"></div></div>
    <div class="row"><div><label>方式</label><select id="fpMethod"><option>银行转账</option><option>微信</option><option>支付宝</option><option>现金</option></select></div>
    <div><label>类别</label><select id="fpKind"><option>定金</option><option>进度款</option><option>尾款</option><option>收款</option></select></div></div>
    <label>备注</label><input id="fpNote">
    <div style="margin-top:16px;display:flex;gap:8px"><button class="pri" onclick="finPaymentGo(${pid},${cid})">保存</button><button class="ghost" onclick="closeModal()">取消</button></div>`);
}
async function finPaymentGo(pid, cid){
  const amt = Number($('#fpAmt').value)||0; if(!amt){ toast('金额必填','bad'); return; }
  try{ await api('/finance/payment',{method:'POST',body:JSON.stringify({project_id:pid, amount:amt, pay_date:$('#fpDate').value, method:$('#fpMethod').value, kind:$('#fpKind').value, note:$('#fpNote').value.trim()})});
    toast('已登记','ok'); closeModal(); viewFinance($('#view'));
  }catch(e){ toast(e.message,'bad'); }
}
function finRefund(pid, cid){
  openModal(`<div class="mhead"><h3>发起退款申请</h3></div><label>退款金额（元）*</label><input id="frAmt" type="number">
    <label>退款原因 *</label><input id="frReason" placeholder="如：多收 / 客户取消部分项目">
    <div style="margin-top:16px;display:flex;gap:8px"><button class="pri" onclick="finRefundGo(${pid},${cid})">提交申请</button><button class="ghost" onclick="closeModal()">取消</button></div>`);
}
async function finRefundGo(pid, cid){
  const amt=Number($('#frAmt').value)||0, reason=($('#frReason').value||'').trim();
  if(!(amt>0)){ toast('金额必须大于 0','bad'); return; } if(!reason){ toast('请填原因','bad'); return; }
  try{ await api('/finance/refund-request',{method:'POST',body:JSON.stringify({project_id:pid, customer_id:cid, amount:amt, reason})}); toast('已提交退款申请，等待审批','ok'); closeModal(); viewFinance($('#view')); }
  catch(e){ toast(e.message,'bad'); }
}
async function finRefundAct(id, act){
  const body = {};
  if(act==='reject'){ const n=(prompt('拒绝原因')||'').trim(); if(!n){ toast('拒绝请填原因','bad'); return; } body.note = n; }
  try{ await api('/finance/refunds/'+id+'/'+act,{method:'POST',body:JSON.stringify(body)}); toast('已'+(act==='approve'?'批准':act==='reject'?'拒绝':'执行'),'ok'); viewFinance($('#view')); }
  catch(e){ toast(e.message,'bad'); }
}
async function finPayments(pid){
  let r; try{ r = await api('/finance/payments?project_id='+pid); }catch(e){ toast(e.message,'bad'); return; }
  openModal(`<div class="mhead"><h3>收款流水</h3></div>${(r.rows||[]).length?r.rows.map(x=>`<div class="tl-item"><div class="th"><b>¥${money(x.amount)}</b><span>${esc(String(x.pay_date||'').slice(0,10))} · ${esc(x.method||'')} · ${esc(x.kind||'')}</span></div>${x.note?`<p class="tc">${esc(x.note)}</p>`:''}</div>`).join(''):'<p class="hint">暂无收款</p>'}
    <div style="margin-top:12px"><button class="sm ghost" onclick="closeModal()">关闭</button></div>`);
}
async function finAssign(payId, cid){
  let d; try{ d = await api('/finance/overview'); }catch(e){ toast(e.message,'bad'); return; }
  const list = (d.projects||[]).filter(p => p.customer_id === cid);
  if(!list.length){ toast('该客户还没有订单，无法归属','bad'); return; }
  openModal(`<div class="mhead"><h3>收款归属到订单</h3></div><label>选择订单</label><select id="faProj">${list.map(p=>`<option value="${p.id}">${esc(p.name)}（合同 ${p.contract_amount?'¥'+money(p.contract_amount):'未设'}）</option>`).join('')}</select>
    <div style="margin-top:16px;display:flex;gap:8px"><button class="pri" onclick="finAssignGo(${payId})">确定</button><button class="ghost" onclick="closeModal()">取消</button></div>`);
}
async function finAssignGo(payId){
  const pid = Number($('#faProj').value)||0;
  try{ await api('/finance/payments/'+payId+'/assign',{method:'POST',body:JSON.stringify({project_id:pid})}); toast('已归属','ok'); closeModal(); viewFinance($('#view')); }
  catch(e){ toast(e.message,'bad'); }
}

async function saveInstallPlan(id){
  try{ await api('/projects/'+id+'/install-plan',{method:'POST',body:JSON.stringify({installer_name:($('#ipName').value||'').trim(), installer_phone:($('#ipPhone').value||'').trim(), install_at:$('#ipAt').value||null})});
    toast('已保存安装安排','ok'); await openProj(id); projTab('log');
  }catch(e){ toast(e.message,'bad'); }
}

function openMoreNav(){
  const tabs = navTabs();
  const rest = tabs.length > 4 ? tabs.slice(4) : [];
  openModal(`<div class="mhead"><h3>更多</h3><button class="ghost" style="flex:0 0 auto;width:36px;height:36px;padding:0;border-radius:9px;color:var(--mut);font-size:16px;line-height:1" onclick="closeModal()">✕</button></div>
    <div style="display:flex;flex-direction:column;gap:8px">${rest.map(([k,n])=>`<button class="sm" style="text-align:left" onclick="closeModal();go('${k}')">${esc(n)}</button>`).join('')}<button class="sm ghost" style="text-align:left;color:var(--bad)" onclick="closeModal();doLogout()">退出登录</button></div>`);
}

/* ================= 全部动态 ================= */
let EV_ALL = { rows: [], oldest: 0, hasMore: true };
function resetAppCaches(){ EV_ALL = { rows: [], oldest: 0, hasMore: true }; }
async function openEventsAll(){
  openModal(`<div class="mhead"><h3>订单实时动态 <span class="hint" style="font-weight:400">按时间倒序 · 可见范围随权限</span></h3>
    <button class="ghost" style="flex:0 0 auto;width:36px;height:36px;padding:0;border-radius:9px;color:var(--mut);font-size:16px;line-height:1" onclick="closeModal()">✕</button></div>
    <div id="evAllList" class="feed" style="max-height:60vh">${loadingBox()}</div>
    <div style="margin-top:10px" id="evAllMore"></div>`);
  await eventsAllMore(true);
}
async function eventsAllMore(reset){
  if (reset) EV_ALL = { rows: [], oldest: 0, hasMore: true };
  if (!EV_ALL.hasMore) return;
  const qs = EV_ALL.oldest ? ('?before=' + EV_ALL.oldest + '&limit=50') : '?since=0&limit=50';
  let r; try{ r = await api('/events' + qs); }catch(e){ toast(e.message, 'bad'); return; }
  const add = r.rows || [];
  EV_ALL.rows = EV_ALL.rows.concat(add);
  if (r.oldest) EV_ALL.oldest = r.oldest;
  EV_ALL.hasMore = !!r.has_more && add.length > 0;
  const box = document.getElementById('evAllList');
  if (box) box.innerHTML = EV_ALL.rows.length ? EV_ALL.rows.map(evtLine).join('') : '<p class="hint">暂无动态</p>';
  const more = document.getElementById('evAllMore');
  if (more) more.innerHTML = EV_ALL.hasMore ? '<button class="sm" onclick="eventsAllMore()">加载更多</button>' : '<span class="hint">已显示全部 ' + EV_ALL.rows.length + ' 条</span>';
}

/* ================= 售后（问题单）总览 ================= */
async function viewIssues(v){
  v.innerHTML = loadingBox();
  const f = S.cache.issF = S.cache.issF || { status: 'open', type: '', assignee: '', helper: '', overdue: '', q: '', from: '', to: '', page: 0, scope: 'all' };
  const canAll = hasPerm('issue.view_all');
  if (!canAll) f.scope = 'mine';
  const qs = new URLSearchParams();
  for (const k of ['status','type','assignee','helper','overdue','q','from','to','page','scope']) if (f[k] !== '' && f[k] != null) qs.set(k, f[k]);
  let list, stats = null, assignees = [];
  try{ list = await api('/issues/list?' + qs); }catch(e){ v.innerHTML = `<div class="err">${esc(e.message)}</div>`; return; }
  if (canAll) { try{ const sq = new URLSearchParams(); if(f.from) sq.set('from', f.from); if(f.to) sq.set('to', f.to); stats = await api('/issues/stats?' + sq); }catch(e){} }
  try{ assignees = (await api('/assignees')).rows; }catch(e){}
  const rows = list.rows || [], total = list.total || 0, today = list.today || isToday();
  const opt = (items, cur) => items.map(([val, lab]) => `<option value="${val}" ${String(cur) === String(val) ? 'selected' : ''}>${esc(lab)}</option>`).join('');
  const statusOpts = [['open','未关闭'],['pending','待派单'],['assigned','待接单'],['working','处理中'],['review','待复核'],['closed','已关闭'],['','全部']];
  const typeSet = [...new Set((stats ? stats.byType.map(x=>x.type) : rows.map(r=>r.type)).filter(Boolean))];
  const userOpts = (extra) => extra.concat(assignees.map(u => [u.id, u.name + (u.position ? '（'+u.position+'）' : '')]));
  const kpi = (val, label, color, bg) => kpiCard(val, label, KIC.warn, color, bg);
  const statsHtml = stats ? `<div class="kpis">
      ${kpi(stats.open, '未关闭', C.pri, C.priSoft)}
      ${kpi(stats.overdue, '逾期', C.bad, C.badSoft)}
      ${kpi(stats.byStatus.review, '待复核', C.violet, C.violetSoft)}
      ${kpi(stats.byStatus.pending, '待派单', C.warn, C.warnSoft)}
      ${kpi(stats.closed, '已关闭', C.ok, C.okSoft)}
      ${kpi(stats.closedRate + '%', '关闭率', '#0d9488', '#e6fffb')}
      ${kpi(stats.avgCloseHours + 'h', '平均处理时长', '#475467', '#f2f4f7')}
    </div>
    <div class="two" style="margin-top:12px">
      <div class="card"><h3>按类型 <span class="hint" style="font-weight:400">未关闭 / 逾期</span></h3>
        ${(stats.byType||[]).map(t => `<div class="chips" style="margin:4px 0"><span class="chip">${esc(t.type)} <b>${t.n}</b> · 未关 <b style="color:${t.open?C.bad:C.ok}">${t.open}</b>${t.overdue?' · 逾期 '+t.overdue:''}</span></div>`).join('') || '<p class="hint">暂无</p>'}</div>
      <div class="card"><h3>按主责（交付） <span class="hint" style="font-weight:400">未关闭 / 已关闭 / 逾期</span></h3>
        ${(stats.byAssignee||[]).map(t => `<div class="chips" style="margin:4px 0"><span class="chip">${esc(t.name)} <b>${t.n}</b> · 未关 <b style="color:${t.open?C.bad:C.ok}">${t.open}</b> · 已关 ${t.closed}${t.overdue?' · 逾期 '+t.overdue:''}</span></div>`).join('') || '<p class="hint">暂无</p>'}</div>
    </div>
    ${(stats.byHelper||[]).length?`<div class="card" style="margin-top:12px"><h3>按协同（后端/深化/方案） <span class="hint" style="font-weight:400">协同数量 / 未关闭 / 逾期</span></h3>
      ${stats.byHelper.map(t => `<div class="chips" style="margin:4px 0"><span class="chip">${esc(t.name)} <b>${t.n}</b> · 未关 <b style="color:${t.open?C.bad:C.ok}">${t.open}</b>${t.overdue?' · 逾期 '+t.overdue:''}</span></div>`).join('')}</div>`:''}
  ` : '';
  const rowsHtml = rows.length ? `<div class="logwrap"><table class="mob"><thead><tr><th>客户 / 订单</th><th>问题</th><th>类型</th><th>状态</th><th>主责</th><th>协同</th><th>截止</th><th>提报</th><th>操作</th></tr></thead><tbody>
    ${rows.map(r => {
      const late = r.status !== 'closed' && r.due_at && dt(r.due_at) < today;
      return `<tr style="--sc:${r.status==='closed'?'#c9cdd4':(late?C.bad:C.pri)}">
        <td class="t" data-l="客户/订单"><b>${esc(r.cname||'')} · ${esc(r.project_name||'')}</b></td>
        <td data-l="问题">${esc(r.descr||'')}</td>
        <td data-l="类型"><span class="tag acc">${esc(r.type)}</span></td>
        <td data-l="状态"><span class="tag ${isStCls(r.status)}">${IS_STATUS[r.status]||esc(r.status)}</span></td>
        <td data-l="主责">${esc(r.assignee_name||'未派单')}${r.assignee_position?` <span class="hint">${esc(r.assignee_position)}</span>`:''}</td>
        <td data-l="协同">${esc(r.helper_name||'—')}</td>
        <td data-l="截止">${r.due_at?`<span class="tag ${late?'risk':''}">${esc(dt(r.due_at))}${late?' 逾期':''}</span>`:'—'}</td>
        <td data-l="提报">${esc(r.created_name||'')}</td>
        <td data-l="操作"><button class="sm pri" onclick="isOpen(${r.id})">处理</button></td></tr>`;
    }).join('')}
  </tbody></table></div>` : emptyBox(f.q||f.type||f.assignee||f.overdue||f.from||f.to ? '当前筛选下没有售后记录，试试清除筛选' : '没有售后记录');
  const pages = Math.max(1, Math.ceil(total / (list.limit || 50)));
  v.innerHTML = phead('售后', `${total} 条${canAll ? ' · 全店' : ' · 我的相关'}`, '')
    + (canAll ? `<div class="seg" style="margin:0 0 10px"><button class="${f.scope==='all'?'pri':''}" onclick="S.cache.issF.scope='all';S.cache.issF.page=0;viewIssues($('#view'))">全部售后</button><button class="${f.scope==='mine'?'pri':''}" onclick="S.cache.issF.scope='mine';S.cache.issF.page=0;viewIssues($('#view'))">只看我的</button></div>` : '')
    + statsHtml
    + `<div class="card" style="margin-top:12px"><div class="row">
        <div><label>搜索客户 / 订单 / 问题</label><input id="issQ" value="${esc(f.q)}" placeholder="回车搜索" onkeydown="if(event.key==='Enter'){S.cache.issF.q=this.value.trim();S.cache.issF.page=0;viewIssues($('#view'))}"></div>
        <div><label>状态</label><select onchange="S.cache.issF.status=this.value;S.cache.issF.page=0;viewIssues($('#view'))">${opt(statusOpts, f.status)}</select></div>
        <div><label>类型</label><select onchange="S.cache.issF.type=this.value;S.cache.issF.page=0;viewIssues($('#view'))">${opt([['','全部']].concat(typeSet.map(t=>[t,t])), f.type)}</select></div>
        <div><label>主责人</label><select onchange="S.cache.issF.assignee=this.value;S.cache.issF.page=0;viewIssues($('#view'))">${opt([['','全部']].concat(userOpts([])), f.assignee)}</select></div>
        <div><label>协同人</label><select onchange="S.cache.issF.helper=this.value;S.cache.issF.page=0;viewIssues($('#view'))">${opt([['','全部']].concat(assignees.map(u=>[u.id,u.name])), f.helper)}</select></div>
        <div><label>时间从</label><input type="date" value="${esc(f.from)}" onchange="S.cache.issF.from=this.value;S.cache.issF.page=0;viewIssues($('#view'))"></div>
        <div><label>到</label><input type="date" value="${esc(f.to)}" onchange="S.cache.issF.to=this.value;S.cache.issF.page=0;viewIssues($('#view'))"></div>
        <div><label>&nbsp;</label><label class="tag" style="cursor:pointer"><input type="checkbox" ${f.overdue==='1'?'checked':''} onchange="S.cache.issF.overdue=this.checked?'1':'';S.cache.issF.page=0;viewIssues($('#view'))" style="width:auto;margin-right:4px">仅看逾期</label></div>
        <div><button class="sm ghost" onclick="S.cache.issF={status:'open',type:'',assignee:'',helper:'',overdue:'',q:'',from:'',to:'',page:0,scope:S.cache.issF.scope};viewIssues($('#view'))">清除筛选</button></div>
      </div></div>
      <div class="card">${rowsHtml}
        ${pages > 1 ? `<div style="display:flex;gap:8px;align-items:center;justify-content:flex-end;margin-top:10px"><button class="sm" ${f.page<=0?'disabled':''} onclick="S.cache.issF.page=Math.max(0,${f.page}-1);viewIssues($('#view'))">上一页</button><span class="hint">${f.page+1} / ${pages}</span><button class="sm" ${f.page+1>=pages?'disabled':''} onclick="S.cache.issF.page=${f.page}+1;viewIssues($('#view'))">下一页</button></div>` : ''}
      </div>`;
}

