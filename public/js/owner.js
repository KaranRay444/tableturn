/* Owner dashboard: login, all restaurants, onboard, enable/disable,
   plan status, subscription, staff password reset. Token in
   localStorage (owner only). Batch A (29 Dec 2026): every action is a
   proper cream/black modal form with validation — no browser
   browser popups anywhere. */
'use strict';
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
  const money = (paise) => inr.format((paise || 0) / 100);
  let token = localStorage.getItem('tt_owner_token') || '';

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

  async function load() {
    const { restaurants, date } = await api('/owner/api/restaurants');
    $('o-login').classList.add('hidden');
    $('o-main').classList.remove('hidden');
    $('o-logout').classList.remove('hidden');
    $('o-who').classList.remove('hidden');
    $('o-sub').textContent = `Sab restaurants — aaj (${date}) ki sale ke saath.`;

    const active = restaurants.filter((r) => r.isActive).length;
    const todayRevenue = restaurants.reduce((s, r) => s + r.today.revenuePaise, 0);
    const todayOrders = restaurants.reduce((s, r) => s + r.today.ordersPlaced, 0);
    $('o-stats').innerHTML = `
      <div class="o-stat"><div class="v">${active}/${restaurants.length}</div><div class="l">Active restaurants</div></div>
      <div class="o-stat"><div class="v">${money(todayRevenue)}</div><div class="l">Aaj ki sale (sab)</div></div>
      <div class="o-stat"><div class="v">${todayOrders}</div><div class="l">Aaj ke orders</div></div>`;

    $('o-list').innerHTML = restaurants.length
      ? restaurants.map((r) => `
        <article class="o-rest ${r.isActive ? '' : 'off'}" data-id="${esc(r.id)}">
          <div class="o-rest-top">
            <span class="o-rest-name">${esc(r.name)}</span>
            <span class="o-chip ${r.isActive ? 'on' : 'off'}">${r.isActive ? 'Active' : 'Disabled'}</span>
            <span class="o-chip ${r.isOpen === false ? 'closed' : 'open'}">${r.isOpen === false ? 'Closed' : 'Open'}</span>
            <span class="o-chip">${esc(r.planStatus)}</span>
          </div>
          <div class="o-rest-meta">
            Tables <strong>${r.tableCount}</strong> · Menu items <strong>${r.menuCount}</strong> ·
            Staff <strong>${r.staffCount}</strong> · GST <strong>${r.gstRateBps / 100}%</strong>
            ${r.openingHoursNote ? `· Timing <strong>${esc(r.openingHoursNote)}</strong>` : ''}<br/>
            Aaj: <strong>${r.today.ordersPlaced} orders</strong> · <strong>${r.today.billsPaid} bills paid</strong> ·
            sale <strong>${money(r.today.revenuePaise)}</strong><br/>
            Subscription: <strong>${esc(r.subscription?.status || 'trial')}</strong> ·
            ${r.subscription?.amountPaise ? `<strong>${money(r.subscription.amountPaise)}/month</strong>` : 'amount set nahi (free/trial)'} ·
            renewal <strong>${esc(r.subscription?.renewalDate || '—')}</strong>
            ${r.subscription?.lastPaidDate ? `· last paid ${esc(r.subscription.lastPaidDate)} (${esc(r.subscription.lastPaidMethod || '—')})` : ''}
            ${r.subscription?.warning ? '<br/><strong style="color:#b3352b">Renewal due hai — restaurant band nahi hua, sirf warning hai.</strong>' : ''}
          </div>
          <div class="o-actions">
            <button type="button" class="o-btn ghost small" data-act="toggle">${r.isActive ? 'Disable karo' : 'Enable karo'}</button>
            <button type="button" class="o-btn ghost small" data-act="plan">Plan badlo</button>
            <button type="button" class="o-btn ghost small" data-act="subscription">Subscription set karo</button>
            <button type="button" class="o-btn ghost small" data-act="mark-paid">Subscription paid mark karo</button>
            <button type="button" class="o-btn ghost small" data-act="reset">Admin password reset</button>
            <button type="button" class="o-btn ghost small" data-act="staff">Staff add karo</button>
          </div>
        </article>`).join('')
      : '<div class="o-card"><p class="o-muted">Abhi koi restaurant nahi hai. “Naya restaurant” se pehla onboard karo.</p></div>';

    $('o-list').querySelectorAll('.o-rest').forEach((card) => {
      const id = card.dataset.id;
      const rest = restaurants.find((r) => r.id === id);
      card.querySelectorAll('[data-act]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const act = btn.dataset.act;
          if (act === 'toggle') {
            confirmModal({
              title: rest.isActive ? 'Restaurant disable karo' : 'Restaurant enable karo',
              message: rest.isActive
                ? `${rest.name} ko disable karna hai? Guest order aur staff login band ho jayega.`
                : `${rest.name} ko enable karna hai? Guest order aur staff login dobara chalega.`,
              submitLabel: rest.isActive ? 'Disable karo' : 'Enable karo',
              danger: rest.isActive,
              onConfirm: async () => {
                await api(`/owner/api/restaurants/${id}`, {
                  method: 'PATCH', body: JSON.stringify({ isActive: !rest.isActive }),
                });
                toast(`${rest.name} ${rest.isActive ? 'disabled' : 'enabled'} ho gaya`);
                await load();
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
                toast('Plan update ho gaya');
                await load();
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
                <label>Renewal / next due date
                  <input name="renewal" type="date" value="${esc(rest.subscription?.renewalDate || '')}" /></label>
                <div class="o-field-note">Date khali chalegi. Expiry par sirf warning dikhegi, restaurant band nahi hoga.</div>`,
              submitLabel: 'Subscription save karo',
              onSubmit: async (form) => {
                const amountRaw = String(form.get('amount') || '').trim();
                const renewal = String(form.get('renewal') || '').trim();
                let amountPaise = null;
                if (amountRaw !== '') {
                  const amount = Number(amountRaw);
                  if (!Number.isFinite(amount) || amount < 0) {
                    throw new Error('Amount sahi daalo — 0 ya usse zyada, ya khali chhodo free/trial ke liye.');
                  }
                  amountPaise = Math.round(amount * 100);
                }
                if (renewal !== '' && !dateOk(renewal)) {
                  throw new Error('Renewal date sahi chuno ya khali chhodo.');
                }
                await api(`/owner/api/restaurants/${id}`, {
                  method: 'PATCH',
                  body: JSON.stringify({
                    subscriptionAmountPaise: amountPaise,
                    subscriptionStatus: String(form.get('status')),
                    subscriptionRenewalDate: renewal === '' ? null : renewal,
                  }),
                });
                toast('Subscription update ho gaya');
                await load();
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
                toast(`Paid mark ho gaya — agla renewal ${out.subscription.renewalDate}`);
                await load();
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
                await load();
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
                toast('Staff login ban gaya');
                await load();
              },
            });
          }
        });
      });
    });
  }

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
      await load();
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

  /* Onboard restaurant — modal form (Batch A). */
  $('o-new-btn').addEventListener('click', () => {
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
          </select></label>
        <div id="o-created" class="hidden"></div>`,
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
        toast('Restaurant onboard ho gaya');
        await load();
        // Success summary in its own modal so it is not lost on reload.
        openModal({
          title: 'Restaurant ban gaya',
          bodyHtml: `<div class="o-created-box" style="margin-top:0">
            <strong>${esc(out.restaurant.name)} ban gaya.</strong><br/>
            Admin login: <strong>${esc(out.admin.email)}</strong> (password jo tumne diya wahi — restaurant ko safe tareeke se do)<br/>
            Tables: ${out.tables.map((t) => esc(t.label)).join(', ')}<br/>
            Staff login page: <strong>${esc(location.origin)}/staff</strong><br/>
            Agla step: admin se menu + photo lagwao, phir staff Admin tab se QR print karke table par lagao.
          </div>`,
          submitLabel: 'Samajh gaya',
          onSubmit: async () => {},
        });
      },
    });
  });

  if (token) {
    api('/owner/api/me')
      .then((me) => { $('o-who').textContent = me.email; return load(); })
      .catch(() => { token = ''; localStorage.removeItem('tt_owner_token'); showLogin(); });
  } else {
    showLogin();
  }
})();
