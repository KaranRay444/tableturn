/* Owner control panel (Karan, 29 Dec 2026): Overview / Restaurants /
   Sales / Subscriptions / Settings. Cream/black, mobile-first, every
   action a proper modal form — no browser popups anywhere. All numbers
   come from /owner/api aggregates (daySummary loops server-side);
   nothing is invented client-side. Token in localStorage (owner only). */
'use strict';
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
  const money = (paise) => inr.format((paise || 0) / 100);
  const todayIst = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
  const addDays = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000)
    .toISOString().slice(0, 10);
  let token = localStorage.getItem('tt_owner_token') || '';

  const state = {
    tab: 'overview',
    restaurants: [],
    overview: null,
    detailId: null,
    search: '',
    filter: 'all',
    sales: null,
    salesFrom: addDays(todayIst(), -6),
    salesTo: todayIst(),
    settings: null,
    health: null,
  };

  function toast(message, isError = false) {
    const box = $('o-toasts');
    box.setAttribute('aria-live', 'polite');
    while (box.children.length >= 3) box.firstChild.remove();
    const el = document.createElement('div');
    el.className = 'o-toast' + (isError ? ' error' : '');
    el.setAttribute('role', isError ? 'alert' : 'status');
    el.textContent = message;
    el.addEventListener('click', () => el.remove());
    box.appendChild(el);
    setTimeout(() => el.remove(), isError ? 6000 : 3600);
  }

  async function api(path, options = {}) {
    const res = await fetch(path, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.headers || {}),
      },
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(body?.error?.message || `Request failed (${res.status})`);
      err.status = res.status;
      throw err;
    }
    return body;
  }

  /* ---------- modal forms ----------
     openModal({ title, bodyHtml, submitLabel, danger, onSubmit }).
     onSubmit(FormData) may throw — message shows in the form error
     slot and the modal stays open so nothing typed is lost. */
  function openModal({ title, bodyHtml, submitLabel, danger = false, onSubmit }) {
    let slot = $('o-modal-slot');
    if (!slot) {
      slot = document.createElement('div');
      slot.id = 'o-modal-slot';
      document.body.appendChild(slot);
    }
    slot.innerHTML = `
      <div class="o-modal-backdrop" id="o-form-backdrop">
        <div class="o-modal" role="dialog" aria-label="${esc(title)}">
          <div class="o-head-row"><h2>${esc(title)}</h2>
            <button type="button" class="o-icon-btn" id="o-form-close" aria-label="Close">×</button></div>
          <form id="o-form-modal" novalidate>
            ${bodyHtml}
            <div class="o-form-error hidden" id="o-form-error"></div>
            <div class="o-form-actions">
              <button type="button" class="o-btn ghost" id="o-form-cancel">Cancel</button>
              <button type="submit" class="o-btn ${danger ? 'danger' : ''}" id="o-form-submit">${esc(submitLabel)}</button>
            </div>
          </form>
        </div>
      </div>`;
    document.body.classList.add('tt-scroll-lock');
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    const close = () => {
      slot.innerHTML = '';
      document.body.classList.remove('tt-scroll-lock');
      document.removeEventListener('keydown', onKey);
    };
    document.addEventListener('keydown', onKey);
    $('o-form-close').addEventListener('click', close);
    $('o-form-cancel').addEventListener('click', close);
    $('o-form-backdrop').addEventListener('click', (e) => {
      if (e.target.id === 'o-form-backdrop') close();
    });
    const first = $('o-form-modal').querySelector('input, select, textarea');
    if (first) setTimeout(() => first.focus(), 60);
    $('o-form-modal').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('o-form-submit');
      const errBox = $('o-form-error');
      btn.disabled = true;
      errBox.classList.add('hidden');
      try {
        await onSubmit(new FormData(e.target));
        close();
      } catch (err) {
        errBox.textContent = err.message;
        errBox.classList.remove('hidden');
        btn.disabled = false;
      }
    });
    return close;
  }

  function confirmModal({ title, message, submitLabel, danger = false, onConfirm }) {
    return openModal({
      title,
      bodyHtml: `<p class="o-muted" style="margin:4px 0 0">${esc(message)}</p>`,
      submitLabel,
      danger,
      onSubmit: onConfirm,
    });
  }

  const emailOk = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
  const dateOk = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v);

  /* ---------- shared bits ---------- */
  const skeleton = (rows = 3) => `<div class="o-skel-wrap" aria-hidden="true">${
    Array.from({ length: rows }, () => '<div class="o-skel"></div>').join('')}</div>
    <p class="o-muted o-loading-note">Loading…</p>`;

  const emptyCard = (text) => `<div class="o-card o-empty"><p class="o-muted">${esc(text)}</p></div>`;

  function errorCard(message) {
    return `<div class="o-card o-empty">
      <p class="o-muted">${esc(message)}</p>
      <button type="button" class="o-btn ghost small" data-act="retry">Dobara try karo</button>
    </div>`;
  }

  const statCard = (value, label, dark = true) =>
    `<div class="o-stat ${dark ? '' : 'light'}"><div class="v">${esc(value)}</div><div class="l">${esc(label)}</div></div>`;

  function methodSplit(t) {
    const rows = [
      ['UPI', t.upiPaise, t.upiBills],
      ['Cash', t.cashPaise, t.cashBills],
      ['Card', t.cardPaise, t.cardBills],
      ['Online', t.onlinePaise, t.onlineBills],
    ];
    const total = Math.max(1, t.revenuePaise || 0);
    return `<div class="o-split">${rows.map(([label, paise, bills]) => `
      <div class="o-split-row">
        <span class="o-split-label">${label}</span>
        <span class="o-split-bar"><span style="width:${Math.round(((paise || 0) / total) * 100)}%"></span></span>
        <span class="o-split-val"><strong>${money(paise)}</strong> · ${bills || 0} <span>bills</span></span>
      </div>`).join('')}</div>`;
  }

  const subChip = (sub) => {
    if (!sub) return '';
    const cls = sub.status === 'expired' ? 'off' : sub.warning ? 'warn' : sub.status === 'active' ? 'on' : '';
    return `<span class="o-chip ${cls}">${esc(sub.status)}</span>`;
  };

  const dueText = (sub) => {
    if (!sub || sub.daysLeft === null || sub.daysLeft === undefined) return '';
    if (sub.daysLeft < 0) return `<span class="o-due-bad">${-sub.daysLeft} din overdue</span>`;
    if (sub.daysLeft === 0) return '<span class="o-due-bad">Aaj due hai</span>';
    if (sub.daysLeft <= 5) return `<span class="o-due-warn">${sub.daysLeft} din me due</span>`;
    return `<span>${sub.daysLeft} din bache</span>`;
  };

  /* ---------- data loading ---------- */
  async function refresh() {
    const [list, overview] = await Promise.all([
      api('/owner/api/restaurants'),
      api('/owner/api/overview'),
    ]);
    state.restaurants = list.restaurants;
    state.overview = overview;
    $('o-sub').textContent = `Sab restaurants — aaj (${list.date}) ki sale ke saath.`;
    renderTab();
  }

  function showLogin(message) {
    $('o-login').classList.remove('hidden');
    $('o-main').classList.add('hidden');
    $('o-logout').classList.add('hidden');
    $('o-who').classList.add('hidden');
    if (message) {
      $('o-login-error').textContent = message;
      $('o-login-error').classList.remove('hidden');
    }
  }

  async function enterDashboard() {
    $('o-login').classList.add('hidden');
    $('o-main').classList.remove('hidden');
    $('o-logout').classList.remove('hidden');
    $('o-who').classList.remove('hidden');
    $('o-view-overview').innerHTML = skeleton(4);
    await refresh();
  }

  function switchTab(tab) {
    state.tab = tab;
    document.querySelectorAll('#o-tabs .o-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tab);
    });
    for (const name of ['overview', 'restaurants', 'sales', 'subscriptions', 'settings']) {
      $(`o-view-${name}`).classList.toggle('hidden', name !== tab);
    }
    window.scrollTo({ top: 0 });
    renderTab();
  }

  function renderTab() {
    if (state.tab === 'overview') renderOverview();
    else if (state.tab === 'restaurants') renderRestaurants();
    else if (state.tab === 'sales') renderSales();
    else if (state.tab === 'subscriptions') renderSubscriptions();
    else if (state.tab === 'settings') renderSettings();
  }

  /* ---------- Overview ---------- */
  function renderOverview() {
    const el = $('o-view-overview');
    const o = state.overview;
    if (!o) { el.innerHTML = skeleton(4); return; }
    const max7 = Math.max(1, ...o.last7Days.map((d) => d.revenuePaise));
    const bars = o.last7Days.map((d) => `
      <div class="o-bar-col" title="${esc(d.date)} · ${money(d.revenuePaise)} · ${d.ordersPlaced} orders">
        <div class="o-bar-val">${d.revenuePaise ? money(d.revenuePaise) : '—'}</div>
        <div class="o-bar-track"><div class="o-bar ${d.date === o.date ? 'today' : ''}"
          style="height:${Math.max(3, Math.round((d.revenuePaise / max7) * 100))}%"></div></div>
        <div class="o-bar-label">${esc(d.date.slice(5))}</div>
      </div>`).join('');

    el.innerHTML = `
      <div class="o-head">
        <div>
          <h1>Overview</h1>
          <p class="o-muted"><span>Aaj</span> ${esc(o.date)} · <span>Sab restaurants mila ke</span></p>
        </div>
        <button type="button" class="o-btn ghost small" data-act="refresh">Refresh</button>
      </div>
      <div class="o-stats o-stats-4">
        ${statCard(`${o.counts.active}/${o.counts.total}`, 'Active restaurants')}
        ${statCard(money(o.today.revenuePaise), 'Aaj ki sale (sab)')}
        ${statCard(String(o.today.ordersPlaced), 'Aaj ke orders')}
        ${statCard(money(o.monthTotals.revenuePaise), 'Is mahine ki sale')}
      </div>
      <div class="o-mini-row">
        <span class="o-chip">${o.counts.disabled} Disabled</span>
        <span class="o-chip closed">${o.counts.closedNow} <span>abhi band</span></span>
        <span class="o-chip">${o.counts.trial} Trial</span>
        <span class="o-chip">${o.monthTotals.ordersPlaced} <span>orders is mahine</span></span>
        <span class="o-chip">${o.today.cancelledCount} <span>cancel aaj</span></span>
      </div>

      <div class="o-card">
        <h2>Last 7 days sale</h2>
        <div class="o-bars">${bars}</div>
      </div>

      <div class="o-card">
        <h2>Aaj ka payment split</h2>
        ${o.today.revenuePaise ? methodSplit(o.today) : '<p class="o-muted">Aaj abhi tak koi paid bill nahi hai.</p>'}
      </div>

      <div class="o-card">
        <h2>Subscription dues</h2>
        ${o.dues.length ? o.dues.map((d) => `
          <div class="o-row" data-open-rest="${esc(d.id)}">
            <div class="o-row-main">
              <strong data-i18n-skip>${esc(d.name)}</strong>
              <div class="o-muted">${d.amountPaise ? `${money(d.amountPaise)}/month` : 'amount set nahi (free/trial)'}
                · <span>renewal</span> ${esc(d.renewalDate || '—')}</div>
            </div>
            <div class="o-row-side">${subChip(d)}<div>${dueText(d)}</div></div>
          </div>`).join('')
          : '<p class="o-muted">Koi subscription due nahi hai. Sab theek chal raha hai.</p>'}
      </div>

      <div class="o-card">
        <h2>Recent activity</h2>
        ${o.recentPayments.length ? `<h3 class="o-sub-h">Subscription payments</h3>` + o.recentPayments.map((p) => `
          <div class="o-row" data-open-rest="${esc(p.id)}">
            <div class="o-row-main"><strong data-i18n-skip>${esc(p.name)}</strong>
              <div class="o-muted"><span>paid</span> ${esc(p.paidDate)}${p.method ? ` · ${esc(p.method)}` : ''}</div></div>
            <div class="o-row-side"><strong>${p.amountPaise ? money(p.amountPaise) : '—'}</strong></div>
          </div>`).join('') : '<p class="o-muted">Abhi tak koi subscription payment record nahi hai.</p>'}
        <h3 class="o-sub-h">Aaj ki sale — restaurant wise</h3>
        ${o.todayByRestaurant.length ? o.todayByRestaurant.map((r) => `
          <div class="o-row" data-open-rest="${esc(r.id)}">
            <div class="o-row-main"><strong data-i18n-skip>${esc(r.name)}</strong>
              <div class="o-muted">${r.ordersPlaced} orders · ${r.billsPaid} bills paid
                ${r.isActive ? (r.isOpen === false ? '· Closed' : '· Open') : '· Disabled'}</div></div>
            <div class="o-row-side"><strong>${money(r.revenuePaise)}</strong></div>
          </div>`).join('')
          : '<p class="o-muted">Abhi koi restaurant nahi hai. Restaurants tab se pehla onboard karo.</p>'}
      </div>`;
    bindCommon(el);
  }

  /* ---------- Restaurants list ---------- */
  function filteredRestaurants() {
    const q = state.search.trim().toLowerCase();
    return state.restaurants.filter((r) => {
      if (q && !r.name.toLowerCase().includes(q)) return false;
      if (state.filter === 'active') return r.isActive;
      if (state.filter === 'disabled') return !r.isActive;
      if (state.filter === 'trial') {
        return r.planStatus === 'trial' || r.subscription?.status === 'trial';
      }
      return true;
    });
  }

  function renderRestaurants() {
    const listEl = $('o-list');
    const detailEl = $('o-detail');
    if (state.detailId) {
      listEl.classList.add('hidden');
      $('o-rest-tools').classList.add('hidden');
      $('o-rest-head').classList.add('hidden');
      detailEl.classList.remove('hidden');
      renderDetail(state.detailId);
      return;
    }
    detailEl.classList.add('hidden');
    listEl.classList.remove('hidden');
    $('o-rest-tools').classList.remove('hidden');
    $('o-rest-head').classList.remove('hidden');
    const rows = filteredRestaurants();
    if (!state.restaurants.length) {
      listEl.innerHTML = emptyCard('Abhi koi restaurant nahi hai. “Naya restaurant” se pehla onboard karo.');
      return;
    }
    if (!rows.length) {
      listEl.innerHTML = emptyCard('Is search/filter me koi restaurant nahi mila.');
      return;
    }
    listEl.innerHTML = rows.map((r) => `
      <article class="o-rest ${r.isActive ? '' : 'off'}" data-id="${esc(r.id)}">
        <div class="o-rest-top">
          <span class="o-rest-name" data-i18n-skip>${esc(r.name)}</span>
          <span class="o-chip ${r.isActive ? 'on' : 'off'}">${r.isActive ? 'Active' : 'Disabled'}</span>
          <span class="o-chip ${r.isOpen === false ? 'closed' : 'open'}">${r.isOpen === false ? 'Closed' : 'Open'}</span>
          <span class="o-chip">${esc(r.planStatus)}</span>
          ${subChip(r.subscription)}
        </div>
        <div class="o-rest-meta">
          Tables <strong>${r.tableCount}</strong> · Menu items <strong>${r.menuCount}</strong> ·
          Staff <strong>${r.staffCount}</strong> · GST <strong>${r.gstRateBps / 100}%</strong>
          ${r.openingHoursNote ? `· Timing <strong>${esc(r.openingHoursNote)}</strong>` : ''}<br/>
          Aaj: <strong>${r.today.ordersPlaced} orders</strong> · <strong>${r.today.billsPaid} bills paid</strong> ·
          sale <strong>${money(r.today.revenuePaise)}</strong><br/>
          Subscription: <strong>${esc(r.subscription?.status || 'trial')}</strong> ·
          ${r.subscription?.amountPaise ? `<strong>${money(r.subscription.amountPaise)}/month</strong>` : 'amount set nahi (free/trial)'} ·
          renewal <strong>${esc(r.subscription?.renewalDate || '—')}</strong> ${dueText(r.subscription)}
          ${r.subscription?.warning ? '<br/><strong class="o-due-bad">Renewal due hai — restaurant band nahi hua, sirf warning hai.</strong>' : ''}
        </div>
        <div class="o-actions">
          <button type="button" class="o-btn small" data-act="detail">Detail dekho</button>
          <button type="button" class="o-btn ghost small" data-act="toggle">${r.isActive ? 'Disable karo' : 'Enable karo'}</button>
          <button type="button" class="o-btn ghost small" data-act="subscription">Subscription set karo</button>
          <button type="button" class="o-btn ghost small" data-act="mark-paid">Subscription paid mark karo</button>
        </div>
      </article>`).join('');
    listEl.querySelectorAll('.o-rest').forEach((card) => {
      const rest = state.restaurants.find((r) => r.id === card.dataset.id);
      card.querySelectorAll('[data-act]').forEach((btn) => {
        btn.addEventListener('click', () => restAction(btn.dataset.act, rest));
      });
    });
  }

  /* ---------- Restaurant detail ---------- */
  async function renderDetail(id) {
    const el = $('o-detail');
    el.innerHTML = skeleton(4);
    let d;
    try {
      d = await api(`/owner/api/restaurants/${id}`);
    } catch (err) {
      el.innerHTML = `<button type="button" class="o-btn ghost small" data-act="back">← Restaurants</button>`
        + errorCard(err.message);
      bindCommon(el);
      return;
    }
    const r = d.restaurant;
    const sub = d.subscription;
    const admins = d.staff.filter((s) => s.role === 'admin');
    const rest = state.restaurants.find((x) => x.id === id) || { ...r, subscription: sub };
    el.innerHTML = `
      <button type="button" class="o-btn ghost small o-back" data-act="back">← Restaurants</button>
      <div class="o-head">
        <div>
          <h1 data-i18n-skip>${esc(r.name)}</h1>
          <p class="o-muted"><span>Restaurant detail</span> · <span>joined</span> ${esc(String(r.createdAt || '').slice(0, 10))}</p>
        </div>
      </div>
      <div class="o-mini-row">
        <span class="o-chip ${r.isActive ? 'on' : 'off'}">${r.isActive ? 'Active' : 'Disabled'}</span>
        <span class="o-chip ${r.isOpen === false ? 'closed' : 'open'}">${r.isOpen === false ? 'Closed' : 'Open'}</span>
        <span class="o-chip">${esc(r.planStatus)}</span>
        ${subChip(sub)}
      </div>
      <div class="o-stats o-stats-4">
        ${statCard(money(d.today.revenuePaise), 'Aaj ki sale')}
        ${statCard(String(d.today.ordersPlaced), 'Aaj ke orders')}
        ${statCard(money(d.month.revenuePaise), 'Is mahine ki sale')}
        ${statCard(String(d.month.ordersPlaced), 'Orders is mahine')}
      </div>

      <div class="o-card">
        <h2>Profile</h2>
        <div class="o-kv">
          <div><span>Naam</span><strong data-i18n-skip>${esc(r.name)}</strong></div>
          <div><span>GST</span><strong>${r.gstRateBps / 100}%</strong></div>
          <div><span>Timing</span><strong>${esc(r.openingHoursNote || '—')}</strong></div>
          <div><span>Plan</span><strong>${esc(r.planStatus)}</strong></div>
          <div><span>Tables</span><strong>${d.counts.tables}</strong></div>
          <div><span>Menu items</span><strong>${d.counts.menu}</strong></div>
          <div><span>Staff</span><strong>${d.counts.staff}</strong></div>
          <div><span>Table PIN mode</span><strong>${r.pinModeEnabled ? 'ON' : 'OFF'}</strong></div>
        </div>
        <div class="o-actions">
          <button type="button" class="o-btn ghost small" data-act="profile">Profile edit karo</button>
          <button type="button" class="o-btn ghost small" data-act="plan">Plan badlo</button>
          <button type="button" class="o-btn ghost small" data-act="toggle-open">${r.isOpen === false ? 'Restaurant open karo' : 'Restaurant close karo'}</button>
        </div>
      </div>

      <div class="o-card">
        <h2>Aaj ka payment split</h2>
        ${d.today.revenuePaise ? methodSplit(d.today)
          : '<p class="o-muted">Aaj abhi tak koi paid bill nahi hai.</p>'}
        <p class="o-muted"><span>Is mahine</span>: ${d.month.billsPaid} bills paid · ${d.month.cancelledCount} <span>cancel hue order</span></p>
      </div>

      <div class="o-card">
        <h2>Payment settings</h2>
        <div class="o-kv">
          <div><span>UPI ID</span><strong>${esc(d.payment.upiId || 'set nahi hai')}</strong></div>
          <div><span>UPI</span><strong>${d.payment.acceptUpi ? 'ON' : 'OFF'}</strong></div>
          <div><span>Cash</span><strong>${d.payment.acceptCash ? 'ON' : 'OFF'}</strong></div>
          <div><span>Card</span><strong>${d.payment.acceptCard ? 'ON' : 'OFF'}</strong></div>
        </div>
        ${!d.payment.upiId ? '<p class="o-muted">UPI ID nahi hai — customer ko UPI QR nahi dikhega. Restaurant admin apne login se bhi set kar sakta hai.</p>' : ''}
        <div class="o-actions">
          <button type="button" class="o-btn ghost small" data-act="payment">Payment settings badlo</button>
        </div>
      </div>

      <div class="o-card">
        <h2>Printing settings</h2>
        <div class="o-kv">
          <div><span>Paper size</span><strong>${esc(d.printing?.printPaperSize || '80')}mm</strong></div>
          <div><span>Auto-print bill</span><strong>${d.printing?.printAutoBill ? 'ON' : 'OFF'}</strong></div>
          <div><span>Auto-print KOT</span><strong>${d.printing?.printAutoKot ? 'ON' : 'OFF'}</strong></div>
          <div><span>Ek bill max print</span><strong>${d.printing?.maxBillPrints ?? 3} baar</strong></div>
          <div><span>Ek item max qty</span><strong>${d.printing?.maxQtyPerItem ?? 20}</strong></div>
        </div>
        <p class="o-muted">Printing aur order limit malik apne admin login se bhi badal sakta hai — yahan se tum bhi badal sakte ho.</p>
        <div class="o-actions">
          <button type="button" class="o-btn ghost small" data-act="printing">Printing settings badlo</button>
          <button type="button" class="o-btn ghost small" data-act="add-tables">Tables add karo</button>
        </div>
      </div>

      <div class="o-card">
        <h2>SMS Auto</h2>
        <div class="o-kv">
          <div><span>Token set hai?</span><strong>${d.sms.tokenSet ? 'Haan, set hai' : 'Nahi, set nahi hai'}</strong></div>
          <div><span>Last SMS</span><strong>${esc(d.sms.lastSmsAt ? String(d.sms.lastSmsAt).slice(0, 16).replace('T', ' ') : '—')}</strong></div>
          <div><span>Last status</span><strong>${esc(d.sms.lastSmsStatus || '—')}</strong></div>
        </div>
        <p class="o-muted">Token ki value yahan kabhi nahi dikhti — sirf set hai ya nahi. Setup restaurant admin ke login se hota hai.</p>
      </div>

      <div class="o-card">
        <h2>Subscription</h2>
        <div class="o-kv">
          <div><span>Status</span><strong>${esc(sub.status)}</strong></div>
          <div><span>Monthly amount</span><strong>${sub.amountPaise ? money(sub.amountPaise) : 'amount set nahi (free/trial)'}</strong></div>
          <div><span>Start date</span><strong>${esc(sub.startDate || '—')}</strong></div>
          <div><span>Renewal date</span><strong>${esc(sub.renewalDate || '—')}</strong></div>
          <div><span>Last paid</span><strong>${esc(sub.lastPaidDate || '—')}${sub.lastPaidMethod ? ` (${esc(sub.lastPaidMethod)})` : ''}</strong></div>
          <div><span>Due</span><strong>${dueText(sub) || '—'}</strong></div>
        </div>
        ${sub.warning ? '<p class="o-due-bad"><strong>Renewal due hai — restaurant band nahi hua, sirf warning hai.</strong></p>' : ''}
        <div class="o-actions">
          <button type="button" class="o-btn ghost small" data-act="subscription">Subscription set karo</button>
          <button type="button" class="o-btn ghost small" data-act="mark-paid">Subscription paid mark karo</button>
        </div>
      </div>

      <div class="o-card">
        <h2>Staff &amp; login handover</h2>
        ${d.staff.length ? d.staff.map((s) => `
          <div class="o-row">
            <div class="o-row-main"><strong>${esc(s.email)}</strong></div>
            <div class="o-row-side"><span class="o-chip">${esc(s.role)}</span></div>
          </div>`).join('') : '<p class="o-muted">Koi staff login nahi hai.</p>'}
        <div class="o-created-box">
          <span>Admin login</span>: <strong>${esc(admins[0]?.email || '—')}</strong><br/>
          <span>Staff login page</span>: <strong>${esc(location.origin)}/staff</strong><br/>
          <span>Password yahan kabhi nahi dikhta — bhool jaye to neeche se reset karke naya password safe tareeke se do.</span>
        </div>
        <div class="o-actions">
          <button type="button" class="o-btn ghost small" data-act="staff">Staff add karo</button>
          <button type="button" class="o-btn ghost small" data-act="reset">Admin password reset</button>
        </div>
      </div>

      <div class="o-card o-danger-card">
        <h2>Archive / band karo</h2>
        <p class="o-muted">${r.isActive
          ? 'Disable karne se guest order aur staff login band ho jayega. Data delete nahi hoga — kabhi bhi wapas enable kar sakte ho.'
          : 'Ye restaurant abhi disabled (archived) hai. Data safe hai — enable karte hi sab wapas chalega.'}</p>
        <div class="o-actions">
          <button type="button" class="o-btn ${r.isActive ? 'danger' : ''} small" data-act="archive">
            ${r.isActive ? 'Archive karo (disable)' : 'Enable karo'}</button>
        </div>
      </div>`;
    bindCommon(el);
    el.querySelectorAll('[data-act]').forEach((btn) => {
      if (btn.dataset.act === 'back') return;
      btn.addEventListener('click', () => restAction(btn.dataset.act, rest, d));
    });
  }

  /* ---------- Sales ---------- */
  async function loadSales() {
    const el = $('o-view-sales');
    const box = $('o-sales-results');
    if (box) box.innerHTML = skeleton(3);
    try {
      state.sales = await api(`/owner/api/sales?from=${state.salesFrom}&to=${state.salesTo}`);
    } catch (err) {
      state.sales = null;
      if (box) { box.innerHTML = errorCard(err.message); bindCommon(box); }
      toast(err.message, true);
      return;
    }
    renderSalesResults();
  }

  function renderSales() {
    const el = $('o-view-sales');
    if (!$('o-sales-form')) {
      el.innerHTML = `
        <div class="o-head"><div>
          <h1>Sales</h1>
          <p class="o-muted">Date range chuno — sab restaurants ki sale, method split aur cancel hue order.</p>
        </div></div>
        <form class="o-card o-sales-form" id="o-sales-form">
          <div class="o-grid">
            <label>From date<input type="date" id="o-sales-from" value="${esc(state.salesFrom)}" /></label>
            <label>To date<input type="date" id="o-sales-to" value="${esc(state.salesTo)}" /></label>
          </div>
          <div class="o-filter-row">
            <button type="button" class="o-filter" data-range="today">Aaj</button>
            <button type="button" class="o-filter" data-range="7">Last 7 days</button>
            <button type="button" class="o-filter" data-range="month">Is mahine</button>
          </div>
          <div class="o-actions">
            <button type="submit" class="o-btn small">Sale dekho</button>
            <button type="button" class="o-btn ghost small" id="o-sales-csv">CSV download karo</button>
          </div>
          <p class="o-field-note">Ek baar me zyada se zyada 62 din.</p>
        </form>
        <div id="o-sales-results">${skeleton(3)}</div>`;
      $('o-sales-form').addEventListener('submit', (e) => {
        e.preventDefault();
        state.salesFrom = $('o-sales-from').value;
        state.salesTo = $('o-sales-to').value;
        if (!dateOk(state.salesFrom) || !dateOk(state.salesTo)) {
          toast('Dono date sahi chuno.', true);
          return;
        }
        loadSales();
      });
      el.querySelectorAll('[data-range]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const today = todayIst();
          if (btn.dataset.range === 'today') { state.salesFrom = today; state.salesTo = today; }
          if (btn.dataset.range === '7') { state.salesFrom = addDays(today, -6); state.salesTo = today; }
          if (btn.dataset.range === 'month') { state.salesFrom = `${today.slice(0, 7)}-01`; state.salesTo = today; }
          $('o-sales-from').value = state.salesFrom;
          $('o-sales-to').value = state.salesTo;
          loadSales();
        });
      });
      $('o-sales-csv').addEventListener('click', downloadSalesCsv);
      loadSales();
      return;
    }
    if (state.sales) renderSalesResults();
  }

  function renderSalesResults() {
    const box = $('o-sales-results');
    const s = state.sales;
    if (!box || !s) return;
    box.innerHTML = `
      <div class="o-stats o-stats-4">
        ${statCard(money(s.totals.revenuePaise), 'Total sale')}
        ${statCard(String(s.totals.ordersPlaced), 'Orders')}
        ${statCard(String(s.totals.billsPaid), 'Bills paid')}
        ${statCard(money(s.totals.avgBillPaise), 'Average bill')}
      </div>
      <p class="o-muted o-range-note">${esc(s.from)} → ${esc(s.to)} · ${s.days} <span>din</span> ·
        ${s.totals.cancelledCount} <span>cancel hue order</span></p>
      <div class="o-card">
        <h2>Payment split</h2>
        ${s.totals.revenuePaise ? methodSplit(s.totals) : '<p class="o-muted">Is range me koi paid bill nahi hai.</p>'}
      </div>
      <div class="o-card">
        <h2>Restaurant wise sale</h2>
        ${s.restaurants.length ? `<div class="o-table-wrap"><table class="o-table">
          <thead><tr><th>Restaurant</th><th>Orders</th><th>Bills</th><th>Sale</th><th>UPI</th><th>Cash</th><th>Card</th><th>Online</th><th>Cancel</th></tr></thead>
          <tbody>${s.restaurants.map((r) => `<tr>
            <td data-i18n-skip><strong>${esc(r.name)}</strong>${r.isActive ? '' : ' <span class="o-chip off">Disabled</span>'}</td>
            <td>${r.ordersPlaced}</td><td>${r.billsPaid}</td><td><strong>${money(r.revenuePaise)}</strong></td>
            <td>${money(r.upiPaise)}</td><td>${money(r.cashPaise)}</td>
            <td>${money(r.cardPaise)}</td><td>${money(r.onlinePaise)}</td><td>${r.cancelledCount}</td>
          </tr>`).join('')}</tbody></table></div>`
          : '<p class="o-muted">Abhi koi restaurant nahi hai.</p>'}
      </div>
      <div class="o-card">
        <h2>Cancel hue order</h2>
        ${s.cancelled.length ? s.cancelled.map((c) => `
          <div class="o-row">
            <div class="o-row-main">
              <strong data-i18n-skip>${esc(c.restaurantName)}</strong>
              <div class="o-muted">${esc(c.date)} · ${esc(c.itemsLabel || '')}</div>
              <div class="o-muted"><span>Reason</span>: ${esc(c.reason || '—')}${c.cancelledBy ? ` · <span data-i18n-skip>${esc(c.cancelledBy)}</span>` : ''}</div>
            </div>
            <div class="o-row-side"><strong>${money(c.totalPaise)}</strong></div>
          </div>`).join('')
          + (s.cancelledTruncated ? '<p class="o-muted">Sirf latest 200 cancel order dikh rahe hain — chhota range chuno poori list ke liye.</p>' : '')
          : '<p class="o-muted">Is range me koi order cancel nahi hua.</p>'}
      </div>`;
  }

  function downloadSalesCsv() {
    const s = state.sales;
    if (!s) { toast('Pehle sale load karo, phir CSV download hoga.', true); return; }
    const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [
      ['Restaurant', 'Active', 'Orders', 'Bills paid', 'Sale (Rs)', 'UPI (Rs)', 'Cash (Rs)', 'Card (Rs)', 'Online (Rs)', 'Cancelled', 'Average bill (Rs)'].join(','),
      ...s.restaurants.map((r) => [
        cell(r.name), r.isActive ? 'yes' : 'no', r.ordersPlaced, r.billsPaid,
        (r.revenuePaise / 100).toFixed(2), (r.upiPaise / 100).toFixed(2),
        (r.cashPaise / 100).toFixed(2), (r.cardPaise / 100).toFixed(2),
        (r.onlinePaise / 100).toFixed(2), r.cancelledCount,
        (r.avgBillPaise / 100).toFixed(2),
      ].join(',')),
      [cell(`TOTAL ${s.from} to ${s.to}`), '', s.totals.ordersPlaced, s.totals.billsPaid,
        (s.totals.revenuePaise / 100).toFixed(2), (s.totals.upiPaise / 100).toFixed(2),
        (s.totals.cashPaise / 100).toFixed(2), (s.totals.cardPaise / 100).toFixed(2),
        (s.totals.onlinePaise / 100).toFixed(2), s.totals.cancelledCount,
        (s.totals.avgBillPaise / 100).toFixed(2)].join(','),
    ];
    const blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tableturn-sales-${s.from}-to-${s.to}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    toast('CSV download ho gaya');
  }

  /* ---------- Subscriptions ---------- */
  function renderSubscriptions() {
    const el = $('o-view-subscriptions');
    const rows = [...state.restaurants].sort((a, b) => {
      const da = a.subscription?.daysLeft ?? 9999;
      const db = b.subscription?.daysLeft ?? 9999;
      return da - db;
    });
    const due = rows.filter((r) => r.subscription?.warning);
    const overdue = rows.filter((r) => (r.subscription?.daysLeft ?? 0) < 0);
    const monthly = rows
      .filter((r) => r.isActive && r.subscription?.amountPaise)
      .reduce((sum, r) => sum + r.subscription.amountPaise, 0);
    el.innerHTML = `
      <div class="o-head"><div>
        <h1>Subscriptions</h1>
        <p class="o-muted">Har restaurant ka plan, renewal aur due — due wale sabse upar.</p>
      </div></div>
      <div class="o-stats o-stats-4">
        ${statCard(String(due.length), 'Due / jaldi due')}
        ${statCard(String(overdue.length), 'Overdue')}
        ${statCard(money(monthly), 'Monthly expected')}
        ${statCard(String(rows.length), 'Total restaurants')}
      </div>
      ${rows.length ? rows.map((r) => {
        const sub = r.subscription || {};
        return `<article class="o-rest ${r.isActive ? '' : 'off'} ${sub.warning ? 'o-rest-due' : ''}" data-id="${esc(r.id)}">
          <div class="o-rest-top">
            <span class="o-rest-name" data-i18n-skip>${esc(r.name)}</span>
            ${subChip(sub)}
            <span class="o-chip">${esc(r.planStatus)}</span>
            ${r.isActive ? '' : '<span class="o-chip off">Disabled</span>'}
          </div>
          <div class="o-rest-meta">
            ${sub.amountPaise ? `<strong>${money(sub.amountPaise)}/month</strong>` : 'amount set nahi (free/trial)'} ·
            renewal <strong>${esc(sub.renewalDate || '—')}</strong> ${dueText(sub)}<br/>
            ${sub.lastPaidDate ? `<span>Last paid</span> <strong>${esc(sub.lastPaidDate)}</strong>${sub.lastPaidMethod ? ` (${esc(sub.lastPaidMethod)})` : ''}` : '<span>Abhi tak koi payment record nahi</span>'}
            ${sub.warning ? '<br/><strong class="o-due-bad">Renewal due hai — restaurant band nahi hua, sirf warning hai.</strong>' : ''}
          </div>
          <div class="o-actions">
            <button type="button" class="o-btn ghost small" data-act="subscription">Subscription set karo</button>
            <button type="button" class="o-btn ghost small" data-act="mark-paid">Subscription paid mark karo</button>
            <button type="button" class="o-btn ghost small" data-act="detail">Detail dekho</button>
          </div>
        </article>`;
      }).join('') : emptyCard('Abhi koi restaurant nahi hai. Restaurants tab se pehla onboard karo.')}`;
    el.querySelectorAll('.o-rest').forEach((card) => {
      const rest = state.restaurants.find((r) => r.id === card.dataset.id);
      card.querySelectorAll('[data-act]').forEach((btn) => {
        btn.addEventListener('click', () => restAction(btn.dataset.act, rest));
      });
    });
  }

  /* ---------- Settings ---------- */
  async function renderSettings() {
    const el = $('o-view-settings');
    if (!state.settings) {
      el.innerHTML = `<div class="o-head"><div><h1>Settings</h1></div></div>${skeleton(3)}`;
      try {
        const [settings, health] = await Promise.all([
          api('/owner/api/settings'),
          fetch('/health').then((r) => r.json()).catch(() => null),
        ]);
        state.settings = settings;
        state.health = health;
      } catch (err) {
        el.innerHTML = `<div class="o-head"><div><h1>Settings</h1></div></div>` + errorCard(err.message);
        bindCommon(el);
        return;
      }
    }
    const s = state.settings;
    const demo = s.demo;
    el.innerHTML = `
      <div class="o-head"><div>
        <h1>Settings</h1>
        <p class="o-muted">Owner account, defaults, demo aur system ki haalat.</p>
      </div>
      <button type="button" class="o-btn ghost small" data-act="refresh-settings">Refresh</button></div>

      <div class="o-card">
        <h2>Owner account</h2>
        <div class="o-kv">
          <div><span>Owner email</span><strong>${esc(s.ownerEmail)}</strong></div>
          <div><span>Password</span><strong>Server env me hai</strong></div>
        </div>
        <p class="o-muted">Owner password yahan se change nahi hota — wo Render ke environment variables
          (OWNER_EMAIL / OWNER_PASSWORD) me rakha hai, taaki database leak ho jaye to bhi password safe rahe.
          Badalna ho to Render dashboard me env badal ke redeploy karo.</p>
      </div>

      <div class="o-card">
        <h2>Global defaults</h2>
        <div class="o-kv">
          <div><span>Default GST</span><strong>${s.defaults.gstRateBps / 100}%</strong></div>
          <div><span>Default language</span><strong>English</strong></div>
        </div>
        <p class="o-muted">Naya restaurant onboard karte time GST 5% pehle se bhara aata hai (badal sakte ho).
          Har screen English me khulti hai; Hindi / Hinglish upar wale switch se milta hai.</p>
      </div>

      <div class="o-card">
        <h2>Demo restaurant</h2>
        ${demo ? `
          <div class="o-kv">
            <div><span>Naam</span><strong data-i18n-skip>${esc(demo.name)}</strong></div>
            <div><span>Status</span><strong>${demo.isActive ? 'Active' : 'Disabled'} · ${demo.isOpen === false ? 'Closed' : 'Open'}</strong></div>
          </div>
          <div class="o-actions">
            <button type="button" class="o-btn ghost small" data-act="demo-toggle">
              ${demo.isActive ? 'Demo disable karo' : 'Demo enable karo'}</button>
            <button type="button" class="o-btn ghost small" data-act="demo-detail">Detail dekho</button>
          </div>
          <p class="o-muted">Demo reset: demo ke saare order, bill aur payment claim saaf ho jayenge,
            menu, tables aur staff login wapas seed jaise ho jayenge. Asli restaurants ko kuchh nahi hoga.</p>
          <div class="o-actions">
            <button type="button" class="o-btn danger small" data-act="demo-reset">Demo data reset karo</button>
          </div>`
          : '<p class="o-muted">Demo restaurant nahi mila — SEED_DEMO band ho sakta hai ya demo banaya hi nahi gaya.</p>'}
      </div>

      <div class="o-card">
        <h2>System health</h2>
        <div class="o-kv">
          <div><span>Server</span><strong>${state.health?.status === 'ok' ? 'Chal raha hai ✓' : 'Jawab nahi mila'}</strong></div>
          <div><span>Database</span><strong>${s.system.database === 'postgres' ? 'Postgres' : 'Memory (demo mode)'}</strong></div>
          <div><span>Environment</span><strong>${esc(s.system.nodeEnv)}</strong></div>
          <div><span>Demo seed</span><strong>${s.system.seedDemo ? 'ON' : 'OFF'}</strong></div>
          <div><span>Razorpay</span><strong>${s.system.razorpayConfigured ? 'Configured' : 'Configured nahi hai'}</strong></div>
          <div><span>Owner login</span><strong>${s.system.ownerConfigured ? 'Configured' : 'Configured nahi hai'}</strong></div>
        </div>
        ${s.system.database !== 'postgres' ? '<p class="o-muted">Memory mode me data server restart par ud jata hai — production me DATABASE_URL zaroor rakho.</p>' : ''}
      </div>

      <div class="o-card">
        <h2>Onboarding guide</h2>
        <p class="o-muted">Poori setup guide PDF yahin se download karo — restaurant ko bhejne ke liye.
          Guide sirf owner aur restaurant admin ko milti hai.</p>
        <div class="o-actions">
          <button type="button" class="o-btn small" data-act="guide-download">Guide PDF download karo</button>
        </div>
      </div>`;
    bindCommon(el);
    const demoToggle = el.querySelector('[data-act="demo-toggle"]');
    if (demoToggle && demo) {
      demoToggle.addEventListener('click', () => {
        const rest = state.restaurants.find((r) => r.id === demo.id) || demo;
        restAction('toggle', rest);
      });
    }
    const demoDetail = el.querySelector('[data-act="demo-detail"]');
    if (demoDetail && demo) {
      demoDetail.addEventListener('click', () => openDetail(demo.id));
    }
    const guideBtn = el.querySelector('[data-act="guide-download"]');
    if (guideBtn) {
      guideBtn.addEventListener('click', async () => {
        guideBtn.disabled = true;
        try {
          const res = await fetch('/owner/api/guide.pdf', {
            headers: token ? { Authorization: `Bearer ${token}` } : {},
          });
          if (!res.ok) throw new Error('Guide download nahi hui — dobara try karo');
          const url = URL.createObjectURL(await res.blob());
          const a = document.createElement('a');
          a.href = url;
          a.download = 'TableTurn-Onboarding-Guide.pdf';
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 4000);
          toast('Guide PDF download ho gayi');
        } catch (err) { toast(err.message, true); }
        guideBtn.disabled = false;
      });
    }
    const resetBtn = el.querySelector('[data-act="demo-reset"]');
    if (resetBtn && demo) {
      resetBtn.addEventListener('click', () => {
        openModal({
          title: 'Demo data reset karo',
          danger: true,
          submitLabel: 'Reset karo',
          bodyHtml: `
            <p class="o-muted">Demo restaurant ke saare order, bill aur payment claim delete ho jayenge.
              Menu, tables (T1-T6) aur staff login wapas seed jaise ho jayenge.
              <strong>Asli restaurants ko kuchh nahi hoga.</strong></p>
            <div class="o-field"><label>Confirm karne ke liye RESET type karo</label>
              <input name="confirm" autocomplete="off" autocapitalize="characters"
                placeholder="RESET" required /></div>`,
          onSubmit: async (form) => {
            if (String(form.get('confirm') || '').trim() !== 'RESET') {
              throw new Error('Confirm karne ke liye RESET type karo');
            }
            const out = await api('/owner/api/demo/reset', {
              method: 'POST',
              body: JSON.stringify({ confirm: 'RESET' }),
            });
            toast(`Demo reset ho gaya — ${out.cleared.orders} order, ${out.cleared.bills} bill saaf`);
            state.settings = null;
            await refresh();
            renderSettings();
          },
        });
      });
    }
    const refreshBtn = el.querySelector('[data-act="refresh-settings"]');
    if (refreshBtn) {
      refreshBtn.addEventListener('click', () => { state.settings = null; renderSettings(); });
    }
  }

  function openDetail(id) {
    state.detailId = id;
    switchTab('restaurants');
  }

  function bindCommon(el) {
    el.querySelectorAll('[data-open-rest]').forEach((row) => {
      row.addEventListener('click', () => openDetail(row.dataset.openRest));
    });
    el.querySelectorAll('[data-act="refresh"], [data-act="retry"]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try { await refresh(); toast('Data refresh ho gaya'); }
        catch (err) { toast(err.message, true); }
      });
    });
    el.querySelectorAll('[data-act="back"]').forEach((btn) => {
      btn.addEventListener('click', () => { state.detailId = null; renderRestaurants(); });
    });
  }

  /* ---------- restaurant actions (modal forms) ---------- */
  async function afterChange(message) {
    toast(message);
    state.settings = null;
    await refresh();
  }

  function restAction(act, rest, detail) {
    const id = rest.id;
    if (act === 'detail') { openDetail(id); return; }
    if (act === 'toggle' || act === 'archive') {
      const disabling = rest.isActive;
      confirmModal({
        title: disabling ? 'Restaurant disable karo' : 'Restaurant enable karo',
        message: disabling
          ? `${rest.name} ko disable karna hai? Guest order aur staff login band ho jayega. Data delete nahi hoga — ye archive hai, kabhi bhi wapas enable kar sakte ho.`
          : `${rest.name} ko enable karna hai? Guest order aur staff login dobara chalega.`,
        submitLabel: disabling ? 'Disable karo' : 'Enable karo',
        danger: disabling,
        onConfirm: async () => {
          await api(`/owner/api/restaurants/${id}`, {
            method: 'PATCH', body: JSON.stringify({ isActive: !rest.isActive }),
          });
          await afterChange(`${rest.name} ${disabling ? 'disabled' : 'enabled'} ho gaya`);
        },
      });
    } else if (act === 'toggle-open') {
      const closing = rest.isOpen !== false;
      confirmModal({
        title: closing ? 'Restaurant close karo' : 'Restaurant open karo',
        message: closing
          ? `${rest.name} ko abhi ke liye band karna hai? Naye guest order ruk jayenge, staff login chalta rahega.`
          : `${rest.name} ko open karna hai? Guest order dobara shuru ho jayenge.`,
        submitLabel: closing ? 'Close karo' : 'Open karo',
        onConfirm: async () => {
          await api(`/owner/api/restaurants/${id}`, {
            method: 'PATCH', body: JSON.stringify({ isOpen: !closing }),
          });
          await afterChange(closing ? 'Restaurant band ho gaya' : 'Restaurant open ho gaya');
        },
      });
    } else if (act === 'profile') {
      const r = detail?.restaurant || rest;
      openModal({
        title: 'Profile edit karo',
        bodyHtml: `
          <label>Restaurant naam
            <input name="name" maxlength="120" value="${esc(r.name)}" /></label>
          <label>GST % (0 = GST nahi)
            <input name="gst" type="number" min="0" max="28" step="0.5" value="${r.gstRateBps / 100}" /></label>
          <label>Timing (guest ko dikhega)
            <input name="timing" maxlength="120" placeholder="11 AM – 11 PM" value="${esc(r.openingHoursNote || '')}" /></label>`,
        submitLabel: 'Profile save karo',
        onSubmit: async (form) => {
          const name = String(form.get('name') || '').trim();
          const gst = Number(form.get('gst'));
          const timing = String(form.get('timing') || '').trim();
          if (name.length < 2) throw new Error('Restaurant ka naam daalo.');
          if (!Number.isFinite(gst) || gst < 0 || gst > 28) throw new Error('GST 0 se 28% ke beech rakho.');
          await api(`/owner/api/restaurants/${id}`, {
            method: 'PATCH',
            body: JSON.stringify({
              name,
              gstRateBps: Math.round(gst * 100),
              openingHoursNote: timing === '' ? null : timing,
            }),
          });
          await afterChange('Profile update ho gaya');
        },
      });
    } else if (act === 'printing') {
      const p = detail?.printing || {};
      openModal({
        title: 'Printing settings badlo',
        bodyHtml: `
          <p class="o-muted" style="margin:0">${esc(rest.name)} ki printing setting — malik bhi apne login se badal sakta hai.</p>
          <label>Paper size
            <select name="printPaperSize">
              <option value="58" ${p.printPaperSize === '58' ? 'selected' : ''}>58mm thermal</option>
              <option value="80" ${!p.printPaperSize || p.printPaperSize === '80' ? 'selected' : ''}>80mm thermal</option>
              <option value="a4" ${p.printPaperSize === 'a4' ? 'selected' : ''}>A4</option>
            </select></label>
          <label>Ek bill max kitni baar print (1-10)
            <input name="maxBillPrints" type="number" min="1" max="10" step="1" value="${p.maxBillPrints ?? 3}" /></label>
          <label>Receipt copies (default)
            <input name="printCopies" type="number" min="1" max="5" step="1" value="${p.printCopies ?? 1}" /></label>
          <label>Ek item max quantity / order
            <input name="maxQtyPerItem" type="number" min="1" max="100" step="1" value="${p.maxQtyPerItem ?? 20}" /></label>
          <label class="o-check"><input type="checkbox" name="printAutoBill" ${p.printAutoBill ? 'checked' : ''} /> Payment hote hi bill auto-print</label>
          <label class="o-check"><input type="checkbox" name="printAutoKot" ${p.printAutoKot ? 'checked' : ''} /> Naya order aate hi KOT auto-print</label>
          <label class="o-check"><input type="checkbox" name="printDuplicateWatermark" ${p.printDuplicateWatermark !== false ? 'checked' : ''} /> Reprint par DUPLICATE watermark</label>`,
        submitLabel: 'Printing save karo',
        onSubmit: async (form) => {
          await api(`/owner/api/restaurants/${id}`, {
            method: 'PATCH',
            body: JSON.stringify({
              printPaperSize: form.get('printPaperSize'),
              maxBillPrints: Number(form.get('maxBillPrints')),
              printCopies: Number(form.get('printCopies')),
              maxQtyPerItem: Number(form.get('maxQtyPerItem')),
              printAutoBill: form.get('printAutoBill') === 'on',
              printAutoKot: form.get('printAutoKot') === 'on',
              printDuplicateWatermark: form.get('printDuplicateWatermark') === 'on',
            }),
          });
          await afterChange('Printing settings update ho gayi');
          renderDetail(id);
        },
      });
    } else if (act === 'add-tables') {
      openModal({
        title: 'Tables add karo',
        bodyHtml: `
          <p class="o-muted" style="margin:0">${esc(rest.name)} me nayi tables — number apne aap aage badhega.
            QR malik apne admin login se print karega.</p>
          <label>Kitni table (1-20)
            <input name="count" type="number" min="1" max="20" step="1" value="5" required /></label>
          <label>Capacity (kitne log, optional)
            <input name="capacity" type="number" min="1" max="100" step="1" placeholder="4" /></label>
          <label>Section / area (optional)
            <input name="section" maxlength="40" placeholder="AC / Family / Baher" /></label>`,
        submitLabel: 'Tables add karo',
        onSubmit: async (form) => {
          const out = await api(`/owner/api/restaurants/${id}/tables`, {
            method: 'POST',
            body: JSON.stringify({
              count: Number(form.get('count')),
              capacity: form.get('capacity') ? Number(form.get('capacity')) : null,
              section: String(form.get('section') || '').trim() || null,
            }),
          });
          await afterChange(`${out.tables.length} table add ho gayi`);
          renderDetail(id);
        },
      });
    } else if (act === 'payment') {
      const p = detail?.payment || rest;
      openModal({
        title: 'Payment settings badlo',
        bodyHtml: `
          <p class="o-muted" style="margin:0">${esc(rest.name)} ki payment setting. UPI ID khali chhoda to customer ko UPI QR nahi dikhega.</p>
          <label>UPI ID
            <input name="upiId" maxlength="120" placeholder="naam@okhdfcbank" value="${esc(p.upiId || '')}" autocomplete="off" /></label>
          <label class="o-check"><input type="checkbox" name="acceptUpi" ${p.acceptUpi ? 'checked' : ''} /> UPI accept karo</label>
          <label class="o-check"><input type="checkbox" name="acceptCash" ${p.acceptCash ? 'checked' : ''} /> Cash accept karo</label>
          <label class="o-check"><input type="checkbox" name="acceptCard" ${p.acceptCard ? 'checked' : ''} /> Card accept karo</label>`,
        submitLabel: 'Payment save karo',
        onSubmit: async (form) => {
          const upiId = String(form.get('upiId') || '').trim();
          const acceptUpi = form.get('acceptUpi') === 'on';
          const acceptCash = form.get('acceptCash') === 'on';
          const acceptCard = form.get('acceptCard') === 'on';
          if (!acceptUpi && !acceptCash && !acceptCard) {
            throw new Error('Kam se kam ek payment method on rakho');
          }
          if (acceptUpi && !upiId) throw new Error('UPI on karne ke liye UPI ID chahiye');
          await api(`/owner/api/restaurants/${id}`, {
            method: 'PATCH',
            body: JSON.stringify({ upiId: upiId === '' ? null : upiId, acceptUpi, acceptCash, acceptCard }),
          });
          await afterChange('Payment settings update ho gayi');
        },
      });
    } else if (act === 'plan') {
      openModal({
        title: 'Plan status badlo',
        bodyHtml: `
          <p class="o-muted" style="margin:0">${esc(rest.name)} ka plan status chuno.</p>
          <label>Plan status
            <select name="planStatus">
              ${['trial', 'active', 'paused'].map((p) =>
                `<option value="${p}" ${rest.planStatus === p ? 'selected' : ''}>${p}</option>`).join('')}
            </select></label>`,
        submitLabel: 'Plan save karo',
        onSubmit: async (form) => {
          await api(`/owner/api/restaurants/${id}`, {
            method: 'PATCH',
            body: JSON.stringify({ planStatus: String(form.get('planStatus')) }),
          });
          await afterChange('Plan update ho gaya');
        },
      });
    } else if (act === 'subscription') {
      openModal({
        title: 'Subscription set karo',
        bodyHtml: `
          <p class="o-muted" style="margin:0">${esc(rest.name)} ka monthly subscription. Amount khali chhoda to free/trial rahega.</p>
          <label>Monthly amount (₹)
            <input name="amount" type="number" min="0" step="1" inputmode="numeric"
              placeholder="Khali = free/trial"
              value="${rest.subscription?.amountPaise ? rest.subscription.amountPaise / 100 : ''}" /></label>
          <label>Status
            <select name="status">
              ${['trial', 'active', 'expired', 'paused'].map((p) =>
                `<option value="${p}" ${(rest.subscription?.storedStatus || 'trial') === p ? 'selected' : ''}>${p}</option>`).join('')}
            </select></label>
          <label>Start date
            <input name="start" type="date" value="${esc(rest.subscription?.startDate || '')}" /></label>
          <label>Renewal / next due date
            <input name="renewal" type="date" value="${esc(rest.subscription?.renewalDate || '')}" /></label>
          <div class="o-field-note">Date khali chalegi. Expiry par sirf warning dikhegi, restaurant band nahi hoga.</div>`,
        submitLabel: 'Subscription save karo',
        onSubmit: async (form) => {
          const amountRaw = String(form.get('amount') || '').trim();
          const start = String(form.get('start') || '').trim();
          const renewal = String(form.get('renewal') || '').trim();
          let amountPaise = null;
          if (amountRaw !== '') {
            const amount = Number(amountRaw);
            if (!Number.isFinite(amount) || amount < 0) {
              throw new Error('Amount sahi daalo — 0 ya usse zyada, ya khali chhodo free/trial ke liye.');
            }
            amountPaise = Math.round(amount * 100);
          }
          if (start !== '' && !dateOk(start)) throw new Error('Start date sahi chuno ya khali chhodo.');
          if (renewal !== '' && !dateOk(renewal)) {
            throw new Error('Renewal date sahi chuno ya khali chhodo.');
          }
          await api(`/owner/api/restaurants/${id}`, {
            method: 'PATCH',
            body: JSON.stringify({
              subscriptionAmountPaise: amountPaise,
              subscriptionStatus: String(form.get('status')),
              subscriptionStartDate: start === '' ? null : start,
              subscriptionRenewalDate: renewal === '' ? null : renewal,
            }),
          });
          await afterChange('Subscription update ho gaya');
        },
      });
    } else if (act === 'mark-paid') {
      openModal({
        title: 'Subscription paid mark karo',
        bodyHtml: `
          <p class="o-muted" style="margin:0">${esc(rest.name)} ka subscription payment record karo. Status active ho jayega aur renewal ek mahina aage badh jayega.</p>
          <label>Payment kaise mila?
            <input name="methodNote" maxlength="120" value="UPI" placeholder="UPI / cash / txn note" /></label>
          <label>Paid date
            <input name="paidDate" type="date" /></label>
          <div class="o-field-note">Paid date khali chhoda to aaj ki date lagegi.</div>
          <label>Agla renewal date (optional)
            <input name="renewalDate" type="date" /></label>
          <div class="o-field-note">Khali chhoda to renewal apne aap ek mahina aage set hoga.</div>`,
        submitLabel: 'Paid mark karo',
        onSubmit: async (form) => {
          const methodNote = String(form.get('methodNote') || '').trim();
          const paidDate = String(form.get('paidDate') || '').trim();
          const renewalDate = String(form.get('renewalDate') || '').trim();
          if (paidDate !== '' && !dateOk(paidDate)) throw new Error('Paid date sahi chuno ya khali chhodo.');
          if (renewalDate !== '' && !dateOk(renewalDate)) throw new Error('Renewal date sahi chuno ya khali chhodo.');
          const out = await api(`/owner/api/restaurants/${id}/subscription/mark-paid`, {
            method: 'POST',
            body: JSON.stringify({
              ...(methodNote ? { methodNote } : {}),
              ...(paidDate ? { paidDate } : {}),
              ...(renewalDate ? { renewalDate } : {}),
            }),
          });
          await afterChange(`Paid mark ho gaya — agla renewal ${out.subscription.renewalDate}`);
        },
      });
    } else if (act === 'reset') {
      openModal({
        title: 'Admin password reset',
        bodyHtml: `
          <p class="o-muted" style="margin:0">${esc(rest.name)} ke admin ka naya password set karo. Purana password turant band ho jayega.</p>
          <label>Admin email (optional)
            <input name="email" type="email" placeholder="Khali = pehla admin" autocomplete="off" /></label>
          <label>Naya password (min 8)
            <input name="newPassword" type="text" minlength="8" autocomplete="off" /></label>
          <label>Naya password dobara
            <input name="confirmPassword" type="text" minlength="8" autocomplete="off" /></label>`,
        submitLabel: 'Password reset karo',
        onSubmit: async (form) => {
          const email = String(form.get('email') || '').trim();
          const newPassword = String(form.get('newPassword') || '');
          const confirmPassword = String(form.get('confirmPassword') || '');
          if (email !== '' && !emailOk(email)) throw new Error('Sahi admin email daalo ya khali chhodo.');
          if (newPassword.length < 8) throw new Error('Password kam se kam 8 characters ka rakho.');
          if (newPassword !== confirmPassword) throw new Error('Dono password match nahi kar rahe — dobara check karo.');
          const out = await api(`/owner/api/restaurants/${id}/reset-password`, {
            method: 'POST',
            body: JSON.stringify({ newPassword, ...(email ? { email } : {}) }),
          });
          toast(`Password reset ho gaya — ${out.email} ko naya password safe tareeke se do`);
        },
      });
    } else if (act === 'staff') {
      openModal({
        title: 'Staff add karo',
        bodyHtml: `
          <p class="o-muted" style="margin:0">${esc(rest.name)} ke liye naya staff login banao.</p>
          <label>Staff email
            <input name="email" type="email" placeholder="waiter@restaurant.in" autocomplete="off" /></label>
          <label>Role
            <select name="role">
              <option value="waiter">waiter</option>
              <option value="kitchen">kitchen</option>
              <option value="cashier">cashier</option>
              <option value="admin">admin</option>
            </select></label>
          <label>Password (min 8)
            <input name="password" type="text" minlength="8" autocomplete="off" /></label>`,
        submitLabel: 'Staff login banao',
        onSubmit: async (form) => {
          const email = String(form.get('email') || '').trim();
          const password = String(form.get('password') || '');
          if (!emailOk(email)) throw new Error('Sahi staff email daalo — jaise waiter@restaurant.in');
          if (password.length < 8) throw new Error('Password kam se kam 8 characters ka rakho.');
          await api(`/owner/api/restaurants/${id}/staff`, {
            method: 'POST',
            body: JSON.stringify({ email, role: String(form.get('role')), password }),
          });
          await afterChange('Staff login ban gaya');
        },
      });
    }
  }

  /* Onboard restaurant — modal form. */
  function onboardModal() {
    openModal({
      title: 'Naya restaurant onboard karo',
      bodyHtml: `
        <p class="o-muted" style="margin:0">Restaurant + tables (QR ke saath) + admin login ek saath ban jayega.
        Admin password restaurant ko safe tareeke se do — demo password kabhi nahi.</p>
        <label>Restaurant naam
          <input name="name" maxlength="120" placeholder="Sharma Dhaba" /></label>
        <label>Admin email
          <input name="adminEmail" type="email" placeholder="owner@restaurant.in" autocomplete="off" /></label>
        <label>Admin password (min 8)
          <input name="adminPassword" type="text" minlength="8" autocomplete="off" /></label>
        <div class="o-grid">
          <label>Tables kitni?
            <input name="tableCount" type="number" min="1" max="200" value="6" /></label>
          <label>GST % (0 = GST nahi)
            <input name="gst" type="number" min="0" max="28" step="0.5" value="5" /></label>
        </div>
        <label>Plan status
          <select name="planStatus">
            <option value="trial">trial</option>
            <option value="active">active</option>
            <option value="paused">paused</option>
          </select></label>`,
      submitLabel: 'Restaurant banao',
      onSubmit: async (form) => {
        const name = String(form.get('name') || '').trim();
        const adminEmail = String(form.get('adminEmail') || '').trim();
        const adminPassword = String(form.get('adminPassword') || '');
        const tableCount = Number(form.get('tableCount'));
        const gst = Number(form.get('gst'));
        if (name.length < 2) throw new Error('Restaurant ka naam daalo.');
        if (!emailOk(adminEmail)) throw new Error('Sahi admin email daalo — jaise owner@restaurant.in');
        if (adminPassword.length < 8) throw new Error('Admin password kam se kam 8 characters ka rakho.');
        if (!Number.isInteger(tableCount) || tableCount < 1 || tableCount > 200) {
          throw new Error('Tables 1 se 200 ke beech rakho.');
        }
        if (!Number.isFinite(gst) || gst < 0 || gst > 28) throw new Error('GST 0 se 28% ke beech rakho.');
        const out = await api('/owner/api/restaurants', {
          method: 'POST',
          body: JSON.stringify({
            name,
            adminEmail,
            adminPassword,
            tableCount,
            gstRateBps: Math.round(gst * 100),
            planStatus: String(form.get('planStatus')),
          }),
        });
        await afterChange('Restaurant onboard ho gaya');
        // Handover summary in its own modal so it is not lost on reload.
        openModal({
          title: 'Restaurant ban gaya',
          bodyHtml: `<div class="o-created-box" style="margin-top:0">
            <strong data-i18n-skip>${esc(out.restaurant.name)}</strong> <span>ban gaya.</span><br/>
            Admin login: <strong>${esc(out.admin.email)}</strong> <span>(password jo tumne diya wahi — restaurant ko safe tareeke se do)</span><br/>
            Tables: ${out.tables.map((t) => esc(t.label)).join(', ')}<br/>
            Staff login page: <strong>${esc(location.origin)}/staff</strong><br/>
            <span>Agla step: admin se menu + photo lagwao, phir staff Admin tab se QR print karke table par lagao.</span>
          </div>`,
          submitLabel: 'Samajh gaya',
          onSubmit: async () => {},
        });
      },
    });
  }

  /* ---------- wiring ---------- */
  document.querySelectorAll('#o-tabs .o-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });
  $('o-new-btn').addEventListener('click', onboardModal);
  $('o-search').addEventListener('input', (e) => {
    state.search = e.target.value;
    renderRestaurants();
  });
  document.querySelectorAll('#o-filter-row .o-filter').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.filter = btn.dataset.filter;
      document.querySelectorAll('#o-filter-row .o-filter').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      renderRestaurants();
    });
  });

  $('o-login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('o-login-submit').disabled = true;
    $('o-login-submit').textContent = 'Log in ho raha hai…';
    $('o-login-error').classList.add('hidden');
    try {
      const out = await api('/owner/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: $('o-email').value.trim(), password: $('o-password').value }),
      });
      token = out.token;
      localStorage.setItem('tt_owner_token', token);
      $('o-who').textContent = out.email;
      await enterDashboard();
    } catch (err) {
      showLogin(err.message);
    } finally {
      $('o-login-submit').disabled = false;
      $('o-login-submit').textContent = 'Log in';
    }
  });

  $('o-logout').addEventListener('click', () => {
    token = '';
    localStorage.removeItem('tt_owner_token');
    showLogin();
  });

  if (token) {
    api('/owner/api/me')
      .then((me) => { $('o-who').textContent = me.email; return enterDashboard(); })
      .catch(() => { token = ''; localStorage.removeItem('tt_owner_token'); showLogin(); });
  } else {
    showLogin();
  }
})();
