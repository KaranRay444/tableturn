/* Owner dashboard: login, all restaurants, onboard, enable/disable,
   plan status, staff password reset. Token in localStorage (owner only). */
'use strict';
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
  const money = (paise) => inr.format((paise || 0) / 100);
  let token = localStorage.getItem('tt_owner_token') || '';

  function toast(message, isError = false) {
    const el = document.createElement('div');
    el.className = 'o-toast' + (isError ? ' error' : '');
    el.textContent = message;
    $('o-toasts').appendChild(el);
    setTimeout(() => el.remove(), 4200);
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
            <span class="o-chip">${esc(r.planStatus)}</span>
          </div>
          <div class="o-rest-meta">
            Tables <strong>${r.tableCount}</strong> · Menu items <strong>${r.menuCount}</strong> ·
            Staff <strong>${r.staffCount}</strong> · GST <strong>${r.gstRateBps / 100}%</strong><br/>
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
        btn.addEventListener('click', async () => {
          try {
            if (btn.dataset.act === 'toggle') {
              const verb = rest.isActive ? 'disable' : 'enable';
              if (!confirm(`${rest.name} ko ${verb} karna hai?${rest.isActive ? ' Guest order aur staff login band ho jayega.' : ''}`)) return;
              await api(`/owner/api/restaurants/${id}`, {
                method: 'PATCH', body: JSON.stringify({ isActive: !rest.isActive }),
              });
              toast(`${rest.name} ${rest.isActive ? 'disabled' : 'enabled'} ho gaya`);
            } else if (btn.dataset.act === 'plan') {
              const plan = prompt('Plan status likho (trial / active / paused):', rest.planStatus);
              if (!plan) return;
              await api(`/owner/api/restaurants/${id}`, {
                method: 'PATCH', body: JSON.stringify({ planStatus: plan.trim() }),
              });
              toast('Plan update ho gaya');
            } else if (btn.dataset.act === 'subscription') {
              const amount = prompt('Monthly subscription amount ₹ me (khali = free/trial, amount unset):',
                rest.subscription?.amountPaise ? String(rest.subscription.amountPaise / 100) : '');
              if (amount === null) return;
              const status = prompt('Status (trial / active / expired / paused):', rest.subscription?.storedStatus || 'trial');
              if (!status) return;
              const renewal = prompt('Renewal / next due date (YYYY-MM-DD, khali chalega):', rest.subscription?.renewalDate || '');
              if (renewal === null) return;
              await api(`/owner/api/restaurants/${id}`, {
                method: 'PATCH',
                body: JSON.stringify({
                  subscriptionAmountPaise: amount.trim() === '' ? null : Math.round(Number(amount) * 100),
                  subscriptionStatus: status.trim(),
                  subscriptionRenewalDate: renewal.trim() === '' ? null : renewal.trim(),
                }),
              });
              toast('Subscription update ho gaya');
            } else if (btn.dataset.act === 'mark-paid') {
              const method = prompt('Payment kaise mila? (UPI / cash / note):', 'UPI');
              if (!method) return;
              const out = await api(`/owner/api/restaurants/${id}/subscription/mark-paid`, {
                method: 'POST', body: JSON.stringify({ methodNote: method.trim() }),
              });
              toast(`Paid mark ho gaya — agla renewal ${out.subscription.renewalDate}`);
            } else if (btn.dataset.act === 'reset') {
              const pw = prompt(`${rest.name} ke admin ka naya password (min 8 characters):`);
              if (!pw) return;
              const out = await api(`/owner/api/restaurants/${id}/reset-password`, {
                method: 'POST', body: JSON.stringify({ newPassword: pw }),
              });
              toast(`Password reset ho gaya — ${out.email} ko naya password safe tareeke se do`);
            } else if (btn.dataset.act === 'staff') {
              const email = prompt('Staff email:');
              if (!email) return;
              const role = prompt('Role (admin / waiter / kitchen / cashier):', 'waiter');
              if (!role) return;
              const pw = prompt('Staff password (min 8 characters):');
              if (!pw) return;
              await api(`/owner/api/restaurants/${id}/staff`, {
                method: 'POST',
                body: JSON.stringify({ email: email.trim(), role: role.trim(), password: pw }),
              });
              toast('Staff login ban gaya');
            }
            await load();
          } catch (err) {
            toast(err.message, true);
          }
        });
      });
    });
  }

  $('o-login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('o-login-submit').disabled = true;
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
    }
  });

  $('o-logout').addEventListener('click', () => {
    token = '';
    localStorage.removeItem('tt_owner_token');
    showLogin();
  });

  $('o-new-btn').addEventListener('click', () => {
    $('o-create').classList.remove('hidden');
    $('o-create').scrollIntoView({ behavior: 'smooth' });
  });
  $('c-cancel').addEventListener('click', () => $('o-create').classList.add('hidden'));

  $('o-create-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('c-submit').disabled = true;
    try {
      const out = await api('/owner/api/restaurants', {
        method: 'POST',
        body: JSON.stringify({
          name: $('c-name').value.trim(),
          adminEmail: $('c-admin-email').value.trim(),
          adminPassword: $('c-admin-password').value,
          tableCount: Number($('c-tables').value),
          gstRateBps: Math.round(Number($('c-gst').value) * 100),
          planStatus: $('c-plan').value,
        }),
      });
      const box = $('o-created');
      box.classList.remove('hidden');
      box.innerHTML = `<div class="o-created-box">
        <strong>${esc(out.restaurant.name)} ban gaya.</strong><br/>
        Admin login: <strong>${esc(out.admin.email)}</strong> (password jo tumne diya wahi — restaurant ko safe tareeke se do)<br/>
        Tables: ${out.tables.map((t) => esc(t.label)).join(', ')}<br/>
        Staff login page: <strong>${esc(location.origin)}/staff</strong><br/>
        Agla step: admin se menu + photo lagwao, phir staff Admin tab se QR print karke table par lagao.
      </div>`;
      toast('Restaurant onboard ho gaya');
      await load();
      box.scrollIntoView({ behavior: 'smooth' });
    } catch (err) {
      toast(err.message, true);
    } finally {
      $('c-submit').disabled = false;
    }
  });

  if (token) {
    api('/owner/api/me')
      .then((me) => { $('o-who').textContent = me.email; return load(); })
      .catch(() => { token = ''; localStorage.removeItem('tt_owner_token'); showLogin(); });
  } else {
    showLogin();
  }
})();
