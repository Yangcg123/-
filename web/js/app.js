/* ================= 海鲸电竞 · 前端应用 ================= */
const S = {
  token: localStorage.getItem('hj_token') || '',
  user: null,
  portal: (new URLSearchParams(location.search).get('portal') || localStorage.getItem('hj_portal') || 'boss'),
  settings: {},
  modes: [],
  filters: { mode: '', gender: '', sort: 'hot', q: '' },
  orderStatus: 'all',
  authMode: 'login',
  regRole: 'boss',
  centerTab: 'profile',
  adminTab: 'audit',
  certFiles: { cert_level_img: '', cert_id_img: '' },
};

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => '¥' + Number(n || 0).toFixed(2);
const STATUS = {
  pending: '待接单', playing: '进行中', done: '待确认', completed: '已完成', cancelled: '已取消',
};
const ROLE_NAME = { boss: '老板', booster: '陪玩', manager: '店长' };

/* ---------------- 三套独立系统（端） ---------------- */
const NAV_ITEMS = {
  home: ['#home', '🏠', '首页'],
  modes: ['#modes', '🎯', '游戏模式'],
  boosters: ['#boosters', '🎮', '在线陪玩'],
  guarantee: ['#guarantee', '🛡️', '平台保障'],
  orders: ['#orders', '📋', '我的订单'],
  center: ['#center', '🎧', '陪玩中心'],
  admin: ['#admin', '🛠', '店长后台'],
};
const PORTALS = {
  boss: {
    label: '老板端', tone: '下单找陪玩', home: 'home',
    pages: ['home', 'modes', 'boosters', 'guarantee', 'orders'],
    demo: '老板账号 <b>boss1</b>',
  },
  booster: {
    label: '陪玩端', tone: '接单与收入', home: 'center', pages: ['center'],
    demo: '陪玩账号 <b>booster1 ~ booster8</b>',
  },
  manager: {
    label: '店长端', tone: '店铺管理', home: 'admin', pages: ['admin'],
    demo: '店长账号 <b>manager</b>',
  },
};
function portalKey() {
  if (S.user && PORTALS[S.user.role]) return S.user.role;
  return PORTALS[S.portal] ? S.portal : 'boss';
}
function portalCfg() { return PORTALS[portalKey()]; }
function renderNav() {
  const nav = $('#nav');
  if (!nav) return;
  nav.innerHTML = portalCfg().pages
    .map((k) => `<a href="${NAV_ITEMS[k][0]}" data-page="${k}" data-icon="${NAV_ITEMS[k][1]}">${NAV_ITEMS[k][2]}</a>`)
    .join('');
}
function syncPortalChrome() {
  const p = portalKey();
  document.body.dataset.portal = p;
  document.title = '海鲸电竞 · ' + portalCfg().label;
  renderNav();
  $$('#portalTabs .tab').forEach((b) => b.classList.toggle('on', b.dataset.portal === p));
  const regTab = $('#regTab');
  if (regTab) regTab.style.display = p === 'manager' ? 'none' : '';
  const sub = $('#loginSub');
  if (sub) sub.textContent = portalCfg().label + ' · ' + portalCfg().tone + '（三套系统账号互不通用）';
  const demo = $('#demoBox');
  if (demo) demo.innerHTML = '演示账号（密码均为 <b style="color:#cfe9ff">123456</b>）：<br>' + portalCfg().demo;
}
function setPortal(p) {
  if (!PORTALS[p]) return;
  if (S.user && S.user.role !== p) {
    toast('当前登录的是' + ROLE_NAME[S.user.role] + '账号，请先退出再进入' + PORTALS[p].label, 'err');
    return;
  }
  S.portal = p;
  localStorage.setItem('hj_portal', p);
  syncPortalChrome();
  if (S.authMode === 'register' && p === 'manager') setAuthMode('login');
  const page = portalCfg().home;
  location.hash = '#' + page;
  route();
}

/* ---------------- 网络 ---------------- */
async function api(path, opt = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (S.token) headers.Authorization = 'Bearer ' + S.token;
  const res = await fetch('/api' + path, {
    method: opt.method || 'GET',
    headers,
    body: opt.body ? JSON.stringify(opt.body) : undefined,
  });
  let j;
  try { j = await res.json(); } catch (e) { throw new Error('网络异常，请确认服务已启动'); }
  if (!j.ok) {
    if (res.status === 401) { S.token = ''; S.user = null; localStorage.removeItem('hj_token'); renderTopbar(); }
    throw new Error(j.msg || '请求失败');
  }
  return j.data;
}

function toast(msg, type = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + type;
  el.innerHTML = (type === 'err' ? '⚠️ ' : type === 'ok' ? '✅ ' : 'ℹ️ ') + esc(msg);
  $('#toasts').appendChild(el);
  setTimeout(() => { el.style.transition = '.3s'; el.style.opacity = '0'; el.style.transform = 'translateX(30px)'; }, 2600);
  setTimeout(() => el.remove(), 3000);
}

/* ---------------- 弹窗 ---------------- */
function openModal(html, wide) {
  $('#modalBox').className = 'modal' + (wide ? ' wide' : '');
  $('#modalBox').innerHTML = html;
  $('#modalRoot').classList.add('show');
  $('#modalRoot').scrollTop = 0;
}
function closeModal(id = 'modalRoot') { $('#' + id).classList.remove('show'); }
function closeAll() { $$('.modal-mask').forEach((m) => m.classList.remove('show')); }

/* ---------------- 顶栏 ---------------- */
function renderTopbar() {
  const box = $('#topbarRight');
  const cfg = portalCfg();
  if (!S.user) {
    box.innerHTML = `<span class="portal-chip">${cfg.label}</span>
      <button class="btn btn-sm btn-primary" onclick="openLogin()">登录${cfg.label}</button>`;
    return;
  }
  const u = S.user;
  const jump = '#' + cfg.home;
  box.innerHTML = `
    <span class="portal-chip">${ROLE_NAME[u.role] || ''}端</span>
    ${u.role === 'boss' ? `<span class="balance-chip">💰 ${money(u.balance)}</span>` : ''}
    <a href="${jump}" class="user-chip">
      <img src="${esc(u.avatar || '/assets/p1.jpg')}" alt="">
      <span><small>${ROLE_NAME[u.role] || ''}</small><b>${esc(u.nickname)}</b></span>
    </a>
    <button class="btn btn-sm" onclick="doLogout()">退出</button>`;
}

async function doLogout() {
  try { await api('/logout', { method: 'POST' }); } catch (e) {}
  const keep = S.portal;
  S.token = ''; S.user = null; S.portal = keep;
  localStorage.removeItem('hj_token');
  localStorage.setItem('hj_portal', keep);
  syncPortalChrome();
  renderTopbar();
  location.hash = '#' + portalCfg().home;
  route();
  toast('已退出，可切换其他系统入口');
}

/* ---------------- 登录 / 注册 ---------------- */
function openLogin() {
  S.authMode = 'login';
  setAuthMode('login');
  syncPortalChrome();
  $('#loginMask').classList.add('show');
}
function setAuthMode(m) {
  const p = portalKey();
  if (m === 'register' && p === 'manager') {
    toast('店长端不开放注册，店长账号由系统预置', 'err');
    m = 'login';
  }
  S.authMode = m;
  S.regRole = p === 'booster' ? 'booster' : 'boss';
  $$('[data-auth]').forEach((b) => b.classList.toggle('on', b.dataset.auth === m));
  $('#regRole').style.display = 'none';
  $('#nickField').style.display = m === 'register' ? 'block' : 'none';
  $('#authSubmit').textContent = m === 'register' ? '注册并登录' : '登录' + portalCfg().label;
  $('#loginTitle').textContent = (m === 'register' ? '注册' + portalCfg().label + '账号' : '登录') + ' · ' + portalCfg().label;
}
async function submitAuth() {
  const username = $('#authUser').value.trim();
  const password = $('#authPwd').value;
  if (!username || !password) return toast('请填写账号和密码', 'err');
  try {
    const path = S.authMode === 'login' ? '/login' : '/register';
    const body = { username, password, portal: portalKey() };
    if (S.authMode === 'register') { body.role = S.regRole; body.nickname = $('#authNick').value.trim() || username; }
    const d = await api(path, { method: 'POST', body });
    const want = portalKey();
    if (d.user.role !== want) {
      toast('这是' + ROLE_NAME[d.user.role] + '账号，请从「' + ROLE_NAME[d.user.role] + '端」入口登录', 'err');
      setPortal(d.user.role);
      openLogin();
      return;
    }
    S.token = d.token; S.user = d.user;
    S.portal = d.user.role;
    localStorage.setItem('hj_token', d.token);
    localStorage.setItem('hj_portal', S.portal);
    closeModal('loginMask');
    syncPortalChrome();
    renderTopbar(); syncSettings();
    toast('欢迎回来，' + d.user.nickname, 'ok');
    location.hash = '#' + portalCfg().home;
    route();
  } catch (e) { toast(e.message, 'err'); }
}

/* ---------------- 首页 ---------------- */
function boosterCard(b) {
  return `<div class="booster-card reveal" data-id="${b.id}">
    <div class="booster-cover">
      <img src="${esc(b.avatar || '/assets/p1.jpg')}" alt="${esc(b.nickname)}" loading="lazy">
      <span class="online-dot ${b.online ? '' : 'off'}"><i></i>${b.online ? '在线' : '休息中'}</span>
      <span class="gender-tag ${b.gender === 'female' ? 'f' : 'm'}">${b.gender === 'female' ? '女陪玩' : '男陪玩'}</span>
    </div>
    <div class="booster-body">
      <div class="booster-name">${esc(b.nickname)} <small>${esc(b.level)}</small></div>
      <div class="booster-meta">
        <span class="stars">★★★★★</span> ${b.rating}
        <span>·</span> 接单 ${b.order_count}
      </div>
      <div class="booster-tags">
        ${(b.tag_list || []).slice(0, 2).map((t) => `<span class="tag">${esc(t)}</span>`).join('')}
        ${(b.mode_names || []).slice(0, 2).map((t) => `<span class="tag">${esc(t)}</span>`).join('')}
      </div>
      <div class="booster-foot">
        <div class="price-tag"><b>${b.price}</b><i> 币/小时</i></div>
        <button class="btn btn-sm btn-primary" data-order="${b.id}">立即下单</button>
      </div>
    </div>
  </div>`;
}

async function loadHome() {
  try {
    const st = await api('/public/stats');
    if ($('#statBoosters')) $('#statBoosters').textContent = st.boosters;
    if ($('#statOrders')) $('#statOrders').textContent = st.orders;
    if ($('#statRating')) $('#statRating').textContent = st.rating;
    observeReveal();
  } catch (e) { toast(e.message, 'err'); }
}

async function loadModes() {
  const grid = $('#modeGrid');
  if (!grid) return;
  try {
    if (!S.modes || !S.modes.length) S.modes = await api('/modes');
    grid.innerHTML = S.modes.map((m) => `
      <div class="mode-card" data-mode="${m.id}">
        <div class="mode-icon">${m.icon}</div>
        <h3>${m.name}</h3>
        <p>${m.desc}</p>
      </div>`).join('');
    $$('#modeGrid .mode-card').forEach((c) => c.addEventListener('click', () => {
      S.filters.mode = c.dataset.mode; location.hash = '#boosters'; route();
    }));
    observeReveal();
  } catch (e) { toast(e.message, 'err'); }
}

function bindBoosterCards(root) {
  $$('.booster-card', root).forEach((card) => {
    card.addEventListener('click', (ev) => {
      if (ev.target.closest('[data-order]')) { ev.stopPropagation(); openOrderModal(card.dataset.id); return; }
      openBoosterDetail(card.dataset.id);
    });
  });
}

/* ---------------- 陪玩大厅 ---------------- */
async function loadBoosters() {
  const fm = $('#filterMode');
  if (!fm.dataset.ready) {
    fm.insertAdjacentHTML('beforeend', `<button class="chip ${S.filters.mode ? '' : 'on'}" data-mode="">全部</button>` +
      S.modes.map((m) => `<button class="chip ${S.filters.mode === m.id ? 'on' : ''}" data-mode="${m.id}">${m.name}</button>`).join(''));
    fm.dataset.ready = '1';
    fm.addEventListener('click', (e) => {
      const b = e.target.closest('[data-mode]'); if (!b) return;
      S.filters.mode = b.dataset.mode;
      $$('[data-mode]', fm).forEach((x) => x.classList.toggle('on', x === b));
      loadBoosters();
    });
  }
  try {
    const qs = new URLSearchParams({ sort: S.filters.sort });
    if (S.filters.mode) qs.set('mode', S.filters.mode);
    if (S.filters.gender) qs.set('gender', S.filters.gender);
    if (S.filters.q) qs.set('q', S.filters.q);
    const list = await api('/boosters?' + qs.toString());
    $('#boosterCount').textContent = `共 ${list.length} 位认证陪玩 · 男女陪玩同台可选`;
    $('#boosterList').innerHTML = list.length ? list.map(boosterCard).join('') :
      `<div class="empty" style="grid-column:1/-1"><div class="ico">🐋</div><p>当前筛选下暂无陪玩，换个模式或性别试试</p></div>`;
    bindBoosterCards($('#boosterList'));
    observeReveal();
  } catch (e) { toast(e.message, 'err'); }
}

/* ---------------- 陪玩详情 ---------------- */
async function openBoosterDetail(id) {
  try {
    const b = await api('/boosters/' + id);
    openModal(`
      <div class="modal-head">
        <div><h3>陪玩资料</h3><p>资料由店长审核认证，段位与价格公开透明</p></div>
        <button class="modal-close" onclick="closeModal()">✕</button>
      </div>
      <div class="modal-body">
        <div class="detail-hero">
          <img class="detail-avatar" src="${esc(b.avatar)}" alt="">
          <div class="detail-info">
            <h2>${esc(b.nickname)} ${b.certified ? '<span class="cert-badge">已认证</span>' : ''}</h2>
            <div class="sub">${esc(b.level)} · ${b.gender === 'female' ? '女陪玩' : '男陪玩'} · 游戏 ID：${esc(b.game_id || '未公开')}</div>
            <div class="sub">擅长：${esc(b.heroes || '暂无')}</div>
          </div>
        </div>
        <div class="stats-mini">
          <div><b>${b.rating}</b><span>综合评分</span></div>
          <div><b>${b.order_count}</b><span>累计接单</span></div>
          <div><b>${b.good_rate}%</b><span>好评率</span></div>
          <div><b>${b.price}</b><span>单价/时</span></div>
        </div>
        <div style="margin-bottom:14px">
          ${(b.mode_names || []).map((m) => `<span class="tag">${esc(m)}</span>`).join(' ')}
          ${(b.tag_list || []).map((t) => `<span class="tag" style="background:rgba(255,207,112,.1);border-color:rgba(255,207,112,.25);color:#ffd88e">${esc(t)}</span>`).join(' ')}
        </div>
        <p style="font-size:13.5px;color:#b6cfe2;line-height:1.85;background:rgba(255,255,255,.03);padding:14px 16px;border-radius:12px">${esc(b.intro || '这位陪玩还没有写自我介绍～')}</p>
        ${voiceCardBlock(b)}
        <div style="margin-top:18px">
          <div style="font-size:13px;color:var(--muted);margin-bottom:6px">老板评价</div>
          ${(b.reviews || []).length ? b.reviews.map((r) => `
            <div class="review-item"><b>${esc(r.nickname)}</b> · ${'★'.repeat(r.rating)} <span style="color:#7f9ab3;font-size:11.5px">${esc(r.mode_name)} · ${esc(r.created_at)}</span>
            <p>${esc(r.review || '老板没有留下文字评价')}</p></div>`).join('') :
            `<div style="font-size:12.5px;color:var(--muted);padding:10px 0">还没有评价，来做第一位老板吧</div>`}
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn" onclick="closeModal()">再看看</button>
        <button class="btn btn-primary" onclick="openOrderModal(${b.id})">选 TA 下单 · ${money(b.price)}/小时起</button>
      </div>`);
  } catch (e) { toast(e.message, 'err'); }
}

/* ---------------- 下单 ---------------- */
async function openOrderModal(id) {
  if (!S.user) { closeAll(); openLogin(); return toast('请先登录老板账号再下单', 'err'); }
  if (S.user.role !== 'boss') { return toast('只有老板账号可以下单', 'err'); }
  try {
    const b = await api('/boosters/' + id);
    const available = b.modes.map((m) => S.modes.find((x) => x.id === m)).filter(Boolean);
    openModal(`
      <div class="modal-head">
        <div><h3>确认下单</h3><p>${esc(b.nickname)} · ${esc(b.level)} · 单价 ${b.price} 币/小时</p></div>
        <button class="modal-close" onclick="closeModal()">✕</button>
      </div>
      <div class="modal-body">
        <div class="field"><label>游戏模式 <i>*</i></label>
          <select class="input" id="ordMode">
            ${available.map((m) => `<option value="${m.id}" data-factor="${m.factor}">${m.name}</option>`).join('')}
          </select>
        </div>
        <div class="row2">
          <div class="field"><label>时长（小时）</label>
            <select class="input" id="ordHours">
              ${[0.5, 1, 1.5, 2, 3, 4, 5].map((h) => `<option value="${h}" ${h === 1 ? 'selected' : ''}>${h} 小时</option>`).join('')}
            </select>
          </div>
          <div class="field"><label>账号余额</label>
            <input class="input" value="${money(S.user.balance)}" disabled>
          </div>
        </div>
        <div class="field"><label>给陪玩的备注</label>
          <textarea class="input" id="ordNote" placeholder="例如：打野位，全程开麦，主要想练中单意识"></textarea>
        </div>
        <div class="summary-box">
          <div><span>陪玩单价</span><b>${b.price} 币/小时</b></div>
          <div><span>服务时长</span><b id="sumHours">1 小时</b></div>
          <div class="total"><span>应付金额</span><b id="sumTotal">¥0.00</b></div>
        </div>
        <p style="font-size:12px;color:var(--muted);margin-top:12px">下单后系统自动派单，服务完成即自动核算应结金额；未接单可全额退款。</p>
      </div>
      <div class="modal-foot">
        <button class="btn" onclick="closeModal()">取消</button>
        <button class="btn btn-primary" id="ordSubmit">支付并下单</button>
      </div>`, true);

    const calc = () => {
      const sel = $('#ordMode');
      const hours = Number($('#ordHours').value);
      $('#sumHours').textContent = hours + ' 小时';
      $('#sumTotal').textContent = money(b.price * hours);
    };
    $('#ordMode').addEventListener('change', calc);
    $('#ordHours').addEventListener('change', calc);
    calc();
    $('#ordSubmit').addEventListener('click', async () => {
      const btn = $('#ordSubmit'); btn.disabled = true; btn.textContent = '提交中…';
      try {
        const d = await api('/orders', {
          method: 'POST',
          body: { booster_id: b.id, mode: $('#ordMode').value, hours: Number($('#ordHours').value), note: $('#ordNote').value },
        });
        toast(`下单成功！订单号 ${d.order_no}`, 'ok');
        S.user.balance = d.balance; renderTopbar();
        closeModal();
        location.hash = '#orders'; S.orderStatus = 'all'; route();
      } catch (e) {
        toast(e.message, 'err'); btn.disabled = false; btn.textContent = '支付并下单';
      }
    });
  } catch (e) { toast(e.message, 'err'); }
}

/* ---------------- 订单 ---------------- */
function orderCard(o) {
  const u = S.user || {};
  const acts = [];
  if (u.role === 'boss') {
    if (o.status === 'pending') acts.push(`<button class="btn btn-sm btn-danger" data-act="cancel" data-id="${o.id}">取消退款</button>`);
    if (o.status === 'playing') acts.push(`<button class="btn btn-sm btn-danger" data-act="cancel" data-id="${o.id}">申请退款</button>`);
    if (o.status === 'done') acts.push(`<button class="btn btn-sm btn-primary" data-act="confirm" data-id="${o.id}">确认完成</button>`);
    if (o.status === 'completed' && !o.rating) acts.push(`<button class="btn btn-sm btn-primary" data-act="rate" data-id="${o.id}">评价陪玩</button>`);
  }
  if (u.role === 'booster') {
    if (o.status === 'pending') acts.push(`<button class="btn btn-sm btn-primary" data-act="accept" data-id="${o.id}">立即接单</button>`);
    if (o.status === 'playing') acts.push(`<button class="btn btn-sm btn-primary" data-act="finish" data-id="${o.id}">完成服务并结算</button>`);
  }
  if (u.role === 'manager') {
    if (o.status === 'pending' || o.status === 'playing') acts.push(`<button class="btn btn-sm" data-act="finish" data-id="${o.id}">代为完成</button>`);
    if (o.status === 'done') acts.push(`<button class="btn btn-sm btn-primary" data-act="settle" data-id="${o.id}">结算打款</button>`);
  }
  return `<div class="order-card">
    <div class="order-top">
      <span class="mode">${esc(o.mode_name)}</span>
      <span class="no">${esc(o.order_no)}</span>
      <span class="pill ${o.status}">${STATUS[o.status] || o.status}</span>
    </div>
    <div class="order-mid">
      <span>陪玩：<b>${esc(o.booster_name || '待分配')}</b></span>
      <span>时长：<b>${o.hours}</b> 小时</span>
      <span>金额：<b class="amt">${money(o.amount)}</b></span>
      ${o.settle_amount ? `<span>应结：<b style="color:var(--green)">${money(o.settle_amount)}</b></span>` : ''}
      <span>下单：${esc(o.created_at)}</span>
    </div>
    ${o.note ? `<div class="order-note">备注：${esc(o.note)}</div>` : ''}
    ${o.review ? `<div class="order-review">${'★'.repeat(o.rating || 0)} ${esc(o.review)}</div>` : ''}
    ${acts.length ? `<div class="order-actions">${acts.join('')}</div>` : ''}
  </div>`;
}

async function loadOrders() {
  const box = $('#orderList');
  if (!S.user) {
    box.innerHTML = `<div class="empty"><div class="ico">🔐</div><p>登录后即可查看你的订单</p><div style="margin-top:14px"><button class="btn btn-primary" onclick="openLogin()">去登录</button></div></div>`;
    return;
  }
  try {
    const list = await api('/orders?status=' + S.orderStatus);
    if (S.user.role === 'booster') {
      box.innerHTML = list.length ? list.map(orderCard).join('') : `<div class="empty"><div class="ico">📭</div><p>暂时没有派给你的订单</p></div>`;
    } else {
      box.innerHTML = list.length ? list.map(orderCard).join('') : `<div class="empty"><div class="ico">📭</div><p>还没有订单，去陪玩大厅挑一位吧</p><div style="margin-top:14px"><button class="btn btn-primary" onclick="location.hash='#boosters'">去找陪玩</button></div></div>`;
    }
    bindOrderActions(box);
  } catch (e) { toast(e.message, 'err'); }
}

function bindOrderActions(root) {
  $$('[data-act]', root).forEach((btn) => btn.addEventListener('click', async () => {
    const id = btn.dataset.id, act = btn.dataset.act;
    btn.disabled = true;
    try {
      if (act === 'rate') { openRateModal(id); btn.disabled = false; return; }
      if (act === 'cancel' && !confirm('确认取消该订单？款项将原路退回余额。')) { btn.disabled = false; return; }
      await api(`/orders/${id}/action`, { method: 'POST', body: { action: act } });
      toast({ accept: '已接单，开始服务', finish: '服务已完成，系统已自动结算', confirm: '已确认完成', settle: '已结算打款', cancel: '订单已取消并退款' }[act] || '操作成功', 'ok');
      await refreshMe();
      loadOrders(); if (location.hash === '#center') loadCenter();
    } catch (e) { toast(e.message, 'err'); btn.disabled = false; }
  }));
}

function openRateModal(id) {
  openModal(`
    <div class="modal-head"><div><h3>评价这次陪玩</h3><p>你的评价会展示在陪玩资料页</p></div>
      <button class="modal-close" onclick="closeModal()">✕</button></div>
    <div class="modal-body">
      <div class="field"><label>评分</label>
        <div class="filter-group" id="rateStars">
          ${[5, 4, 3, 2, 1].map((n) => `<button class="chip ${n === 5 ? 'on' : ''}" data-r="${n}">${'★'.repeat(n)} ${n}分</button>`).join('')}
        </div>
      </div>
      <div class="field"><label>评价内容</label><textarea class="input" id="rateText" placeholder="说说这次开黑体验～"></textarea></div>
    </div>
    <div class="modal-foot"><button class="btn" onclick="closeModal()">取消</button>
      <button class="btn btn-primary" id="rateSubmit">提交评价</button></div>`);
  let rating = 5;
  $$('#rateStars .chip').forEach((c) => c.addEventListener('click', () => {
    rating = Number(c.dataset.r);
    $$('#rateStars .chip').forEach((x) => x.classList.toggle('on', x === c));
  }));
  $('#rateSubmit').addEventListener('click', async () => {
    try {
      await api(`/orders/${id}/action`, { method: 'POST', body: { action: 'rate', rating, review: $('#rateText').value } });
      toast('感谢评价！', 'ok'); closeModal(); loadOrders();
    } catch (e) { toast(e.message, 'err'); }
  });
}

/* ---------------- 钱包 ---------------- */
async function refreshMe() {
  if (!S.token) return;
  try {
    S.user = await api('/me');
    renderTopbar(); syncSettings();
  } catch (e) {}
}
function openRecharge() {
  if (!S.user) return openLogin();
  openModal(`
    <div class="modal-head"><div><h3>余额充值</h3><p>演示环境，点击即到账（模拟支付）</p></div>
      <button class="modal-close" onclick="closeModal()">✕</button></div>
    <div class="modal-body">
      <div class="summary-box" style="margin-bottom:16px">
        <div><span>当前余额</span><b>${money(S.user.balance)}</b></div>
      </div>
      <div class="filter-group" id="amtPick" style="margin-bottom:16px">
        ${[100, 300, 500, 1000].map((a) => `<button class="chip ${a === 300 ? 'on' : ''}" data-amt="${a}">${a} 元</button>`).join('')}
      </div>
      <div class="field"><label>自定义金额</label><input class="input" id="amtInput" type="number" value="300" min="1"></div>
    </div>
    <div class="modal-foot"><button class="btn" onclick="closeModal()">取消</button>
      <button class="btn btn-primary" id="payBtn">确认充值</button></div>`);
  $$('#amtPick .chip').forEach((c) => c.addEventListener('click', () => {
    $$('#amtPick .chip').forEach((x) => x.classList.toggle('on', x === c));
    $('#amtInput').value = c.dataset.amt;
  }));
  $('#payBtn').addEventListener('click', async () => {
    try {
      const d = await api('/wallet/recharge', { method: 'POST', body: { amount: Number($('#amtInput').value) } });
      S.user.balance = d.balance; renderTopbar();
      toast('充值成功 ' + money(d.amount), 'ok'); closeModal();
      if (location.hash === '#orders') loadOrders();
    } catch (e) { toast(e.message, 'err'); }
  });
}

/* ---------------- 陪玩中心 ---------------- */
function openCertJoin() {
  if (S.user && S.user.role === 'booster') { S.centerTab = 'cert'; location.hash = '#center'; route(); return; }
  openModal(`<div class="modal-head"><div><h3>打手入驻</h3><p>陪玩账号有独立的「陪玩端」，和老板账号分开</p></div>
    <button class="modal-close" onclick="closeModal()">✕</button></div>
    <div class="modal-body"><p style="font-size:13.5px;color:#b6cfe2;line-height:1.9">
    老板端只负责下单找陪玩。想成为陪玩打手，请走「陪玩端」入口：<br>
    在陪玩端注册打手账号 → 在「陪玩中心 → 认证资料」上传实名信息与段位截图 → 店长审核通过即可上架接单。</p>
    <p style="font-size:12.5px;color:var(--muted);margin-top:8px">陪玩端入口：<b style="color:#9fe6ff">/?portal=booster</b></p></div>
    <div class="modal-foot"><button class="btn" onclick="closeModal()">知道了</button>
    <button class="btn btn-primary" onclick="closeModal();location.href='?portal=booster'">去陪玩端</button></div>`);
}

async function loadCenter() {
  const box = $('#centerBody');
  if (!S.user) {
    box.innerHTML = `<div class="empty"><div class="ico">🔐</div><p>请登录打手账号查看陪玩中心</p><div style="margin-top:14px"><button class="btn btn-primary" onclick="openLogin()">去登录</button></div></div>`;
    return;
  }
  if (S.user.role !== 'booster') {
    box.innerHTML = `<div class="empty"><div class="ico">🎮</div><p>当前是${ROLE_NAME[S.user.role]}账号，陪玩中心仅对打手开放</p>
      <div style="margin-top:14px"><button class="btn btn-primary" onclick="openCertJoin()">了解打手入驻</button></div></div>`;
    return;
  }
  try {
    const b = S.user.booster || (await api('/booster/profile'));
    const stTxt = { pending: '认证审核中', approved: '已认证上架', rejected: '审核未通过' }[b.status] || b.status;
    box.innerHTML = `
      <div class="manager-bar">
        <img src="${esc(S.user.avatar)}" alt="">
        <div>
          <h3>${esc(S.user.nickname)} <span class="pill ${b.status}">${stTxt}</span></h3>
          <p>${esc(b.level || '未填写段位')} · 单价 ${b.price} 币/小时 · 分成 ${Math.round(b.share_rate * 100)}% · 累计接单 ${b.order_count} 单</p>
        </div>
        <div style="margin-left:auto;display:flex;align-items:center;gap:10px">
          <span style="font-size:12.5px;color:var(--muted)">接单状态</span>
          <button class="chip ${b.online ? 'on' : ''}" id="onlineToggle">${b.online ? '在线接单中' : '休息中'}</button>
          <button class="btn btn-sm btn-primary" data-vcedit="${b.id}">我的音卡</button>
        </div>
      </div>
      ${b.status === 'rejected' && b.review_note ? `<div class="panel panel-pad" style="margin-bottom:16px;border-color:rgba(255,107,129,.4)">
        <b style="color:var(--red)">审核未通过：</b><span style="font-size:13px;color:#ffd3d9">${esc(b.review_note)}</span>
        <p style="font-size:12.5px;color:var(--muted);margin-top:6px">请修改资料后重新提交认证。</p></div>` : ''}
      <div class="tabs">
        <button class="tab ${S.centerTab === 'profile' ? 'on' : ''}" data-ctab="profile">我的接单资料</button>
        <button class="tab ${S.centerTab === 'cert' ? 'on' : ''}" data-ctab="cert">认证资料上传</button>
        <button class="tab ${S.centerTab === 'orders' ? 'on' : ''}" data-ctab="orders">我的接单</button>
        <button class="tab ${S.centerTab === 'settle' ? 'on' : ''}" data-ctab="settle">结算流水</button>
      </div>
      <div id="centerPane"></div>`;

    $('#onlineToggle').addEventListener('click', async () => {
      try {
        await api('/booster/profile', { method: 'POST', body: { online: b.online ? 0 : 1 } });
        await refreshMe();
        toast(b.online ? '已切换为休息中' : '已开始接单', 'ok');
        loadCenter();
      } catch (e) { toast(e.message, 'err'); }
    });
    $$('[data-ctab]').forEach((t) => t.addEventListener('click', () => { S.centerTab = t.dataset.ctab; loadCenter(); }));
    renderCenterPane(b);
  } catch (e) { toast(e.message, 'err'); }
}

function renderCenterPane(b) {
  const pane = $('#centerPane');
  if (S.centerTab === 'profile') {
    const vc = vcFind(b.id) || {};
    pane.innerHTML = `<div class="panel panel-pad">
      <div class="row2">
        <div class="field"><label>单价（币/小时）</label><input class="input" id="bp_price" type="number" value="${b.price}"></div>
        <div class="field"><label>段位</label><input class="input" id="bp_level" value="${esc(b.level)}"></div>
      </div>
      <div class="field"><label>性别</label>
        <div class="filter-group" id="bp_gender">
          <button class="chip ${b.gender === 'male' ? 'on' : ''}" data-g="male">男陪玩</button>
          <button class="chip ${b.gender === 'female' ? 'on' : ''}" data-g="female">女陪玩</button>
        </div>
      </div>
      <div class="field"><label>可接模式（可多选）</label>
        <div class="filter-group" id="bp_modes">
          ${S.modes.map((m) => `<button class="chip ${b.modes.includes(m.id) ? 'on' : ''}" data-m="${m.id}">${m.name}</button>`).join('')}
        </div>
      </div>
      <div class="row2">
        <div class="field"><label>擅长英雄（用 / 分隔）</label><input class="input" id="bp_heroes" value="${esc(b.heroes)}"></div>
        <div class="field"><label>个性标签（用逗号分隔）</label><input class="input" id="bp_tags" value="${esc(b.tags)}"></div>
      </div>
      <div class="field"><label>自我介绍</label><textarea class="input" id="bp_intro">${esc(b.intro)}</textarea></div>
      <div class="field"><label>我的音卡图片（客人会在你的个人介绍里看到）</label>
        <div class="vc-upload">
          <div class="vc-thumb" id="bpVcThumb">${vc.image_url ? `<img src="${esc(vc.image_url)}" alt="">` : '<span>暂无</span>'}</div>
          <div class="vc-up-main">
            <div class="vc-up-btns">
              <button class="btn btn-sm btn-primary" id="bpVcPic">📷 上传我的音卡图片</button>
            </div>
            <span class="vc-up-tip">jpg / png / webp，6MB 内；上传后立刻在个人介绍里生效</span>
          </div>
          <input type="file" id="bpVcFile" accept="image/*" hidden>
        </div>
      </div>
      <button class="btn btn-primary" id="bpSave">保存接单资料</button>
    </div>`;
    let gender = b.gender, modes = [...b.modes];
    $$('#bp_gender .chip').forEach((c) => c.addEventListener('click', () => {
      gender = c.dataset.g; $$('#bp_gender .chip').forEach((x) => x.classList.toggle('on', x === c));
    }));
    $$('#bp_modes .chip').forEach((c) => c.addEventListener('click', () => {
      const m = c.dataset.m;
      modes = modes.includes(m) ? modes.filter((x) => x !== m) : [...modes, m];
      c.classList.toggle('on', modes.includes(m));
    }));
    $('#bpSave').addEventListener('click', async () => {
      try {
        await api('/booster/profile', {
          method: 'POST',
          body: {
            price: Number($('#bp_price').value), level: $('#bp_level').value, gender, modes,
            heroes: $('#bp_heroes').value, tags: $('#bp_tags').value, intro: $('#bp_intro').value,
          },
        });
        toast('资料已保存', 'ok'); await refreshMe(); loadCenter();
      } catch (e) { toast(e.message, 'err'); }
    });

    const bpVcFile = $('#bpVcFile');
    $('#bpVcPic').addEventListener('click', () => bpVcFile.click());
    bpVcFile.addEventListener('change', async () => {
      const f = bpVcFile.files && bpVcFile.files[0];
      if (!f) return;
      try {
        toast('正在上传图片…');
        const url = await vcUpload(f);
        await api('/booster/voice-card', {
          method: 'POST',
          body: {
            booster_id: b.id,
            image_url: url,
            audio_url: vc.audio_url || '',
            voice_tags: vc.voice_tags || '',
            duration: vc.duration || 0,
            intro_line: vc.intro_line || '',
            status: vc.status || 'on',
          },
        });
        $('#bpVcThumb').innerHTML = `<img src="${url}" alt="">`;
        await loadVoiceCards();
        toast('音卡图片已更新，个人介绍里已生效', 'ok');
      } catch (e) { toast(e.message, 'err'); }
      bpVcFile.value = '';
    });
    return;
  }

  if (S.centerTab === 'cert') {
    const cv = S.certFiles;
    pane.innerHTML = `<div class="panel panel-pad">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;flex-wrap:wrap;gap:8px">
        <div><h3 style="font-size:17px">实名认证与段位认证</h3>
        <p style="font-size:12.5px;color:var(--muted)">资料仅用于店长审核，身份证号在系统中脱敏保存</p></div>
        <span class="pill ${b.status}">${b.status === 'approved' ? '已认证' : b.status === 'pending' ? '审核中' : '待提交/已驳回'}</span>
      </div>
      <div class="row2">
        <div class="field"><label>真实姓名 <i>*</i></label><input class="input" id="ct_name" value="${esc(b.real_name || '')}" placeholder="与身份证一致"></div>
        <div class="field"><label>身份证号 <i>*</i></label><input class="input" id="ct_id" value="${esc(b.id_card || '')}" placeholder="18 位身份证号"></div>
      </div>
      <div class="row2">
        <div class="field"><label>游戏 ID <i>*</i></label><input class="input" id="ct_game" value="${esc(b.game_id || '')}" placeholder="英雄联盟游戏昵称"></div>
        <div class="field"><label>当前段位</label><input class="input" id="ct_level" value="${esc(b.level || '')}" placeholder="例如：大师 320 点"></div>
      </div>
      <div class="row2">
        <div class="field"><label>微信号 / 联系方式 <i>*</i></label><input class="input" id="ct_wx" value="${esc(b.wechat || '')}" placeholder="方便店长联系"></div>
        <div class="field"><label>手机号</label><input class="input" id="ct_phone" value="${esc(b.phone || '')}" placeholder="用于接单提醒"></div>
      </div>
      <div class="cert-grid" style="margin:6px 0 16px">
        <div class="field" style="margin:0"><label>段位截图（必传）</label>
          <div class="upload-box" data-up="cert_level_img">${cv.cert_level_img || b.cert_level_img ? `<img src="${esc(cv.cert_level_img || b.cert_level_img)}">` : '点击上传段位截图 / 战绩截图'}</div>
        </div>
        <div class="field" style="margin:0"><label>身份证明（可选）</label>
          <div class="upload-box" data-up="cert_id_img">${cv.cert_id_img || b.cert_id_img ? `<img src="${esc(cv.cert_id_img || b.cert_id_img)}">` : '点击上传证件照片（可选）'}</div>
        </div>
      </div>
      <div style="display:flex;gap:12px;flex-wrap:wrap">
        <button class="btn btn-primary" id="ctSubmit">提交认证资料</button>
        <span style="font-size:12px;color:var(--muted);align-self:center">提交后由店长审核，通过后即可上架接单</span>
      </div>
      ${b.review_note ? `<p style="font-size:12.5px;color:var(--muted);margin-top:12px">店长备注：${esc(b.review_note)}</p>` : ''}
    </div>`;
    $$('[data-up]').forEach((box) => box.addEventListener('click', () => {
      pickImage(async (dataUrl, name) => {
        try {
          const d = await api('/upload', { method: 'POST', body: { data: dataUrl, name } });
          S.certFiles[box.dataset.up] = d.url;
          box.innerHTML = `<img src="${d.url}">`;
          toast('图片上传成功', 'ok');
        } catch (e) { toast(e.message, 'err'); }
      });
    }));
    $('#ctSubmit').addEventListener('click', async () => {
      try {
        await api('/booster/cert', {
          method: 'POST',
          body: {
            real_name: $('#ct_name').value, id_card: $('#ct_id').value, game_id: $('#ct_game').value,
            level: $('#ct_level').value, wechat: $('#ct_wx').value, phone: $('#ct_phone').value,
            cert_level_img: S.certFiles.cert_level_img || b.cert_level_img || '',
            cert_id_img: S.certFiles.cert_id_img || b.cert_id_img || '',
          },
        });
        toast('认证资料已提交，等待店长审核', 'ok');
        S.certFiles = { cert_level_img: '', cert_id_img: '' };
        await refreshMe(); loadCenter();
      } catch (e) { toast(e.message, 'err'); }
    });
    return;
  }

  if (S.centerTab === 'orders') {
    pane.innerHTML = `<div class="order-list" id="myOrderList"><div class="empty"><div class="ico">⏳</div><p>加载中…</p></div></div>`;
    api('/orders').then((list) => {
      const el = $('#myOrderList');
      el.innerHTML = list.length ? list.map(orderCard).join('') : `<div class="empty"><div class="ico">📭</div><p>还没有派给你的订单，去把接单状态打开吧</p></div>`;
      bindOrderActions(el);
    }).catch((e) => toast(e.message, 'err'));
    return;
  }

  pane.innerHTML = `<div class="panel panel-pad"><div class="empty"><div class="ico">⏳</div><p>加载结算流水…</p></div></div>`;
  api('/booster/settlements').then((d) => {
    pane.innerHTML = `<div class="panel">
      <div class="panel-head"><h3>结算记录 <em>系统核算金额，打款由店长线下完成</em></h3>
        <span class="balance-chip">累计应结 ${money(d.total)}</span></div>
      <div class="table-wrap"><table class="tbl">
        <thead><tr><th>订单号</th><th>模式</th><th>应结金额</th><th>平台扣点</th><th>状态</th><th>出账时间</th></tr></thead>
        <tbody>${d.list.length ? d.list.map((r) => `<tr>
          <td class="num">${esc(r.order_no)}</td><td>${esc(r.mode_name || '-')}</td>
          <td class="num" style="color:var(--green);font-weight:700">${money(r.amount)}</td>
          <td class="num">${r.platform_fee > 0 ? money(r.platform_fee) : '<span style="color:var(--cyan)">不扣点</span>'}</td>
          <td><span class="pill ${r.status === 'paid' ? 'completed' : 'done'}">${r.status === 'paid' ? '已结清' : '待打款'}</span></td>
          <td class="num">${esc(r.created_at)}</td></tr>`).join('') :
          `<tr><td colspan="6" style="text-align:center;color:var(--muted);padding:30px">暂无结算记录</td></tr>`}
        </tbody></table></div></div>`;
  }).catch((e) => toast(e.message, 'err'));
}

/* ---------------- 店长后台 ---------------- */
async function loadAdmin() {
  const box = $('#adminBody');
  if (!S.user || S.user.role !== 'manager') {
    box.innerHTML = `<div class="empty" style="padding-top:70px"><div class="ico">🔐</div>
      <p>店长后台需要店长账号登录</p>
      <p style="font-size:12.5px;margin-top:6px">演示账号：manager / 123456</p>
      <div style="margin-top:16px"><button class="btn btn-primary" onclick="openLogin()">登录店长账号</button></div></div>`;
    return;
  }
  box.innerHTML = `<div class="empty"><div class="ico">⏳</div><p>后台数据加载中…</p></div>`;
  try {
    const st = await api('/admin/stats');
    const st2 = S.settings;
    box.innerHTML = `
      <div class="manager-bar">
        <img src="${esc(S.user.avatar)}" alt="">
        <div><h3>${esc(st2.manager_name || S.user.nickname)} <span class="role-tag" style="font-size:11px">店长</span></h3>
          <p>${esc(st2.manager_title || '海鲸电竞 · 总店长')} · ${st2.deduct_enabled ? '平台扣点 ' + Math.round((st2.deduct_rate || 0) * 100) + '%' : '不扣点 · 全额结算'} · 自动结算${st2.auto_settle ? '已开启' : '已关闭'}</p></div>
        <button class="btn btn-primary" onclick="settleAll()">一键核算全部待结</button>
      </div>
      <div class="stat-grid" style="margin-bottom:18px">
        <div class="stat-card"><span>累计流水 GMV</span><b>${st.gmv.toFixed(2)}<em>元</em></b></div>
        <div class="stat-card hl"><span>平台扣点收入（已结算）</span><b>${st.fee.toFixed(2)}<em>元</em></b></div>
        <div class="stat-card"><span>今日流水</span><b>${st.today_gmv.toFixed(2)}<em>元</em></b></div>
        <div class="stat-card"><span>今日订单</span><b>${st.orders_today}<em>单</em></b></div>
        <div class="stat-card hl2"><span>在线陪玩 / 认证陪玩</span><b>${st.online}<em>/ ${st.boosters} 人</em></b></div>
        <div class="stat-card"><span>老板用户</span><b>${st.bosses}<em>人</em></b></div>
        <div class="stat-card"><span>待审核资料</span><b style="color:var(--gold)">${st.pending_cert}<em>份</em></b></div>
        <div class="stat-card"><span>待结算订单</span><b style="color:var(--violet)">${st.to_settle}<em>单 / ${st.to_settle_amount} 元</em></b></div>
      </div>
      <div class="tabs">
        <button class="tab ${S.adminTab === 'audit' ? 'on' : ''}" data-atab="audit">陪玩审核</button>
        <button class="tab ${S.adminTab === 'boosters' ? 'on' : ''}" data-atab="boosters">陪玩管理</button>
        <button class="tab ${S.adminTab === 'orders' ? 'on' : ''}" data-atab="orders">订单管理</button>
        <button class="tab ${S.adminTab === 'deduct' ? 'on' : ''}" data-atab="deduct">扣点与结算</button>
        <button class="tab ${S.adminTab === 'settle' ? 'on' : ''}" data-atab="settle">结算中心</button>
        <button class="tab ${S.adminTab === 'logs' ? 'on' : ''}" data-atab="logs">资金流水</button>
        <button class="tab ${S.adminTab === 'voice' ? 'on' : ''}" data-atab="voice">音卡管理</button>
        <button class="tab ${S.adminTab === 'settings' ? 'on' : ''}" data-atab="settings">店铺设置</button>
      </div>
      <div id="adminPane"></div>`;
    $$('[data-atab]').forEach((t) => t.addEventListener('click', () => { S.adminTab = t.dataset.atab; loadAdmin(); }));
    renderAdminPane(st);
  } catch (e) { toast(e.message, 'err'); }
}

async function renderAdminPane(st) {
  const pane = $('#adminPane');
  if (S.adminTab === 'voice') {
    const list = await api('/admin/boosters?status=all');
    const cards = S.voiceCards || [];
    pane.innerHTML = `<div class="panel"><div class="panel-head"><h3>音卡管理 <em>声音名片</em></h3>
      <span style="font-size:12.5px;color:var(--muted)">每位陪玩一张：封面图 + 试听语音 + 声音标签</span></div>
      <div class="table-wrap"><table class="tbl"><thead><tr>
        <th>陪玩</th><th>音卡封面</th><th>声音标签</th><th>试听时长</th><th>试听 / 点赞</th><th>状态</th><th>操作</th>
      </tr></thead><tbody>${list.map((b) => {
        const v = cards.find((x) => x.booster_id === b.id) || {};
        return `<tr>
        <td><div style="display:flex;align-items:center;gap:9px"><img src="${esc(b.avatar)}" style="width:34px;height:34px;border-radius:9px;object-fit:cover">
          <div><b>${esc(b.nickname)}</b><div style="font-size:11px;color:var(--muted)">${b.gender === 'female' ? '女陪玩' : '男陪玩'}</div></div></div></td>
        <td><img src="${esc(v.image_url || b.avatar)}" style="width:46px;height:60px;border-radius:8px;object-fit:cover"></td>
        <td style="font-size:11.5px;color:#9fc4dc">${esc(v.voice_tags || '未设置')}</td>
        <td class="num">${v.duration ? v.duration + ' 秒' : '-'}</td>
        <td class="num">${v.plays || 0} / ${v.likes || 0}</td>
        <td><span class="pill ${v.status === 'off' ? 'rejected' : 'approved'}">${v.status === 'off' ? '已隐藏' : '展示中'}</span></td>
        <td><button class="btn btn-sm btn-primary" data-vcedit="${b.id}">编辑音卡</button></td>
        </tr>`;
      }).join('')}</tbody></table></div></div>`;
    $$('[data-vcedit]', pane).forEach((btn) => btn.addEventListener('click', () => openVoiceCardEditor(Number(btn.dataset.vcedit))));
    return;
  }
  if (S.adminTab === 'audit') {
    const list = await api('/admin/boosters?status=pending');
    pane.innerHTML = `<div class="panel"><div class="panel-head"><h3>待审核认证资料</h3><span style="font-size:12.5px;color:var(--muted)">通过后立即上架接单</span></div>
      <div class="table-wrap"><table class="tbl"><thead><tr>
        <th>打手</th><th>真实姓名 / 证件</th><th>游戏 ID</th><th>段位</th><th>微信</th><th>单价</th><th>分成</th><th>提交时间</th><th>操作</th>
      </tr></thead><tbody>${list.length ? list.map((b) => `<tr>
        <td><div style="display:flex;align-items:center;gap:9px"><img src="${esc(b.avatar)}" style="width:34px;height:34px;border-radius:9px;object-fit:cover">
          <div><b>${esc(b.nickname)}</b><div style="font-size:11px;color:var(--muted)">${b.gender === 'female' ? '女' : '男'}</div></div></div></td>
        <td>${esc(b.real_name || '-')}<div style="font-size:11px;color:var(--muted)">${esc(b.id_card || '-')}</div></td>
        <td>${esc(b.game_id || '-')}</td><td>${esc(b.level || '-')}</td><td>${esc(b.wechat || '-')}</td>
        <td><input class="input" style="width:82px;padding:6px 9px" id="pr_${b.id}" value="${b.price || 30}"></td>
        <td><select class="input" style="width:88px;padding:6px 9px" id="sh_${b.id}">
          ${[0.7, 0.75, 0.8, 0.85].map((s) => `<option value="${s}" ${Math.abs(b.share_rate - s) < 0.001 ? 'selected' : ''}>${Math.round(s * 100)}%</option>`).join('')}
        </select></td>
        <td class="num">${esc(b.submitted_at || '-')}</td>
        <td><div style="display:flex;gap:7px">
          <button class="btn btn-sm btn-primary" data-review="approved" data-id="${b.id}">通过</button>
          <button class="btn btn-sm btn-danger" data-review="rejected" data-id="${b.id}">驳回</button>
        </div></td></tr>`).join('') :
        `<tr><td colspan="9" style="text-align:center;color:var(--muted);padding:34px">目前没有待审核的资料 ✅</td></tr>`}
      </tbody></table></div></div>`;
    $$('[data-review]', pane).forEach((btn) => btn.addEventListener('click', async () => {
      const id = btn.dataset.id, status = btn.dataset.review;
      const price = Number($('#pr_' + id).value) || 30;
      const share = Number($('#sh_' + id).value);
      try {
        await api(`/admin/boosters/${id}/review`, { method: 'POST', body: { status, price, share_rate: share } });
        toast(status === 'approved' ? '已通过审核并上架' : '已驳回该认证', 'ok');
        loadAdmin();
      } catch (e) { toast(e.message, 'err'); }
    }));
    return;
  }

  if (S.adminTab === 'boosters') {
    const list = await api('/admin/boosters?status=all');
    pane.innerHTML = `<div class="panel"><div class="panel-head"><h3>陪玩管理 <em>共 ${list.length} 人</em></h3>
      <span style="font-size:12.5px;color:var(--muted)">可切换上架 / 在线状态</span></div>
      <div class="table-wrap"><table class="tbl"><thead><tr>
        <th>陪玩</th><th>段位</th><th>模式</th><th>单价</th><th>扣点</th><th>评分</th><th>接单</th><th>钱包</th><th>状态</th><th>操作</th>
      </tr></thead><tbody>${list.map((b) => `<tr>
        <td><div style="display:flex;align-items:center;gap:9px"><img src="${esc(b.avatar)}" style="width:34px;height:34px;border-radius:9px;object-fit:cover">
          <div><b>${esc(b.nickname)}</b><div style="font-size:11px;color:var(--muted)">${b.gender === 'female' ? '女陪玩' : '男陪玩'}</div></div></div></td>
        <td>${esc(b.level || '-')}</td>
        <td style="font-size:11.5px;color:#9fc4dc">${(b.mode_names || []).join(' / ') || '-'}</td>
        <td class="num">${b.price}</td><td class="num" style="color:${1 - b.share_rate > 0 ? 'var(--gold)' : 'var(--cyan)'}">${1 - b.share_rate > 0 ? Math.round((1 - b.share_rate) * 100) + '%' : '不扣点'}</td>
        <td class="num">${b.rating}</td><td class="num">${b.order_count}</td><td class="num">${money(b.balance)}</td>
        <td><span class="pill ${b.status}">${{ pending: '待审核', approved: '已认证', rejected: '已驳回' }[b.status] || b.status}</span></td>
        <td><div style="display:flex;gap:6px;flex-wrap:wrap">
          <button class="btn btn-sm" data-tg="selling" data-id="${b.id}">${b.selling ? '下架' : '上架'}</button>
          <button class="btn btn-sm" data-tg="online" data-id="${b.id}">${b.online ? '置为休息' : '置为在线'}</button>
        </div></td></tr>`).join('')}
      </tbody></table></div></div>`;
    $$('[data-tg]', pane).forEach((btn) => btn.addEventListener('click', async () => {
      try {
        await api(`/admin/boosters/${btn.dataset.id}/toggle`, { method: 'POST', body: { field: btn.dataset.tg } });
        toast('状态已更新', 'ok'); loadAdmin();
      } catch (e) { toast(e.message, 'err'); }
    }));
    return;
  }

  if (S.adminTab === 'orders') {
    const list = await api('/admin/orders?status=all');
    pane.innerHTML = `<div class="panel"><div class="panel-head"><h3>订单管理 <em>共 ${list.length} 单</em></h3>
      <span style="font-size:12.5px;color:var(--muted)">待确认订单可手动结算打款</span></div>
      <div class="table-wrap"><table class="tbl"><thead><tr>
        <th>订单号</th><th>老板</th><th>陪玩</th><th>模式</th><th>时长</th><th>金额</th><th>已结算</th><th>状态</th><th>下单时间</th><th>操作</th>
      </tr></thead><tbody>${list.map((o) => `<tr>
        <td class="num">${esc(o.order_no)}</td><td>${esc(o.boss_name || '-')}</td><td>${esc(o.booster_name || '-')}</td>
        <td>${esc(o.mode_name)}</td><td class="num">${o.hours}h</td>
        <td class="num" style="color:var(--gold)">${money(o.amount)}</td>
        <td class="num" style="color:var(--green)">${o.settle_amount ? money(o.settle_amount) : '-'}</td>
        <td><span class="pill ${o.status}">${STATUS[o.status] || o.status}</span></td>
        <td class="num">${esc(o.created_at)}</td>
        <td>${o.status === 'done' ? `<button class="btn btn-sm btn-primary" data-act="settle" data-id="${o.id}">结算打款</button>` :
          o.status === 'playing' ? `<button class="btn btn-sm" data-act="finish" data-id="${o.id}">代为完成</button>` : '-'}</td>
      </tr>`).join('')}</tbody></table></div></div>`;
    bindAdminOrderActions(pane);
    return;
  }

  if (S.adminTab === 'deduct') {
    const d = await api('/admin/deduct');
    const on = !!d.enabled, rate = d.rate;
    pane.innerHTML = `<div class="panel panel-pad">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap">
        <div>
          <h3 style="font-size:19px;letter-spacing:1px">平台扣点开关</h3>
          <p style="font-size:12.5px;color:var(--muted);margin-top:4px">
            关闭后订单金额 <b style="color:var(--green)">100% 全额结算</b>给陪玩，平台不扣任何费用；开启则按下方比例或陪玩个人分成结算。
          </p>
        </div>
        <button class="chip ${on ? 'on' : ''}" id="deductToggle">${on ? '扣点已开启' : '不扣点 · 全额结算'}</button>
      </div>

      <div class="field" style="margin:20px 0 0"><label>全店扣点比例（平台留存）</label>
        <div class="filter-group" id="deductRates">
          ${[0, 0.05, 0.1, 0.15, 0.2, 0.25].map((r) => `<button class="chip ${Math.abs(rate - r) < 0.001 ? 'on' : ''}" data-r="${r}">${Math.round(r * 100)}%</button>`).join('')}
        </div>
      </div>

      <div class="summary-box" style="max-width:560px;margin:16px 0">
        <div><span>举例：100 元订单</span><b>${on ? '按扣点结算' : '不扣点'}</b></div>
        <div><span>平台扣点</span><b>${money(on ? 100 * rate : 0)}</b></div>
        <div><span>陪玩到手</span><b style="color:var(--green)">${money(on ? 100 * (1 - rate) : 100)}</b></div>
        <div class="total"><span>当前结算口径</span><b>${on ? '扣点 ' + Math.round(rate * 100) + '%' : '全额结算'}</b></div>
      </div>

      <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center">
        <button class="btn btn-primary" id="deductSave">保存扣点设置</button>
        <button class="btn" id="deductSync">保存并同步到全部陪玩</button>
        <span style="font-size:12px;color:var(--muted)">同步会把每位陪玩的分成改成「1 − 扣点比例」</span>
      </div>

      <div style="margin-top:26px">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px">
          <h3 style="font-size:16px">各陪玩分成 / 扣点</h3>
          <span style="font-size:12px;color:var(--muted)">可单独调整，优先级高于全店扣点</span>
        </div>
        <div class="table-wrap"><table class="tbl"><thead><tr>
          <th>陪玩</th><th>单价</th><th>当前扣点</th><th>到手分成</th><th>100 元单到手</th><th>给 TA 设扣点</th>
        </tr></thead><tbody>${d.boosters.map((b) => {
          const ded = on ? Math.round((1 - b.share_rate) * 100) : 0;
          return `<tr>
          <td>${esc(b.nickname)}</td><td class="num">${b.price}</td>
          <td class="num" style="color:${ded > 0 ? 'var(--gold)' : 'var(--cyan)'};font-weight:700">${ded > 0 ? ded + '%' : '不扣点'}</td>
          <td class="num" style="color:var(--green);font-weight:700">${on ? Math.round(b.share_rate * 100) + '%' : '100%'}</td>
          <td class="num">${money(on ? 100 * b.share_rate : 100)}</td>
          <td><select class="input" style="width:130px;padding:6px 9px" data-deduct="${b.id}" data-on="${on ? 1 : 0}">
            ${[0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3].map((v) => `<option value="${v}" ${Math.abs((1 - b.share_rate) - v) < 0.001 ? 'selected' : ''}>扣 ${Math.round(v * 100)}%${v === 0 ? '（不扣）' : ''}</option>`).join('')}
          </select></td></tr>`;
        }).join('')}
        </tbody></table></div>
        ${on ? '' : `<p style="font-size:12.5px;color:var(--gold);margin-top:10px">当前全店扣点已关闭，个人扣点设置暂不生效；如需按人扣点，请先打开上方开关。</p>`}
      </div>
    </div>`;

    let curRate = rate;
    $$('#deductRates .chip').forEach((c) => c.addEventListener('click', () => {
      curRate = Number(c.dataset.r);
      $$('#deductRates .chip').forEach((x) => x.classList.toggle('on', x === c));
    }));
    $('#deductToggle').addEventListener('click', async () => {
      try {
        await api('/admin/deduct', { method: 'POST', body: { deduct_enabled: on ? 0 : 1 } });
        toast(on ? '已关闭扣点，之后订单全额结算给陪玩' : '已开启平台扣点', 'ok');
        await refreshMe(); loadAdmin();
      } catch (e) { toast(e.message, 'err'); }
    });
    $('#deductSave').addEventListener('click', async () => {
      try {
        await api('/admin/deduct', { method: 'POST', body: { deduct_rate: curRate, deduct_enabled: 1 } });
        toast('扣点设置已保存（' + Math.round(curRate * 100) + '%）', 'ok');
        await refreshMe(); loadAdmin();
      } catch (e) { toast(e.message, 'err'); }
    });
    $('#deductSync').addEventListener('click', async () => {
      try {
        await api('/admin/deduct', { method: 'POST', body: { deduct_rate: curRate, deduct_enabled: 1, sync_all: 1 } });
        toast('已同步到全部陪玩，分成 ' + Math.round((1 - curRate) * 100) + '%', 'ok');
        await refreshMe(); loadAdmin();
      } catch (e) { toast(e.message, 'err'); }
    });
    $$('[data-deduct]').forEach((sel) => sel.addEventListener('change', async () => {
      try {
        const r = await api(`/admin/boosters/${sel.dataset.deduct}/deduct`, { method: 'POST', body: { deduct_rate: Number(sel.value) } });
        toast(`已设置扣点 ${Math.round(r.deduct_rate * 100)}%，该陪玩到手 ${Math.round(r.share_rate * 100)}%`, 'ok');
        await refreshMe(); loadAdmin();
      } catch (e) { toast(e.message, 'err'); }
    }));
    return;
  }

  if (S.adminTab === 'settle') {
    const d = await api('/admin/settle-board');
    const items = d.items || [], groups = d.by_booster || [], paid = d.paid || [];
    pane.innerHTML = `
      <div class="panel" style="margin-bottom:16px">
        <div class="panel-head">
          <h3>结算核算 <em>系统只负责算出每人最终应结金额，打款店长自己转</em></h3>
          <div style="display:flex;gap:10px;flex-wrap:wrap">
            <button class="btn btn-sm" id="copySheet">复制结算单</button>
            <button class="btn btn-sm btn-primary" id="calcAll">一键核算全部</button>
          </div>
        </div>
        <div class="panel-pad">
          <div class="stat-grid" style="grid-template-columns:repeat(4,1fr);margin-bottom:20px">
            <div class="stat-card"><span>待核算订单</span><b>${items.length}<em>单</em></b></div>
            <div class="stat-card"><span>待核算金额</span><b>${d.unsettled_amount.toFixed(2)}<em>元</em></b></div>
            <div class="stat-card hl"><span>待打款 · 应结合计</span><b>${d.unpaid_net.toFixed(2)}<em>元</em></b></div>
            <div class="stat-card hl2"><span>已结清累计</span><b>${d.paid_net.toFixed(2)}<em>元</em></b></div>
          </div>

          <h3 style="font-size:15px;letter-spacing:.6px;margin-bottom:9px">① 按陪玩核算 · 最终应结金额</h3>
          <div class="table-wrap"><table class="tbl"><thead><tr>
            <th>陪玩</th><th>待结单数</th><th>最终应结</th><th>其中平台扣点</th><th>操作</th>
          </tr></thead><tbody>${groups.length ? groups.map((g) => `<tr>
            <td><b>${esc(g.booster_name)}</b></td>
            <td class="num">${g.count} 单</td>
            <td class="num" style="color:var(--green);font-weight:800;font-size:15px">${money(g.net)}</td>
            <td class="num" style="color:var(--gold)">${g.fee > 0 ? money(g.fee) : '不扣点'}</td>
            <td><button class="btn btn-sm" data-paybooster="${g.booster_id}" data-amt="${g.net}">标记已打款</button></td>
          </tr>`).join('') :
            `<tr><td colspan="5" style="text-align:center;color:var(--muted);padding:26px">还没有待打款的结算单，先在下面「② 待核算订单」里核算</td></tr>`}
          </tbody></table></div>

          <h3 style="font-size:15px;letter-spacing:.6px;margin:24px 0 9px">② 待核算订单 · 陪玩已交付，尚未出账</h3>
          <div class="table-wrap"><table class="tbl"><thead><tr>
            <th>订单号</th><th>陪玩</th><th>模式</th><th>订单金额</th><th>扣点</th><th>应结金额</th><th>出账</th>
          </tr></thead><tbody>${items.length ? items.map((o) => `<tr>
            <td class="num">${esc(o.order_no)}</td><td>${esc(o.booster_name || '-')}</td>
            <td>${esc(o.mode_name)}</td><td class="num">${money(o.amount)}</td>
            <td class="num" style="color:${o.share_rate < 1 ? 'var(--gold)' : 'var(--cyan)'}">${o.share_rate < 1 ? Math.round((1 - o.share_rate) * 100) + '%' : '不扣点'}</td>
            <td class="num" style="color:var(--green);font-weight:700">${money(o.net)}</td>
            <td><button class="btn btn-sm btn-primary" data-calc="${o.id}">核算出账</button></td>
          </tr>`).join('') :
            `<tr><td colspan="7" style="text-align:center;color:var(--muted);padding:26px">没有待核算订单 ✅</td></tr>`}
          </tbody></table></div>

          <p style="font-size:12px;color:var(--muted);margin-top:14px;line-height:1.8">
            应结金额 = 订单金额 ×（1 − 该陪玩扣点）。扣点请在「扣点与结算」里逐个陪玩设置。<br>
            「标记已打款」只是记账标记，系统不会动任何钱包余额，实际转账由店长自己完成。
          </p>
        </div>
      </div>
      <div class="panel">
        <div class="panel-head"><h3>已结清记录 <em>最近 60 条</em></h3>
          <span class="balance-chip">累计已结清 ${money(d.paid_net)}</span></div>
        <div class="table-wrap"><table class="tbl"><thead><tr>
          <th>订单号</th><th>陪玩</th><th>应结金额</th><th>平台扣点</th><th>状态</th><th>出账时间</th></tr></thead>
          <tbody>${paid.length ? paid.map((r) => `<tr><td class="num">${esc(r.order_no)}</td><td>${esc(r.booster_name)}</td>
            <td class="num" style="color:var(--green);font-weight:700">${money(r.amount)}</td>
            <td class="num">${r.platform_fee > 0 ? money(r.platform_fee) : '<span style="color:var(--cyan)">不扣点</span>'}</td>
            <td><span class="pill completed">已结清</span></td><td class="num">${esc(r.created_at)}</td></tr>`).join('') :
            `<tr><td colspan="6" style="text-align:center;color:var(--muted);padding:30px">暂无结清记录</td></tr>`}</tbody></table></div>
      </div>`;

    $$('[data-calc]', pane).forEach((btn) => btn.addEventListener('click', async () => {
      btn.disabled = true;
      try {
        const r = await api(`/orders/${btn.dataset.calc}/action`, { method: 'POST', body: { action: 'settle' } });
        toast(`已核算：该单应结 ${money(r.settle_amount)}`, 'ok');
        loadAdmin();
      } catch (e) { toast(e.message, 'err'); btn.disabled = false; }
    }));
    $$('[data-paybooster]', pane).forEach((btn) => btn.addEventListener('click', async () => {
      if (!confirm(`确认已将 ${money(btn.dataset.amt)} 转给该陪玩？标记后仅做记账，不会动钱包。`)) return;
      btn.disabled = true;
      try {
        await api('/admin/settlements/pay-booster', { method: 'POST', body: { booster_id: Number(btn.dataset.paybooster) } });
        toast('已标记结清', 'ok');
        loadAdmin();
      } catch (e) { toast(e.message, 'err'); btn.disabled = false; }
    }));
    $('#calcAll').addEventListener('click', async () => {
      if (!confirm('将对所有「待核算」订单按各陪玩扣点算出应结金额，确认继续？')) return;
      try {
        const r = await api('/admin/settle-all', { method: 'POST' });
        toast(`已核算 ${r.count} 单，应结合计 ${money(r.amount)}（请自行打款）`, 'ok');
        loadAdmin();
      } catch (e) { toast(e.message, 'err'); }
    });
    $('#copySheet').addEventListener('click', async () => {
      const lines = ['海鲸电竞 · 结算单 ' + new Date().toLocaleDateString('zh-CN')];
      if (!groups.length) lines.push('（当前没有待打款结算单）');
      groups.forEach((g, i) => lines.push(`${i + 1}. ${g.booster_name}：${g.count} 单，应结 ¥${g.net.toFixed(2)}（平台扣点 ¥${g.fee.toFixed(2)}）`));
      lines.push(`合计应结：¥${d.unpaid_net.toFixed(2)}`);
      const text = lines.join('\n');
      try {
        await navigator.clipboard.writeText(text);
        toast('结算单已复制，可直接发给陪玩 / 财务', 'ok');
      } catch (e) {
        openModal(`<div class="modal-head"><div><h3>结算单</h3><p>选中后复制即可</p></div>
          <button class="modal-close" onclick="closeModal()">✕</button></div>
          <div class="modal-body"><textarea class="input" style="height:220px">${esc(text)}</textarea></div>`);
      }
    });
    return;
  }

  if (S.adminTab === 'logs') {
    const list = await api('/admin/logs');
    pane.innerHTML = `<div class="panel"><div class="panel-head"><h3>资金流水 <em>最近 100 条</em></h3></div>
      <div class="table-wrap"><table class="tbl"><thead><tr>
        <th>用户</th><th>类型</th><th>金额</th><th>变动后余额</th><th>备注</th><th>时间</th></tr></thead>
        <tbody>${list.length ? list.map((r) => `<tr><td>${esc(r.nickname)}</td>
          <td>${{ recharge: '充值', order_pay: '订单支付', settle: '陪玩结算', refund: '退款', withdraw: '提现' }[r.type] || r.type}</td>
          <td class="num" style="color:${r.amount > 0 ? 'var(--green)' : 'var(--red)'}">${r.amount > 0 ? '+' : ''}${r.amount.toFixed(2)}</td>
          <td class="num">${money(r.balance_after)}</td><td style="font-size:12px;color:#9fc4dc">${esc(r.remark)}</td>
          <td class="num">${esc(r.created_at)}</td></tr>`).join('') :
          `<tr><td colspan="6" style="text-align:center;color:var(--muted);padding:30px">暂无流水</td></tr>`}</tbody></table></div></div>`;
    return;
  }

  const s = S.settings;
  pane.innerHTML = `<div class="panel panel-pad">
    <div class="row2">
      <div class="field"><label>店铺名称</label><input class="input" id="st_name" value="${esc(s.store_name)}"></div>
      <div class="field"><label>店长名字</label><input class="input" id="st_manager" value="${esc(s.manager_name)}"></div>
    </div>
    <div class="row2">
      <div class="field"><label>店长头衔</label><input class="input" id="st_title" value="${esc(s.manager_title)}"></div>
      <div class="field"><label>默认分成比例（新陪玩审核时的预填值）</label>
        <select class="input" id="st_share">${[0.7, 0.75, 0.8, 0.85].map((v) => `<option value="${v}" ${Math.abs(s.share_rate - v) < 0.001 ? 'selected' : ''}>${Math.round(v * 100)}%</option>`).join('')}</select>
      </div>
    </div>
    <div class="field"><label>结算方式</label>
      <label class="checkline"><input type="checkbox" id="st_auto" ${s.auto_settle ? 'checked' : ''}> 服务完成后自动核算出应结金额（只生成结算单，实际打款仍需店长线下完成）</label>
    </div>
    <div class="field"><label>店铺公告</label><textarea class="input" id="st_ann">${esc(s.announcement)}</textarea></div>
    <div class="row2">
      <div class="field"><label>客服 QQ</label><input class="input" id="st_qq" value="${esc(s.service_qq)}"></div>
      <div class="field"><label>客服热线</label><input class="input" id="st_phone" value="${esc(s.hotline)}"></div>
    </div>
    <button class="btn btn-primary" id="stSave">保存店铺设置</button>
  </div>
  ${(() => {
    let md = {};
    try { md = JSON.parse(s.mode_deduct || '{}') || {}; } catch (e) { md = {}; }
    const modes = S.modes || [];
    return `<div class="panel panel-pad" style="margin-top:14px">
      <div class="panel-head" style="padding:0 0 10px"><h3>模式抽成 <em>按模式分别设置</em></h3></div>
      <p style="font-size:12.5px;color:var(--muted);line-height:1.7;margin-bottom:14px">
        每个模式可单独设抽成比例，<b style="color:var(--cyan)">0 = 该模式不抽</b>。结算时先扣陪玩个人扣点，再扣模式抽成：<br>
        <b style="color:var(--cyan)">应结 = 订单金额 × (1 − 陪玩扣点) × (1 − 模式抽成)</b><br>
        比例完全由店长自己填，系统不预设、不推荐。
      </p>
      <div class="row2">
        ${modes.map((m) => `<div class="field"><label>${esc(m.name)}</label>
          <div style="display:flex;align-items:center;gap:8px">
            <input class="input md-rate" data-mode="${m.id}" type="number" min="0" max="90" step="1" value="${Math.round((Number(md[m.id]) || 0) * 100)}" style="flex:1">
            <span style="font-size:13px;color:var(--muted)">%</span>
          </div></div>`).join('')}
      </div>
      <button class="btn btn-primary" id="mdSave">保存模式抽成</button>
      <p style="font-size:12px;color:var(--muted);margin-top:10px">保存后对之后完成、核算的订单生效；已出账的结算单金额不变。</p>
    </div>`;
  })()}`;
  $('#stSave').addEventListener('click', async () => {
    try {
      const d = await api('/admin/settings', {
        method: 'POST',
        body: {
          store_name: $('#st_name').value, manager_name: $('#st_manager').value, manager_title: $('#st_title').value,
          share_rate: $('#st_share').value, auto_settle: $('#st_auto').checked ? 1 : 0,
          announcement: $('#st_ann').value, service_qq: $('#st_qq').value, hotline: $('#st_phone').value,
        },
      });
      S.settings = d; syncSettings(); toast('店铺设置已保存', 'ok'); await refreshMe(); loadAdmin();
    } catch (e) { toast(e.message, 'err'); }
  });
  const mdSave = $('#mdSave');
  if (mdSave) mdSave.addEventListener('click', async () => {
    try {
      const obj = {};
      $$('.md-rate').forEach((inp) => {
        let v = Number(inp.value);
        if (!isFinite(v) || v < 0) v = 0;
        if (v > 90) v = 90;
        obj[inp.dataset.mode] = Math.round(v * 100) / 10000;
      });
      const d = await api('/admin/settings', { method: 'POST', body: { mode_deduct: JSON.stringify(obj) } });
      S.settings = d; syncSettings(); toast('模式抽成已保存，之后核算的订单按新比例计算', 'ok'); loadAdmin();
    } catch (e) { toast(e.message, 'err'); }
  });
}

function bindAdminOrderActions(root) {
  $$('[data-act]', root).forEach((btn) => btn.addEventListener('click', async () => {
    btn.disabled = true;
    try {
      await api(`/orders/${btn.dataset.id}/action`, { method: 'POST', body: { action: btn.dataset.act } });
      toast('操作成功', 'ok'); loadAdmin();
    } catch (e) { toast(e.message, 'err'); btn.disabled = false; }
  }));
}

async function settleAll() {
  if (!confirm('将按各陪玩扣点核算所有「待确认」订单，生成应结金额（实际打款需你自行完成），确认继续？')) return;
  try {
    const d = await api('/admin/settle-all', { method: 'POST' });
    toast(`已核算 ${d.count} 单，应结合计 ${money(d.amount)}`, 'ok');
    loadAdmin();
  } catch (e) { toast(e.message, 'err'); }
}

/* ---------------- 设置同步 ---------------- */
function syncSettings() {
  if (S.user && S.user.settings) S.settings = S.user.settings;
  const s = S.settings;
  if (s.announcement) $('#footAnnounce').textContent = s.announcement;
  if (s.manager_name) $('#footManager').textContent = s.manager_name;
  if (s.service_qq) $('#footQQ').textContent = s.service_qq;
  if (s.manager_name) $('#heroTip').textContent = `店长 ${s.manager_name} 在线 · 3 分钟内派单`;
  document.title = (s.store_name || '海鲸电竞') + ' · ' + portalCfg().label;
}

/* ---------------- 路由 ---------------- */
const AUTH_PAGES = ['orders', 'center', 'admin'];
const AUTH_TARGETS = { orders: ['#orderList', '我的订单'], center: ['#centerBody', '陪玩中心'], admin: ['#adminBody', '店长后台'] };
function promptLogin(page) {
  const conf = AUTH_TARGETS[page];
  const box = conf && $(conf[0]);
  if (!box) return;
  const cfg = portalCfg();
  box.innerHTML = `<div class="panel panel-pad" style="text-align:center;padding:46px 20px 50px">
    <div style="font-size:34px;margin-bottom:12px">🔒</div>
    <h3 style="font-size:16px;margin-bottom:8px">${conf[1]}属于${cfg.label}</h3>
    <p style="color:var(--muted);font-size:13px;line-height:1.8">三套系统账号互不通用，请用${cfg.label}账号登录后查看<br>这里的订单、收入和资料只有对应身份能看到</p>
    <button class="btn btn-primary" style="margin-top:18px" onclick="openLogin()">登录${cfg.label}</button>
  </div>`;
}

function route() {
  const cfg = portalCfg();
  let page = (location.hash || '#').replace('#', '') || '';
  if (!cfg.pages.includes(page)) {
    page = cfg.home;
    if (location.hash !== '#' + page) history.replaceState(null, '', '#' + page);
  }
  $$('.page').forEach((p) => p.classList.toggle('active', p.id === 'page-' + page));
  $$('#nav a').forEach((a) => a.classList.toggle('active', a.dataset.page === page));
  window.scrollTo({ top: 0, behavior: 'smooth' });
  if (!S.user && AUTH_PAGES.includes(page)) { promptLogin(page); return; }
  if (page === 'home') loadHome();
  if (page === 'modes') loadModes();
  if (page === 'boosters') loadBoosters();
  if (page === 'orders') loadOrders();
  if (page === 'center') loadCenter();
  if (page === 'admin') loadAdmin();
  observeReveal();
}

/* ---------------- 图片选择 ---------------- */
function pickImage(cb) {
  const inp = $('#hiddenFile');
  inp.value = '';
  inp.onchange = () => {
    const f = inp.files[0]; if (!f) return;
    if (f.size > 6 * 1024 * 1024) return toast('图片不能超过 6MB', 'err');
    const r = new FileReader();
    r.onload = () => cb(r.result, f.name);
    r.readAsDataURL(f);
  };
  inp.click();
}

/* ---------------- 滚动显现 ---------------- */
let io;
function observeReveal() {
  if (!('IntersectionObserver' in window)) return;
  if (!io) io = new IntersectionObserver((es) => {
    es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } });
  }, { threshold: 0.08, rootMargin: '0px 0px -40px 0px' });
  $$('.reveal:not(.in)').forEach((el) => io.observe(el));
}

/* ---------------- 背景粒子 ---------------- */
function initCanvas() {
  const cv = $('#bgCanvas'), ctx = cv.getContext('2d');
  let w, h, dots = [];
  const DPR = Math.min(window.devicePixelRatio || 1, 2);
  function resize() {
    w = cv.width = innerWidth * DPR; h = cv.height = innerHeight * DPR;
    cv.style.width = innerWidth + 'px'; cv.style.height = innerHeight + 'px';
    const n = Math.min(70, Math.floor(innerWidth / 22));
    dots = Array.from({ length: n }, () => ({
      x: Math.random() * w, y: Math.random() * h,
      r: (Math.random() * 1.7 + 0.5) * DPR,
      vx: (Math.random() - 0.5) * 0.22 * DPR,
      vy: (-Math.random() * 0.32 - 0.06) * DPR,
      a: Math.random() * 0.5 + 0.18,
    }));
  }
  resize();
  addEventListener('resize', resize);
  let t = 0;
  function loop() {
    t += 0.006;
    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < dots.length; i++) {
      const d = dots[i];
      d.x += d.vx + Math.sin(t + i) * 0.12 * DPR;
      d.y += d.vy;
      if (d.y < -20) { d.y = h + 20; d.x = Math.random() * w; }
      if (d.x < -20) d.x = w + 20;
      if (d.x > w + 20) d.x = -20;
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(120, 220, 255, ${d.a})`;
      ctx.shadowBlur = 12 * DPR; ctx.shadowColor = 'rgba(60,200,255,.85)';
      ctx.fill();
      ctx.shadowBlur = 0;
      for (let j = i + 1; j < dots.length; j++) {
        const e = dots[j], dx = d.x - e.x, dy = d.y - e.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 128 * DPR) {
          ctx.beginPath();
          ctx.moveTo(d.x, d.y); ctx.lineTo(e.x, e.y);
          ctx.strokeStyle = `rgba(90, 180, 255, ${0.11 * (1 - dist / (128 * DPR))})`;
          ctx.lineWidth = 0.7 * DPR;
          ctx.stroke();
        }
      }
    }
    requestAnimationFrame(loop);
  }
  loop();
}

/* ---------------- 启动 ---------------- */
document.addEventListener('click', (e) => {
  if (e.target.id === 'modalRoot' || e.target.id === 'loginMask') closeAll();
  const goto = e.target.closest('[data-goto]');
  if (goto) location.hash = goto.dataset.goto;
  const authTab = e.target.closest('[data-auth]');
  if (authTab) setAuthMode(authTab.dataset.auth);
  const portalBtn = e.target.closest('#portalTabs [data-portal]');
  if (portalBtn) setPortal(portalBtn.dataset.portal);
  const roleBtn = e.target.closest('[data-role]');
  if (roleBtn) {
    S.regRole = roleBtn.dataset.role;
    $$('#rolePick .chip').forEach((x) => x.classList.toggle('on', x === roleBtn));
  }
  const genderChip = e.target.closest('#filterGender [data-gender]');
  if (genderChip) {
    S.filters.gender = genderChip.dataset.gender;
    $$('#filterGender .chip').forEach((x) => x.classList.toggle('on', x === genderChip));
    loadBoosters();
  }
  const sortChip = e.target.closest('#filterSort [data-sort]');
  if (sortChip) {
    S.filters.sort = sortChip.dataset.sort;
    $$('#filterSort .chip').forEach((x) => x.classList.toggle('on', x === sortChip));
    loadBoosters();
  }
  const orderTab = e.target.closest('#orderTabs [data-status]');
  if (orderTab) {
    S.orderStatus = orderTab.dataset.status;
    $$('#orderTabs .tab').forEach((x) => x.classList.toggle('on', x === orderTab));
    loadOrders();
  }
});

let searchTimer;
document.addEventListener('input', (e) => {
  if (e.target.id === 'searchInput') {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { S.filters.q = e.target.value.trim(); loadBoosters(); }, 320);
  }
});

window.addEventListener('hashchange', route);
window.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAll(); });

(async function boot() {
  initCanvas();
  if (S.token) {
    try { S.user = await api('/me'); } catch (e) { S.token = ''; }
  }
  if (S.user && PORTALS[S.user.role]) S.portal = S.user.role;
  if (!PORTALS[S.portal]) S.portal = 'boss';
  syncPortalChrome();
  setAuthMode('login');
  try { S.settings = await api('/settings'); } catch (e) {}
  S.modes = await api('/modes').catch(() => []);
  renderTopbar();
  syncSettings();
  route();
  observeReveal();
  loadVoiceCards();
})();

/* ================= 音卡系统 ================= */
S.voiceCards = S.voiceCards || [];
let vcCurrent = 0;

function vcFind(bid) { return (S.voiceCards || []).find((v) => v.booster_id === Number(bid)); }
function vcPickDataUrl(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ''));
    r.onerror = () => reject(new Error('读取文件失败'));
    r.readAsDataURL(file);
  });
}
async function vcUpload(file) {
  const dataUrl = await vcPickDataUrl(file);
  const d = await api('/upload', { method: 'POST', body: { name: file.name || 'file.png', data: dataUrl } });
  return d.url;
}
function vcDurText(s) {
  s = Number(s) || 0;
  if (!s) return '';
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

async function loadVoiceCards() {
  try { S.voiceCards = await api('/voice-cards'); } catch (e) { S.voiceCards = []; }
  renderVoiceWall();
}

function renderVoiceWall() {
  const wall = $('#vcWall');
  if (!wall) return;
  const list = S.voiceCards || [];
  const cnt = $('#vcCount');
  if (cnt) cnt.textContent = list.length + ' 张音卡';
  wall.innerHTML = list.map((v) => `
    <div class="vcw-card">
      <div class="vcw-cover" data-vcpic="${v.booster_id}">
        <img src="${esc(v.cover)}" alt="">
        ${v.has_audio ? `<button class="vcw-play" data-vc="${v.booster_id}">▶</button>` : `<span class="vcw-none">待上传语音</span>`}
        ${v.duration ? `<span class="vcw-dur">${vcDurText(v.duration)}</span>` : ''}
        <span class="vcw-plays">👂 ${v.plays || 0}</span>
      </div>
      <div class="vcw-info">
        <b>${esc(v.nickname)}</b>
        <div class="vcw-tags">${(v.tag_list || []).slice(0, 2).map((t) => `<span>${esc(t)}</span>`).join('')}</div>
        <div class="vcw-price">¥${v.price}<i>/时</i></div>
      </div>
    </div>`).join('') || `<div class="vcw-empty">还没有音卡，等店长给陪玩配上试听语音就会出现在这里</div>`;
}

function voiceCardBlock(b) {
  const v = vcFind(b.id);
  if (!v) return '';
  return `<div class="vcard">
    <div class="vcard-cover">
      <img src="${esc(v.cover || b.avatar)}" alt="">
      ${v.has_audio ? `<button class="vcard-play" data-vc="${b.id}">▶ 试听音卡</button>` :
        `<span class="vcard-none">这位陪玩还没上传试听语音</span>`}
      ${v.duration ? `<span class="vcard-dur">${vcDurText(v.duration)}</span>` : ''}
    </div>
    <div class="vcard-body">
      <div class="vcard-title">音卡 <em>声音名片</em></div>
      <div class="vcard-tags">${(v.tag_list || []).map((t) => `<span>${esc(t)}</span>`).join('')}</div>
      ${v.intro_line ? `<p class="vcard-line">${esc(v.intro_line)}</p>` : ''}
      <div class="vcard-foot"><span>👂 ${v.plays || 0} 次试听 · 👍 ${v.likes || 0}</span>
        ${v.has_audio ? `<button class="btn btn-sm btn-ghost" data-vlike="${b.id}">喜欢这张音卡</button>` : ''}</div>
    </div>
  </div>`;
}

function vcPlay(bid) {
  const v = vcFind(bid);
  if (!v) return;
  const box = $('#vcPlayer'), audio = $('#vcAudio');
  if (!v.audio_url) { toast('这位陪玩还没有上传试听语音', 'err'); return; }
  if (vcCurrent === Number(bid) && !audio.paused) { audio.pause(); return; }
  if (vcCurrent !== Number(bid)) {
    vcCurrent = Number(bid);
    audio.src = v.audio_url;
    $('#vcPlayerCover').src = v.cover || '';
    $('#vcPlayerName').textContent = `${v.nickname} · ${(v.tag_list || [])[0] || '音卡'}`;
    api(`/voice-cards/${bid}/play`, { method: 'POST', body: {} })
      .then((d) => { if (d && d.plays != null) { v.plays = d.plays; renderVoiceWall(); } })
      .catch(() => {});
  }
  box.hidden = false;
  audio.play().catch(() => toast('浏览器拦住了自动播放，再点一次播放键', 'err'));
}

function vcLike(bid) {
  const v = vcFind(bid);
  if (!v) return;
  api(`/voice-cards/${bid}/like`, { method: 'POST', body: {} })
    .then((d) => { if (d && d.likes != null) { v.likes = d.likes; toast('已点赞这张音卡', 'ok'); } })
    .catch((e) => toast(e.message, 'err'));
}

document.addEventListener('click', (e) => {
  const play = e.target.closest('[data-vc]');
  if (play) { e.preventDefault(); e.stopPropagation(); vcPlay(play.dataset.vc); renderDetailIfOpen(); return; }
  const like = e.target.closest('[data-vlike]');
  if (like) { e.preventDefault(); e.stopPropagation(); vcLike(like.dataset.vlike); return; }
  const edit = e.target.closest('[data-vcedit]');
  if (edit) { e.preventDefault(); openVoiceCardEditor(Number(edit.dataset.vcedit)); return; }
  const pic = e.target.closest('[data-vcpic]');
  if (pic && !e.target.closest('.vcw-play')) { openBoosterDetail(Number(pic.dataset.vcpic)); }
});

function renderDetailIfOpen() {
  /* 详情弹窗里的按钮文字由音频状态驱动，这里不重绘，避免打断播放 */
}

(function vcBindPlayer() {
  const audio = $('#vcAudio'), box = $('#vcPlayer');
  if (!audio || !box) return;
  const setPlaying = (on) => {
    box.classList.toggle('playing', on);
    $('#vcToggle').textContent = on ? '❚❚' : '▶';
  };
  audio.addEventListener('play', () => setPlaying(true));
  audio.addEventListener('pause', () => setPlaying(false));
  audio.addEventListener('ended', () => setPlaying(false));
  $('#vcToggle').addEventListener('click', () => { audio.paused ? audio.play().catch(() => {}) : audio.pause(); });
  $('#vcClose').addEventListener('click', () => { audio.pause(); audio.removeAttribute('src'); box.hidden = true; setPlaying(false); });
})();

function openVoiceCardEditor(bid) {
  const v = vcFind(bid) || {};
  const isMgr = S.user && S.user.role === 'manager';
  openModal(`
    <div class="modal-head">
      <div><h3>编辑音卡</h3><p>封面图 + 试听语音 + 声音标签，会显示在这个陪玩的个人介绍里</p></div>
      <button class="modal-close" onclick="closeModal()">✕</button>
    </div>
    <div class="modal-body">
      <div class="field"><label>音卡封面图（放你自己的照片 / 形象图）</label>
        <div class="vc-upload">
          <div class="vc-thumb" id="vcThumb">${v.image_url ? `<img src="${esc(v.image_url)}" alt="">` : '<span>暂无</span>'}</div>
          <div class="vc-up-main">
            <div class="vc-up-btns">
              <button class="btn btn-sm btn-primary" id="vcPickImg">📷 上传自己的图片</button>
              <button class="btn btn-sm btn-ghost" id="vcClearImg">清空</button>
            </div>
            <span class="vc-up-tip">jpg / png / webp，6MB 内；不上传就用头像</span>
          </div>
          <input type="file" id="vcImgFile" accept="image/*" hidden>
        </div>
        <input class="input" id="vcImg" value="${esc(v.image_url || '')}" placeholder="也可以直接粘贴图片地址 https://... 或 /assets/p1.jpg"></div>
      <div class="field"><label>试听语音（你自己的录音）</label>
        <div class="vc-up-btns">
          <button class="btn btn-sm btn-primary" id="vcPickAudio">🎧 上传录音文件</button>
        </div>
        <input type="file" id="vcAudioFile" accept="audio/*" hidden>
        <input class="input" id="vcAudioUrl" value="${esc(v.audio_url || '')}" placeholder="https://... 或上传后自动填入"></div>
      <div class="row2">
        <div class="field"><label>声音标签（逗号分隔）</label>
          <input class="input" id="vcTags" value="${esc(v.voice_tags || '')}" placeholder="御姐音,会带节奏"></div>
        <div class="field"><label>时长（秒，显示用）</label>
          <input class="input" id="vcDur" type="number" min="0" value="${v.duration || 0}"></div>
      </div>
      <div class="field"><label>卡片一句话</label>
        <input class="input" id="vcLine" value="${esc(v.intro_line || '')}" placeholder="点我听听声音，合不合得来一句话就知道"></div>
      <div class="field"><label>状态</label>
        <select class="input" id="vcStatus">
          <option value="on" ${v.status !== 'off' ? 'selected' : ''}>展示中</option>
          <option value="off" ${v.status === 'off' ? 'selected' : ''}>暂时隐藏</option>
        </select></div>
    </div>
    <div class="modal-foot">
      <button class="btn" onclick="closeModal()">取消</button>
      <button class="btn btn-primary" id="vcSave">保存音卡</button>
    </div>`);
  const imgFile = $('#vcImgFile');
  $('#vcPickImg').addEventListener('click', () => imgFile.click());
  imgFile.addEventListener('change', async () => {
    const f = imgFile.files && imgFile.files[0];
    if (!f) return;
    try {
      toast('正在上传图片…');
      const url = await vcUpload(f);
      $('#vcImg').value = url;
      $('#vcThumb').innerHTML = `<img src="${url}" alt="">`;
      toast('图片已上传，点保存生效', 'ok');
    } catch (e) { toast(e.message, 'err'); }
    imgFile.value = '';
  });
  $('#vcClearImg').addEventListener('click', () => {
    $('#vcImg').value = '';
    $('#vcThumb').innerHTML = '<span>暂无</span>';
  });
  $('#vcImg').addEventListener('change', () => {
    const u = $('#vcImg').value.trim();
    $('#vcThumb').innerHTML = u ? `<img src="${u}" alt="">` : '<span>暂无</span>';
  });

  const audioFile = $('#vcAudioFile');
  $('#vcPickAudio').addEventListener('click', () => audioFile.click());
  audioFile.addEventListener('change', async () => {
    const f = audioFile.files && audioFile.files[0];
    if (!f) return;
    try {
      toast('正在上传录音…');
      const url = await vcUpload(f);
      $('#vcAudioUrl').value = url;
      const probe = new Audio();
      probe.preload = 'metadata';
      probe.onloadedmetadata = () => {
        if (isFinite(probe.duration) && probe.duration > 0) $('#vcDur').value = Math.round(probe.duration);
      };
      probe.src = url;
      toast('录音已上传，点保存生效', 'ok');
    } catch (e) { toast(e.message, 'err'); }
    audioFile.value = '';
  });

  $('#vcSave').addEventListener('click', async () => {
    const body = {
      booster_id: bid,
      image_url: $('#vcImg').value.trim(),
      audio_url: $('#vcAudioUrl').value.trim(),
      voice_tags: $('#vcTags').value.trim(),
      duration: Number($('#vcDur').value) || 0,
      intro_line: $('#vcLine').value.trim(),
      status: $('#vcStatus').value,
    };
    try {
      await api(isMgr ? `/admin/voice-cards/${bid}` : '/booster/voice-card', { method: 'POST', body });
      toast('音卡已保存', 'ok');
      closeModal();
      await loadVoiceCards();
      if (isMgr) loadAdmin();
    } catch (e) { toast(e.message, 'err'); }
  });
}