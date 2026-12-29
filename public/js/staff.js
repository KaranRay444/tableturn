/* Staff app: login, kitchen KOT board, floor/billing, day summary, admin.
   One page, role-based views, live updates over Socket.io. */
'use strict';

(() => {
  const $ = (id) => document.getElementById(id);
  const TOKEN_KEY = 'tableturn.staff';

  let session = null; // { token, staff: { email, role, restaurantId } }
  let view = 'floor';
  let tables = []; // enriched floor state from GET /staff/tables
  let restaurantName = 'Restaurant';
  let pinModeEnabled = false;
  let paymentMethods = { upi: false, cash: true, card: true };
  let printing = null; // malik printing settings (tables response se)
  let orders = []; // active orders
  let menu = [];
  let socket = null;
  let knownOrderIds = new Set();
  let newOrderIds = new Set();
  let firstLoad = true;
  let refreshTimer = null;
  let openTableId = null;
  let restaurantOpen = true; // open/closed toggle (Batch A)
  let openingHoursNote = null;
  let subscriptionInfo = null; // admin due-banner source (Batch A)
  let paymentClaims = []; // pending UPI claims (cashier/admin)
  let smsEvidence = []; // unmatched bank SMS evidence
  let guestCalls = []; // waiter/paani/bill open calls (P0)
  let pendingOrderRequests = []; // dubara-order staff confirmation
  let sessionConfirmMode = 'confirm';
  let takeawayList = []; // open takeaway/counter sessions (P0)
  const NOTE_CHIPS = ['Kam mirchi', 'Zyada mirchi', 'Jain (no onion-garlic)', 'No onion', 'No garlic', 'Kam tel', 'Bina dhania'];
  const orderLabel = (order) => order.tokenNumber
    ? `Token ${order.tokenNumber}${order.orderType === 'counter' ? ' · Counter' : ' · Takeaway'}`
    : `Table ${tableLabel(order.tableId)}`;
  const itemLabel = (i) => i.name
    + (i.variantName ? ` (${i.variantName})` : '')
    + ((i.addons || []).length ? ` + ${i.addons.map((a) => a.name).join(', ')}` : '');
  const istTime = (iso) =>
    iso
      ? new Date(iso).toLocaleTimeString('en-IN', {
          timeZone: 'Asia/Kolkata',
          hour: 'numeric',
          minute: '2-digit',
        })
      : '';

  const VIEWS = [
    { id: 'kitchen', label: 'Kitchen', roles: ['kitchen', 'waiter', 'cashier', 'admin'] },
    { id: 'floor', label: 'Floor & billing', roles: ['waiter', 'cashier', 'admin'] },
    { id: 'summary', label: 'Reports', roles: ['cashier', 'admin'] },
    { id: 'admin', label: 'Malik Dashboard', roles: ['admin'] },
  ];
  const LANDING = { kitchen: 'kitchen', waiter: 'floor', cashier: 'floor', admin: 'admin' };

  // Mirrors TRANSITION_ROLES in src/domain/orderState.ts — the API enforces
  // it; this only decides which buttons to offer.
  const NEXT = {
    placed: { status: 'accepted', label: 'Accept', roles: ['kitchen', 'admin'] },
    accepted: { status: 'preparing', label: 'Start preparing', roles: ['kitchen', 'admin'] },
    preparing: { status: 'ready', label: 'Mark ready', roles: ['kitchen', 'admin'] },
    ready: { status: 'served', label: 'Mark served', roles: ['waiter', 'admin'] },
  };
  const CANCELLABLE = ['placed', 'accepted'];

  function authHeaders() {
    return { Authorization: `Bearer ${session.token}` };
  }
  async function staffApi(path, options = {}) {
    try {
      return await TT.api(path, { ...options, headers: { ...authHeaders(), ...(options.headers || {}) } });
    } catch (err) {
      if (err.status === 401 && session) {
        sessionStorage.removeItem(TOKEN_KEY);
        session = null;
        showLogin();
        TT.toast('Session expire ho gaya — dobara login karo.', true);
      }
      throw err;
    }
  }
  function role() {
    return session.staff.role;
  }
  function tableLabel(tableId) {
    return tables.find((t) => t.id === tableId)?.label || '—';
  }

  /* ---------------- modal forms (Batch A) ----------------
     Proper cream/black modal forms + confirm dialogs, replacing
     browser prompt()/confirm() in new flows. onSubmit(values) may
     throw — the message lands in the form error slot, modal stays. */
  function openModal({ title, bodyHtml, submitLabel, danger = false, onSubmit }) {
    $('modal-slot').innerHTML = `
      <div class="modal-backdrop" id="form-backdrop">
        <div class="modal" role="dialog" aria-label="${TT.esc(title)}">
          <div class="head"><h2>${TT.esc(title)}</h2>
            <button type="button" class="icon-btn" id="form-close" aria-label="Close">×</button></div>
          <form id="form-modal" novalidate>
            ${bodyHtml}
            <div class="form-error hidden" id="form-error"></div>
            <div class="actions">
              <button type="button" class="btn secondary" id="form-cancel">Cancel</button>
              <button type="submit" class="btn ${danger ? 'danger-solid' : ''}" id="form-submit">${TT.esc(submitLabel)}</button>
            </div>
          </form>
        </div>
      </div>`;
    document.body.classList.add('tt-scroll-lock');
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    const close = () => {
      $('modal-slot').innerHTML = '';
      document.body.classList.remove('tt-scroll-lock');
      document.removeEventListener('keydown', onKey);
    };
    document.addEventListener('keydown', onKey);
    $('form-close').addEventListener('click', close);
    $('form-cancel').addEventListener('click', close);
    $('form-backdrop').addEventListener('click', (e) => {
      if (e.target.id === 'form-backdrop') close();
    });
    const first = $('form-modal').querySelector('input, select, textarea');
    if (first) setTimeout(() => first.focus(), 60);
    $('form-modal').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('form-submit');
      const errBox = $('form-error');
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
      bodyHtml: `<p class="muted" style="margin:4px 0 0;line-height:1.55">${TT.esc(message)}</p>`,
      submitLabel,
      danger,
      onSubmit: onConfirm,
    });
  }

  /* ---------------- app banners (Batch A) ----------------
     Closed banner for every staff role; subscription due banner for
     the restaurant admin only (renewal within 3 days or overdue,
     dismissible for the day, never a lock). */
  function renderBanners() {
    const slot = $('app-banners');
    if (!slot || !session) return;
    let html = '';
    if (!restaurantOpen) {
      html += `<div class="app-banner closed"><span><strong>Restaurant band hai.</strong>
        Naya order/session nahi hoga — chal rahi tables ka bill/payment normal chalega.
        ${openingHoursNote ? `Timing: <strong>${TT.esc(openingHoursNote)}</strong>` : ''}</span></div>`;
    }
    const sub = subscriptionInfo;
    const todayIst = new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
    let dismissed = '';
    try { dismissed = localStorage.getItem('tableturn.subBannerDismissed') || ''; } catch {}
    if (
      role() === 'admin' && sub && sub.daysLeft !== null && sub.daysLeft <= 3 &&
      sub.status !== 'paused' && dismissed !== todayIst
    ) {
      html += `<div class="app-banner sub-due"><span><strong>Subscription renewal due hai.</strong>
        ${sub.daysLeft < 0 ? 'Renewal date nikal gayi hai' : sub.daysLeft === 0 ? 'Aaj renewal hai' : 'Renewal jald hai'}
        ${sub.renewalDate ? `— due date <strong>${TT.esc(sub.renewalDate)}</strong>` : ''}.
        Kaam band nahi hoga, sirf yaad dila rahe hain — owner se baat karke renew kar lo.</span>
        <button type="button" class="dismiss" id="sub-banner-dismiss" aria-label="Close">×</button></div>`;
    }
    slot.innerHTML = html;
    $('sub-banner-dismiss')?.addEventListener('click', () => {
      try { localStorage.setItem('tableturn.subBannerDismissed', todayIst); } catch {}
      renderBanners();
    });
  }

  async function loadSubscriptionBanner() {
    if (role() !== 'admin') { subscriptionInfo = null; return; }
    try {
      const res = await staffApi('/staff/settings/subscription');
      subscriptionInfo = res.subscription;
    } catch { subscriptionInfo = null; }
    renderBanners();
  }

  /* ---------------- login ---------------- */

  function showLogin() {
    $('login-view').classList.remove('hidden');
    $('main-view').classList.add('hidden');
    $('tabs').classList.add('hidden');
    $('who').classList.add('hidden');
    $('logout').classList.add('hidden');
    $('conn').classList.add('hidden');
  }

  async function login(email, password) {
    const res = await TT.api('/staff/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    session = res;
    sessionStorage.setItem(TOKEN_KEY, JSON.stringify(session));
    await enterApp();
  }

  $('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('login-submit');
    btn.disabled = true;
    btn.textContent = 'Log in ho raha hai…';
    $('login-error').classList.add('hidden');
    try {
      await login($('login-email').value.trim(), $('login-password').value);
    } catch (err) {
      $('login-error').textContent = err.message;
      $('login-error').classList.remove('hidden');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Log in';
    }
  });

  $('pin-login-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('pin-login-submit');
    btn.disabled = true;
    $('login-error').classList.add('hidden');
    try {
      const res = await TT.api('/staff/auth/pin-login', {
        method: 'POST',
        body: JSON.stringify({
          email: $('pin-email').value.trim(),
          pin: $('pin-code').value.trim(),
        }),
      });
      session = res;
      sessionStorage.setItem(TOKEN_KEY, JSON.stringify(session));
      await enterApp();
    } catch (err) {
      $('login-error').textContent = err.message;
      $('login-error').classList.remove('hidden');
    } finally {
      btn.disabled = false;
    }
  });

  // Demo logins sirf ?demo=1 par — real restaurant ke staff page par
  // demo password public nahi dikhna chahiye.
  if (new URLSearchParams(location.search).get('demo') === '1') {
    $('demo-logins').classList.remove('hidden');
  }
  $('demo-buttons').innerHTML = ['kitchen', 'waiter', 'cashier', 'admin']
    .map(
      (r) =>
        `<button type="button" class="btn secondary small" data-demo="${r}">${r[0].toUpperCase() + r.slice(1)}</button>`,
    )
    .join('');
  $('demo-buttons').querySelectorAll('[data-demo]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      $('login-email').value = `${btn.dataset.demo}@tableturn.demo`;
      $('login-password').value = 'demo1234';
      $('login-form').requestSubmit();
    }),
  );

  $('logout').addEventListener('click', () => {
    sessionStorage.removeItem(TOKEN_KEY);
    session = null;
    if (socket) socket.disconnect();
    showLogin();
  });

  /* ---------------- app shell ---------------- */

  async function enterApp() {
    $('login-view').classList.add('hidden');
    $('main-view').classList.remove('hidden');
    $('tabs').classList.remove('hidden');
    $('who').classList.remove('hidden');
    $('logout').classList.remove('hidden');
    $('conn').classList.remove('hidden');
    $('who').innerHTML = `<span class="chip role">${TT.esc(role())}</span>
      <span class="meta" style="margin-left:8px">${TT.esc(session.staff.displayName || session.staff.email)}</span>
      <button type="button" class="btn ghost small" id="pin-switch" style="margin-left:8px">Switch (PIN)</button>`;
    $('pin-switch')?.addEventListener('click', openPinSwitch);
    view = LANDING[role()] || 'floor';
    // Deep-link / refresh keeps the tab; a tab this role cannot open
    // lands on their home tab with a friendly note, never a dead end.
    const wanted = location.pathname.replace('/staff/', '').replace('/staff', '');
    if (wanted) {
      const target = VIEWS.find((v) => v.id === wanted);
      if (target && target.roles.includes(role())) view = wanted;
      else if (target) {
        setTimeout(() => TT.toast(
          `Ye screen (${target.label}) aapke role ke liye nahi hai — aapki home screen khul gayi hai.`, true), 400);
      }
    }
    firstLoad = true;
    knownOrderIds = new Set();
    connectSocket();
    await refresh();
    loadSubscriptionBanner();
  }

  function setStaffView(next, push = true) {
    const target = VIEWS.find((v) => v.id === next);
    if (!target || !target.roles.includes(role())) return;
    view = next;
    if (push && location.pathname !== `/staff/${next}`) {
      history.pushState({ ttStaffView: next }, '', `/staff/${next}`);
    }
    render();
    window.scrollTo({ top: 0 });
  }
  window.addEventListener('popstate', () => {
    if (!session) return;
    const wanted = location.pathname.replace('/staff/', '').replace('/staff', '');
    if (wanted) setStaffView(wanted, false);
  });

  function renderTabs() {
    const placedCount = orders.filter((o) => o.status === 'placed').length;
    const readyCount = orders.filter((o) => o.status === 'ready').length;
    $('tabs').innerHTML = VIEWS.filter((v) => v.roles.includes(role()))
      .map((v) => {
        let badge = '';
        if (v.id === 'kitchen' && placedCount) badge = `<span class="count">${placedCount} new</span>`;
        if (v.id === 'floor' && readyCount) badge = `<span class="count">${readyCount} ready</span>`;
        if (v.id === 'floor' && paymentClaims.length)
          badge += `<span class="count pay-count">${paymentClaims.length} payment verify</span>`;
        const waitingCount = pendingOrderRequests.filter((r) => r.status === 'pending').length;
        if (v.id === 'floor' && waitingCount)
          badge += `<span class="count pay-count">🔔 ${waitingCount} order confirm</span>`;
        return `<button type="button" class="tab ${view === v.id ? 'active' : ''}" data-view="${v.id}" aria-current="${view === v.id ? 'page' : 'false'}">${v.label}${badge}</button>`;
      })
      .join('');
    $('tabs').querySelectorAll('[data-view]').forEach((tab) =>
      tab.addEventListener('click', () => setStaffView(tab.dataset.view)),
    );
    // Keep the active tab visible in the scrollable tab row.
    $('tabs').querySelector('.tab.active')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  function connectSocket() {
    if (socket) socket.disconnect();
    socket = io({ auth: { token: session.token } });
    socket.on('connect', () => {
      $('conn').classList.add('live');
      $('conn-text').textContent = 'Live';
    });
    socket.on('disconnect', () => {
      $('conn').classList.remove('live');
      $('conn-text').textContent = 'Reconnecting';
    });
    const onEvent = () => scheduleRefresh();
    socket.on('order:created', (order) => {
      const isNew = !knownOrderIds.has(order.id);
      if (isNew) newOrderIds.add(order.id);
      TT.beep();
      if (view !== 'kitchen') TT.toast(`New order — ${orderLabel(order)}`);
      if (isNew && printing?.printAutoKot && ['kitchen', 'admin'].includes(role())) {
        printKotSlip(order).catch(() => {});
      }
      onEvent();
    });
    socket.on('order:updated', onEvent);
    socket.on('bill:created', onEvent);
    socket.on('bill:requested', (info) => {
      TT.beep();
      TT.toast(`Table ${info.tableLabel} ne bill manga — ${TT.money(info.amountPaise)} collect karo 💸`);
      onEvent();
    });
    socket.on('device:join-request', (info) => {
      TT.toast(`Table ${tableLabel(info.tableId)} par naya phone join maang raha hai — Floor me Allow karo`);
      onEvent();
    });
    socket.on('order-request:created', (info) => {
      TT.beep();
      TT.toast(`🔔 Table ${info.tableLabel} se naya order — wahi customer hai? Floor me Allow/Reject karo`);
      onEvent();
    });
    socket.on('order-request:reminded', (info) => {
      TT.beep();
      TT.toast(`🔔 Table ${info.tableLabel} ka guest wait kar raha hai — order confirm karo`);
      onEvent();
    });
    socket.on('order-request:decided', onEvent);
    socket.on('waiter:called', (info) => {
      TT.beep();
      TT.toast(`Table ${info.tableLabel || tableLabel(info.tableId)} par waiter bulaya hai`);
      onEvent();
    });
    socket.on('guest:called', (call) => {
      TT.beep();
      TT.toast(call.type === 'water'
        ? `Table ${call.tableLabel} ko paani chahiye 💧`
        : call.type === 'bill'
          ? `Table ${call.tableLabel} ne bill manga 🧾`
          : `Table ${call.tableLabel} par waiter bulaya hai 🛎`);
      onEvent();
    });
    socket.on('guest:call-done', onEvent);
    socket.on('order:cancelled', (order) => {
      TT.beep();
      TT.toast(`❌ Order CANCEL — ${orderLabel(order)}: ${order.items.map((i) => `${i.quantity}× ${itemLabel(i)}`).join(', ')}${order.cancelReason ? ` (${order.cancelReason})` : ''} — ye mat banao!`, true);
      onEvent();
    });
    socket.on('order:ready', (order) => {
      if (['waiter', 'admin'].includes(role())) {
        TT.beep();
        TT.toast(`✅ Ready hai — ${orderLabel(order)} par serve karo`);
      }
      onEvent();
    });
    socket.on('bill:updated', onEvent);
    socket.on('bill:void', (bill) => {
      TT.toast(`Bill ${bill.billNumber || ''} void ho gaya`, true);
      onEvent();
    });
    socket.on('bill:payment', onEvent);
    socket.on('menu:updated', onEvent);
    socket.on('session:transferred', (info) => {
      TT.toast(`Guest ${info.toLabel} par transfer ho gaya`);
      onEvent();
    });
    socket.on('day:closed', (info) => {
      TT.toast(`${info.date} ka din band ho gaya (Z report)`);
      onEvent();
    });
    socket.on('session:closed', onEvent);
    socket.on('session:opened', onEvent);
    socket.on('device:approved', onEvent);
    socket.on('bill:paid', (bill) => {
      TT.toast(`Bill paid — ${TT.money(bill.totalPaise)}`);
      onEvent();
    });
    socket.on('payment:claimed', (info) => {
      TT.toast(
        `Table ${info.tableLabel} ne UPI payment bataya — ${TT.money(info.amountPaise)}${info.utr ? ` · UTR ${info.utr}` : ''}. Apne UPI app me check karke confirm karo`,
      );
      onEvent();
    });
    socket.on('payment:auto-confirmed', (info) => {
      TT.toast(`Table ${info.tableLabel} payment auto-confirm ✓ ${TT.money(info.amountPaise)} (bank SMS se)`);
      onEvent();
    });
    socket.on('payment:sms-evidence', (info) => {
      TT.toast(
        `Bank SMS aaya ${TT.money(info.amountPaise)} — auto-match nahi hua, Floor me payment verify dekho`,
      );
      onEvent();
    });
    socket.on('payment:claim-rejected', () => onEvent());
    socket.on('restaurant:status', (info) => {
      TT.toast(info?.isOpen
        ? 'Restaurant open ho gaya — naya order chalega'
        : 'Restaurant band kar diya gaya hai');
      onEvent();
    });
  }

  function scheduleRefresh() {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => refresh().catch(() => {}), 250);
  }

  async function refresh() {
    const [tablesRes, ordersRes] = await Promise.all([
      staffApi('/staff/tables'),
      staffApi('/staff/orders/active'),
    ]);
    tables = tablesRes.tables;
    guestCalls = tablesRes.guestCalls || [];
    pendingOrderRequests = tablesRes.pendingOrderRequests || [];
    sessionConfirmMode = tablesRes.sessionConfirmMode || 'confirm';
    takeawayList = tablesRes.takeaway || [];
    if (['waiter', 'cashier', 'admin'].includes(role())) {
      try {
        const claimsRes = await staffApi('/staff/payment-claims');
        paymentClaims = claimsRes.claims || [];
        smsEvidence = claimsRes.smsEvidence || [];
      } catch { paymentClaims = []; smsEvidence = []; }
    } else {
      paymentClaims = [];
      smsEvidence = [];
    }
    if (tablesRes.restaurantName) restaurantName = tablesRes.restaurantName;
    pinModeEnabled = Boolean(tablesRes.pinModeEnabled);
    restaurantOpen = tablesRes.isOpen !== false;
    openingHoursNote = tablesRes.openingHoursNote || null;
    renderBanners();
    if (tablesRes.paymentMethods) paymentMethods = tablesRes.paymentMethods;
    if (tablesRes.printing) printing = tablesRes.printing;
    orders = ordersRes.orders;
    if (firstLoad) {
      knownOrderIds = new Set(orders.map((o) => o.id));
      firstLoad = false;
    } else {
      for (const o of orders) knownOrderIds.add(o.id);
    }
    render();
  }

  function render() {
    renderTabs();
    if (view === 'kitchen') renderKitchen();
    else if (view === 'floor') renderFloor();
    else if (view === 'summary') renderSummary();
    else if (view === 'admin') renderAdmin();
    if (openTableId) renderTableModal(openTableId, true);
  }

  /* ---------------- kitchen ---------------- */

  function kotCard(order, queuePos = 0, isOldest = false) {
    const next = NEXT[order.status];
    const canAdvance = next && next.roles.includes(role());
    const canCancel =
      CANCELLABLE.includes(order.status) && ['waiter', 'cashier', 'admin'].includes(role());
    const ageMin = (Date.now() - new Date(order.createdAt).getTime()) / 60000;
    const verifyFirst = order.isFirstInSession && order.status === 'placed';
    return `<article class="card kot-card ${newOrderIds.has(order.id) ? 'is-new' : ''} ${verifyFirst ? 'verify-first' : ''} ${isOldest ? 'kot-oldest' : ''} ${ageMin >= 25 ? 'kot-critical' : ageMin >= 15 ? 'kot-late' : ''}">
      <div class="head">
        <span class="table-label ${verifyFirst ? 'big' : ''}">${TT.esc(orderLabel(order))}</span>
        <span class="elapsed ${ageMin >= 25 ? 'critical' : ageMin >= 15 ? 'late' : ''}" data-elapsed="${order.createdAt}" title="Kitchen timer">⏱ ${TT.elapsed(order.createdAt)}</span>
      </div>
      ${isOldest ? '<div class="oldest-banner">⏰ Sabse purana order — pehle ye banao</div>' : ''}
      ${queuePos ? `<div class="muted small">Queue me #${queuePos} · purana order upar</div>` : ''}
      ${verifyFirst ? '<div class="verify-banner">⚠ New table session — pehle table par guest confirm karo, phir Accept dabao</div>' : ''}
      <ul>
        ${order.items
          .map(
            (i) => `<li><span class="q">${i.quantity}×</span>${TT.esc(itemLabel(i))}
              ${i.note ? `<div class="note">⚠ ${TT.esc(i.note)}</div>` : ''}</li>`,
          )
          .join('')}
      </ul>
      <div class="actions">
        ${
          canAdvance
            ? `<button type="button" class="btn small" data-advance="${order.id}" data-status="${next.status}">${verifyFirst && next.status === 'accepted' ? 'Verify + Accept' : next.label}</button>`
            : next
              ? `<span class="muted small">Waiting for ${next.roles[0]}</span>`
              : ''
        }
        <button type="button" class="btn secondary small" data-kot-print="${order.id}">KOT print</button>
        ${
          canCancel
            ? `<button type="button" class="btn secondary small" data-advance="${order.id}" data-status="cancelled">Cancel</button>`
            : ''
        }
      </div>
    </article>`;
  }

  function dashHead(title, sub) {
    const occupied = tables.filter((t) => t.session).length;
    const active = orders.filter((o) => ['placed', 'accepted', 'preparing'].includes(o.status)).length;
    const ready = orders.filter((o) => o.status === 'ready').length;
    const running = tables.reduce((s, t) => s + (t.bill ? t.bill.totalPaise : t.runningTotalPaise || 0), 0);
    return `
      <section class="dash-hero">
        <img src="/img/hero-thali.svg" alt="" />
        <div class="dash-hero-copy">
          <span class="hero-pill small-pill">● ${TT.esc(restaurantName)} · live</span>
          <h2>${title}</h2><p>${sub}</p>
        </div>
      </section>
      <div class="stat-grid dash-stats">
        <div class="card stat-card stat-orange"><div class="stat-ico">▦</div><div class="value num">${occupied}/${tables.length}</div><div class="label">Tables occupied</div></div>
        <div class="card stat-card stat-teal"><div class="stat-ico">♨</div><div class="value num">${active}</div><div class="label">Orders in kitchen</div></div>
        <div class="card stat-card stat-green"><div class="stat-ico">✓</div><div class="value num">${ready}</div><div class="label">Ready to serve</div></div>
        <div class="card stat-card stat-violet"><div class="stat-ico">₹</div><div class="value num">${TT.money(running)}</div><div class="label">Running total (floor)</div></div>
      </div>`;
  }

  function renderKitchen() {
    const columns = [
      ['placed', 'New'],
      ['accepted', 'Accepted'],
      ['preparing', 'Preparing'],
      ['ready', 'Ready to serve'],
    ];
    $('view-slot').innerHTML = `
      ${dashHead('Kitchen board', 'Order aate hi yahan — Accept, prepare, ready.')}
      <h2 class="section-title">Live KOT board</h2>
      <div class="kot-board">
        ${columns
          .map(([status, label]) => {
            // Time order: purana pehle, har column me upar. Sabse purana
            // (poori queue ka) highlight hota hai taaki koi order bhoole nahi.
            const col = orders
              .filter((o) => o.status === status)
              .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
            const oldestId = orders.length
              ? [...orders].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))[0].id
              : null;
            return `<section class="kot-col">
              <h3>${label} <span class="n num">${col.length}</span></h3>
              ${col.length ? col.map((o, i) => kotCard(o, i + 1, o.id === oldestId)).join('') : '<div class="empty">Nothing here</div>'}
            </section>`;
          })
          .join('')}
      </div>`;
    // Sold-out one-tap panel (kitchen/waiter/malik) — item khatam ho to yahin band karo.
    if (['kitchen', 'waiter', 'admin'].includes(role())) {
      const panel = document.createElement('section');
      panel.className = 'card';
      panel.style.cssText = 'padding:16px;margin-top:18px';
      panel.innerHTML = `<h3 class="section-title" style="margin-top:0">Sold out one-tap</h3>
        <p class="muted small">Item khatam ho gaya? Band kar do — guest ko turant sold out dikhega.</p>
        <div id="soldout-list"><div class="skeleton">Menu load ho raha hai…</div></div>`;
      $('view-slot').appendChild(panel);
      staffApi('/staff/menu').then(({ menu: items }) => {
        menu = items;
        const list = panel.querySelector('#soldout-list');
        if (!list) return;
        list.innerHTML = items.map((item) => `
          <div class="member-row">
            <div class="who"><div class="email" data-i18n-skip>${TT.esc(item.name)}</div>
              <div class="meta">${TT.esc(item.category)} · ${item.isAvailable ? 'Available hai' : '<strong>Sold out hai</strong>'}</div></div>
            <button type="button" class="btn ${item.isAvailable ? 'secondary danger' : 'success'} small"
              data-soldout="${item.id}" data-next="${item.isAvailable ? '0' : '1'}">
              ${item.isAvailable ? 'Sold out karo' : 'Wapas available karo'}</button>
          </div>`).join('');
        list.querySelectorAll('[data-soldout]').forEach((btn) =>
          btn.addEventListener('click', async () => {
            btn.disabled = true;
            try {
              await staffApi(`/staff/menu/${btn.dataset.soldout}/availability`, {
                method: 'PATCH',
                body: JSON.stringify({ isAvailable: btn.dataset.next === '1' }),
              });
              TT.toast(btn.dataset.next === '1' ? 'Item wapas available hai' : 'Item sold out kar diya — guest ko dikh gaya');
              await refresh();
            } catch (err) { TT.toast(err.message, true); btn.disabled = false; }
          }));
      }).catch(() => {});
    }
    const cancelled = tables.flatMap((t) =>
      (t.orders || []).filter((o) => o.status === 'cancelled').map((o) => ({ ...o, tableLabel: t.label })));
    if (cancelled.length) {
      $('view-slot').insertAdjacentHTML('beforeend', `
        <h2 class="section-title">Cancel hue order (${cancelled.length})</h2>
        <div class="floor-grid">${cancelled.map((o) => `
          <article class="card claim-card">
            <div class="head"><span class="label">Table ${TT.esc(o.tableLabel)}</span><span class="chip">Cancelled</span></div>
            <div class="stats"><span>Items</span><span>${o.items.map((i) => `${i.quantity}× ${TT.esc(i.name)}`).join(', ')}</span></div>
            <div class="stats"><span>Reason</span><span><strong>${TT.esc(o.cancelReason || '—')}</strong></span></div>
            ${o.cancelledBy ? `<div class="stats"><span>Cancel kiya</span><span>${TT.esc(o.cancelledBy)}</span></div>` : ''}
          </article>`).join('')}</div>`);
    }
    bindAdvanceButtons($('view-slot'));
    // Pulse is a one-time cue; clear after it has been seen.
    setTimeout(() => newOrderIds.clear(), 3200);
  }

  const CANCEL_REASONS = [
    'Customer ne mana kiya',
    'Item out of stock hai',
    'Galat order ban gaya',
    'Zyada time lag raha tha',
    'Other',
  ];

  // Cancel hamesha reason ke saath (Karan, 29 Dec 2026).
  function openCancelSheet(orderId) {
    $('modal-slot').innerHTML = `
      <div class="modal-backdrop" id="cancel-backdrop">
        <div class="modal" role="dialog" aria-label="Order cancel karo">
          <div class="head"><h2>Order cancel karo</h2>
            <button type="button" class="icon-btn" id="cancel-close" aria-label="Close">×</button></div>
          <p class="muted small" style="margin:0 0 12px">Reason zaroor chuno — customer ko bhi yahi dikhega aur day summary me record rahega.</p>
          <div class="cancel-reasons">
            ${CANCEL_REASONS.map(
              (r, i) => `<label class="cancel-reason"><input type="radio" name="cancel-reason" value="${TT.esc(r)}" ${i === 0 ? '' : ''} /> ${TT.esc(r)}</label>`,
            ).join('')}
          </div>
          <div class="field" style="margin-top:12px">
            <label for="cancel-other">Other hai to likho</label>
            <input id="cancel-other" maxlength="160" placeholder="Reason likho…" autocomplete="off" />
          </div>
          <div class="actions">
            <button type="button" class="btn secondary" id="cancel-back">Wapas</button>
            <button type="button" class="btn danger-solid" id="cancel-confirm" disabled>Order cancel karo</button>
          </div>
        </div>
      </div>`;
    const confirmBtn = $('cancel-confirm');
    const validate = () => {
      const picked = document.querySelector('input[name="cancel-reason"]:checked')?.value;
      const other = $('cancel-other').value.trim();
      confirmBtn.disabled = !picked || (picked === 'Other' && other.length < 3);
    };
    document.querySelectorAll('input[name="cancel-reason"]').forEach((r) =>
      r.addEventListener('change', validate));
    $('cancel-other').addEventListener('input', validate);
    document.body.classList.add('tt-scroll-lock');
    const close = () => {
      $('modal-slot').innerHTML = '';
      document.body.classList.remove('tt-scroll-lock');
      if (openTableId) renderTableModal(openTableId);
    };
    $('cancel-close').addEventListener('click', close);
    $('cancel-back').addEventListener('click', close);
    $('cancel-backdrop').addEventListener('click', (e) => { if (e.target.id === 'cancel-backdrop') close(); });
    confirmBtn.addEventListener('click', async () => {
      const picked = document.querySelector('input[name="cancel-reason"]:checked')?.value;
      const other = $('cancel-other').value.trim();
      const reason = picked === 'Other' ? other : (other ? `${picked} — ${other}` : picked);
      confirmBtn.disabled = true;
      confirmBtn.textContent = 'Cancel kar rahe hain…';
      try {
        await staffApi(`/staff/orders/${orderId}/status`, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'cancelled', cancelReason: reason }),
        });
        TT.toast('Order cancel ho gaya — reason record kar liya');
        $('modal-slot').innerHTML = '';
        await refresh();
      } catch (err) {
        TT.toast(err.message, true);
        confirmBtn.disabled = false;
        confirmBtn.textContent = 'Order cancel karo';
      }
    });
  }

  function bindAdvanceButtons(root) {
    root.querySelectorAll('[data-kot-print]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const order = orders.find((o) => o.id === btn.dataset.kotPrint)
          || tables.flatMap((t) => t.orders || []).find((o) => o.id === btn.dataset.kotPrint);
        if (!order) return;
        printedKotIds.delete(order.id); // manual print dobara allowed (reason rule lagega)
        btn.disabled = true;
        await printKotSlip(order);
        btn.disabled = false;
      }),
    );
    root.querySelectorAll('[data-advance]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        if (btn.dataset.status === 'cancelled') return openCancelSheet(btn.dataset.advance);
        btn.disabled = true;
        try {
          await staffApi(`/staff/orders/${btn.dataset.advance}/status`, {
            method: 'PATCH',
            body: JSON.stringify({ status: btn.dataset.status }),
          });
          await refresh();
        } catch (err) {
          TT.toast(err.message, true);
          btn.disabled = false;
          scheduleRefresh();
        }
      }),
    );
  }

  /* ---------------- floor & billing ---------------- */

  function tableState(table) {
    const call = guestCalls.find((c) => c.tableId === table.id);
    if (call?.type === 'bill')
      return { chip: '<span class="chip bill-called">🧾 Bill manga</span>', key: 'bill-called' };
    if (!table.session) return { chip: '<span class="chip free">Free</span>', key: 'free' };
    if (table.bill && table.bill.status === 'unpaid')
      return { chip: `<span class="chip billed">Bill pending${table.bill.billNumber ? ` · ${TT.esc(table.bill.billNumber)}` : ''}</span>`, key: 'billed' };
    if (table.floorStatus === 'ready')
      return { chip: '<span class="chip ready">Ready to serve</span>', key: 'ready' };
    if (table.floorStatus === 'running')
      return { chip: '<span class="chip occupied">Order chal raha hai</span>', key: 'running' };
    return { chip: '<span class="chip occupied">Occupied</span>', key: 'occupied' };
  }

  function claimsHtml() {
    if (!['waiter', 'cashier', 'admin'].includes(role())) return '';
    if (!paymentClaims.length && !smsEvidence.length) return '';
    const claimCards = paymentClaims
      .map(
        (c) => `<article class="card claim-card">
          <div class="head"><span class="label">Table ${TT.esc(c.tableLabel)} · UPI claim</span>
            <span class="chip billed">Verify karo</span></div>
          <div class="stats"><span>Amount</span><span class="num"><strong>${TT.money(c.amountPaise)}</strong></span></div>
          <div class="stats"><span>UTR</span><span class="num">${c.utr ? TT.esc(c.utr) : 'guest ne nahi diya'}</span></div>
          <div class="stats"><span>Guest ne bataya</span><span class="num">${istTime(c.claimedAt)}</span></div>
          ${c.rejectedCount ? `<div class="join-flag">Pehle ${c.rejectedCount} baar reject ho chuka hai — dhyan se check karo</div>` : ''}
          <p class="muted small" style="margin:8px 0 0">Checklist: apne UPI app / bank me <strong>${TT.money(c.amountPaise)}</strong>
            ${c.utr ? `aur UTR <strong>${TT.esc(c.utr)}</strong>` : ''} match karo. Screenshot par bharosa mat karo — apne app me dekho.</p>
          <div class="actions">
            <button type="button" class="btn success small" data-claim-confirm="${c.billId}" data-utr="${TT.esc(c.utr || '')}">Payment mil gaya — confirm</button>
            <button type="button" class="btn secondary small danger" data-claim-reject="${c.billId}">Payment nahi aaya</button>
          </div>
        </article>`,
      )
      .join('');
    const evidenceCards = smsEvidence
      .map(
        (e) => `<article class="card claim-card evidence">
          <div class="head"><span class="label">Bank SMS · ${TT.esc(e.bank || e.sender || 'UPI')}</span>
            <span class="chip occupied">Auto-match nahi hua</span></div>
          <div class="stats"><span>Credit amount</span><span class="num"><strong>${TT.money(e.amountPaise)}</strong></span></div>
          <div class="stats"><span>UTR</span><span class="num">${e.utr ? TT.esc(e.utr) : 'SMS me nahi tha'}</span></div>
          <div class="stats"><span>SMS time</span><span class="num">${istTime(e.receivedAt)}</span></div>
          ${
            e.possibleBills.length
              ? `<p class="muted small" style="margin:8px 0 0">Same amount wale bill — sahi table confirm karo:</p>
                 <div class="actions">${e.possibleBills
                   .map(
                     (b) => `<button type="button" class="btn success small" data-claim-confirm="${b.billId}" data-utr="${TT.esc(e.utr || '')}">Table ${TT.esc(b.tableLabel)} confirm</button>`,
                   )
                   .join('')}</div>`
              : '<p class="muted small" style="margin:8px 0 0">Is amount ka koi unpaid bill nahi hai — shayad koi aur UPI payment tha.</p>'
          }
        </article>`,
      )
      .join('');
    return `<h2 class="section-title">Payment verify (${paymentClaims.length + smsEvidence.length})</h2>
      <div class="floor-grid" style="margin-bottom:18px">${claimCards}${evidenceCards}</div>`;
  }

  function bindClaimButtons(scope) {
    scope.querySelectorAll('[data-claim-confirm]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          const out = await staffApi(`/staff/bills/${btn.dataset.claimConfirm}/pay`, {
            method: 'POST',
            body: JSON.stringify({ method: 'upi', utr: btn.dataset.utr || null }),
          });
          TT.toast(`UPI payment confirm ho gaya — ${TT.money(out.bill.totalPaise)}`);
          closeModal();
          await refresh();
          showReceipt(out.bill, out.receipt);
        } catch (err) {
          TT.toast(err.message, true);
          btn.disabled = false;
        }
      }),
    );
    scope.querySelectorAll('[data-claim-reject]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const wrongAmount = confirm(
          'Payment reject karein?\n\nOK = amount galat aaya hai\nCancel = payment aaya hi nahi (phir confirm puchega)',
        );
        const reason = wrongAmount ? 'wrong_amount' : 'not_received';
        if (!wrongAmount && !confirm('Pakka? Guest ko message jayega ki payment nahi dikha.')) return;
        btn.disabled = true;
        try {
          await staffApi(`/staff/bills/${btn.dataset.claimReject}/payment-claim/reject`, {
            method: 'POST',
            body: JSON.stringify({ reason }),
          });
          TT.toast('Claim reject kar diya — guest ko bata diya hai');
          closeModal();
          await refresh();
        } catch (err) {
          TT.toast(err.message, true);
          btn.disabled = false;
        }
      }),
    );
  }


  /* ---------------- P0 helpers: PIN switch, calls, takeaway ---------------- */

  async function openPinSwitch() {
    let staffList = [];
    try {
      const res = await staffApi('/staff/pin-switch-list');
      staffList = res.staff || [];
    } catch (err) { TT.toast(err.message, true); return; }
    openModal({
      title: 'Staff switch karo (PIN)',
      bodyHtml: `
        <p class="muted small" style="margin:0 0 12px">Shared device par naam chuno aur apna 4-digit PIN dalo — har kaam tumhare naam se record hoga.</p>
        <div class="field"><label for="switch-staff">Staff</label>
          <select id="switch-staff" name="staffId">
            ${staffList.map((m) => `<option value="${m.id}" ${m.hasPin ? '' : 'disabled'}>${TT.esc(m.name)} (${TT.esc(m.role)})${m.hasPin ? '' : ' — PIN set nahi hai'}</option>`).join('')}
          </select></div>
        <div class="field"><label for="switch-pin">4-digit PIN</label>
          <input id="switch-pin" name="pin" inputmode="numeric" maxlength="4" pattern="[0-9]{4}" placeholder="• • • •" autocomplete="one-time-code" /></div>`,
      submitLabel: 'Switch karo',
      onSubmit: async (form) => {
        const res = await TT.api('/staff/auth/pin-login', {
          method: 'POST',
          body: JSON.stringify({ staffId: form.get('staffId'), pin: String(form.get('pin') || '') }),
        });
        session = res;
        sessionStorage.setItem(TOKEN_KEY, JSON.stringify(session));
        TT.toast(`Ab tum ${res.staff.displayName || res.staff.email} (${res.staff.role}) ho`);
        await enterApp();
      },
    });
  }


  function orderRequestsHtml() {
    if (!pendingOrderRequests.length || !['waiter', 'cashier', 'admin'].includes(role())) return '';
    return `<h2 class="section-title">🔔 Naya order confirmation (${pendingOrderRequests.length})</h2>
      <div class="floor-grid" style="margin-bottom:18px">
        ${pendingOrderRequests.map((r) => `<article class="card claim-card request-card">
          <div class="head"><span class="label">Table ${TT.esc(r.tableLabel)} se naya order</span>
            <span class="chip ${r.hold ? 'billed' : 'occupied'}">${r.hold ? 'Bill clear ka wait' : 'Wahi customer hai?'}</span></div>
          <p class="muted small" style="margin:6px 0">${r.reason === 'bill_pending'
            ? 'Table ka bill pending hai — Allow karne par purana bill clear hote hi order chalega.'
            : 'Table par pehle se order chal raha hai, dusre phone se order aaya hai. Table par wahi guest hai to Allow karo.'}</p>
          ${r.items.map((i) => `<div class="stats"><span>${i.quantity}× ${TT.esc(itemLabel(i))}${i.note ? ` (${TT.esc(i.note)})` : ''}</span>
            <span class="num">${TT.money(i.pricePaise * i.quantity)}</span></div>`).join('')}
          <div class="stats"><span>Total · wait ${TT.elapsed(r.createdAt)}${r.reminderCount ? ` · ${r.reminderCount} reminder` : ''}</span>
            <span class="num"><strong>${TT.money(r.totalPaise)}</strong></span></div>
          ${r.status === 'pending' ? `<div class="actions" style="margin-top:10px">
            <button type="button" class="btn success small" data-request-allow="${r.id}">✓ Allow — order jud jaye</button>
            <button type="button" class="btn secondary small danger" data-request-reject="${r.id}">Reject</button>
          </div>` : '<p class="muted small" style="margin-top:8px">Allow ho gaya hai — purana bill clear hote hi order apne aap chalega.</p>'}
        </article>`).join('')}
      </div>`;
  }

  function bindOrderRequestButtons(scope) {
    const decide = async (btn, action) => {
      btn.disabled = true;
      try {
        const out = await staffApi(`/staff/order-requests/${btn.dataset.requestAllow || btn.dataset.requestReject}/${action}`, {
          method: 'POST', body: '{}',
        });
        TT.toast(action === 'reject'
          ? 'Request reject kar di — order nahi bana'
          : out.order
            ? 'Allow ho gaya — order kitchen me gaya ✓'
            : 'Allow ho gaya — bill clear hote hi order chalega');
        await refresh();
      } catch (err) { TT.toast(err.message, true); btn.disabled = false; }
    };
    scope.querySelectorAll('[data-request-allow]').forEach((btn) =>
      btn.addEventListener('click', () => decide(btn, 'allow')));
    scope.querySelectorAll('[data-request-reject]').forEach((btn) =>
      btn.addEventListener('click', () => {
        if (confirm('Reject karein? Guest ko polite message jayega aur order nahi banega.')) {
          decide(btn, 'reject');
        }
      }));
  }

  function guestCallsHtml() {
    if (!guestCalls.length || !['waiter', 'cashier', 'admin'].includes(role())) return '';
    const label = { waiter: '🛎 Waiter bulaya', water: '💧 Paani chahiye', bill: '🧾 Bill chahiye' };
    return `<h2 class="section-title">Guest calls (${guestCalls.length})</h2>
      <div class="floor-grid" style="margin-bottom:18px">
        ${guestCalls.map((c) => `<article class="card claim-card call-card">
          <div class="head"><span class="label">Table ${TT.esc(c.tableLabel)}</span>
            <span class="chip occupied">${label[c.type] || TT.esc(c.type)}</span></div>
          <div class="stats"><span>Kitni der se</span><span class="num">${TT.elapsed(c.createdAt)}</span></div>
          <div class="actions"><button type="button" class="btn success small" data-call-done="${c.id}">Ho gaya ✓</button></div>
        </article>`).join('')}
      </div>`;
  }

  function bindGuestCallButtons(scope) {
    scope.querySelectorAll('[data-call-done]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          await staffApi(`/staff/guest-calls/${btn.dataset.callDone}/done`, { method: 'POST', body: '{}' });
          TT.toast('Call complete mark kar diya');
          await refresh();
        } catch (err) { TT.toast(err.message, true); btn.disabled = false; }
      }));
  }

  function takeawayHtml() {
    if (!['waiter', 'cashier', 'admin'].includes(role())) return '';
    const cards = takeawayList.map((entry) => {
      const sess = entry.session;
      const live = entry.orders.filter((o) => o.status !== 'cancelled');
      const allServed = live.length > 0 && live.every((o) => ['served', 'billed'].includes(o.status));
      return `<article class="card table-card is-takeaway">
        <div class="head"><span class="label">Token ${sess.tokenNumber}</span>
          <span class="chip billed">${sess.orderType === 'counter' ? 'Counter' : 'Takeaway'}</span></div>
        ${sess.guestName ? `<div class="stats"><span>Naam</span><span>${TT.esc(sess.guestName)}${sess.guestPhone ? ` · ${TT.esc(sess.guestPhone)}` : ''}</span></div>` : ''}
        ${entry.orders.map((o) => `<div class="stats"><span>${o.items.map((i) => `${i.quantity}× ${TT.esc(itemLabel(i))}`).join(', ')}</span>
          <span>${TT.statusChip(o.status)}</span></div>
          <div class="actions" style="margin:6px 0">
            ${NEXT[o.status] && NEXT[o.status].roles.includes(role())
              ? `<button type="button" class="btn small" data-advance="${o.id}" data-status="${NEXT[o.status].status}">${NEXT[o.status].label}</button>` : ''}
            ${CANCELLABLE.includes(o.status)
              ? `<button type="button" class="btn secondary small" data-advance="${o.id}" data-status="cancelled">Cancel</button>` : ''}
          </div>`).join('')}
        <div class="stats"><span>${entry.bill ? `Bill ${TT.esc(entry.bill.billNumber || '')}` : 'Running total'}</span>
          <span class="num"><strong>${TT.money(entry.bill ? entry.bill.totalPaise : entry.runningTotalPaise)}</strong></span></div>
        ${!entry.bill && allServed
          ? `<button type="button" class="btn block" data-takeaway-bill="${sess.id}" style="margin-top:10px">Bill banao</button>` : ''}
        ${entry.bill && entry.bill.status === 'unpaid'
          ? `<div class="actions" style="margin-top:10px">
               ${paymentMethods.cash ? `<button type="button" class="btn success small" data-takeaway-pay="${entry.bill.id}" data-method="cash">Cash mila</button>` : ''}
               ${paymentMethods.upi ? `<button type="button" class="btn success small" data-takeaway-pay="${entry.bill.id}" data-method="upi">UPI mila</button>` : ''}
               ${paymentMethods.card ? `<button type="button" class="btn success small" data-takeaway-pay="${entry.bill.id}" data-method="card">Card mila</button>` : ''}
             </div>` : ''}
      </article>`;
    }).join('');
    return `<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">
        <h2 class="section-title" style="margin:0">Takeaway / Counter (${takeawayList.length})</h2>
        <button type="button" class="btn" id="new-takeaway">+ Naya takeaway order</button>
      </div>
      ${takeawayList.length ? `<div class="floor-grid" style="margin:14px 0 18px">${cards}</div>`
        : '<p class="muted small" style="margin:10px 0 18px">Abhi koi takeaway/counter order nahi hai. Parcel order yahan token number ke saath chalega.</p>'}`;
  }

  function bindTakeawayButtons(scope) {
    scope.querySelector('#new-takeaway')?.addEventListener('click', openTakeawayModal);
    scope.querySelectorAll('[data-takeaway-bill]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          const out = await staffApi(`/staff/sessions/${btn.dataset.takeawayBill}/bill`, { method: 'POST', body: '{}' });
          TT.toast(`Bill ${out.bill.billNumber || ''} ready — ${TT.money(out.bill.totalPaise)}${out.bill.packagingPaise ? ` (packaging ${TT.money(out.bill.packagingPaise)} shamil)` : ''}`);
          await refresh();
        } catch (err) { TT.toast(err.message, true); btn.disabled = false; }
      }));
    scope.querySelectorAll('[data-takeaway-pay]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          const out = await staffApi(`/staff/bills/${btn.dataset.takeawayPay}/pay`, {
            method: 'POST', body: JSON.stringify({ method: btn.dataset.method }),
          });
          TT.toast(`Payment mil gaya — ${TT.money(out.bill.totalPaise)}`);
          await refresh();
          showReceipt(out.bill, out.receipt);
        } catch (err) { TT.toast(err.message, true); btn.disabled = false; }
      }));
    bindAdvanceButtons(scope);
  }

  async function openTakeawayModal() {
    let items = menu;
    try {
      const res = await staffApi('/staff/menu');
      items = res.menu; menu = items;
    } catch (err) { TT.toast(err.message, true); return; }
    const cart = new Map(); // key -> {menuItemId, variantId, addonIds, quantity, note}
    const keyOf = (id, v, a) => [id, v || '', [...a].sort().join('+')].join('|');
    const unitOf = (item, line) => {
      let price = item.pricePaise;
      const variant = (item.variants || []).find((v) => v.id === line.variantId);
      if (variant) price = variant.pricePaise;
      for (const id of line.addonIds) {
        const addon = (item.addons || []).find((a) => a.id === id);
        if (addon) price += addon.pricePaise;
      }
      return price;
    };
    const renderCart = () => {
      const slot = document.getElementById('tk-cart');
      if (!slot) return;
      const lines = [...cart.entries()];
      const total = lines.reduce((sum, [, line]) => {
        const item = items.find((m) => m.id === line.menuItemId);
        return sum + unitOf(item, line) * line.quantity;
      }, 0);
      slot.innerHTML = lines.length
        ? lines.map(([key, line]) => {
            const item = items.find((m) => m.id === line.menuItemId);
            const variant = (item.variants || []).find((v) => v.id === line.variantId);
            const addons = line.addonIds.map((id) => (item.addons || []).find((a) => a.id === id)?.name).filter(Boolean);
            return `<div class="stats"><span>${line.quantity}× ${TT.esc(item.name)}${variant ? ` (${TT.esc(variant.name)})` : ''}${addons.length ? ` + ${TT.esc(addons.join(', '))}` : ''}${line.note ? ` · ${TT.esc(line.note)}` : ''}</span>
              <span class="num">${TT.money(unitOf(item, line) * line.quantity)}
              <button type="button" class="btn secondary small" data-tk-remove="${TT.esc(key)}">×</button></span></div>`;
          }).join('') + `<div class="stats"><span><strong>Subtotal</strong></span><span class="num"><strong>${TT.money(total)}</strong></span></div>
            <p class="muted small">GST + packaging charge bill par jud jayega.</p>`
        : '<p class="muted small">Neeche se item add karo.</p>';
      slot.querySelectorAll('[data-tk-remove]').forEach((btn) =>
        btn.addEventListener('click', () => { cart.delete(btn.dataset.tkRemove); renderCart(); }));
    };
    openModal({
      title: 'Naya takeaway / counter order',
      submitLabel: 'Order bhejo (token milega)',
      bodyHtml: `
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
          <div class="field"><label for="tk-type">Order type</label>
            <select id="tk-type" name="orderType">
              <option value="takeaway">Takeaway (parcel)</option>
              <option value="counter">Counter</option>
            </select></div>
          <div class="field"><label for="tk-name">Guest naam (optional)</label>
            <input id="tk-name" name="guestName" maxlength="60" placeholder="Naam" /></div>
        </div>
        <div class="field"><label for="tk-phone">Phone (optional)</label>
          <input id="tk-phone" name="guestPhone" maxlength="15" inputmode="tel" placeholder="Mobile number" /></div>
        <div id="tk-cart" style="margin:10px 0"></div>
        <h4 style="margin:12px 0 8px">Item add karo</h4>
        <div style="max-height:300px;overflow:auto">
        ${items.map((item) => `
          <div class="member-row" style="align-items:flex-start">
            <div class="who">
              <div class="email" data-i18n-skip>${TT.esc(item.name)} ${item.isAvailable === false ? '<span class="chip cancelled">Sold out</span>' : ''}</div>
              <div class="meta">${TT.esc(item.category)} · ${TT.money(item.pricePaise)}</div>
              ${(item.variants || []).length ? `<select data-tk-variant="${item.id}" style="margin-top:6px">
                ${item.variants.map((v) => `<option value="${TT.esc(v.id)}">${TT.esc(v.name)} · ${TT.money(v.pricePaise)}</option>`).join('')}
              </select>` : ''}
              ${(item.addons || []).length ? `<div style="margin-top:6px">${item.addons.map((a) =>
                `<label class="muted small" style="margin-right:10px"><input type="checkbox" data-tk-addon="${item.id}" value="${TT.esc(a.id)}" /> ${TT.esc(a.name)} +${TT.money(a.pricePaise)}</label>`).join('')}</div>` : ''}
              <div style="margin-top:6px">${NOTE_CHIPS.slice(0, 4).map((chip) =>
                `<button type="button" class="btn secondary small" data-tk-chip="${item.id}" data-chip="${TT.esc(chip)}" style="margin:0 4px 4px 0">${TT.esc(chip)}</button>`).join('')}
                <input data-tk-note="${item.id}" maxlength="200" placeholder="Note (optional)" style="margin-top:4px" /></div>
            </div>
            <button type="button" class="btn small" data-tk-add="${item.id}" ${item.isAvailable === false ? 'disabled' : ''}>+ Add</button>
          </div>`).join('')}
        </div>`,
      onSubmit: async (form) => {
        if (!cart.size) throw new Error('Pehle kam se kam ek item add karo');
        const out = await staffApi('/staff/takeaway/orders', {
          method: 'POST',
          body: JSON.stringify({
            orderType: form.get('orderType'),
            guestName: String(form.get('guestName') || '').trim() || null,
            guestPhone: String(form.get('guestPhone') || '').trim() || null,
            items: [...cart.values()],
          }),
        });
        TT.toast(`Token ${out.tokenNumber} — order kitchen me gaya ✓`);
        await refresh();
      },
    });
    renderCart();
    document.querySelectorAll('[data-tk-add]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const item = items.find((m) => m.id === btn.dataset.tkAdd);
        const variantId = document.querySelector(`[data-tk-variant="${item.id}"]`)?.value
          || (item.variants || [])[0]?.id || null;
        const addonIds = [...document.querySelectorAll(`[data-tk-addon="${item.id}"]:checked`)].map((c) => c.value);
        const note = document.querySelector(`[data-tk-note="${item.id}"]`)?.value.trim() || '';
        const key = keyOf(item.id, variantId, addonIds);
        const line = cart.get(key) || { menuItemId: item.id, variantId, addonIds, quantity: 0, note: '' };
        line.quantity += 1;
        if (note) line.note = note;
        cart.set(key, line);
        renderCart();
      }));
    document.querySelectorAll('[data-tk-chip]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const input = document.querySelector(`[data-tk-note="${btn.dataset.tkChip}"]`);
        if (!input) return;
        const value = btn.dataset.chip;
        input.value = input.value.includes(value)
          ? input.value.replace(value, '').replace(/^,\s*|,\s*$/g, '').trim()
          : [input.value.trim(), value].filter(Boolean).join(', ');
      }));
  }

  function renderFloor() {
    $('view-slot').innerHTML = `
      ${dashHead('Floor & billing', 'Table tap karo — orders, bill aur payment sab andar.')}
      ${orderRequestsHtml()}
      ${guestCallsHtml()}
      ${claimsHtml()}
      ${takeawayHtml()}
      <h2 class="section-title">Tables</h2>
      <div class="floor-legend">
        <span><i class="dot free"></i>Free</span>
        <span><i class="dot running"></i>Order chal raha</span>
        <span><i class="dot ready"></i>Ready</span>
        <span><i class="dot billed"></i>Bill pending</span>
        <span><i class="dot bill-called"></i>Bill manga</span>
      </div>
      <div class="floor-grid">
        ${tables
          .map((table) => {
            const state = tableState(table);
            const ready = table.orders.filter((o) => o.status === 'ready').length;
            const inFlight = table.orders.filter((o) =>
              ['placed', 'accepted', 'preparing'].includes(o.status),
            ).length;
            const liveOrders = table.orders.filter((o) => o.status !== 'cancelled');
            const allServed = liveOrders.length > 0 && liveOrders.every((o) => ['served', 'billed'].includes(o.status));
            const canCollect = ['waiter', 'cashier', 'admin'].includes(role())
              && table.session && allServed && (!table.bill || table.bill.status === 'unpaid');
            return `<article class="card table-card is-${state.key}${ready ? ' has-ready' : ''}" data-table="${table.id}" role="button" tabindex="0">
              <div class="head"><span class="label"><span class="table-ico" aria-hidden="true">▦</span>${TT.esc(table.label)}</span>${state.chip}</div>
              ${
                table.session
                  ? `<div class="stats"><span>Seated</span><span class="num">${TT.elapsed(table.session.openedAt)}</span></div>
                     <div class="stats"><span>Orders</span><span class="num">${table.orders.length} kul · ${inFlight} kitchen me · ${table.orders.filter((o) => ['served', 'billed'].includes(o.status)).length} served</span></div>
                     <div class="stats"><span>${table.bill ? 'Bill total' : 'Running total'}</span>
                       <span class="num"><strong>${TT.money(table.bill ? table.bill.totalPaise : table.runningTotalPaise)}</strong></span></div>
                     ${ready ? `<div class="ready-flag">${ready} order${ready > 1 ? 's' : ''} ready to serve</div>` : ''}
                     ${table.session.pendingDeviceCount ? `<div class="join-flag">📱 ${table.session.pendingDeviceCount} naya phone join maang raha hai — tap karke Allow karo</div>` : ''}
                     ${table.bill?.paymentClaimStatus === 'pending' ? '<div class="join-flag">💸 UPI payment claim aaya hai — verify karo</div>' : ''}
                     ${pinModeEnabled && table.session.pin ? `<div class="stats"><span>Table PIN</span><span class="num"><strong>${TT.esc(table.session.pin)}</strong></span></div>` : ''}
                     ${canCollect ? `<button type="button" class="btn success block" data-collect="${table.id}" style="margin-top:12px">💸 Payment collect karo</button>` : ''}`
                  : '<div class="stats"><span class="muted">No guests seated</span></div>'
              }
            </article>`;
          })
          .join('')}
      </div>`;
    $('view-slot').querySelectorAll('[data-table]').forEach((card) =>
      card.addEventListener('click', (e) => {
        if (e.target.closest('[data-collect]')) return;
        openTableId = card.dataset.table;
        renderTableModal(openTableId);
      }),
    );
    $('view-slot').querySelectorAll('[data-collect]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const table = tables.find((t) => t.id === btn.dataset.collect);
        if (!table?.session) return;
        btn.disabled = true;
        btn.textContent = 'Bill bana rahe hain…';
        try {
          if (!table.bill) {
            await staffApi(`/staff/sessions/${table.session.id}/bill`, { method: 'POST', body: '{}' });
            TT.toast(`Table ${table.label} ka bill ready — customer ko payment options dikh rahe hain`);
          }
          await refresh();
          openTableId = table.id;
          renderTableModal(openTableId);
        } catch (err) {
          TT.toast(err.message, true);
          btn.disabled = false;
          btn.textContent = '💸 Payment collect karo';
        }
      }),
    );
    bindClaimButtons($('view-slot'));
    bindGuestCallButtons($('view-slot'));
    bindOrderRequestButtons($('view-slot'));
    bindTakeawayButtons($('view-slot'));
  }

  function closeModal() {
    openTableId = null;
    $('modal-slot').innerHTML = '';
    document.body.classList.remove('tt-scroll-lock');
  }
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !$('modal-slot').innerHTML) return;
    if ($('cancel-close')) $('cancel-close').click();
    else if (openTableId) closeModal();
  });

  // Reel-2 receipt printer (public/js/receipt.js) with real bill data.
  // Reprint reason modal — 2nd print se reason mandatory (server bhi check karta hai).
  function askReprintReason(kindLabel, nextNumber, maxPrints) {
    return new Promise((resolve) => {
      const reasons = ['Customer ne manga', 'Printer jam / print kharab', 'Bill kho gaya', 'Other'];
      const slot = document.createElement('div');
      slot.innerHTML = `
        <div class="modal-backdrop" style="z-index:10000">
          <div class="modal" role="dialog" aria-label="Reprint reason">
            <div class="head"><h2>Reprint ka reason do</h2>
              <button type="button" class="icon-btn" data-rr-close aria-label="Close">×</button></div>
            <p class="muted small">Ye ${kindLabel} ka print #${nextNumber} hoga (limit ${maxPrints}).
              Reason record hoga — bina reason reprint nahi hoga.</p>
            <div class="cancel-reasons">
              ${reasons.map((r) => `<label class="cancel-reason">
                <input type="radio" name="rr-reason" value="${TT.esc(r)}" /> ${TT.esc(r)}</label>`).join('')}
            </div>
            <div class="field" style="margin-top:12px">
              <label for="rr-other">Other hai to likho</label>
              <input id="rr-other" maxlength="160" placeholder="Reason likho…" autocomplete="off" />
            </div>
            <div class="actions">
              <button type="button" class="btn secondary" data-rr-close>Wapas</button>
              <button type="button" class="btn" data-rr-confirm disabled>Reason ke saath print karo</button>
            </div>
          </div>
        </div>`;
      document.body.appendChild(slot);
      const confirmBtn = slot.querySelector('[data-rr-confirm]');
      const validate = () => {
        const picked = slot.querySelector('input[name="rr-reason"]:checked')?.value;
        const other = slot.querySelector('#rr-other').value.trim();
        confirmBtn.disabled = !picked || (picked === 'Other' && other.length < 3);
      };
      slot.querySelectorAll('input[name="rr-reason"]').forEach((r) =>
        r.addEventListener('change', validate));
      slot.querySelector('#rr-other').addEventListener('input', validate);
      const done = (value) => { slot.remove(); resolve(value); };
      slot.querySelectorAll('[data-rr-close]').forEach((b) =>
        b.addEventListener('click', () => done(null)));
      confirmBtn.addEventListener('click', () => {
        const picked = slot.querySelector('input[name="rr-reason"]:checked')?.value;
        const other = slot.querySelector('#rr-other').value.trim();
        done(picked === 'Other' ? other : (other ? `${picked} — ${other}` : picked));
      });
    });
  }

  // Server par print register karo. Limit/reason rules server enforce karta
  // hai; yahan sirf reason maang ke bhejte hain. false = print roko.
  async function registerPrintGuard(kind, refId) {
    const maxPrints = printing?.maxBillPrints ?? 3;
    let count = 0;
    if (kind === 'bill') {
      try {
        const info = await staffApi(`/staff/bills/${refId}/prints`);
        count = info.printCount;
      } catch { /* count na mile to server final bolega */ }
    }
    const nextNumber = count + 1;
    let reason = null;
    if (nextNumber > 1) {
      reason = await askReprintReason(kind === 'bill' ? 'bill' : 'KOT', nextNumber, maxPrints);
      if (!reason) return false;
    }
    const overLimit = nextNumber > maxPrints;
    if (overLimit && role() !== 'admin') {
      TT.toast(`Print limit khatam — is bill ke ${maxPrints} print ho chuke hain. Aur print sirf malik (admin) override se hoga.`, true);
      return false;
    }
    try {
      const out = await staffApi(
        kind === 'bill' ? `/staff/bills/${refId}/print` : `/staff/orders/${refId}/print`,
        { method: 'POST', body: JSON.stringify({ reason: reason || undefined, override: overLimit }) },
      );
      return { printNumber: out.printCount };
    } catch (err) {
      TT.toast(err.message, true);
      return false;
    }
  }

  const printedKotIds = new Set();
  // KOT slip print (auto-print setting on ho to naya order aate hi).
  async function printKotSlip(order) {
    if (printedKotIds.has(order.id)) return;
    printedKotIds.add(order.id);
    const verdict = await registerPrintGuard('kot', order.id);
    if (verdict === false) return;
    const size = printing?.printPaperSize || '80';
    const widthMm = size === 'a4' ? 190 : Number(size) - 8;
    const lines = (order.items || [])
      .map((i) => `<div>${i.quantity} x ${TT.esc(itemLabel(i))}${i.note ? `<br/><strong>⚠ ${TT.esc(i.note)}</strong>` : ''}</div>`)
      .join('');
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    document.body.appendChild(frame);
    const doc = frame.contentWindow.document;
    doc.open();
    doc.write(`<!doctype html><html><head><title>KOT</title><style>
      @page { size: ${size === 'a4' ? 'A4' : `${size}mm 120mm`}; margin: 4mm; }
      body { font-family: monospace; width: ${widthMm}mm; margin: 0; }
      h1 { font-size: 20px; margin: 0 0 4px; } div { font-size: 15px; padding: 3px 0; border-bottom: 1px dashed #999; }
      </style></head><body>
      <h1>KOT — ${TT.esc(orderLabel(order))}</h1>
      <div>${new Date(order.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</div>
      ${lines}
      <div>Order #${TT.esc(String(order.id).slice(0, 8).toUpperCase())}</div>
      </body></html>`);
    doc.close();
    frame.contentWindow.focus();
    frame.contentWindow.print();
    setTimeout(() => frame.remove(), 1500);
  }

  function showReceipt(bill, receipt, opts = {}) {
    closeModal(); // receipt modal ke upar khulta hai — table modal band
    if (!bill || !window.TableTurnReceipt) return;
    const items = [];
    const byName = new Map();
    for (const order of receipt?.orders || []) {
      for (const line of order.items || []) {
        const key = `${itemLabel(line)}|${line.pricePaise}`;
        const existing = byName.get(key);
        if (existing) {
          existing.quantity += line.quantity;
          existing.amountPaise += line.pricePaise * line.quantity;
        } else {
          const entry = {
            name: itemLabel(line),
            quantity: line.quantity,
            amountPaise: line.pricePaise * line.quantity,
          };
          byName.set(key, entry);
          items.push(entry);
        }
      }
    }
    const p = printing || {};
    window.TableTurnReceipt.show({
      restaurantName: receipt?.restaurantName || restaurantName || 'Restaurant',
      receiptHeader: p.receiptHeader || null,
      receiptFooter: receipt?.receiptFooter ?? null,
      logoUrl: receipt?.logoUrl ?? null,
      gstin: receipt?.gstin ?? null,
      fssai: receipt?.fssai ?? null,
      billNumber: bill.billNumber || null,
      discountPaise: bill.discountPaise || 0,
      serviceChargePaise: bill.serviceChargePaise || 0,
      packagingPaise: bill.packagingPaise || 0,
      roundOffPaise: bill.roundOffPaise || 0,
      isNc: Boolean(bill.isNc),
      void: bill.status === 'void',
      showLogo: p.printShowLogo !== false,
      showGstin: p.printShowGstin !== false,
      showTableOrder: p.printShowTableOrder !== false,
      duplicateWatermark: p.printDuplicateWatermark !== false,
      copies: p.printCopies || 1,
      tableLabel: receipt?.tableLabel || '',
      orderLabel: bill.billNumber || (bill.id ? `#${String(bill.id).slice(0, 8).toUpperCase()}` : ''),
      billId: bill.id,
      paidAt: bill.paidAt || bill.createdAt,
      paid: bill.status === 'paid',
      items,
      subtotalPaise: bill.subtotalPaise,
      cgstPaise: bill.cgstPaise,
      sgstPaise: bill.sgstPaise,
      gstRateBps: receipt?.gstRateBps,
      totalPaise: bill.totalPaise,
      paymentMethod: bill.paymentMethod,
    }, {
      audience: 'staff',
      printSize: p.printPaperSize || '80',
      autoPrint: Boolean(opts.autoPrint),
      onBeforePrint: () => registerPrintGuard('bill', bill.id),
    });
  }

  function renderTableModal(tableId, keepIfOpen = false) {
    const table = tables.find((t) => t.id === tableId);
    if (!table) return closeModal();
    if (keepIfOpen && !$('modal-slot').innerHTML) return;

    const canBill = ['waiter', 'cashier', 'admin'].includes(role());
    const inFlight = table.orders.filter(
      (o) => o.status !== 'served' && o.status !== 'billed' && o.status !== 'cancelled',
    );
    const billable =
      table.session && !table.bill && table.orders.some((o) => o.status === 'served') && !inFlight.length;

    let actions = '';
    if (table.session && !table.bill) {
      actions = canBill
        ? `<button type="button" class="btn" id="m-bill" ${billable ? '' : 'disabled'}>Generate bill</button>
           ${inFlight.length ? `<span class="muted small" style="align-self:center">${inFlight.length} order(s) not served yet</span>` : ''}`
        : '<span class="muted small">Billing waiter/cashier karta hai.</span>';
    } else if (table.bill && table.bill.status === 'unpaid') {
      const claim = table.bill.paymentClaimStatus === 'pending' ? table.bill : null;
      const methodBtns = [
        paymentMethods.upi ? '<button type="button" class="btn success" data-pay-method="upi">UPI mila — confirm</button>' : '',
        paymentMethods.cash ? '<button type="button" class="btn success" data-pay-method="cash">Cash mila — confirm</button>' : '',
        paymentMethods.card ? '<button type="button" class="btn success" data-pay-method="card">Card mila — confirm</button>' : '',
      ].join('');
      const claimBox = claim
        ? `<section class="security-box" style="margin:0 0 12px">
             <h3>💸 Guest ne UPI payment bataya hai</h3>
             <div class="stats"><span>Amount</span><span class="num"><strong>${TT.money(claim.totalPaise)}</strong></span></div>
             <div class="stats"><span>UTR</span><span class="num">${claim.paymentUtr ? TT.esc(claim.paymentUtr) : 'guest ne nahi diya'}</span></div>
             <div class="stats"><span>Bataya</span><span class="num">${istTime(claim.claimedAt)}</span></div>
             <p class="muted small" style="margin:8px 0 0">Checklist: apne UPI app / bank me amount${claim.paymentUtr ? ' + UTR' : ''} match karo,
               phir hi confirm dabao. Guest ke screenshot par bharosa mat karo.</p>
             <div class="actions">
               <button type="button" class="btn success small" data-claim-confirm="${claim.id}" data-utr="${TT.esc(claim.paymentUtr || '')}">Payment mil gaya — confirm</button>
               <button type="button" class="btn secondary small danger" data-claim-reject="${claim.id}">Payment nahi aaya</button>
             </div>
           </section>`
        : '';
      const utrField = paymentMethods.upi
        ? `<div class="field" style="margin:0 0 10px"><label for="m-utr">UTR (optional, 12 digit)</label>
             <input id="m-utr" inputmode="numeric" maxlength="12" placeholder="Guest ke UPI app wala reference"
               value="${TT.esc(table.bill.paymentUtr || '')}" /></div>`
        : '';
      const splits = table.splits || [];
      const splitBox = splits.length
        ? `<section class="security-box" style="margin:0 0 12px">
             <h3>Bill split — hisse</h3>
             ${splits.map((s) => `<div class="stats"><span>${TT.esc(s.label)}</span>
               <span class="num"><strong>${TT.money(s.amountPaise)}</strong> · ${s.status === 'paid' ? `paid ✓ (${TT.esc((s.method || '').toUpperCase())})` : 'baki hai'}</span></div>
               ${s.status !== 'paid' && canBill ? `<div class="actions" style="margin:6px 0 10px">
                 ${paymentMethods.upi ? `<button type="button" class="btn success small" data-split-collect="${s.id}" data-method="upi">${TT.esc(s.label)} UPI mila</button>` : ''}
                 ${paymentMethods.cash ? `<button type="button" class="btn success small" data-split-collect="${s.id}" data-method="cash">${TT.esc(s.label)} Cash mila</button>` : ''}
                 ${paymentMethods.card ? `<button type="button" class="btn success small" data-split-collect="${s.id}" data-method="card">${TT.esc(s.label)} Card mila</button>` : ''}
               </div>` : ''}`).join('')}
             <p class="muted small" style="margin:6px 0 0">Dono hisse milte hi bill paid ho jayega aur table free.</p>
           </section>`
        : canBill
          ? `<section class="security-box" style="margin:0 0 12px">
               <h3>Bill split karna hai?</h3>
               <p class="muted small" style="margin:0 0 8px">Do log aadha-aadha dein to bill 2 hisso me baant do. Pehla hissa kitna, dusra apne aap bachega.</p>
               <div class="field" style="margin:0 0 8px"><label for="m-split-first">Pehla hissa (₹)</label>
                 <input id="m-split-first" type="number" min="1" step="1" inputmode="numeric"
                   value="${Math.round(table.bill.totalPaise / 200)}" /></div>
               <button type="button" class="btn secondary small" id="m-split">Bill 2 hisso me baanto</button>
               <div class="field" style="margin:12px 0 8px"><label for="m-split-parts">Ya barabar hisse (2-10 log)</label>
                 <input id="m-split-parts" type="number" min="2" max="10" step="1" value="3" /></div>
               <button type="button" class="btn secondary small" id="m-split-equal">Barabar hisso me baanto</button>
               <h4 style="margin:16px 0 6px">Partial payment (aadha cash, baaki UPI)</h4>
               <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
                 <div class="field" style="margin:0"><label for="m-partial-amount">Amount (₹)</label>
                   <input id="m-partial-amount" type="number" min="1" step="1" placeholder="500" /></div>
                 <div class="field" style="margin:0"><label for="m-partial-method">Method</label>
                   <select id="m-partial-method">
                     ${paymentMethods.cash ? '<option value="cash">Cash</option>' : ''}
                     ${paymentMethods.upi ? '<option value="upi">UPI</option>' : ''}
                     ${paymentMethods.card ? '<option value="card">Card</option>' : ''}
                   </select></div>
               </div>
               <div id="m-partial-state" class="muted small" style="margin:8px 0"></div>
               <button type="button" class="btn secondary small" id="m-partial">Partial payment entry karo</button>
             </section>`
          : '';
      const adjustBox = canBill
        ? `<section class="security-box" style="margin:0 0 12px">
             <h3>Discount / Void / NC</h3>
             <p class="muted small" style="margin:0 0 8px">Discount limit se zyada, void aur NC par malik ka PIN lagega. Reason hamesha mandatory hai.</p>
             <div class="actions">
               <button type="button" class="btn secondary small" id="m-discount">Discount do</button>
               ${['cashier', 'admin'].includes(role()) ? '<button type="button" class="btn secondary small danger" id="m-void">Bill void karo</button>' : ''}
               ${['cashier', 'admin'].includes(role()) ? '<button type="button" class="btn secondary small" id="m-nc">NC bill (no charge)</button>' : ''}
             </div>
           </section>`
        : '';
      actions = canBill
        ? `${claimBox}${splitBox}${adjustBox}${splits.length ? '' : `${utrField}${methodBtns}
           <button type="button" class="btn secondary" id="m-pay-online">Collect online</button>`}
           <button type="button" class="btn secondary" id="m-receipt">Receipt / print</button>`
        : `${splitBox}<span class="muted small">Payment waiter/cashier collect karta hai.</span>`;
    }

    const bill = table.bill;
    const billHtml = bill
      ? `<div class="totals" style="margin-top:18px">
           <div class="row"><span>Subtotal</span><span class="num">${TT.money(bill.subtotalPaise)}</span></div>
           <div class="row muted"><span>CGST</span><span class="num">${TT.money(bill.cgstPaise)}</span></div>
           <div class="row muted"><span>SGST</span><span class="num">${TT.money(bill.sgstPaise)}</span></div>
           ${bill.discountPaise ? `<div class="row" style="color:#15803d"><span>Discount${bill.discountReason ? ` (${TT.esc(bill.discountReason)})` : ''}</span><span class="num">−${TT.money(bill.discountPaise)}</span></div>` : ''}
           ${bill.packagingPaise ? `<div class="row"><span>Packaging charge</span><span class="num">${TT.money(bill.packagingPaise)}</span></div>` : ''}
           ${bill.serviceChargePaise ? `<div class="row"><span>Service charge (guest ne chuna)</span><span class="num">${TT.money(bill.serviceChargePaise)}</span></div>` : ''}
           ${bill.roundOffPaise ? `<div class="row muted"><span>Round off</span><span class="num">${bill.roundOffPaise > 0 ? '+' : '−'}${TT.money(Math.abs(bill.roundOffPaise))}</span></div>` : ''}
           ${bill.isNc ? '<div class="row" style="color:#15803d"><span>NC bill (no charge)</span><span class="num">₹0</span></div>' : ''}
           ${bill.status === 'void' ? `<div class="row" style="color:#b3352b"><span>VOID${bill.voidReason ? ` — ${TT.esc(bill.voidReason)}` : ''}</span><span class="num">—</span></div>` : ''}
           <div class="row grand"><span>Total${bill.billNumber ? ` · ${TT.esc(bill.billNumber)}` : ''}</span><span class="num">${TT.money(bill.totalPaise)}</span></div>
         </div>`
      : '';


    // Anti-mischief controls: PIN, device approval, kick fake session.
    const securityHtml = table.session
      ? `<section class="security-box">
           <h3>Table security</h3>
           <div class="stats"><span>Table PIN ${pinModeEnabled ? '(guest ko batao)' : '(PIN mode off hai)'}</span>
             <span class="num pin-big">${TT.esc(table.session.pin || '—')}</span></div>
           <div class="stats"><span>Approved phones</span><span class="num">${table.session.deviceCount || 0}</span></div>
           ${table.session.pendingDeviceCount ? `<div class="join-flag">📱 ${table.session.pendingDeviceCount} naya phone join maang raha hai. Table par wahi guest hai to Allow karo.</div>` : ''}
           ${table.session.joinWindowUntil && new Date(table.session.joinWindowUntil) > new Date() ? '<div class="muted small">Join window khula hai — naya phone 5 min ke andar jud sakta hai.</div>' : ''}
           <div class="actions">
             <button type="button" class="btn secondary small" id="m-allow-device">Allow new device</button>
             <button type="button" class="btn secondary small" id="m-regen-pin">New PIN</button>
             <button type="button" class="btn secondary small danger" id="m-close-session">Close / kick session</button>
             ${['waiter', 'cashier', 'admin'].includes(role())
               ? '<button type="button" class="btn secondary small" id="m-transfer">Table transfer karo</button>' : ''}
           </div>
           <p class="muted small" style="margin:8px 0 0">Fake order lage to Close dabao — session band, table free, unpaid bill hat jayega.</p>
         </section>`
      : `<section class="security-box">
           <h3>Table security</h3>
           <p class="muted small" style="margin:0 0 10px">${pinModeEnabled
             ? 'PIN mode ON hai — table open karo, PIN guest ko batao, wo ek baar daal ke order karega.'
             : 'Guest QR scan karke seedha order kar sakta hai. Pehla phone session lock kar dega; dusra phone bina approval order nahi kar payega.'}</p>
           <button type="button" class="btn secondary small" id="m-open-session">Open table${pinModeEnabled ? ' + PIN banao' : ''}</button>
         </section>`;

    $('modal-slot').innerHTML = `
      <div class="modal-backdrop" id="modal-backdrop">
        <div class="modal" role="dialog" aria-label="Table ${TT.esc(table.label)}">
          <div class="head">
            <h2>Table ${TT.esc(table.label)}</h2>
            <button type="button" class="icon-btn" id="m-close" aria-label="Close">×</button>
          </div>
          <div style="margin-bottom:14px">${tableState(table).chip}
            ${table.session ? `<span class="muted small" style="margin-left:8px">Seated ${TT.elapsed(table.session.openedAt)} ago</span>` : ''}
          </div>
          ${
            table.session
              ? table.orders.length
                ? table.orders
                    .map(
                      (order) => `<article class="card order-card">
                        <div class="head">
                          <span class="muted small">${TT.elapsed(order.createdAt)} ago</span>
                          ${TT.statusChip(order.status)}
                        </div>
                        <div class="lines">
                          ${order.items
                            .map(
                              (i) => `<div><span>${TT.esc(itemLabel(i))} × ${i.quantity}${i.note ? ` <span class="muted">(${TT.esc(i.note)})</span>` : ''}</span>
                                <span class="num">${TT.money(i.pricePaise * i.quantity)}</span></div>`,
                            )
                            .join('')}
                        </div>
                        ${order.status === 'cancelled' && order.cancelReason ? `<div class="join-flag">Cancel reason: ${TT.esc(order.cancelReason)}${order.cancelledBy ? ` · ${TT.esc(order.cancelledBy)}` : ''}</div>` : ''}
                        <div class="actions" style="margin-top:10px">
                          ${NEXT[order.status] && NEXT[order.status].roles.includes(role())
                            ? `<button type="button" class="btn small" data-advance="${order.id}"
                                 data-status="${NEXT[order.status].status}">${NEXT[order.status].label}</button>`
                            : ''}
                          ${CANCELLABLE.includes(order.status) && ['waiter', 'cashier', 'admin'].includes(role())
                            ? `<button type="button" class="btn secondary small" data-advance="${order.id}" data-status="cancelled">Cancel</button>`
                            : ''}
                        </div>
                      </article>`,
                    )
                    .join('')
                : '<div class="empty">No orders yet for this session.</div>'
              : '<div class="empty">This table is free. Guests order by scanning its QR code.</div>'
          }
          ${billHtml}
          ${securityHtml}
          ${actions ? `<div class="actions">${actions}</div>` : ''}
        </div>
      </div>`;

    document.body.classList.add('tt-scroll-lock');
    $('m-close').addEventListener('click', closeModal);
    $('modal-backdrop').addEventListener('click', (e) => {
      if (e.target.id === 'modal-backdrop') closeModal();
    });
    bindAdvanceButtons($('modal-slot'));


    const openBtn = $('m-open-session');
    if (openBtn)
      openBtn.addEventListener('click', async () => {
        openBtn.disabled = true;
        try {
          const res = await staffApi(`/staff/tables/${table.id}/open-session`, { method: 'POST', body: '{}' });
          TT.toast(`Table ${table.label} open — PIN ${res.session.pin} guest ko bata do`);
          await refresh();
        } catch (err) { TT.toast(err.message, true); openBtn.disabled = false; }
      });
    const allowBtn = $('m-allow-device');
    if (allowBtn)
      allowBtn.addEventListener('click', async () => {
        allowBtn.disabled = true;
        try {
          await staffApi(`/staff/sessions/${table.session.id}/allow-device`, { method: 'POST', body: '{}' });
          TT.toast('Naya phone allow ho gaya — guest refresh karke order kare');
          await refresh();
        } catch (err) { TT.toast(err.message, true); allowBtn.disabled = false; }
      });
    const regenBtn = $('m-regen-pin');
    if (regenBtn)
      regenBtn.addEventListener('click', async () => {
        regenBtn.disabled = true;
        try {
          const res = await staffApi(`/staff/sessions/${table.session.id}/regenerate-pin`, { method: 'POST', body: '{}' });
          TT.toast(`Naya PIN ${res.session.pin} — purana band ho gaya`);
          await refresh();
        } catch (err) { TT.toast(err.message, true); regenBtn.disabled = false; }
      });
    const closeBtn = $('m-close-session');
    if (closeBtn)
      closeBtn.addEventListener('click', async () => {
        if (!confirm(`Table ${table.label} ka session band karein? Saare unpaid order cancel ho jayenge aur table free ho jayegi.`)) return;
        closeBtn.disabled = true;
        try {
          await staffApi(`/staff/sessions/${table.session.id}/close`, { method: 'POST', body: '{}' });
          TT.toast(`Table ${table.label} free ho gayi`);
          closeModal();
          await refresh();
        } catch (err) { TT.toast(err.message, true); closeBtn.disabled = false; }
      });

    const billBtn = $('m-bill');
    if (billBtn)
      billBtn.addEventListener('click', async () => {
        billBtn.disabled = true;
        try {
          await staffApi(`/staff/sessions/${table.session.id}/bill`, { method: 'POST', body: '{}' });
          TT.toast(`Bill generated for Table ${table.label}`);
          await refresh();
        } catch (err) {
          TT.toast(err.message, true);
          billBtn.disabled = false;
        }
      });

    $('modal-slot').querySelectorAll('[data-pay-method]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const method = btn.dataset.payMethod;
        btn.disabled = true;
        try {
          const utr = method === 'upi' ? ($('m-utr')?.value || '').trim() || null : null;
          const out = await staffApi(`/staff/bills/${table.bill.id}/pay`, {
            method: 'POST',
            body: JSON.stringify({ method, utr }),
          });
          TT.toast(`${method.toUpperCase()} payment recorded — Table ${table.label}`);
          closeModal();
          await refresh();
          showReceipt(out.bill, out.receipt, { autoPrint: Boolean(printing?.printAutoBill) });
        } catch (err) {
          TT.toast(err.message, true);
          btn.disabled = false;
        }
      }),
    );

    const splitBtn = $('m-split');
    if (splitBtn)
      splitBtn.addEventListener('click', async () => {
        const rupees = Number($('m-split-first')?.value || 0);
        if (!rupees || rupees <= 0) return TT.toast('Pehla hissa ₹ me daalo', true);
        splitBtn.disabled = true;
        try {
          await staffApi(`/staff/bills/${table.bill.id}/split`, {
            method: 'POST',
            body: JSON.stringify({ firstAmountPaise: Math.round(rupees * 100) }),
          });
          TT.toast('Bill 2 hisso me bant gaya — customer ko bhi hisse dikh rahe hain');
          await refresh();
        } catch (err) { TT.toast(err.message, true); splitBtn.disabled = false; }
      });
    $('modal-slot').querySelectorAll('[data-split-collect]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          const out = await staffApi(
            `/staff/bills/${table.bill.id}/splits/${btn.dataset.splitCollect}/collect`,
            { method: 'POST', body: JSON.stringify({ method: btn.dataset.method }) },
          );
          if (out.billPaid) {
            TT.toast(`Dono hisse mil gaye — Table ${table.label} bill paid ✓`);
            closeModal();
            await refresh();
            showReceipt(out.bill, null);
          } else {
            TT.toast('Ek hissa mil gaya — dusra baki hai');
            await refresh();
          }
        } catch (err) { TT.toast(err.message, true); btn.disabled = false; }
      }),
    );


    const transferBtn = $('m-transfer');
    if (transferBtn)
      transferBtn.addEventListener('click', () => {
        const free = tables.filter((t) => !t.session && t.id !== table.id && t.isActive !== false);
        if (!free.length) return TT.toast('Koi khali table nahi hai transfer ke liye', true);
        openModal({
          title: `Table ${table.label} se transfer karo`,
          bodyHtml: `<p class="muted small" style="margin:0 0 12px">Guest dusri table par gaya hai to poora order/bill wahi chala jayega.</p>
            <div class="field"><label for="transfer-to">Nayi table (khali wali)</label>
              <select id="transfer-to" name="toTableId">
                ${free.map((t) => `<option value="${t.id}">Table ${TT.esc(t.label)}${t.section ? ` · ${TT.esc(t.section)}` : ''}</option>`).join('')}
              </select></div>`,
          submitLabel: 'Transfer karo',
          onSubmit: async (form) => {
            await staffApi(`/staff/sessions/${table.session.id}/transfer`, {
              method: 'POST',
              body: JSON.stringify({ toTableId: form.get('toTableId') }),
            });
            TT.toast('Guest nayi table par transfer ho gaya');
            closeModal();
            await refresh();
          },
        });
      });

    const approvalFields = (extra = '') => `
      ${extra}
      <div class="field"><label for="ap-reason">Reason (mandatory)</label>
        <input id="ap-reason" name="reason" maxlength="200" required placeholder="Reason likho…" /></div>
      ${role() === 'admin' ? '<p class="muted small">Tum malik ho — PIN nahi chahiye, reason record hoga.</p>'
        : `<div class="field"><label for="ap-pin">Malik ka PIN (limit se zyada / void / NC par)</label>
             <input id="ap-pin" name="approverPin" inputmode="numeric" maxlength="4" pattern="[0-9]{4}" placeholder="• • • •" autocomplete="one-time-code" /></div>`}`;

    $('m-discount')?.addEventListener('click', () => {
      openModal({
        title: `Discount do — Bill ${table.bill.billNumber || ''}`,
        bodyHtml: approvalFields(`
          <p class="muted small" style="margin:0 0 12px">Bill subtotal ${TT.money(table.bill.subtotalPaise)}.
            Staff limit ke andar PIN nahi lagega, usse zyada par malik PIN lagega. Discount GST se pehle kat-ta hai.</p>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
            <div class="field"><label for="disc-percent">Discount %</label>
              <input id="disc-percent" name="percent" type="number" min="0" max="100" step="0.5" placeholder="10" /></div>
            <div class="field"><label for="disc-flat">Ya flat ₹</label>
              <input id="disc-flat" name="flat" type="number" min="0" step="1" placeholder="50" /></div>
          </div>`),
        submitLabel: 'Discount lagao',
        onSubmit: async (form) => {
          const percent = form.get('percent') ? Number(form.get('percent')) : null;
          const flat = form.get('flat') ? Math.round(Number(form.get('flat')) * 100) : null;
          if (percent == null && flat == null) throw new Error('Discount % ya flat ₹ — ek do');
          const out = await staffApi(`/staff/bills/${table.bill.id}/discount`, {
            method: 'POST',
            body: JSON.stringify({
              percent, flatPaise: flat,
              reason: String(form.get('reason') || '').trim(),
              approverPin: String(form.get('approverPin') || '') || undefined,
            }),
          });
          TT.toast(`Discount lag gaya — naya total ${TT.money(out.bill.totalPaise)}`);
          await refresh();
        },
      });
    });

    $('m-void')?.addEventListener('click', () => {
      openModal({
        title: `Bill void karo — ${table.bill.billNumber || ''}`,
        danger: true,
        bodyHtml: approvalFields(`
          <p class="muted small" style="margin:0 0 12px">Bill delete kabhi nahi hoga — void mark hoga, number sequence me rahega,
            Z report me naam + reason ke saath dikhega.</p>`),
        submitLabel: 'Bill void karo',
        onSubmit: async (form) => {
          await staffApi(`/staff/bills/${table.bill.id}/void`, {
            method: 'POST',
            body: JSON.stringify({
              reason: String(form.get('reason') || '').trim(),
              approverPin: String(form.get('approverPin') || '') || undefined,
            }),
          });
          TT.toast('Bill void ho gaya — table free hai');
          closeModal();
          await refresh();
        },
      });
    });

    $('m-nc')?.addEventListener('click', () => {
      openModal({
        title: `NC bill — ${table.bill.billNumber || ''}`,
        bodyHtml: approvalFields(`
          <p class="muted small" style="margin:0 0 12px">No-charge bill (staff khana / malik ke guest). Total ₹0 ho jayega,
            report me alag dikhega.</p>`),
        submitLabel: 'NC karo',
        onSubmit: async (form) => {
          const out = await staffApi(`/staff/bills/${table.bill.id}/nc`, {
            method: 'POST',
            body: JSON.stringify({
              reason: String(form.get('reason') || '').trim(),
              approverPin: String(form.get('approverPin') || '') || undefined,
            }),
          });
          TT.toast('NC bill ho gaya — table free hai');
          closeModal();
          await refresh();
          showReceipt(out.bill, null);
        },
      });
    });

    $('m-split-equal')?.addEventListener('click', async (e) => {
      const parts = Number($('m-split-parts')?.value || 0);
      if (!parts || parts < 2 || parts > 10) return TT.toast('Hisse 2 se 10 ke beech rakho', true);
      e.currentTarget.disabled = true;
      try {
        await staffApi(`/staff/bills/${table.bill.id}/split-equal`, {
          method: 'POST', body: JSON.stringify({ parts }),
        });
        TT.toast(`Bill ${parts} barabar hisso me bant gaya`);
        await refresh();
      } catch (err) { TT.toast(err.message, true); e.currentTarget.disabled = false; }
    });

    if ($('m-partial-state') && table.bill) {
      staffApi(`/staff/bills/${table.bill.id}/payments`).then((out) => {
        const el = $('m-partial-state');
        if (!el) return;
        el.innerHTML = out.payments.length
          ? out.payments.map((x) => `${TT.money(x.amountPaise)} ${TT.esc(x.method.toUpperCase())}`).join(' · ')
            + ` — bacha hua <strong>${TT.money(out.remainingPaise)}</strong>`
          : 'Abhi koi partial entry nahi hai.';
      }).catch(() => {});
    }
    $('m-partial')?.addEventListener('click', async (e) => {
      const rupees = Number($('m-partial-amount')?.value || 0);
      if (!rupees || rupees <= 0) return TT.toast('Partial amount ₹ me daalo', true);
      e.currentTarget.disabled = true;
      try {
        const out = await staffApi(`/staff/bills/${table.bill.id}/payments`, {
          method: 'POST',
          body: JSON.stringify({
            amountPaise: Math.round(rupees * 100),
            method: $('m-partial-method')?.value || 'cash',
          }),
        });
        if (out.billPaid) {
          TT.toast('Pura payment ho gaya — bill paid ✓');
          closeModal();
          await refresh();
          showReceipt(out.bill, null);
        } else {
          TT.toast(`Entry ho gayi — bacha hua ${TT.money(out.remainingPaise)}`);
          await refresh();
        }
      } catch (err) { TT.toast(err.message, true); e.currentTarget.disabled = false; }
    });

    bindClaimButtons($('modal-slot'));
    const receiptBtn = $('m-receipt');
    if (receiptBtn)
      receiptBtn.addEventListener('click', async () => {
        receiptBtn.disabled = true;
        try {
          const out = await staffApi(`/staff/bills/${table.bill.id}/receipt`);
          showReceipt(out.bill, out.receipt);
        } catch (err) {
          TT.toast(err.message, true);
        } finally {
          receiptBtn.disabled = false;
        }
      });

    const onlineBtn = $('m-pay-online');
    if (onlineBtn)
      onlineBtn.addEventListener('click', async () => {
        onlineBtn.disabled = true;
        try {
          const { razorpay } = await staffApi(`/staff/bills/${table.bill.id}/payment-order`, {
            method: 'POST',
            body: '{}',
          });
          await TT.openRazorpayCheckout(razorpay, `Table ${table.label} bill`);
          TT.toast('Payment submitted. It confirms automatically once verified.');
          scheduleRefresh();
        } catch (err) {
          TT.toast(
            err.code === 'PAYMENTS_NOT_CONFIGURED'
              ? 'Online payments are not configured on this server.'
              : err.message,
            true,
          );
        } finally {
          onlineBtn.disabled = false;
        }
      });
  }

  /* ---------------- day summary ---------------- */

  // Business date in IST (matches the API), not the browser's UTC date.
  const istToday = () =>
    new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
  let summaryDate = istToday();

  async function renderSummary() {
    $('view-slot').innerHTML = `
      ${dashHead('Day summary', 'Din bhar ka hisaab — revenue, GST, item-wise sales.')}
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px">
        <h2 class="section-title" style="margin:0">Report date</h2>
        <input type="date" id="summary-date" value="${summaryDate}"
          style="padding:8px 10px;border:1px solid var(--line);border-radius:9px;background:var(--surface)" />
        <button type="button" class="btn secondary small" id="summary-csv">⬇ CSV download</button>
        <button type="button" class="btn secondary small" id="summary-print">🖨 Print</button>
      </div>
      <div id="summary-body" style="margin-top:16px"><div class="skeleton">Loading…</div></div>
      <section class="card" style="padding:18px;margin-top:18px" id="reports-range">
        <h3 class="section-title" style="margin-top:0">📅 Date range sales report</h3>
        <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end">
          <div class="field" style="margin:0"><label for="range-from">From</label>
            <input type="date" id="range-from" value="${istToday().slice(0, 8)}01" /></div>
          <div class="field" style="margin:0"><label for="range-to">To</label>
            <input type="date" id="range-to" value="${istToday()}" /></div>
          <button type="button" class="btn" id="range-load">Report dekho</button>
          <button type="button" class="btn secondary" id="range-csv">⬇ Range CSV</button>
        </div>
        <div id="range-body" style="margin-top:14px"><p class="muted small">Date chun ke Report dekho dabao — total sale, method split aur cancel reasons aayenge.</p></div>
      </section>
      <section class="card" style="padding:18px;margin-top:18px" id="reports-full">
        <h3 class="section-title" style="margin-top:0">🧾 Item / Category / Payment / Discount-Void report</h3>
        <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end">
          <div class="field" style="margin:0"><label for="full-from">From</label>
            <input type="date" id="full-from" value="${istToday()}" /></div>
          <div class="field" style="margin:0"><label for="full-to">To</label>
            <input type="date" id="full-to" value="${istToday()}" /></div>
          <button type="button" class="btn" id="full-load">Report dekho</button>
        </div>
        <div id="full-body" style="margin-top:14px"><p class="muted small">Date chun ke Report dekho dabao.</p></div>
      </section>
      <section class="card" style="padding:18px;margin-top:18px" id="z-report">
        <h3 class="section-title" style="margin-top:0">🌙 Day-close Z report</h3>
        <div id="z-body"><div class="skeleton">Z report load ho raha hai…</div></div>
      </section>`;
    const loadFull = async () => {
      const from = $('full-from').value; const to = $('full-to').value;
      $('full-body').innerHTML = '<div class="skeleton">Loading…</div>';
      try {
        const r = await staffApi(`/staff/reports/full?from=${from}&to=${to}`);
        const payRows = Object.entries(r.payments).map(([method, v]) =>
          `<tr><td>${TT.esc(method.toUpperCase())}</td><td class="r num">${v.count}</td><td class="r num">${TT.money(v.amountPaise)}</td></tr>`).join('');
        $('full-body').innerHTML = `
          <div class="stat-grid">
            <div class="card stat-card stat-green"><div class="value num">${TT.money(r.totals.revenuePaise)}</div><div class="label">Revenue · ${r.totals.billsPaid} bill</div></div>
            <div class="card stat-card"><div class="value num">${TT.money(r.totals.discountPaise)}</div><div class="label">Discount diya</div></div>
            <div class="card stat-card"><div class="value num">${r.totals.voidBills} / ${r.totals.ncBills}</div><div class="label">Void / NC bill</div></div>
            <div class="card stat-card"><div class="value num">${TT.money(r.totals.serviceChargePaise)}</div><div class="label">Service charge (guest ne chuna)</div></div>
          </div>
          <h4 style="margin:16px 0 8px">Item-wise sales</h4>
          ${r.items.length ? `<div class="table-scroll"><table class="data"><thead><tr><th>Item</th><th>Category</th><th class="r">Qty</th><th class="r">Revenue</th></tr></thead>
            <tbody>${r.items.map((i) => `<tr><td data-i18n-skip>${TT.esc(i.name)}</td><td>${TT.esc(i.category)}</td>
              <td class="r num">${i.quantity}</td><td class="r num">${TT.money(i.revenuePaise)}</td></tr>`).join('')}</tbody></table></div>`
            : '<div class="empty">Is range me koi sale nahi.</div>'}
          <h4 style="margin:16px 0 8px">Category-wise sales</h4>
          ${r.categories.length ? `<div class="table-scroll"><table class="data"><thead><tr><th>Category</th><th class="r">Qty</th><th class="r">Revenue</th></tr></thead>
            <tbody>${r.categories.map((c) => `<tr><td>${TT.esc(c.category)}</td><td class="r num">${c.quantity}</td>
              <td class="r num">${TT.money(c.revenuePaise)}</td></tr>`).join('')}</tbody></table></div>` : ''}
          <h4 style="margin:16px 0 8px">Payment-wise sales</h4>
          <div class="table-scroll"><table class="data"><thead><tr><th>Method</th><th class="r">Entries</th><th class="r">Amount</th></tr></thead>
            <tbody>${payRows}</tbody></table></div>
          <h4 style="margin:16px 0 8px">Discount / Void / NC / Cancel / Reprint (${r.exceptions.length})</h4>
          ${r.exceptions.length ? `<div class="table-scroll"><table class="data"><thead><tr><th>Type</th><th>Bill</th><th>Reason</th><th>Kisne</th><th class="r">Amount</th></tr></thead>
            <tbody>${r.exceptions.map((x) => `<tr><td>${TT.esc(x.kind)}</td><td>${TT.esc(x.billNumber || '—')}</td>
              <td><strong>${TT.esc(x.reason || '—')}</strong></td><td data-i18n-skip>${TT.esc(x.by || '—')}${x.approvedBy ? ` · approve: ${TT.esc(x.approvedBy)}` : ''}</td>
              <td class="r num">${x.amountPaise != null ? TT.money(x.amountPaise) : '—'}</td></tr>`).join('')}</tbody></table></div>`
            : '<div class="empty">Koi exception nahi — saaf din 🎉</div>'}`;
      } catch (err) { $('full-body').innerHTML = `<div class="empty">${TT.esc(err.message)}</div>`; }
    };
    $('full-load')?.addEventListener('click', loadFull);
    loadFull();
    (async () => {
      const zBody = $('z-body');
      if (!zBody) return;
      try {
        const z = await staffApi(`/staff/reports/z?date=${summaryDate}`);
        const closed = z.close;
        zBody.innerHTML = `
          <div class="stat-grid">
            <div class="card stat-card stat-green"><div class="value num">${TT.money(z.summary.revenuePaise)}</div><div class="label">Aaj ki sale · ${z.summary.billsPaid} bill</div></div>
            <div class="card stat-card"><div class="value num">${TT.money(z.payments.cash.amountPaise)}</div><div class="label">Cash collection</div></div>
            <div class="card stat-card"><div class="value num">${TT.money(z.payments.upi.amountPaise)}</div><div class="label">UPI collection</div></div>
            <div class="card stat-card stat-orange"><div class="value num">${TT.money(z.expectedCashPaise)}</div><div class="label">Drawer me expected cash</div></div>
          </div>
          <h4 style="margin:16px 0 8px">Exception list (${z.exceptions.length}) — naam + reason ke saath</h4>
          ${z.exceptions.length ? `<div class="table-scroll"><table class="data"><thead><tr><th>Type</th><th>Bill</th><th>Reason</th><th>Kisne</th><th class="r">Amount</th></tr></thead>
            <tbody>${z.exceptions.map((x) => `<tr><td>${TT.esc(x.kind)}</td><td>${TT.esc(x.billNumber || '—')}</td>
              <td><strong>${TT.esc(x.reason || '—')}</strong></td><td data-i18n-skip>${TT.esc(x.by || '—')}</td>
              <td class="r num">${x.amountPaise != null ? TT.money(x.amountPaise) : '—'}</td></tr>`).join('')}</tbody></table></div>`
            : '<div class="empty">Aaj koi void/discount/reprint nahi — saaf din 🎉</div>'}
          ${closed
            ? `<div class="join-flag" style="margin-top:14px">🌙 ${TT.esc(closed.date)} ka din band hai — expected cash ${TT.money(closed.expectedCashPaise)},
                 counted ${TT.money(closed.countedCashPaise)}, farak <strong>${TT.money(closed.variancePaise)}</strong>.
                 Us din ke bill ab edit nahi honge.</div>`
            : role() === 'admin'
              ? `<form id="day-close-form" style="margin-top:16px">
                   <div class="field"><label for="counted-cash">Drawer ka cash gino aur daalo (₹)</label>
                     <input id="counted-cash" type="number" min="0" step="1" required placeholder="Gina hua cash" /></div>
                   <p class="muted small">Din band karne par Z report save hoga aur us din ke bill lock ho jayenge (edit nahi honge). Ye wapas nahi hoga.</p>
                   <button class="btn block" type="submit">Din band karo (Z report)</button>
                 </form>`
              : '<p class="muted small" style="margin-top:12px">Din band (Z report) sirf malik karta hai.</p>'}`;
        $('day-close-form')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          const counted = Number($('counted-cash').value || 0);
          if (!confirm(`Din band karein? Expected cash ${TT.money(z.expectedCashPaise)}, tumne gina ₹${counted}. Farak Z report me record hoga aur din lock ho jayega.`)) return;
          try {
            const out = await staffApi('/staff/day-close', {
              method: 'POST',
              body: JSON.stringify({ date: summaryDate, countedCashPaise: Math.round(counted * 100) }),
            });
            TT.toast(`Din band ho gaya — cash farak ${TT.money(out.close.variancePaise)}`);
            renderSummary();
          } catch (err) { TT.toast(err.message, true); }
        });
      } catch (err) {
        zBody.innerHTML = `<div class="empty">${TT.esc(err.message)}</div>`;
      }
    })();
    let rangeData = null;
    const loadRange = async () => {
      const from = $('range-from').value; const to = $('range-to').value;
      $('range-body').innerHTML = '<div class="skeleton">Loading…</div>';
      try {
        rangeData = await staffApi(`/staff/reports/sales?from=${from}&to=${to}`);
        const t = rangeData.totals;
        $('range-body').innerHTML = `
          <div class="stat-grid">
            <div class="card stat-card stat-green"><div class="value num">${TT.money(t.revenuePaise)}</div><div class="label">Total sale · ${t.billsPaid} bill</div></div>
            <div class="card stat-card stat-orange"><div class="value num">${t.ordersPlaced}</div><div class="label">Orders</div></div>
            <div class="card stat-card"><div class="value num">${TT.money(t.upiPaise)} / ${TT.money(t.cashPaise)} / ${TT.money(t.cardPaise)}</div><div class="label">UPI / Cash / Card</div></div>
            <div class="card stat-card"><div class="value num">${TT.money(t.gstPaise)}</div><div class="label">GST collected</div></div>
          </div>
          ${rangeData.cancelledOrders.length ? `<h4 style="margin:14px 0 8px">Cancel hue order (${rangeData.cancelledOrders.length})</h4>
            <div class="table-scroll"><table class="data"><thead><tr><th>Date</th><th>Items</th><th>Reason</th><th class="r">Amount</th></tr></thead>
            <tbody>${rangeData.cancelledOrders.map((o) => `<tr><td>${TT.esc(o.date)}</td><td>${TT.esc(o.itemsLabel)}</td>
              <td><strong>${TT.esc(o.reason || '—')}</strong></td><td class="r num">${TT.money(o.totalPaise)}</td></tr>`).join('')}</tbody></table></div>`
            : '<p class="muted small">Is range me koi order cancel nahi hua. 🎉</p>'}
          <h4 style="margin:14px 0 8px">Reprint report (${rangeData.reprints?.count ?? 0})</h4>
          ${(rangeData.reprints?.count ?? 0)
            ? `<p class="muted small">Bill reprint: <strong>${rangeData.reprints.billCount}</strong> · KOT reprint: <strong>${rangeData.reprints.kotCount}</strong> — ${rangeData.reprints.reasons.map((r) => `${TT.esc(r.reason)} (${r.count})`).join(' · ')}</p>`
            : '<p class="muted small">Is range me koi reprint nahi hua. 🎉</p>'}`;
      } catch (err) { $('range-body').innerHTML = `<div class="empty">${TT.esc(err.message)}</div>`; }
    };
    $('range-load').addEventListener('click', loadRange);
    $('range-csv').addEventListener('click', async () => {
      if (!rangeData) await loadRange();
      if (!rangeData) return;
      const rows = [['Date', 'Sale (Rs)', 'Bills', 'Orders'],
        ...rangeData.daily.map((d) => [d.date, d.revenuePaise / 100, d.billsPaid, d.ordersPlaced]),
        [], ['Cancelled date', 'Items', 'Reason', 'Amount (Rs)'],
        ...rangeData.cancelledOrders.map((o) => [o.date, o.itemsLabel, o.reason || '', o.totalPaise / 100])];
      const csv = rows.map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
      a.download = `tableturn-sales-${rangeData.from}-${rangeData.to}.csv`;
      a.click(); URL.revokeObjectURL(a.href);
    });
    $('summary-date').addEventListener('change', (e) => {
      summaryDate = e.target.value;
      renderSummary();
    });
    try {
      const { summary } = await staffApi(`/staff/reports/day-summary?date=${summaryDate}`);
      $('summary-print')?.addEventListener('click', () => window.print());
      $('summary-csv')?.addEventListener('click', () => {
        const rows = [
          ['TableTurn day summary', summary.date],
          ['Revenue (Rs)', summary.revenuePaise / 100], ['Bills paid', summary.billsPaid],
          ['Orders placed', summary.ordersPlaced], ['Cash (Rs)', summary.cashPaise / 100],
          ['UPI (Rs)', (summary.upiPaise || 0) / 100], ['Card (Rs)', (summary.cardPaise || 0) / 100],
          ['GST (Rs)', (summary.cgstPaise + summary.sgstPaise) / 100], [],
          ['Item', 'Qty', 'Revenue (Rs)'],
          ...summary.items.map((i) => [i.name, i.quantity, i.revenuePaise / 100]), [],
          ['Cancelled items', 'Reason', 'By', 'Amount (Rs)'],
          ...(summary.cancelledOrders || []).map((o) => [o.itemsLabel, o.reason || '', o.cancelledBy || '', o.totalPaise / 100]), [],
          ['Reprints', summary.reprints?.count ?? 0, 'Bill', summary.reprints?.billCount ?? 0, 'KOT', summary.reprints?.kotCount ?? 0],
          ...(summary.reprints?.reasons || []).map((r) => ['Reprint reason', r.reason, r.count]),
        ];
        const csv = rows.map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
        a.download = `tableturn-summary-${summary.date}.csv`;
        a.click();
        URL.revokeObjectURL(a.href);
      });
      const body = $('summary-body');
      if (!body) return;
      const maxHourRevenue = Math.max(1, ...summary.hourly.map((h) => h.revenuePaise));
      const hourLabel = (h) => {
        const suffix = h < 12 ? 'am' : 'pm';
        const hr = h % 12 === 0 ? 12 : h % 12;
        return `${hr}${suffix}`;
      };
      const splitTotalPaise = summary.cashPaise + summary.onlinePaise +
        (summary.upiPaise || 0) + (summary.cardPaise || 0);
      const splitBills = summary.cashBills + summary.onlineBills +
        (summary.upiBills || 0) + (summary.cardBills || 0);
      const reconciles = splitTotalPaise === summary.revenuePaise &&
        splitBills === summary.billsPaid &&
        summary.subtotalPaise + summary.cgstPaise + summary.sgstPaise === summary.revenuePaise;
      body.innerHTML = `
        <div class="stat-grid">
          <div class="card stat-card"><div class="value num">${TT.money(summary.revenuePaise)}</div>
            <div class="label">Revenue collected (incl. GST)</div></div>
          <div class="card stat-card"><div class="value num">${summary.billsPaid}</div>
            <div class="label">Bills paid</div></div>
          <div class="card stat-card"><div class="value num">${summary.ordersPlaced}</div>
            <div class="label">Orders placed</div></div>
          <div class="card stat-card"><div class="value num">${TT.money(summary.avgBillPaise)}</div>
            <div class="label">Average bill</div></div>
          <div class="card stat-card"><div class="value num">${TT.money(summary.cashPaise)}</div>
            <div class="label">Cash · ${summary.cashBills} bill${summary.cashBills === 1 ? '' : 's'}</div></div>
          <div class="card stat-card"><div class="value num">${TT.money(summary.onlinePaise)}</div>
            <div class="label">Online · ${summary.onlineBills} bill${summary.onlineBills === 1 ? '' : 's'}</div></div>
          <div class="card stat-card"><div class="value num">${TT.money(summary.upiPaise || 0)}</div>
            <div class="label">UPI · ${summary.upiBills || 0} bill${summary.upiBills === 1 ? '' : 's'}</div></div>
          <div class="card stat-card"><div class="value num">${TT.money(summary.cardPaise || 0)}</div>
            <div class="label">Card · ${summary.cardBills || 0} bill${summary.cardBills === 1 ? '' : 's'}</div></div>
          <div class="card stat-card"><div class="value num">${TT.money(summary.cgstPaise + summary.sgstPaise)}</div>
            <div class="label">GST collected (CGST ${TT.money(summary.cgstPaise)} + SGST ${TT.money(summary.sgstPaise)})</div></div>
          <div class="card stat-card"><div class="value num">${TT.money(summary.subtotalPaise)}</div>
            <div class="label">Subtotal before GST</div></div>
        </div>
        <section class="card" style="padding:18px;margin-bottom:18px">
          <h3 class="section-title">Payment method split</h3>
          <div class="table-scroll"><table class="data"><thead><tr><th>Method</th><th class="r">Bills</th><th class="r">Amount</th></tr></thead>
            <tbody>
              <tr><td>UPI</td><td class="r num">${summary.upiBills || 0}</td><td class="r num">${TT.money(summary.upiPaise || 0)}</td></tr>
              <tr><td>Cash</td><td class="r num">${summary.cashBills}</td><td class="r num">${TT.money(summary.cashPaise)}</td></tr>
              <tr><td>Card</td><td class="r num">${summary.cardBills || 0}</td><td class="r num">${TT.money(summary.cardPaise || 0)}</td></tr>
              <tr><td>Online</td><td class="r num">${summary.onlineBills}</td><td class="r num">${TT.money(summary.onlinePaise)}</td></tr>
              <tr><td><strong>Total</strong></td><td class="r num"><strong>${splitBills}</strong></td><td class="r num"><strong>${TT.money(splitTotalPaise)}</strong></td></tr>
            </tbody></table></div>
          <p class="muted small" style="margin:12px 0 0">${reconciles
            ? 'Total check: UPI + Cash + Card + Online = Revenue ✓'
            : 'Total check: split revenue se match nahi kar raha — bills dobara check karo.'}</p>
        </section>
        <section class="card" style="padding:18px;margin-bottom:18px">
          <h3 class="section-title">Revenue by hour (IST)</h3>
          <div class="hourly-chart" role="img" aria-label="Hourly revenue chart">
            ${summary.hourly
              .map(
                (h) => `<div class="hour-col" title="${hourLabel(h.hour)}: ${TT.money(h.revenuePaise)} · ${h.orders} orders">
                  <div class="hour-bar" style="height:${Math.max(2, Math.round((h.revenuePaise / maxHourRevenue) * 100))}%"></div>
                  <div class="hour-label">${h.hour % 3 === 0 ? hourLabel(h.hour) : ''}</div>
                </div>`,
              )
              .join('')}
          </div>
        </section>
        <section class="card" style="padding:18px">
          <h3 class="section-title">Item-wise sales</h3>
          ${
            summary.items.length
              ? `<table class="data"><thead><tr><th>Item</th><th class="r">Qty</th><th class="r">Revenue</th></tr></thead>
                 <tbody>${summary.items
                   .map(
                     (i) => `<tr><td>${TT.esc(i.name)}</td><td class="r num">${i.quantity}</td>
                       <td class="r num">${TT.money(i.revenuePaise)}</td></tr>`,
                   )
                   .join('')}</tbody></table>`
              : '<div class="empty">No orders on this date yet.</div>'
          }
          <p class="muted small" style="margin:12px 0 0">Business day runs midnight to midnight IST (Asia/Kolkata).</p>
        </section>
        <section class="card" style="padding:18px;margin-top:18px">
          <h3 class="section-title">Reprint report (${summary.reprints?.count ?? 0})</h3>
          ${(summary.reprints?.count ?? 0)
            ? `<p class="muted small">Bill reprint: <strong>${summary.reprints.billCount}</strong> · KOT reprint: <strong>${summary.reprints.kotCount}</strong></p>
               <div class="table-scroll"><table class="data"><thead><tr><th>Reason</th><th class="r">Kitni baar</th></tr></thead>
               <tbody>${summary.reprints.reasons.map((r) => `<tr><td>${TT.esc(r.reason)}</td><td class="r num">${r.count}</td></tr>`).join('')}</tbody></table></div>`
            : '<div class="empty">Is din koi reprint nahi hua. 🎉</div>'}
        </section>
        <section class="card" style="padding:18px;margin-top:18px">
          <h3 class="section-title">Cancel hue order (${(summary.cancelledOrders || []).length})</h3>
          ${(summary.cancelledOrders || []).length
            ? `<div class="table-scroll"><table class="data"><thead><tr><th>Items</th><th>Reason</th><th>Cancel kiya</th><th class="r">Amount</th></tr></thead>
               <tbody>${summary.cancelledOrders.map((o) => `<tr><td>${TT.esc(o.itemsLabel)}</td>
                 <td><strong>${TT.esc(o.reason || '—')}</strong></td><td data-i18n-skip>${TT.esc(o.cancelledBy || '—')}</td>
                 <td class="r num">${TT.money(o.totalPaise)}</td></tr>`).join('')}</tbody></table></div>`
            : '<div class="empty">Is din koi order cancel nahi hua. 🎉</div>'}
        </section>`;
    } catch (err) {
      const body = $('summary-body');
      if (body) body.innerHTML = `<div class="empty">${TT.esc(err.message)}</div>`;
    }
  }

  /* ---------------- admin ---------------- */

  async function renderAdmin() {
    $('view-slot').innerHTML = '<div class="skeleton">Loading admin…</div>';
    let payment = { upiId: null, acceptUpi: false, acceptCash: true, acceptCard: true };
    let profile = { name: restaurantName, gstRateBps: 500 };
    let subscription = null;
    let sms = null;
    let members = [];
    let selfId = null;
    let sales7 = null; let salesMonth = null;
    let billingSettings = null; let auditEntries = [];
    const istD = (off) => new Date(Date.now() + 5.5 * 3600e3 - off * 86400e3).toISOString().slice(0, 10);
    try {
      const [menuRes, payRes, subRes, smsRes, profileRes, membersRes, s7, sM, printRes, billingRes, auditRes] = await Promise.all([
        staffApi('/staff/menu'),
        staffApi('/staff/settings/payment'),
        staffApi('/staff/settings/subscription'),
        staffApi('/staff/settings/payment-sms'),
        staffApi('/staff/settings/restaurant'),
        staffApi('/staff/members'),
        staffApi(`/staff/reports/sales?from=${istD(6)}&to=${istD(0)}`).catch(() => null),
        staffApi(`/staff/reports/sales?from=${istD(0).slice(0, 8)}01&to=${istD(0)}`).catch(() => null),
        staffApi('/staff/settings/printing').catch(() => null),
        staffApi('/staff/settings/billing').catch(() => null),
        staffApi('/staff/audit-log?limit=100').catch(() => null),
      ]);
      billingSettings = billingRes?.billing || null;
      auditEntries = auditRes?.entries || [];
      if (printRes?.printing) printing = printRes.printing;
      sales7 = s7; salesMonth = sM;
      profile = profileRes.restaurant;
      menu = menuRes.menu;
      payment = payRes.payment;
      subscription = subRes.subscription;
      sms = smsRes.sms;
      members = membersRes.members || [];
      selfId = membersRes.selfId;
    } catch (err) {
      $('view-slot').innerHTML = `<div class="empty">${TT.esc(err.message)}</div>`;
      return;
    }
    if (view !== 'admin') return;

    $('view-slot').innerHTML = `
      ${dashHead('Admin — Restaurant Malik', 'UPI QR setting sabse upar hai. Menu, tables, staff sab yahin se badlo.')}
      ${sales7 ? (() => {
        const today = sales7.daily[sales7.daily.length - 1] || { revenuePaise: 0, ordersPlaced: 0, billsPaid: 0 };
        const maxRev = Math.max(1, ...sales7.daily.map((d) => d.revenuePaise));
        const occupied = tables.filter((t) => t.session).length;
        const pending = orders.filter((o) => ['placed', 'accepted', 'preparing', 'ready'].includes(o.status)).length;
        return `<section class="card" style="padding:18px;margin-bottom:18px" id="malik-overview">
          <h3 class="section-title" style="margin-top:0">📊 Malik Overview — aaj ka haal</h3>
          <div class="stat-grid">
            <div class="card stat-card stat-green"><div class="value num">${TT.money(today.revenuePaise)}</div><div class="label">Aaj ki sale · ${today.billsPaid} bill</div></div>
            <div class="card stat-card stat-orange"><div class="value num">${today.ordersPlaced}</div><div class="label">Aaj ke orders</div></div>
            <div class="card stat-card stat-violet"><div class="value num">${salesMonth ? TT.money(salesMonth.totals.revenuePaise) : '—'}</div><div class="label">Is mahine ki sale</div></div>
            <div class="card stat-card stat-teal"><div class="value num">${occupied}/${tables.length}</div><div class="label">Occupied tables · ${pending} pending order</div></div>
            <div class="card stat-card"><div class="value num">${paymentClaims.length}</div><div class="label">Payment claims waiting</div></div>
            <div class="card stat-card"><div class="value num">${TT.money(sales7.totals.upiPaise)} / ${TT.money(sales7.totals.cashPaise)} / ${TT.money(sales7.totals.cardPaise)}</div><div class="label">7 din UPI / Cash / Card</div></div>
          </div>
          <h4 style="margin:16px 0 8px">Pichhle 7 din ki sale</h4>
          <div class="hourly-chart" role="img" aria-label="7 day sales chart">
            ${sales7.daily.map((d) => `<div class="hour-col" title="${d.date}: ${TT.money(d.revenuePaise)}">
              <div class="hour-bar" style="height:${Math.max(2, Math.round((d.revenuePaise / maxRev) * 100))}%"></div>
              <div class="hour-label">${d.date.slice(8)}</div></div>`).join('')}
          </div>
          ${sales7.topItems.length ? `<h4 style="margin:16px 0 8px">Top selling items (7 din)</h4>
            <div>${sales7.topItems.map((i) => `<div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px dashed #e5d9c6"><span data-i18n-skip>${TT.esc(i.name)}</span><strong>${i.quantity} × · ${TT.money(i.revenuePaise)}</strong></div>`).join('')}</div>`
            : '<p class="muted small">Abhi sale nahi hui — pehla order aate hi yahan dikhega.</p>'}
          ${subscription ? `<p class="muted small" style="margin:14px 0 0">Subscription: <strong>${TT.esc(subscription.status)}</strong>${subscription.renewalDate ? ` · due ${TT.esc(subscription.renewalDate)}` : ''} — <a href="#admin-subscription" data-admin-jump="admin-subscription">detail dekho</a></p>` : ''}
        </section>`;
      })() : ''}
      ${(!payment.upiId || !menu.length || !tables.length) ? `<div class="setup-checklist" id="setup-checklist">
        <h3>⚠️ Setup baki hai — pehle ye 3 kaam karo</h3>
        <ol>
          <li>${payment.upiId ? '<span class="setup-done">✓ UPI ID set hai</span>' : '<a href="#admin-payment" data-admin-jump="admin-payment">1) UPI ID dalo — Payment / UPI QR setting</a>'}${payment.upiId ? '' : ' (bina iske customer ko UPI QR nahi dikhega)'}</li>
          <li>${menu.length ? '<span class="setup-done">✓ Menu ready hai</span>' : '<a href="#admin-menu" data-admin-jump="admin-menu">2) Menu check karo / item add karo</a>'}</li>
          <li>${tables.length ? '<span class="setup-done">✓ Tables ready hain — QR print karke chipkao</span>' : '<a href="#admin-tables" data-admin-jump="admin-tables">3) Table banao aur QR print karo</a>'}</li>
        </ol>
      </div>` : `<div class="setup-checklist" style="border-color:#86efac;background:#f0fdf4"><h3>✓ Setup complete hai</h3><p class="muted small" style="margin:4px 0 0">UPI QR, menu aur tables — teeno ready hain.</p></div>`}
      <nav class="admin-chips" aria-label="Admin sections">
        <a class="admin-chip" href="#admin-payment" data-admin-jump="admin-payment">💳 Payment / UPI QR</a>
        <a class="admin-chip" href="#admin-menu" data-admin-jump="admin-menu">🍽️ Menu</a>
        <a class="admin-chip" href="#admin-tables" data-admin-jump="admin-tables">▦ Tables &amp; QR</a>
        <a class="admin-chip" href="#admin-staff" data-admin-jump="admin-staff">👥 Staff</a>
        <a class="admin-chip" href="#admin-sms" data-admin-jump="admin-sms">📩 SMS Auto</a>
        <a class="admin-chip" href="#admin-printing" data-admin-jump="admin-printing">🖨️ Printing</a>
        <a class="admin-chip" href="#admin-subscription" data-admin-jump="admin-subscription">⭐ Subscription</a>
        <a class="admin-chip" href="#admin-restaurant" data-admin-jump="admin-restaurant">🏪 Restaurant</a>
        <a class="admin-chip" href="#admin-billing" data-admin-jump="admin-billing">🧾 Billing / GST</a>
        <a class="admin-chip" href="#admin-audit" data-admin-jump="admin-audit">📜 Audit log</a>
      </nav>
      <div class="two-col">
        <section>
          <div class="card security-box payment-hero" id="admin-payment" style="margin-bottom:18px">
            <h3>💳 Payment / UPI QR Settings</h3>
            <p class="muted small">Bill ready hone par customer ko yahi methods dikhenge.
            UPI ID daal ke UPI on karo to customer ke phone par exact amount wala QR aayega —
            paisa seedha tumhare UPI par. Ye sirf restaurant admin badal sakta hai.</p>
            <form id="payment-settings">
              <div class="field">
                <label for="pay-upi-id">Apni UPI ID</label>
                <input id="pay-upi-id" maxlength="120" placeholder="naam@okhdfcbank" autocomplete="off"
                  value="${TT.esc(payment.upiId || '')}" />
                <div class="muted small">PhonePe/GPay/Paytm me jo UPI ID dikhti hai wahi daalo. Khali chhoda to QR nahi dikhega.</div>
              </div>
              <label class="switch-row">
                <span>UPI QR ${payment.acceptUpi ? '· ON' : '· OFF'}</span>
                <label class="switch"><input type="checkbox" id="pay-accept-upi" ${payment.acceptUpi ? 'checked' : ''} /><span class="track"></span></label>
              </label>
              <label class="switch-row">
                <span>Cash (counter) ${payment.acceptCash ? '· ON' : '· OFF'}</span>
                <label class="switch"><input type="checkbox" id="pay-accept-cash" ${payment.acceptCash ? 'checked' : ''} /><span class="track"></span></label>
              </label>
              <label class="switch-row">
                <span>Card (counter) ${payment.acceptCard ? '· ON' : '· OFF'}</span>
                <label class="switch"><input type="checkbox" id="pay-accept-card" ${payment.acceptCard ? 'checked' : ''} /><span class="track"></span></label>
              </label>
              <button class="btn block" type="submit" style="margin-top:12px">Payment / UPI QR save karo</button>
            </form>
          </div>
          <div class="card security-box" id="admin-restaurant" style="margin-bottom:18px">
            <h3>Restaurant open / closed</h3>
            <p class="muted small">Band karne par customer QR par band hone ka message dikhega aur naya order nahi hoga.
            Chal rahi table ka bill, payment aur receipt normal chalega. Staff login bhi chalta rahega.</p>
            <label class="switch-row">
              <span class="open-state ${restaurantOpen ? '' : 'closed'}"><span class="dot"></span>${restaurantOpen ? 'Restaurant open hai' : 'Restaurant band hai'}</span>
              <label class="switch"><input type="checkbox" id="open-toggle" ${restaurantOpen ? 'checked' : ''} /><span class="track"></span></label>
            </label>
            <form id="timing-form" style="margin-top:14px">
              <div class="field" style="margin:0">
                <label for="timing-note">Timing note (customer ko dikhega)</label>
                <input id="timing-note" maxlength="80" placeholder="11 AM – 11 PM" autocomplete="off"
                  value="${TT.esc(openingHoursNote || '')}" />
                <div class="muted small">Khali chhoda to timing nahi dikhegi. Jaise: 11 AM – 11 PM, Sunday band.</div>
              </div>
              <button class="btn block" type="submit" style="margin-top:12px">Timing save karo</button>
            </form>
          </div>
          <div class="card security-box" style="margin-bottom:18px">
            <h3>Restaurant naam + GST</h3>
            <p class="muted small">Naam bill/receipt par chapega. GST rate bill me CGST+SGST aadha-aadha judta hai — jo rate lagu hai wahi rakho.</p>
            <form id="restaurant-profile">
              <div class="field"><label for="rest-name">Restaurant ka naam</label>
                <input id="rest-name" maxlength="80" required value="${TT.esc(profile.name)}" /></div>
              <div class="field"><label for="rest-gst">GST rate (%)</label>
                <input id="rest-gst" type="number" min="0" max="28" step="0.01" required value="${(profile.gstRateBps / 100).toFixed(2)}" /></div>
              <button class="btn block" type="submit" style="margin-top:12px">Naam + GST save karo</button>
            </form>
          </div>
          <div class="card security-box" id="admin-billing" style="margin-bottom:18px">
            <h3>🧾 Billing settings — GST / FSSAI / discount / service charge</h3>
            <p class="muted small">GSTIN + FSSAI bill par chapte hain. Service charge default OFF hai —
              ON karne par bhi guest khud choose kare tabhi lagega, auto kabhi nahi (CCPA rule).</p>
            <form id="billing-settings">
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
                <div class="field"><label for="bill-fssai">FSSAI number (14 digit)</label>
                  <input id="bill-fssai" maxlength="20" inputmode="numeric" placeholder="Licence number"
                    value="${TT.esc(billingSettings?.fssai || '')}" /></div>
                <div class="field"><label for="bill-packaging">Packaging charge ₹ (takeaway/counter)</label>
                  <input id="bill-packaging" type="number" min="0" step="1"
                    value="${billingSettings ? Math.round(billingSettings.packagingChargePaise / 100) : 0}" /></div>
                <div class="field"><label for="bill-discount-limit">Staff discount limit % (bina malik PIN)</label>
                  <input id="bill-discount-limit" type="number" min="0" max="100" step="1"
                    value="${billingSettings?.discountStaffLimitPercent ?? 10}" /></div>
              </div>
              <label class="switch-row"><span>Bill total round-off (nearest ₹)</span>
                <label class="switch"><input type="checkbox" id="bill-roundoff" ${billingSettings?.roundOffEnabled ? 'checked' : ''} /><span class="track"></span></label></label>
              <label class="switch-row"><span>Guest ko service charge choose karne do (voluntary)</span>
                <label class="switch"><input type="checkbox" id="bill-service" ${billingSettings?.serviceChargeEnabled ? 'checked' : ''} /><span class="track"></span></label></label>
              <button class="btn block" type="submit" style="margin-top:12px">Billing settings save karo</button>
            </form>
            <h4 style="margin:18px 0 6px">Apna malik PIN</h4>
            <p class="muted small">Discount limit se zyada, void, refund aur NC par yahi PIN lagega.
              Staff PIN login ke liye bhi yahi chalega.</p>
            <form id="my-pin-form" style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end">
              <div class="field" style="margin:0"><label for="my-pin">4-digit PIN</label>
                <input id="my-pin" inputmode="numeric" maxlength="4" pattern="[0-9]{4}" placeholder="• • • •" /></div>
              <div class="field" style="margin:0"><label for="my-name">Display naam</label>
                <input id="my-name" maxlength="60" placeholder="Malik" value="${TT.esc(session.staff.displayName || '')}" /></div>
              <button class="btn secondary" type="submit">PIN save karo</button>
            </form>
          </div>
          <div class="card security-box" id="admin-audit" style="margin-bottom:18px">
            <h3>📜 Audit log — kisne kya kiya</h3>
            <p class="muted small">Cancel, discount, void, reprint, settings — sab record hota hai, edit/delete nahi hota. Sirf malik dekhta hai.</p>
            ${auditEntries.length ? `<div class="table-scroll" style="max-height:360px;overflow:auto"><table class="data">
              <thead><tr><th>Time</th><th>Kaam</th><th>Kisne</th><th>Detail / Reason</th></tr></thead>
              <tbody>${auditEntries.map((x) => `<tr>
                <td class="num">${istTime(x.createdAt)}</td>
                <td><strong>${TT.esc(x.action)}</strong></td>
                <td data-i18n-skip>${TT.esc(x.actorEmail || x.actorRole || '—')}</td>
                <td>${TT.esc(x.details || '')}${x.reason ? ` · <em>${TT.esc(x.reason)}</em>` : ''}</td>
              </tr>`).join('')}</tbody></table></div>`
              : '<div class="empty">Abhi koi audit entry nahi hai.</div>'}
          </div>
          <div class="card security-box" style="margin-bottom:18px">
            <h3>Dubara order confirmation + Table PIN</h3>
            <p class="muted small">Table par pehle se order chal raha ho aur dusra phone order kare to kya ho?
              <strong>Staff confirmation</strong> (default) me table block nahi hoti — customer wait karta hai,
              staff Floor card par Allow/Reject karta hai. Bill pending par order bill clear tak hold rehta hai.</p>
            <div class="field"><label for="session-confirm-mode">Dubara order mode</label>
              <select id="session-confirm-mode">
                <option value="confirm" ${sessionConfirmMode === 'confirm' ? 'selected' : ''}>Staff confirmation (recommended)</option>
                <option value="strict" ${sessionConfirmMode === 'strict' ? 'selected' : ''}>Strict block (dusra phone order nahi kar sakta)</option>
                <option value="open" ${sessionConfirmMode === 'open' ? 'selected' : ''}>Open (koi bhi phone seedha order kare)</option>
              </select></div>
            <h4 style="margin:14px 0 6px">Table PIN mode ${pinModeEnabled ? '· ON' : '· OFF'} (optional)</h4>
            <p class="muted small">ON karne par staff pehle table open karega aur guest ko 4-digit PIN dega.
            Guest ek baar PIN daalega, phir usi phone se order chalega. Dusri table se koi QR scan
            karke fake order nahi daal payega. Busy/mischief wale time ke liye best hai.</p>
            <label class="switch-row">
              <span>${pinModeEnabled ? 'PIN mode chalu hai' : 'PIN mode band hai'}</span>
              <label class="switch"><input type="checkbox" id="pin-mode-toggle" ${pinModeEnabled ? 'checked' : ''} /><span class="track"></span></label>
            </label>
          </div>
          ${sms ? `<div class="card security-box" id="admin-sms" style="margin-bottom:18px">
            <h3>📩 SMS Auto Verification · FREE</h3>
            <p class="muted small">Restaurant ke Android phone par (jis par bank/UPI credit SMS aata hai)
              ek SMS-forwarder app lagao. Bank ka credit SMS aate hi TableTurn amount/UTR match karke
              payment <strong>khud confirm</strong> kar dega. Match pakka na ho to staff ko evidence dikhega —
              manual confirm hamesha chalega.</p>
            <div class="field">
              <label>Webhook URL (forwarder app me daalo)</label>
              <input readonly value="${TT.esc(location.origin + sms.webhookPath)}" onclick="this.select()" />
            </div>
            <div class="field">
              <label>Secret token (header: x-tableturn-token)</label>
              <input readonly value="${TT.esc(sms.token || '')}" onclick="this.select()" />
              <div class="muted small">Ye token sirf admin ko dikhta hai. Kisi ko mat bhejo — leak ho jaye to regenerate karo.</div>
            </div>
            <ol class="muted small" style="margin:10px 0;padding-left:18px;line-height:1.7">
              <li>Play Store se koi SMS-forwarder app lagao (jaise "SMS Forwarder" / "SMS to URL Forwarder").</li>
              <li>Filter banao: sirf bank/UPI wale sender (jaise HDFCBK, SBIINB, PAYTM) ke SMS forward hon.</li>
              <li>URL me upar wala webhook URL, method POST, header <strong>x-tableturn-token</strong> me secret token.</li>
              <li>Body JSON rakho: <code>{"sender":"%sender%","body":"%message%"}</code> (app ke hisaab se naam badal sakte hain).</li>
              <li>Phone hamesha ON + internet par rakho, forwarder app ke liye battery optimization OFF karo.</li>
            </ol>
            <p class="muted small">Last SMS: <strong>${sms.lastSmsAt ? istTime(sms.lastSmsAt) : 'abhi koi SMS nahi aaya'}</strong>
              ${sms.lastSmsStatus ? `· ${TT.esc(sms.lastSmsStatus)}` : ''}</p>
            ${sms.lastMatch ? `<div class="join-flag" style="margin:10px 0">
              Last match status: <strong>${sms.lastMatch.status === 'auto_matched' ? 'Auto-match ho gaya ✓' : 'Match nahi hua — staff verify karega'}</strong>
              · ${TT.money(sms.lastMatch.amountPaise)} · ${istTime(sms.lastMatch.receivedAt)}
              ${sms.lastMatch.matchedBillId ? `· Bill #${TT.esc(String(sms.lastMatch.matchedBillId).slice(0, 8).toUpperCase())}` : '· koi bill match nahi'}
            </div>` : '<p class="muted small">Abhi tak koi bank SMS match nahi hua — neeche ₹1 test karke dekho.</p>'}
            <h4 style="margin:14px 0 6px">₹1 test — setup sahi hai ya nahi, 2 minute me pata karo</h4>
            <ol class="muted small" style="margin:0;padding-left:18px;line-height:1.8">
              <li>Upar wale steps se forwarder app ready karo (URL + token + filter).</li>
              <li>Demo table par ek chhota order karke bill banao, ya asli table ka bill ready rakho.</li>
              <li>Apne dusre phone se restaurant ke UPI par <strong>₹1</strong> bhejo (ya bill ke exact amount ka test payment karo).</li>
              <li>Bank ka credit SMS restaurant wale phone par aayega — forwarder use TableTurn ko bhejega.</li>
              <li>1 minute me yahan <strong>Last match status</strong> dekho: amount bill se match hua to payment khud confirm ho jayega.</li>
              <li>Match na ho to Floor screen par SMS evidence dikhega — wahan se ek tap me confirm kar sakte ho. Token/filter dobara check karo.</li>
            </ol>
            <div class="field" style="margin-top:12px">
              <label for="sms-test-body">Parser test — sample SMS chipkao (kuchh confirm nahi hoga)</label>
              <textarea id="sms-test-body" rows="3" placeholder="Rs.261.46 credited to your A/c via UPI. UTR 512345678901 -HDFC Bank"></textarea>
            </div>
            <div style="display:flex;gap:12px;flex-wrap:wrap">
              <button type="button" class="btn secondary small" id="sms-parse-test">Parser test karo</button>
              <button type="button" class="btn secondary small danger" id="sms-regenerate">Token regenerate</button>
            </div>
            <div id="sms-test-result" class="muted small" style="margin-top:10px"></div>
          </div>` : ''}
          <div class="card security-box" id="admin-printing" style="margin-bottom:18px">
            <h3>🖨️ Printing settings</h3>
            <p class="muted small">Bill/KOT print ka size, auto-print aur reprint limit — sab malik decide karega.
              Ek bill kitni baar print hoga ye bhi yahin set hota hai; limit ke baad sirf malik override karega,
              aur dusre print se reason mandatory hai.</p>
            <form id="printing-settings">
              <div class="field"><label for="pr-size">Default paper size</label>
                <select id="pr-size">
                  <option value="58" ${printing?.printPaperSize === '58' ? 'selected' : ''}>58mm thermal</option>
                  <option value="80" ${!printing || printing.printPaperSize === '80' ? 'selected' : ''}>80mm thermal</option>
                  <option value="a4" ${printing?.printPaperSize === 'a4' ? 'selected' : ''}>A4</option>
                </select></div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
                <div class="field"><label for="pr-copies">Receipt copies (default)</label>
                  <input id="pr-copies" type="number" min="1" max="5" step="1" value="${printing?.printCopies ?? 1}" /></div>
                <div class="field"><label for="pr-maxprints">Ek bill max kitni baar print (1-10)</label>
                  <input id="pr-maxprints" type="number" min="1" max="10" step="1" value="${printing?.maxBillPrints ?? 3}" /></div>
              </div>
              <label class="switch-row"><span>Payment hote hi bill auto-print</span>
                <label class="switch"><input type="checkbox" id="pr-autobill" ${printing?.printAutoBill ? 'checked' : ''} /><span class="track"></span></label></label>
              <label class="switch-row"><span>Naya order aate hi KOT auto-print</span>
                <label class="switch"><input type="checkbox" id="pr-autokot" ${printing?.printAutoKot ? 'checked' : ''} /><span class="track"></span></label></label>
              <label class="switch-row"><span>Receipt par logo dikhao</span>
                <label class="switch"><input type="checkbox" id="pr-logo" ${printing?.printShowLogo !== false ? 'checked' : ''} /><span class="track"></span></label></label>
              <label class="switch-row"><span>Receipt par GSTIN dikhao</span>
                <label class="switch"><input type="checkbox" id="pr-gstin" ${printing?.printShowGstin !== false ? 'checked' : ''} /><span class="track"></span></label></label>
              <label class="switch-row"><span>Receipt par table / order id dikhao</span>
                <label class="switch"><input type="checkbox" id="pr-tableorder" ${printing?.printShowTableOrder !== false ? 'checked' : ''} /><span class="track"></span></label></label>
              <label class="switch-row"><span>Reprint par DUPLICATE watermark</span>
                <label class="switch"><input type="checkbox" id="pr-dup" ${printing?.printDuplicateWatermark !== false ? 'checked' : ''} /><span class="track"></span></label></label>
              <div class="field"><label for="pr-header">Receipt header (upar wali line)</label>
                <input id="pr-header" maxlength="120" placeholder="Jaise: Shree Ganesh Restaurant, Surat" value="${TT.esc(printing?.receiptHeader || '')}" /></div>
              <div class="field"><label for="pr-footer">Receipt footer (neeche wali line)</label>
                <input id="pr-footer" maxlength="120" placeholder="Dhanyavaad! Phir aaiye" value="${TT.esc(printing?.receiptFooter || '')}" /></div>
              <h4 style="margin:16px 0 6px">Order limits (customer ke liye)</h4>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
                <div class="field"><label for="pr-maxqtyitem">Ek item max quantity / order</label>
                  <input id="pr-maxqtyitem" type="number" min="1" max="100" step="1" value="${printing?.maxQtyPerItem ?? 20}" /></div>
                <div class="field"><label for="pr-maxitems">Ek order me max alag item</label>
                  <input id="pr-maxitems" type="number" min="1" max="50" step="1" value="${printing?.maxItemsPerOrder ?? 20}" /></div>
                <div class="field"><label for="pr-maxqtyorder">Ek order me kul max quantity</label>
                  <input id="pr-maxqtyorder" type="number" min="1" max="500" step="1" value="${printing?.maxQtyPerOrder ?? 60}" /></div>
                <div class="field"><label for="pr-maxactive">Ek table par max active order</label>
                  <input id="pr-maxactive" type="number" min="1" max="50" step="1" value="${printing?.maxActiveOrdersPerTable ?? 10}" /></div>
              </div>
              <div class="field"><label for="pr-minorder">Minimum order amount ₹ (khali = koi minimum nahi)</label>
                <input id="pr-minorder" type="number" min="0" step="1" placeholder="Jaise 99"
                  value="${printing?.minOrderAmountPaise ? Math.round(printing.minOrderAmountPaise / 100) : ''}" /></div>
              <button class="btn block" type="submit" style="margin-top:12px">Printing settings save karo</button>
            </form>
            <h4 style="margin:18px 0 6px">Printer test</h4>
            <p class="muted small">Asli bill chhune bina test receipt print karo — uspar saaf <strong>TEST</strong> likha aayega.
              Pehle paper size chuno, phir print dabao aur printer select karo.</p>
            <div style="display:flex;gap:12px;flex-wrap:wrap">
              <button type="button" class="btn secondary small" data-printer-test="58">Printer test 58mm</button>
              <button type="button" class="btn secondary small" data-printer-test="80">Printer test 80mm</button>
            </div>
            <h4 style="margin:18px 0 6px">Onboarding guide</h4>
            <p class="muted small">Poori setup guide PDF — naye staff ko sikhane ke liye.</p>
            <button type="button" class="btn secondary small" id="guide-download">Guide PDF download karo</button>
          </div>
          ${subscription ? `<div class="card security-box" id="admin-subscription" style="margin-bottom:18px">
            <h3>TableTurn subscription · ${TT.esc(subscription.status)}</h3>
            <p class="muted small">
              ${subscription.amountPaise ? `Monthly <strong>${TT.money(subscription.amountPaise)}</strong>` : 'Abhi free/trial chal raha hai — amount set nahi hai.'}
              ${subscription.renewalDate ? `<br/>Agla renewal / due date: <strong>${TT.esc(subscription.renewalDate)}</strong>` : ''}
              ${subscription.lastPaidDate ? `<br/>Last payment: ${TT.esc(subscription.lastPaidDate)} (${TT.esc(subscription.lastPaidMethod || '—')})` : ''}
            </p>
            ${subscription.warning ? `<div class="join-flag">${TT.esc(subscription.warningText || 'Renewal due hai.')}</div>` : ''}
            <p class="muted small" style="margin:8px 0 0">Ye sirf jaankari hai — plan/amount owner set karta hai, yahan se badla nahi ja sakta.</p>
          </div>` : ''}
          <div class="card security-box" id="admin-staff" style="margin-bottom:18px">
            <h3>👥 Staff management</h3>
            <p class="muted small">Apne restaurant ke waiter, kitchen aur cashier login yahin se banao, hatao ya password reset karo.
            Admin login sirf owner bana sakta hai.</p>
            <div id="member-list">
              ${members.map((m) => `
                <div class="member-row">
                  <div class="who">
                    <div class="email" data-i18n-skip>${TT.esc(m.displayName || m.email)}${m.id === selfId ? ' <span class="muted small">(tum)</span>' : ''}</div>
                    <div class="meta"><span class="role-chip ${m.role === 'admin' ? 'admin' : ''}">${TT.esc(m.role)}</span>
                      <span class="muted small" data-i18n-skip>${TT.esc(m.email)}</span>
                      <span class="muted small">${m.hasPin ? '· PIN set hai ✓' : '· PIN set nahi'}</span></div>
                  </div>
                  ${m.role !== 'admin' ? `
                    <button type="button" class="btn secondary small" data-member-pin="${m.id}" data-email="${TT.esc(m.email)}" data-name="${TT.esc(m.displayName || '')}">PIN set karo</button>` : ''}
                  ${m.role !== 'admin' && m.id !== selfId ? `
                    <button type="button" class="btn secondary small" data-member-reset="${m.id}" data-email="${TT.esc(m.email)}">Password reset</button>
                    <button type="button" class="btn secondary small danger" data-member-remove="${m.id}" data-email="${TT.esc(m.email)}">Remove</button>` : ''}
                </div>`).join('')}
            </div>
            <form id="add-member" style="margin-top:16px">
              <h3 style="margin-bottom:10px">Naya staff login banao</h3>
              <div class="field"><label for="member-email">Staff email</label>
                <input id="member-email" type="email" required placeholder="waiter@restaurant.in" autocomplete="off" data-i18n-skip /></div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
                <div class="field"><label for="member-role">Role</label>
                  <select id="member-role">
                    <option value="waiter">waiter</option>
                    <option value="kitchen">kitchen</option>
                    <option value="cashier">cashier</option>
                  </select></div>
                <div class="field"><label for="member-password">Password (min 8)</label>
                  <input id="member-password" type="text" minlength="8" required autocomplete="off" /></div>
              </div>
              <div class="form-error hidden" id="member-error"></div>
              <button class="btn block" type="submit" style="margin-top:12px">Staff login banao</button>
            </form>
          </div>
          <h2 class="section-title" id="admin-tables">▦ Tables &amp; QR codes</h2>
          <p class="muted small">Har table ka QR permanent hai — ek baar print karke chipka do, roz nahi badalna padega.</p>
          <button type="button" class="btn" id="print-all-qr" style="margin-bottom:14px">🖨 Print all table QRs (A4 sheet)</button>
          <div class="admin-grid" id="qr-grid">
            ${tables
              .map(
                (table) => `<div class="card qr-card">
                  <div class="label">Table ${TT.esc(table.label)}${table.isActive === false ? ' · Band hai' : ''}</div>
                  <div class="muted small">${table.capacity ? `${table.capacity} log` : 'Capacity set nahi'}${table.section ? ` · ${TT.esc(table.section)}` : ''}${table.session ? ' · Occupied' : ''}</div>
                  <img alt="QR code for table ${TT.esc(table.label)}" data-qr="${table.id}" />
                  <div class="url">${TT.esc(location.origin)}/t/${TT.esc(table.qrToken)}</div>
                  <div style="display:flex;gap:12px;justify-content:center;flex-wrap:wrap">
                    <a class="btn secondary small" href="/t/${TT.esc(table.qrToken)}" target="_blank" rel="noopener">Open guest page</a>
                    <button type="button" class="btn secondary small" data-copy="${TT.esc(location.origin)}/t/${TT.esc(table.qrToken)}">Copy link</button>
                    <button type="button" class="btn secondary small" data-print-qr="${table.id}" data-label="${TT.esc(table.label)}">Print QR</button>
                    <button type="button" class="btn secondary small danger" data-rotate-qr="${table.id}" data-label="${TT.esc(table.label)}">Change QR</button>
                    <button type="button" class="btn secondary small" data-table-edit="${table.id}">Table edit karo</button>
                    <button type="button" class="btn secondary small" data-table-toggle="${table.id}" data-active="${table.isActive === false ? '0' : '1'}">${table.isActive === false ? 'Table chalu karo' : 'Table band karo'}</button>
                    <button type="button" class="btn secondary small danger" data-table-delete="${table.id}" data-label="${TT.esc(table.label)}">Table hatao</button>
                  </div>
                  <div class="muted small" style="margin-top:8px">Permanent QR — print karke table par chipka do, bill ke baad bhi yahi chalega. Rotate sirf tab karo jab code leak/misuse ho.</div>
                </div>`,
              )
              .join('')}
          </div>
          <p class="muted small">Table add/edit/hataana aur QR change/print — ye sab sirf malik (admin) kar sakta hai.
            Waiter, kitchen aur cashier ko ye button dikhte hi nahi.</p>
          <form id="add-table" class="card" style="padding:16px;margin-top:14px">
            <h3 class="section-title">Nayi table add karo</h3>
            <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px">
              <div class="field"><label for="new-table-label">Table number / naam</label>
                <input id="new-table-label" maxlength="40" placeholder="T7" required /></div>
              <div class="field"><label for="new-table-capacity">Capacity (kitne log)</label>
                <input id="new-table-capacity" type="number" min="1" max="100" step="1" placeholder="4" /></div>
              <div class="field"><label for="new-table-section">Section / area (optional)</label>
                <input id="new-table-section" maxlength="40" placeholder="AC / Family / Baher" /></div>
            </div>
            <button class="btn block" type="submit">Table add karo</button>
          </form>
          <form id="bulk-table" class="card" style="padding:16px;margin-top:14px">
            <h3 class="section-title">Ek saath kai table add karo</h3>
            <p class="muted small">1 se 20 table ek baar me — number apne aap aage badhega (T7, T8…).</p>
            <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px">
              <div class="field"><label for="bulk-count">Kitni table (1-20)</label>
                <input id="bulk-count" type="number" min="1" max="20" step="1" value="5" required /></div>
              <div class="field"><label for="bulk-capacity">Capacity (kitne log)</label>
                <input id="bulk-capacity" type="number" min="1" max="100" step="1" placeholder="4" /></div>
              <div class="field"><label for="bulk-section">Section / area (optional)</label>
                <input id="bulk-section" maxlength="40" placeholder="AC / Family / Baher" /></div>
            </div>
            <button class="btn block" type="submit">Tables add karo</button>
          </form>
        </section>

        <section>
          <h2 class="section-title" id="admin-menu">🍽️ Menu availability</h2>
          <div class="field"><input id="menu-search" type="search" placeholder="🔍 Menu item search karo…" autocomplete="off" /></div>
          <div id="menu-admin">
            ${menu
              .map(
                (item) => `<div class="card menu-admin-row ${item.isAvailable ? '' : 'unavailable'}" data-menu-name="${TT.esc((item.name + ' ' + item.category).toLowerCase())}">
                  <img class="admin-thumb" src="${TT.esc(item.imageUrl || TT.dishImg(item))}" alt="" loading="lazy" onerror="this.onerror=null;this.src='${TT.dishImg(item)}'" />
                  <div class="info">
                    <div class="name">${(item.dietType || (item.isVeg ? 'veg' : 'nonveg')) === 'egg'
                      ? '<span class="mark egg"><span></span></span>'
                      : item.isVeg ? '<span class="mark veg"><span></span></span>' : '<span class="mark nonveg"><span></span></span>'}${TT.esc(item.name)}${item.isAvailable === false ? ' <span class="chip cancelled">Sold out</span>' : ''}</div>
                    <div class="muted small">${TT.esc(item.category)} · ${TT.esc(item.dietType || (item.isVeg ? 'veg' : 'nonveg'))}${item.prepMinutes ? ` · ${item.prepMinutes} min` : ''}${item.spiceLevel ? ` · spice ${item.spiceLevel}/3` : ''}</div>
                    ${(item.variants || []).length ? `<div class="muted small">Variants: ${item.variants.map((v) => `${TT.esc(v.name)} ${TT.money(v.pricePaise)}`).join(' · ')}</div>` : ''}
                    ${(item.addons || []).length ? `<div class="muted small">Add-ons: ${item.addons.map((a) => `${TT.esc(a.name)} +${TT.money(a.pricePaise)}`).join(' · ')}</div>` : ''}
                    ${item.description ? `<div class="muted small">${TT.esc(item.description)}</div>` : ''}
                  </div>
                  <div class="price-edit">
                    <span class="muted">₹</span>
                    <input type="number" min="0" step="0.01" value="${(item.pricePaise / 100).toFixed(2)}"
                      data-price-input="${item.id}" aria-label="Price for ${TT.esc(item.name)}" />
                    <button type="button" class="btn secondary small" data-price-save="${item.id}">Save</button>
                    <button type="button" class="btn secondary small" data-photo-change="${item.id}">Photo</button>
                    <button type="button" class="btn secondary small" data-item-edit="${item.id}">Variant/Add-on</button>
                  </div>
                  <label class="switch" title="${item.isAvailable ? 'Available' : 'Unavailable'}">
                    <input type="checkbox" data-availability="${item.id}" ${item.isAvailable ? 'checked' : ''} />
                    <span class="track"></span>
                  </label>
                </div>`,
              )
              .join('')}
          </div>
          <div class="card" style="padding:16px;margin-top:14px" id="admin-csv-import">
            <h3 class="section-title">📥 CSV se menu import karo</h3>
            <p class="muted small">Excel/CSV se poora menu ek saath — onboarding fast hoga.
              Pehle template download karo, phir file chuno ya CSV chipkao, preview dekho, phir import karo.
              Same naam wala item update ho jayega, naya ban jayega.</p>
            <div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:10px">
              <button type="button" class="btn secondary small" id="csv-template">Template CSV download karo</button>
              <input type="file" id="csv-file" accept=".csv,text/csv" />
            </div>
            <div class="field"><label for="csv-text">Ya CSV yahan chipkao</label>
              <textarea id="csv-text" rows="5" placeholder="name,category,price,diet,description"></textarea></div>
            <div style="display:flex;gap:12px;flex-wrap:wrap">
              <button type="button" class="btn secondary" id="csv-preview">Preview dekho</button>
              <button type="button" class="btn" id="csv-import" disabled>Import karo</button>
            </div>
            <div id="csv-result" style="margin-top:12px"></div>
          </div>
          <form id="add-item" class="card" style="padding:16px;margin-top:14px">
            <h3 class="section-title">Add menu item</h3>
            <div class="field"><label for="item-name">Name</label>
              <input id="item-name" maxlength="120" required /></div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
              <div class="field"><label for="item-category">Category</label>
                <input id="item-category" maxlength="60" value="Main" required /></div>
              <div class="field"><label for="item-price">Price (₹)</label>
                <input id="item-price" type="number" min="0" step="0.01" required /></div>
            </div>
            <div class="field"><label for="item-desc">Description (optional)</label>
              <input id="item-desc" maxlength="300" /></div>
            <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px">
              <div class="field"><label for="item-veg">Type</label>
                <select id="item-veg"><option value="veg">Veg</option><option value="nonveg">Non-veg</option><option value="egg">Egg</option></select></div>
              <div class="field"><label for="item-spice">Spice (0-3)</label>
                <input id="item-spice" type="number" min="0" max="3" step="1" placeholder="—" /></div>
              <div class="field"><label for="item-prep">Prep (min)</label>
                <input id="item-prep" type="number" min="0" max="240" step="1" placeholder="—" /></div>
            </div>
            <div class="field"><label for="item-photo">Photo (optional) — upload ya https URL</label>
              <input id="item-photo-file" type="file" accept="image/*" />
              <input id="item-photo-url" type="url" placeholder="https://… photo ka link" style="margin-top:8px" />
              <div class="muted small">Photo nahi doge to dish illustration lagega. Upload wali photo auto-compress ho jayegi.</div>
            </div>
            <div class="field"><label for="item-variants">Variants (optional) — Half:149, Full:249</label>
              <input id="item-variants" placeholder="Half:149, Full:249" /></div>
            <div class="field"><label for="item-addons">Add-ons (optional) — Extra butter:20, Extra cheese:40</label>
              <input id="item-addons" placeholder="Extra butter:20, Extra cheese:40" /></div>
            <button class="btn block" type="submit">Add item</button>
          </form>
        </section>
      </div>`;


    $('view-slot').querySelectorAll('[data-admin-jump]').forEach((a) =>
      a.addEventListener('click', (e) => {
        e.preventDefault();
        document.getElementById(a.dataset.adminJump)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }));

    const openToggle = $('open-toggle');
    if (openToggle)
      openToggle.addEventListener('change', async () => {
        const next = openToggle.checked;
        openToggle.disabled = true;
        try {
          const res = await staffApi('/staff/settings/open-status', {
            method: 'PATCH',
            body: JSON.stringify({ isOpen: next }),
          });
          restaurantOpen = res.isOpen;
          openingHoursNote = res.openingHoursNote;
          renderBanners();
          TT.toast(restaurantOpen
            ? 'Restaurant open ho gaya — customer order kar sakte hain'
            : 'Restaurant band kar diya — naya order nahi hoga, bill/payment chalega');
          renderAdmin();
        } catch (err) {
          TT.toast(err.message, true);
          openToggle.checked = !next;
          openToggle.disabled = false;
        }
      });

    const timingForm = $('timing-form');
    if (timingForm)
      timingForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = timingForm.querySelector('button[type="submit"]');
        btn.disabled = true;
        try {
          const res = await staffApi('/staff/settings/open-status', {
            method: 'PATCH',
            body: JSON.stringify({ openingHoursNote: $('timing-note').value.trim() || null }),
          });
          openingHoursNote = res.openingHoursNote;
          renderBanners();
          TT.toast('Timing note save ho gaya — customer ko band message ke saath dikhega');
          btn.disabled = false;
        } catch (err) {
          TT.toast(err.message, true);
          btn.disabled = false;
        }
      });

    const addMemberForm = $('add-member');
    if (addMemberForm)
      addMemberForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = addMemberForm.querySelector('button[type="submit"]');
        const errBox = $('member-error');
        const email = $('member-email').value.trim();
        const password = $('member-password').value;
        const roleValue = $('member-role').value;
        errBox.classList.add('hidden');
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          errBox.textContent = 'Sahi email daalo — jaise waiter@restaurant.in';
          errBox.classList.remove('hidden');
          return;
        }
        if (password.length < 8) {
          errBox.textContent = 'Password kam se kam 8 characters ka rakho.';
          errBox.classList.remove('hidden');
          return;
        }
        btn.disabled = true;
        try {
          await staffApi('/staff/members', {
            method: 'POST',
            body: JSON.stringify({ email, password, role: roleValue }),
          });
          TT.toast('Staff login ban gaya — email aur password staff ko safe tareeke se do');
          renderAdmin();
        } catch (err) {
          errBox.textContent = err.message;
          errBox.classList.remove('hidden');
          btn.disabled = false;
        }
      });

    $('view-slot').querySelectorAll('[data-member-remove]').forEach((btn) =>
      btn.addEventListener('click', () => {
        confirmModal({
          title: 'Staff login hatao',
          message: `${btn.dataset.email} ka login hata dein? Wo is email se login nahi kar payega.`,
          submitLabel: 'Remove karo',
          danger: true,
          onConfirm: async () => {
            await staffApi(`/staff/members/${btn.dataset.memberRemove}`, { method: 'DELETE' });
            TT.toast('Staff login hata diya');
            renderAdmin();
          },
        });
      }),
    );

    $('view-slot').querySelectorAll('[data-member-reset]').forEach((btn) =>
      btn.addEventListener('click', () => {
        openModal({
          title: 'Password reset karo',
          bodyHtml: `
            <p class="muted small" style="margin:0 0 12px">${TT.esc(btn.dataset.email)} ke liye naya password set karo. Purana password turant band ho jayega.</p>
            <div class="field"><label for="reset-new-password">Naya password (min 8)</label>
              <input id="reset-new-password" name="newPassword" type="text" minlength="8" required autocomplete="off" /></div>`,
          submitLabel: 'Password reset karo',
          onSubmit: async (form) => {
            const newPassword = String(form.get('newPassword') || '');
            if (newPassword.length < 8) throw new Error('Password kam se kam 8 characters ka rakho.');
            await staffApi(`/staff/members/${btn.dataset.memberReset}/reset-password`, {
              method: 'POST',
              body: JSON.stringify({ newPassword }),
            });
            TT.toast('Password reset ho gaya — staff ko naya password safe tareeke se do');
          },
        });
      }),
    );


    const parsePriceList = (text) => String(text || '')
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const [name, price] = part.split(':').map((x) => x.trim());
        if (!name || !(Number(price) >= 0)) throw new Error(`Format galat hai: "${part}" — Naam:Price likho, jaise Half:149`);
        return {
          id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'x',
          name,
          pricePaise: Math.round(Number(price) * 100),
        };
      });
    const priceListText = (list) => (list || [])
      .map((x) => `${x.name}:${Math.round(x.pricePaise / 100)}`).join(', ');

    $('billing-settings')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = e.target.querySelector('button[type="submit"]');
      btn.disabled = true;
      try {
        await staffApi('/staff/settings/billing', {
          method: 'PATCH',
          body: JSON.stringify({
            fssai: $('bill-fssai').value.trim() || null,
            packagingChargePaise: Math.round(Number($('bill-packaging').value || 0) * 100),
            discountStaffLimitPercent: Number($('bill-discount-limit').value || 10),
            roundOffEnabled: $('bill-roundoff').checked,
            serviceChargeEnabled: $('bill-service').checked,
          }),
        });
        TT.toast('Billing settings save ho gayi ✓');
        renderAdmin();
      } catch (err) { TT.toast(err.message, true); btn.disabled = false; }
    });

    $('my-pin-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const pin = $('my-pin').value.trim();
      if (!/^\d{4}$/.test(pin)) return TT.toast('PIN 4 digit ka rakho', true);
      try {
        await staffApi('/staff/me/pin', {
          method: 'PATCH',
          body: JSON.stringify({ pin, displayName: $('my-name').value.trim() || null }),
        });
        session.staff.displayName = $('my-name').value.trim() || null;
        sessionStorage.setItem(TOKEN_KEY, JSON.stringify(session));
        TT.toast('Malik PIN save ho gaya ✓');
        renderAdmin();
      } catch (err) { TT.toast(err.message, true); }
    });

    $('view-slot').querySelectorAll('[data-member-pin]').forEach((btn) =>
      btn.addEventListener('click', () => {
        openModal({
          title: 'Staff PIN set karo',
          bodyHtml: `
            <p class="muted small" style="margin:0 0 12px">${TT.esc(btn.dataset.email)} ke liye 4-digit PIN set karo —
              shared device par naam + PIN se fast login hoga.</p>
            <div class="field"><label for="member-pin-name">Display naam</label>
              <input id="member-pin-name" name="displayName" maxlength="60" value="${TT.esc(btn.dataset.name || '')}" placeholder="Jaise Ramesh" /></div>
            <div class="field"><label for="member-pin-code">4-digit PIN</label>
              <input id="member-pin-code" name="pin" inputmode="numeric" maxlength="4" pattern="[0-9]{4}" required placeholder="• • • •" /></div>`,
          submitLabel: 'PIN set karo',
          onSubmit: async (form) => {
            const pin = String(form.get('pin') || '');
            if (!/^\d{4}$/.test(pin)) throw new Error('PIN 4 digit ka rakho');
            await staffApi(`/staff/members/${btn.dataset.memberPin}/pin`, {
              method: 'PATCH',
              body: JSON.stringify({ pin, displayName: String(form.get('displayName') || '').trim() || null }),
            });
            TT.toast('Staff PIN set ho gaya ✓');
            renderAdmin();
          },
        });
      }),
    );

    $('view-slot').querySelectorAll('[data-item-edit]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const item = menu.find((m) => m.id === btn.dataset.itemEdit);
        if (!item) return;
        openModal({
          title: `${item.name} — variant / add-on / diet`,
          bodyHtml: `
            <div class="field"><label for="edit-diet">Diet type</label>
              <select id="edit-diet" name="dietType">
                <option value="veg" ${(item.dietType || 'veg') === 'veg' ? 'selected' : ''}>Veg</option>
                <option value="nonveg" ${item.dietType === 'nonveg' ? 'selected' : ''}>Non-veg</option>
                <option value="egg" ${item.dietType === 'egg' ? 'selected' : ''}>Egg</option>
              </select></div>
            <div class="field"><label for="edit-variants">Variants — Half:149, Full:249 (khali = koi variant nahi)</label>
              <input id="edit-variants" name="variants" value="${TT.esc(priceListText(item.variants))}" placeholder="Half:149, Full:249" /></div>
            <div class="field"><label for="edit-addons">Add-ons — Extra butter:20, Extra cheese:40</label>
              <input id="edit-addons" name="addons" value="${TT.esc(priceListText(item.addons))}" placeholder="Extra butter:20" /></div>
            <p class="muted small">Guest order karte time size + extra choose karega, price bill/KOT par sahi aayega.</p>`,
          submitLabel: 'Save karo',
          onSubmit: async (form) => {
            await staffApi(`/staff/menu/${item.id}`, {
              method: 'PATCH',
              body: JSON.stringify({
                dietType: form.get('dietType'),
                isVeg: form.get('dietType') === 'veg',
                variants: parsePriceList(form.get('variants')),
                addons: parsePriceList(form.get('addons')),
              }),
            });
            TT.toast('Item update ho gaya ✓');
            renderAdmin();
          },
        });
      }),
    );

    $('csv-template')?.addEventListener('click', async () => {
      try {
        const res = await fetch('/staff/menu/import/template', { headers: authHeaders() });
        const text = await res.text();
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
        a.download = 'tableturn-menu-template.csv';
        a.click();
        URL.revokeObjectURL(a.href);
      } catch (err) { TT.toast(err.message, true); }
    });
    $('csv-file')?.addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      $('csv-text').value = await file.text();
      $('csv-import').disabled = true;
      $('csv-result').innerHTML = '<p class="muted small">File load ho gayi — Preview dekho dabao.</p>';
    });
    const csvResultHtml = (out) => `
      ${out.rows ? `<p class="muted small">${out.rows.length} item mile — ${out.rows.filter((r) => r.action === 'create').length} naye, ${out.rows.filter((r) => r.action === 'update').length} update honge.</p>
        <div class="table-scroll" style="max-height:260px;overflow:auto"><table class="data">
          <thead><tr><th>Line</th><th>Item</th><th>Category</th><th>Diet</th><th class="r">Price</th><th>Action</th></tr></thead>
          <tbody>${out.rows.map((r) => `<tr><td class="num">${r.line}</td><td data-i18n-skip>${TT.esc(r.name)}</td>
            <td>${TT.esc(r.category)}</td><td>${TT.esc(r.dietType)}</td>
            <td class="r num">${TT.money(r.pricePaise)}</td><td>${TT.esc(r.action)}</td></tr>`).join('')}</tbody></table></div>` : ''}
      ${out.errors?.length ? `<div class="join-flag" style="margin-top:10px">⚠ ${out.errors.length} line me galti hai — wo import nahi hongi:<br/>
        ${out.errors.map((x) => `Line ${x.line}: ${TT.esc(x.message)}`).join('<br/>')}</div>` : ''}`;
    $('csv-preview')?.addEventListener('click', async () => {
      const csv = $('csv-text').value.trim();
      if (!csv) return TT.toast('Pehle CSV file chuno ya chipkao', true);
      try {
        const out = await staffApi('/staff/menu/import', {
          method: 'POST', body: JSON.stringify({ csv, preview: true }),
        });
        $('csv-result').innerHTML = csvResultHtml(out);
        $('csv-import').disabled = !out.rows.length;
      } catch (err) { TT.toast(err.message, true); }
    });
    $('csv-import')?.addEventListener('click', async (e) => {
      e.currentTarget.disabled = true;
      try {
        const out = await staffApi('/staff/menu/import', {
          method: 'POST',
          body: JSON.stringify({ csv: $('csv-text').value.trim(), preview: false }),
        });
        TT.toast(`Menu import ho gaya — ${out.created} naye, ${out.updated} update ✓`);
        renderAdmin();
      } catch (err) { TT.toast(err.message, true); e.currentTarget.disabled = false; }
    });

    $('menu-search')?.addEventListener('input', (e) => {
      const q = e.target.value.trim().toLowerCase();
      document.querySelectorAll('#menu-admin .menu-admin-row').forEach((row) => {
        row.style.display = !q || row.dataset.menuName.includes(q) ? '' : 'none';
      });
    });

    const profileForm = $('restaurant-profile');
    if (profileForm)
      profileForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = profileForm.querySelector('button[type="submit"]');
        btn.disabled = true;
        try {
          const res = await staffApi('/staff/settings/restaurant', {
            method: 'PATCH',
            body: JSON.stringify({
              name: $('rest-name').value.trim(),
              gstRateBps: Math.round(Number($('rest-gst').value) * 100),
            }),
          });
          restaurantName = res.restaurant.name;
          TT.toast('Restaurant naam + GST save ho gaya ✓');
          await refresh();
        } catch (err) { TT.toast(err.message, true); btn.disabled = false; }
      });

    const pinToggle = $('pin-mode-toggle');
    if (pinToggle)
      pinToggle.addEventListener('change', async () => {
        pinToggle.disabled = true;
        try {
          const res = await staffApi('/staff/settings/pin-mode', {
            method: 'PATCH',
            body: JSON.stringify({ enabled: pinToggle.checked }),
          });
          pinModeEnabled = res.pinModeEnabled;
          TT.toast(pinModeEnabled ? 'Table PIN mode ON — staff table open karke PIN dega' : 'Table PIN mode OFF — seedha QR order chalega');
          await refresh();
        } catch (err) {
          TT.toast(err.message, true);
          pinToggle.checked = !pinToggle.checked;
          pinToggle.disabled = false;
        }
      });

    const payForm = $('payment-settings');
    if (payForm)
      payForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = payForm.querySelector('button[type="submit"]');
        btn.disabled = true;
        try {
          const res = await staffApi('/staff/settings/payment', {
            method: 'PATCH',
            body: JSON.stringify({
              upiId: $('pay-upi-id').value.trim() || null,
              acceptUpi: $('pay-accept-upi').checked,
              acceptCash: $('pay-accept-cash').checked,
              acceptCard: $('pay-accept-card').checked,
            }),
          });
          paymentMethods = {
            upi: res.payment.acceptUpi && Boolean(res.payment.upiId),
            cash: res.payment.acceptCash,
            card: res.payment.acceptCard,
          };
          TT.toast('Payment settings save ho gayi — customer bill screen par turant dikhegi');
          renderAdmin();
        } catch (err) {
          TT.toast(err.message, true);
          btn.disabled = false;
        }
      });

    const smsTestBtn = $('sms-parse-test');
    if (smsTestBtn)
      smsTestBtn.addEventListener('click', async () => {
        const body = $('sms-test-body').value.trim();
        if (!body) return TT.toast('Pehle sample SMS chipkao', true);
        smsTestBtn.disabled = true;
        try {
          const out = await staffApi('/staff/settings/payment-sms/parse-test', {
            method: 'POST',
            body: JSON.stringify({ sender: '', body }),
          });
          $('sms-test-result').innerHTML = out.isCredit
            ? `✓ Credit SMS samajh aaya — Amount <strong>${TT.money(out.parsed.amountPaise)}</strong>` +
              `${out.parsed.utr ? ` · UTR <strong>${TT.esc(out.parsed.utr)}</strong>` : ' · UTR nahi mila'}` +
              `${out.parsed.bank ? ` · ${TT.esc(out.parsed.bank)}` : ''}. Kuchh confirm nahi hua, ye sirf test tha.`
            : '✗ Ye credit SMS nahi laga (debit/OTP/promo ignore hota hai). Asli bank credit SMS chipka ke dekho.';
        } catch (err) {
          TT.toast(err.message, true);
        } finally {
          smsTestBtn.disabled = false;
        }
      });
    const smsRegenBtn = $('sms-regenerate');
    if (smsRegenBtn)
      smsRegenBtn.addEventListener('click', async () => {
        if (!confirm('Naya token banayein? Purana token turant band ho jayega — forwarder app me naya daalna padega.')) return;
        smsRegenBtn.disabled = true;
        try {
          await staffApi('/staff/settings/payment-sms/regenerate', { method: 'POST', body: '{}' });
          TT.toast('Naya token ban gaya — forwarder app me update karo');
          renderAdmin();
        } catch (err) {
          TT.toast(err.message, true);
          smsRegenBtn.disabled = false;
        }
      });

    // QR SVGs need the auth header, so fetch as blobs rather than <img src>.
    $('view-slot').querySelectorAll('img[data-qr]').forEach(async (img) => {
      try {
        const res = await fetch(`/staff/tables/${img.dataset.qr}/qr.svg`, {
          headers: authHeaders(),
        });
        if (!res.ok) throw new Error('QR failed');
        img.src = URL.createObjectURL(await res.blob());
      } catch {
        img.alt = 'QR code unavailable';
      }
    });

    $('view-slot').querySelectorAll('[data-copy]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(btn.dataset.copy);
          TT.toast('Guest link copied');
        } catch {
          TT.toast('Copy failed — long-press the link instead', true);
        }
      }),
    );

    $('view-slot').querySelectorAll('[data-rotate-qr]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        if (!confirm(`Table ${btn.dataset.label} ka QR change karein? Purana printed QR turant band ho jayega, naya print karke chipkana padega.`)) return;
        btn.disabled = true;
        try {
          await staffApi(`/staff/tables/${btn.dataset.rotateQr}/rotate-qr`, { method: 'POST', body: '{}' });
          TT.toast(`Table ${btn.dataset.label} ka naya QR ban gaya — Print QR dabake naya wala chipka do`);
          await refresh();
        } catch (err) {
          TT.toast(err.message, true);
          btn.disabled = false;
        }
      }),
    );

    const qrCardHtml = (label, svg) => `
      <div class="qr-print-card">
        <div class="rname">${TT.esc(restaurantName)}</div>
        <div class="tlabel">Table ${TT.esc(label)}</div>
        <div class="qrbox">${svg}</div>
        <div class="scan">📱 Scan karke order karo</div>
        <div class="scan-en">Scan to see the menu &amp; order — no app needed</div>
      </div>`;
    const printCss = `
      @page { size: A4; margin: 10mm; }
      body{font-family:system-ui,sans-serif;margin:0;color:#111}
      .sheet{display:grid;grid-template-columns:1fr 1fr;gap:8mm}
      .qr-print-card{border:2px dashed #999;border-radius:14px;padding:18px 12px;text-align:center;page-break-inside:avoid}
      .rname{font-size:20px;font-weight:800}
      .tlabel{font-size:30px;font-weight:900;margin:4px 0 10px}
      .qrbox svg{width:62mm;height:62mm}
      .scan{font-size:19px;font-weight:800;margin-top:10px}
      .scan-en{font-size:13px;color:#555;margin-top:2px}
      @media print{ .noprint{display:none} }`;
    const openPrint = (title, cardsHtml) => {
      const win = window.open('', '_blank');
      if (!win) throw new Error('Popup blocked — allow popups to print');
      win.document.write(`<!doctype html><title>${TT.esc(title)}</title><style>${printCss}</style>
        <div class="sheet">${cardsHtml}</div>
        <script>window.onload=()=>setTimeout(()=>window.print(),300)<\/script>`);
      win.document.close();
    };
    const fetchQrSvg = async (tableId) => {
      const res = await fetch(`/staff/tables/${tableId}/qr.svg`, { headers: authHeaders() });
      if (!res.ok) throw new Error('QR failed');
      return res.text();
    };

    $('view-slot').querySelectorAll('[data-print-qr]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        try {
          const svg = await fetchQrSvg(btn.dataset.printQr);
          openPrint(`Table ${btn.dataset.label} QR`, qrCardHtml(btn.dataset.label, svg));
        } catch (err) {
          TT.toast(err.message, true);
        }
      }),
    );

    const printAllBtn = $('print-all-qr');
    if (printAllBtn) {
      printAllBtn.addEventListener('click', async () => {
        printAllBtn.disabled = true;
        try {
          const cards = [];
          for (const table of tables) {
            cards.push(qrCardHtml(table.label, await fetchQrSvg(table.id)));
          }
          openPrint('All table QR codes', cards.join(''));
        } catch (err) {
          TT.toast(err.message, true);
        } finally {
          printAllBtn.disabled = false;
        }
      });
    }

    $('view-slot').querySelectorAll('[data-price-save]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const input = $('view-slot').querySelector(`[data-price-input="${btn.dataset.priceSave}"]`);
        const rupees = Number(input.value);
        if (!Number.isFinite(rupees) || rupees < 0) return TT.toast('Enter a valid price', true);
        btn.disabled = true;
        try {
          await staffApi(`/staff/menu/${btn.dataset.priceSave}`, {
            method: 'PATCH',
            body: JSON.stringify({ pricePaise: Math.round(rupees * 100) }),
          });
          TT.toast('Price updated');
          renderAdmin();
        } catch (err) {
          TT.toast(err.message, true);
          btn.disabled = false;
        }
      }),
    );

    $('view-slot').querySelectorAll('[data-availability]').forEach((toggle) =>
      toggle.addEventListener('change', async () => {
        toggle.disabled = true;
        try {
          await staffApi(`/staff/menu/${toggle.dataset.availability}/availability`, {
            method: 'PATCH',
            body: JSON.stringify({ isAvailable: toggle.checked }),
          });
          TT.toast(toggle.checked ? 'Item is back on the menu' : 'Item hidden from guests');
          renderAdmin();
        } catch (err) {
          TT.toast(err.message, true);
          toggle.checked = !toggle.checked;
          toggle.disabled = false;
        }
      }),
    );

    $('add-table').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await staffApi('/staff/tables', {
          method: 'POST',
          body: JSON.stringify({
            label: $('new-table-label').value.trim(),
            capacity: $('new-table-capacity').value ? Number($('new-table-capacity').value) : null,
            section: $('new-table-section').value.trim() || null,
          }),
        });
        TT.toast('Table add ho gayi — QR print karke chipka do');
        await refresh();
      } catch (err) {
        TT.toast(err.message, true);
      }
    });
    $('bulk-table')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const out = await staffApi('/staff/tables/bulk', {
          method: 'POST',
          body: JSON.stringify({
            count: Number($('bulk-count').value),
            capacity: $('bulk-capacity').value ? Number($('bulk-capacity').value) : null,
            section: $('bulk-section').value.trim() || null,
          }),
        });
        TT.toast(`${out.tables.length} table add ho gayi — QR sheet print karo`);
        await refresh();
      } catch (err) { TT.toast(err.message, true); }
    });
    $('view-slot').querySelectorAll('[data-table-toggle]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          await staffApi(`/staff/tables/${btn.dataset.tableToggle}`, {
            method: 'PATCH',
            body: JSON.stringify({ isActive: btn.dataset.active !== '1' }),
          });
          TT.toast(btn.dataset.active === '1' ? 'Table band kar di — guest order nahi hoga' : 'Table chalu ho gayi');
          await refresh();
        } catch (err) { TT.toast(err.message, true); btn.disabled = false; }
      }),
    );
    $('view-slot').querySelectorAll('[data-table-delete]').forEach((btn) =>
      btn.addEventListener('click', () => {
        confirmModal({
          title: 'Table hatao',
          message: `Table ${btn.dataset.label} hata dein? Uska QR bhi band ho jayega. Occupied table delete nahi hogi.`,
          submitLabel: 'Table hatao',
          danger: true,
          onConfirm: async () => {
            await staffApi(`/staff/tables/${btn.dataset.tableDelete}`, { method: 'DELETE' });
            TT.toast('Table hat gayi');
            await refresh();
          },
        });
      }),
    );
    $('view-slot').querySelectorAll('[data-table-edit]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const table = tables.find((t) => t.id === btn.dataset.tableEdit);
        if (!table) return;
        const slot = document.createElement('div');
        slot.innerHTML = `
          <div class="modal-backdrop" style="z-index:10000">
            <div class="modal" role="dialog" aria-label="Table edit karo">
              <div class="head"><h2>Table edit karo</h2>
                <button type="button" class="icon-btn" data-te-close aria-label="Close">×</button></div>
              <div class="field"><label for="te-label">Table number / naam</label>
                <input id="te-label" maxlength="40" value="${TT.esc(table.label)}" /></div>
              <div class="field"><label for="te-capacity">Capacity (kitne log)</label>
                <input id="te-capacity" type="number" min="1" max="100" step="1" value="${table.capacity ?? ''}" /></div>
              <div class="field"><label for="te-section">Section / area (optional)</label>
                <input id="te-section" maxlength="40" value="${TT.esc(table.section || '')}" /></div>
              <div class="actions">
                <button type="button" class="btn secondary" data-te-close>Wapas</button>
                <button type="button" class="btn" data-te-save>Save karo</button>
              </div>
            </div>
          </div>`;
        document.body.appendChild(slot);
        slot.querySelectorAll('[data-te-close]').forEach((b) =>
          b.addEventListener('click', () => slot.remove()));
        slot.querySelector('[data-te-save]').addEventListener('click', async (e) => {
          e.target.disabled = true;
          try {
            await staffApi(`/staff/tables/${table.id}`, {
              method: 'PATCH',
              body: JSON.stringify({
                label: slot.querySelector('#te-label').value.trim(),
                capacity: slot.querySelector('#te-capacity').value
                  ? Number(slot.querySelector('#te-capacity').value) : null,
                section: slot.querySelector('#te-section').value.trim() || null,
              }),
            });
            slot.remove();
            TT.toast('Table update ho gayi');
            await refresh();
          } catch (err) { TT.toast(err.message, true); e.target.disabled = false; }
        });
      }),
    );

    const printingForm = $('printing-settings');
    if (printingForm)
      printingForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = printingForm.querySelector('button[type="submit"]');
        btn.disabled = true;
        try {
          const minOrder = $('pr-minorder').value;
          const out = await staffApi('/staff/settings/printing', {
            method: 'PATCH',
            body: JSON.stringify({
              printPaperSize: $('pr-size').value,
              printCopies: Number($('pr-copies').value),
              maxBillPrints: Number($('pr-maxprints').value),
              printAutoBill: $('pr-autobill').checked,
              printAutoKot: $('pr-autokot').checked,
              printShowLogo: $('pr-logo').checked,
              printShowGstin: $('pr-gstin').checked,
              printShowTableOrder: $('pr-tableorder').checked,
              printDuplicateWatermark: $('pr-dup').checked,
              receiptHeader: $('pr-header').value.trim() || null,
              receiptFooter: $('pr-footer').value.trim() || null,
              maxQtyPerItem: Number($('pr-maxqtyitem').value),
              maxItemsPerOrder: Number($('pr-maxitems').value),
              maxQtyPerOrder: Number($('pr-maxqtyorder').value),
              maxActiveOrdersPerTable: Number($('pr-maxactive').value),
              minOrderAmountPaise: minOrder ? Math.round(Number(minOrder) * 100) : null,
            }),
          });
          printing = out.printing;
          TT.toast('Printing settings save ho gayi');
          btn.disabled = false;
        } catch (err) { TT.toast(err.message, true); btn.disabled = false; }
      });

    $('view-slot').querySelectorAll('[data-printer-test]').forEach((btn) =>
      btn.addEventListener('click', () => {
        if (!window.TableTurnReceipt) return;
        window.TableTurnReceipt.show({
          restaurantName: `${restaurantName || 'Restaurant'} — TEST`,
          receiptHeader: 'TEST PRINT — ye asli bill nahi hai',
          receiptFooter: 'TEST PRINT — ye asli bill nahi hai',
          tableLabel: 'TEST',
          orderLabel: 'TEST',
          billId: 'TEST-PRINT',
          paidAt: new Date().toISOString(),
          paid: true,
          items: [
            { name: 'Test Item (Masala Dosa)', quantity: 1, amountPaise: 12900 },
            { name: 'Test Item (Masala Chai)', quantity: 2, amountPaise: 8000 },
          ],
          subtotalPaise: 20900, cgstPaise: 523, sgstPaise: 523,
          gstRateBps: 500, totalPaise: 21946, paymentMethod: 'cash',
        }, { audience: 'staff', printSize: btn.dataset.printerTest });
      }),
    );

    $('guide-download')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        const res = await fetch('/staff/guide.pdf', { headers: authHeaders() });
        if (!res.ok) throw new Error('Guide download nahi hui — dobara try karo');
        const url = URL.createObjectURL(await res.blob());
        const a = document.createElement('a');
        a.href = url;
        a.download = 'TableTurn-Onboarding-Guide.pdf';
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        TT.toast('Guide PDF download ho gayi');
      } catch (err) { TT.toast(err.message, true); }
      btn.disabled = false;
    });


    // Menu photo: HD JPEG data URL (max 1600px, high quality), stepping
    // quality/size down only if needed to fit the API body limit.
    function compressPhoto(file) {
      return new Promise((resolve, reject) => {
        const img = new Image();
        const url = URL.createObjectURL(file);
        img.onload = () => {
          URL.revokeObjectURL(url);
          let maxSide = 1600;
          let quality = 0.9;
          let dataUrl = '';
          for (let attempt = 0; attempt < 6; attempt += 1) {
            const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
            const canvas = document.createElement('canvas');
            canvas.width = Math.round(img.width * scale);
            canvas.height = Math.round(img.height * scale);
            canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
            dataUrl = canvas.toDataURL('image/jpeg', quality);
            if (dataUrl.length < 850000) break;
            quality -= 0.08;
            maxSide = Math.round(maxSide * 0.8);
          }
          resolve(dataUrl);
        };
        img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Photo padh nahi paya')); };
        img.src = url;
      });
    }

    $('view-slot').querySelectorAll('[data-photo-change]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const picker = document.createElement('input');
        picker.type = 'file';
        picker.accept = 'image/*';
        picker.addEventListener('change', async () => {
          const file = picker.files && picker.files[0];
          if (!file) return;
          btn.disabled = true;
          try {
            const imageUrl = await compressPhoto(file);
            await staffApi(`/staff/menu/${btn.dataset.photoChange}`, {
              method: 'PATCH',
              body: JSON.stringify({ imageUrl }),
            });
            TT.toast('Photo lag gayi — customer menu me dikhegi');
            renderAdmin();
          } catch (err) {
            TT.toast(err.message, true);
            btn.disabled = false;
          }
        });
        picker.click();
      }),
    );

    $('add-item').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await staffApi('/staff/menu', {
          method: 'POST',
          body: JSON.stringify({
            name: $('item-name').value.trim(),
            category: $('item-category').value.trim(),
            pricePaise: Math.round(Number($('item-price').value) * 100),
            description: $('item-desc').value.trim() || null,
            isVeg: $('item-veg').value === 'veg',
            dietType: $('item-veg').value,
            variants: parsePriceList($('item-variants')?.value || ''),
            addons: parsePriceList($('item-addons')?.value || ''),
            spiceLevel: $('item-spice').value === '' ? null : Number($('item-spice').value),
            prepMinutes: $('item-prep').value === '' ? null : Number($('item-prep').value),
            imageUrl: await (async () => {
              const file = $('item-photo-file').files && $('item-photo-file').files[0];
              if (file) return compressPhoto(file);
              return $('item-photo-url').value.trim() || null;
            })(),
          }),
        });
        TT.toast('Menu item added');
        renderAdmin();
      } catch (err) {
        TT.toast(err.message, true);
      }
    });
  }

  /* ---------------- boot ---------------- */

  // Keep elapsed timers honest without re-rendering the whole board.
  setInterval(() => {
    document.querySelectorAll('[data-elapsed]').forEach((el) => {
      el.textContent = TT.elapsed(el.dataset.elapsed);
    });
  }, 30000);

  try {
    const saved = sessionStorage.getItem(TOKEN_KEY);
    if (saved) {
      session = JSON.parse(saved);
      enterApp().catch(() => {
        sessionStorage.removeItem(TOKEN_KEY);
        session = null;
        showLogin();
      });
    } else {
      showLogin();
    }
  } catch {
    showLogin();
  }
})();
