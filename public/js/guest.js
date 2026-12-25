/* Guest page: menu, cart, live order tracking, bill + online payment.
   Authorised by the table QR token in the URL (/t/:qrToken). */
'use strict';

(() => {
  const qrToken = decodeURIComponent(location.pathname.split('/t/')[1] || '');
  const $ = (id) => document.getElementById(id);

  let state = null; // last GET /guest/:qrToken payload
  const cart = new Map(); // menuItemId -> { quantity, note }
  const CART_KEY = `tableturn.cart.${qrToken}`;
  let searchQuery = '';
  let vegOnly = false;

  /* Anti-mischief: this phone's stable device token binds to the table
     session on first order. Another phone scanning the same QR cannot
     order until staff approve it (or it enters the table PIN). */
  const DEVICE_KEY = 'tableturn.device';
  let deviceToken = '';
  try {
    deviceToken = localStorage.getItem(DEVICE_KEY) || '';
    if (!deviceToken) {
      deviceToken = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()))
        + '-' + Math.random().toString(36).slice(2, 12);
      localStorage.setItem(DEVICE_KEY, deviceToken);
    }
  } catch { deviceToken = 'device-' + Math.random().toString(36).slice(2, 14); }
  const deviceHeaders = () => ({ 'x-device-token': deviceToken });
  let tablePin = '';
  try { tablePin = sessionStorage.getItem(`tableturn.pin.${qrToken}`) || ''; } catch {}
  let checkoutId = null; // idempotency key for the current cart checkout

  // Cart survives a page refresh / accidental tab close on the guest phone.
  function saveCart() {
    try {
      const lines = [...cart.entries()].filter(([, l]) => l.quantity > 0);
      if (lines.length) localStorage.setItem(CART_KEY, JSON.stringify(lines));
      else localStorage.removeItem(CART_KEY);
    } catch { /* private mode etc. — cart just won't persist */ }
  }
  function restoreCart() {
    try {
      const saved = JSON.parse(localStorage.getItem(CART_KEY) || '[]');
      const valid = new Set(state.menu.map((m) => m.id));
      for (const [id, line] of saved) {
        if (valid.has(id) && line.quantity > 0) {
          cart.set(id, { quantity: Math.min(50, line.quantity), note: line.note || '' });
        }
      }
    } catch { /* ignore corrupt storage */ }
  }
  let paidBill = null; // set on bill:paid so the thank-you state survives refetch
  let paying = false;

  const STEPS = ['placed', 'accepted', 'preparing', 'ready', 'served'];
  const STEP_LABELS = ['Placed', 'Accepted', 'Preparing', 'Ready', 'Served'];

  function cartCount() {
    return [...cart.values()].reduce((n, line) => n + line.quantity, 0);
  }
  function cartTotalPaise() {
    if (!state) return 0;
    const byId = new Map(state.menu.map((m) => [m.id, m]));
    return [...cart.entries()].reduce(
      (sum, [id, line]) => sum + (byId.get(id)?.pricePaise || 0) * line.quantity,
      0,
    );
  }
  function orderingBlocked() {
    if (state?.bill && state.bill.status === 'unpaid') return true;
    // Occupied by another phone / table not opened by staff yet.
    if (state && state.canOrder === false) return true;
    return false;
  }

  let cartRestored = false;
  async function refresh() {
    state = await TT.api(`/guest/${encodeURIComponent(qrToken)}`, { headers: deviceHeaders() });
    if (!cartRestored) {
      restoreCart();
      cartRestored = true;
    }
    render();
  }

  function render() {
    $('loading').classList.add('hidden');
    $('content').classList.remove('hidden');
    $('restaurant-name').textContent = state.restaurant?.name || 'Restaurant';
    $('table-sub').textContent = `Table ${state.table.label} · Order from your phone, no signup`;
    document.title = `${state.restaurant?.name || 'TableTurn'} — Table ${state.table.label}`;
    renderBanner();
    renderBill();
    renderOrders();
    renderSpecial();
    renderMenu();
    renderCartBar();
  }

  function renderBanner() {
    const slot = $('banner');
    if (paidBill) {
      slot.innerHTML = `<div class="banner ok"><strong>Payment received — thank you.</strong>
        Your table is settled (${TT.money(paidBill.totalPaise)}). You can order again any time.</div>`;
    } else if (state.tableNotOpen) {
      slot.innerHTML = `<div class="banner warn"><strong>Table abhi open nahi hai.</strong>
        Staff ko bolo table open karke PIN de dein, phir yahin order ho jayega.</div>`;
    } else if (state.tableOccupied && !state.deviceApproved && !state.needsPin) {
      slot.innerHTML = `<div class="banner warn"><strong>Table occupied hai.</strong>
        Dusre phone se order chal raha hai. Agar ye aapki hi table hai to staff se
        confirm karo — wo "Allow new device" kar denge, phir refresh karo.</div>`;
    } else if (state.needsPin && !state.deviceApproved) {
      slot.innerHTML = `<div class="banner warn"><strong>Table PIN lagega.</strong>
        Staff ne jo 4-digit PIN diya hai, order karte time wahi daalna hai. Ek baar hi lagega.</div>`;
    } else if (orderingBlocked()) {
      slot.innerHTML = `<div class="banner warn"><strong>Bill is ready.</strong>
        New orders are paused until this bill is paid.</div>`;
    } else {
      slot.innerHTML = '';
    }
  }

  function billLinesHtml() {
    // Aggregate every non-cancelled order line for the bill view.
    const lines = new Map();
    for (const order of state.orders) {
      if (order.status === 'cancelled') continue;
      for (const item of order.items) {
        const key = `${item.name}|${item.pricePaise}`;
        const line = lines.get(key) || { name: item.name, pricePaise: item.pricePaise, quantity: 0 };
        line.quantity += item.quantity;
        lines.set(key, line);
      }
    }
    return [...lines.values()]
      .map(
        (l) => `<div class="row"><span>${TT.esc(l.name)} × ${l.quantity}</span>
          <span class="num">${TT.money(l.pricePaise * l.quantity)}</span></div>`,
      )
      .join('');
  }

  function renderBill() {
    const slot = $('bill-slot');
    const bill = state.bill;
    if (!bill || bill.status === 'paid') {
      slot.innerHTML = '';
      return;
    }
    const gstRate = bill.subtotalPaise
      ? Math.round(((bill.cgstPaise + bill.sgstPaise) / bill.subtotalPaise) * 100)
      : 0;
    const payArea = state.paymentsEnabled
      ? `<button class="btn block" id="pay-online" ${paying ? 'disabled' : ''}>
           ${paying ? 'Confirming payment…' : `Pay ${TT.money(bill.totalPaise)} online`}
         </button>
         <p class="muted small" style="text-align:center;margin:10px 0 0">
           UPI, cards and netbanking via Razorpay. Prefer cash? Pay at the counter.</p>`
      : `<div class="banner warn" style="margin:0">Please pay at the counter —
           online payment is not enabled here.</div>`;
    slot.innerHTML = `
      <section class="card bill-card">
        <h2>Your bill</h2>
        <div class="muted small">Table ${TT.esc(state.table.label)}</div>
        <div class="totals">
          ${billLinesHtml()}
          <div class="row"><span>Subtotal</span><span class="num">${TT.money(bill.subtotalPaise)}</span></div>
          <div class="row muted"><span>CGST (${gstRate / 2}%)</span><span class="num">${TT.money(bill.cgstPaise)}</span></div>
          <div class="row muted"><span>SGST (${gstRate / 2}%)</span><span class="num">${TT.money(bill.sgstPaise)}</span></div>
          <div class="row grand"><span>Total</span><span class="num">${TT.money(bill.totalPaise)}</span></div>
        </div>
        ${payArea}
      </section>`;
    const payBtn = $('pay-online');
    if (payBtn) payBtn.addEventListener('click', payOnline);
  }

  async function payOnline() {
    if (paying) return;
    paying = true;
    renderBill();
    try {
      const { razorpay } = await TT.api(
        `/guest/${encodeURIComponent(qrToken)}/bill/payment-order`,
        { method: 'POST', body: '{}', headers: deviceHeaders() },
      );
      await TT.openRazorpayCheckout(razorpay, `Table ${state.table.label} bill`);
      // Checkout success is not proof of payment — the webhook is. Stay in
      // the confirming state until bill:paid arrives or a refetch shows it.
      TT.toast('Payment submitted. Confirming with the restaurant…');
      for (let i = 0; i < 10 && paying; i += 1) {
        await new Promise((r) => setTimeout(r, 2000));
        await refresh().catch(() => {});
        if (!state.bill || state.bill.status === 'paid') break;
      }
    } catch (err) {
      if (err.code === 'PAYMENTS_NOT_CONFIGURED') {
        state.paymentsEnabled = false;
        TT.toast('Online payment is not enabled here. Please pay at the counter.', true);
      } else {
        TT.toast(err.message, true);
      }
    } finally {
      paying = false;
      render();
    }
  }

  function progressHtml(status) {
    if (status === 'cancelled') return '';
    const effective = status === 'billed' || status === 'paid' ? 'served' : status;
    const idx = STEPS.indexOf(effective);
    const bars = STEPS.map((_, i) => `<span class="${i <= idx ? 'done' : ''}"></span>`).join('');
    const labels = STEP_LABELS.map((l) => `<span>${l}</span>`).join('');
    return `<div class="progress">${bars}</div><div class="progress-labels">${labels}</div>`;
  }

  function renderOrders() {
    const slot = $('orders-slot');
    const orders = [...state.orders].reverse();
    if (!orders.length) {
      slot.innerHTML = '';
      return;
    }
    slot.innerHTML =
      '<h2 class="section-title" style="margin-top:20px">Your orders</h2>' +
      orders
        .map(
          (order) => `
          <article class="card order-card">
            <div class="head">
              <span class="muted small">${TT.elapsed(order.createdAt)} ago</span>
              ${TT.statusChip(order.status)}
            </div>
            <div class="lines">
              ${order.items
                .map(
                  (i) => `<div><span>${TT.esc(i.name)} × ${i.quantity}${
                    i.note ? ` <span class="muted">(${TT.esc(i.note)})</span>` : ''
                  }</span><span class="num">${TT.money(i.pricePaise * i.quantity)}</span></div>`,
                )
                .join('')}
            </div>
            ${progressHtml(order.status)}
          </article>`,
        )
        .join('');
  }

  function visibleMenu() {
    const q = searchQuery.trim().toLowerCase();
    return state.menu.filter(
      (m) =>
        (!vegOnly || m.isVeg) &&
        (!q ||
          m.name.toLowerCase().includes(q) ||
          (m.description || '').toLowerCase().includes(q) ||
          m.category.toLowerCase().includes(q)),
    );
  }

  function badgesHtml(item) {
    const parts = [
      item.isVeg
        ? '<span class="mark veg" title="Vegetarian"><span></span></span>'
        : '<span class="mark nonveg" title="Non-vegetarian"><span></span></span>',
    ];
    if (item.spiceLevel >= 2) parts.push(`<span class="badge spice">${'🌶'.repeat(item.spiceLevel - 1)} Spicy</span>`);
    else if (item.spiceLevel === 1) parts.push('<span class="badge">Mild spice</span>');
    if (item.prepMinutes) parts.push(`<span class="badge">${item.prepMinutes} min</span>`);
    return `<span class="badges">${parts.join('')}</span>`;
  }

  function categories() {
    return [...new Set(visibleMenu().map((m) => m.category))];
  }

  const CAT_ICON = {
    'South Indian': '◎', Main: '♨', Breads: '◍',
    Chinese: '≋', Beverages: '☕', Desserts: '✿',
  };

  function controlHtml(item, blocked) {
    const qty = cart.get(item.id)?.quantity || 0;
    if (blocked) return '';
    return qty === 0
      ? `<button type="button" class="add-btn" data-add="${item.id}">Add +</button>`
      : `<span class="stepper">
           <button type="button" data-dec="${item.id}" aria-label="Remove one">−</button>
           <span class="qty num">${qty}</span>
           <button type="button" data-inc="${item.id}" aria-label="Add one">+</button>
         </span>`;
  }

  function bindControls(root) {
    root.querySelectorAll('[data-add],[data-inc]').forEach((btn) =>
      btn.addEventListener('click', () => changeQty(btn.dataset.add || btn.dataset.inc, 1)),
    );
    root.querySelectorAll('[data-dec]').forEach((btn) =>
      btn.addEventListener('click', () => changeQty(btn.dataset.dec, -1)),
    );
  }

  /* Today's Special: priciest mains first — horizontal photo cards. */
  function renderSpecial() {
    const slot = $('special-slot');
    if (!slot) return;
    if (searchQuery.trim() || vegOnly) { slot.innerHTML = ''; return; }
    const picks = [...state.menu]
      .sort((a, b) => b.pricePaise - a.pricePaise)
      .slice(0, 5);
    if (!picks.length) { slot.innerHTML = ''; return; }
    const blocked = orderingBlocked();
    slot.innerHTML = `
      <div class="special-head">
        <h2>★ Today's Special</h2><span>chef ke favourite</span>
      </div>
      <div class="special-row">
        ${picks.map((item) => `
          <article class="special-card">
            <img src="${TT.dishImg(item)}" alt="${TT.esc(item.name)}" loading="lazy" />
            <span class="dish-badge">★ ${TT.dishRating(item)}</span>
            <div class="special-body">
              <div class="dish-name">${badgesHtml(item)}${TT.esc(item.name)}</div>
              <div class="dish-foot">
                <strong class="num">${TT.money(item.pricePaise)}</strong>
                ${controlHtml(item, blocked)}
              </div>
            </div>
          </article>`).join('')}
      </div>`;
    bindControls(slot);
  }

  function renderMenu() {
    const cats = categories();
    $('cat-bar').innerHTML = cats
      .map(
        (c, i) =>
          `<button type="button" class="cat-chip${i === 0 ? ' active' : ''}" data-cat="${TT.esc(c)}"><span aria-hidden="true">${CAT_ICON[c] || '✦'}</span>${TT.esc(c)}</button>`,
      )
      .join('');
    $('cat-bar').querySelectorAll('.cat-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        $('cat-bar').querySelectorAll('.cat-chip').forEach((c) => c.classList.remove('active'));
        chip.classList.add('active');
        document
          .getElementById(`cat-${CSS.escape(chip.dataset.cat)}`)
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });

    const blocked = orderingBlocked();
    if (!cats.length) {
      $('menu-slot').innerHTML =
        '<div class="empty">Nothing matches. Try a different search.</div>';
      return;
    }
    $('menu-slot').innerHTML = cats
      .map((cat) => {
        const items = visibleMenu().filter((m) => m.category === cat);
        return `<h2 class="section-title menu-cat" id="cat-${TT.esc(cat)}"><span class="cat-ico" aria-hidden="true">${CAT_ICON[cat] || '✦'}</span>${TT.esc(cat)}<span class="cat-count">${items.length}</span></h2>` +
          items
            .map((item) => `
              <article class="card menu-item">
                <div class="dish-thumb">
                  <img src="${TT.dishImg(item)}" alt="${TT.esc(item.name)}" loading="lazy" />
                  <span class="dish-badge">★ ${TT.dishRating(item)}</span>
                </div>
                <div class="info">
                  <div class="name">${badgesHtml(item)}${TT.esc(item.name)}</div>
                  ${item.description ? `<div class="desc">${TT.esc(item.description)}</div>` : ''}
                  <div class="menu-foot">
                    <span class="price num">${TT.money(item.pricePaise)}</span>
                    ${controlHtml(item, blocked)}
                  </div>
                </div>
              </article>`)
            .join('');
      })
      .join('');

    bindControls($('menu-slot'));
  }

  function changeQty(menuItemId, delta) {
    const line = cart.get(menuItemId) || { quantity: 0, note: '' };
    line.quantity = Math.max(0, Math.min(50, line.quantity + delta));
    if (line.quantity === 0) cart.delete(menuItemId);
    else cart.set(menuItemId, line);
    saveCart();
    paidBill = null;
    renderSpecial();
    renderMenu();
    renderCartBar();
    if (!$('sheet-slot').innerHTML) return;
    renderSheet();
  }

  function renderCartBar() {
    const bar = $('cart-bar');
    const count = cartCount();
    const badge = $('bnav-cart-count');
    if (badge) {
      badge.textContent = count;
      badge.classList.toggle('hidden', !count);
    }
    if (!count || orderingBlocked()) {
      bar.classList.add('hidden');
      return;
    }
    bar.classList.remove('hidden');
    $('cart-bar-label').textContent = `🛒 View cart · ${count} item${count > 1 ? 's' : ''}`;
    $('cart-bar-total').textContent = `${TT.money(cartTotalPaise())} →`;
  }

  function renderSheet() {
    const byId = new Map(state.menu.map((m) => [m.id, m]));
    const lines = [...cart.entries()].filter(([, l]) => l.quantity > 0);
    if (!lines.length) {
      $('sheet-slot').innerHTML = '';
      return;
    }
    $('sheet-slot').innerHTML = `
      <div class="sheet-backdrop" id="sheet-backdrop">
        <div class="sheet" role="dialog" aria-label="Your cart">
          <h2>Your order</h2>
          <div class="muted small">Table ${TT.esc(state.table.label)} · taxes added on the bill</div>
          <div>
            ${lines
              .map(([id, line]) => {
                const item = byId.get(id);
                return `<div class="cart-line">
                  <img class="cart-thumb" src="${TT.dishImg(item)}" alt="" loading="lazy" />
                  <div class="info">
                    <div><strong>${TT.esc(item.name)}</strong>
                      <span class="muted num">· ${TT.money(item.pricePaise * line.quantity)}</span></div>
                    <input class="note-input" data-note="${id}" maxlength="200"
                      placeholder="Note for the kitchen (optional)" value="${TT.esc(line.note)}" />
                  </div>
                  <span class="stepper">
                    <button type="button" data-dec="${id}" aria-label="Remove one">−</button>
                    <span class="qty num">${line.quantity}</span>
                    <button type="button" data-inc="${id}" aria-label="Add one">+</button>
                  </span>
                </div>`;
              })
              .join('')}
          </div>
          <div class="totals">
            <div class="row grand"><span>Total</span><span class="num">${TT.money(cartTotalPaise())}</span></div>
          </div>
          ${state.needsPin && !state.deviceApproved ? `
          <div class="pin-box">
            <label for="table-pin">Table PIN (staff se mila 4-digit)</label>
            <input id="table-pin" inputmode="numeric" autocomplete="one-time-code"
              maxlength="4" pattern="[0-9]{4}" placeholder="• • • •" value="${TT.esc(tablePin)}" />
          </div>` : ''}
          <button class="btn block" id="place-order">Place order</button>
          <button class="btn secondary block" id="close-sheet" style="margin-top:10px">Back to menu</button>
        </div>
      </div>`;

    $('sheet-backdrop').addEventListener('click', (e) => {
      if (e.target.id === 'sheet-backdrop') $('sheet-slot').innerHTML = '';
    });
    $('close-sheet').addEventListener('click', () => ($('sheet-slot').innerHTML = ''));
    $('sheet-slot').querySelectorAll('[data-inc]').forEach((btn) =>
      btn.addEventListener('click', () => changeQty(btn.dataset.inc, 1)),
    );
    $('sheet-slot').querySelectorAll('[data-dec]').forEach((btn) =>
      btn.addEventListener('click', () => changeQty(btn.dataset.dec, -1)),
    );
    $('sheet-slot').querySelectorAll('[data-note]').forEach((input) =>
      input.addEventListener('input', () => {
        const line = cart.get(input.dataset.note);
        if (line) { line.note = input.value; saveCart(); }
      }),
    );
    $('place-order').addEventListener('click', placeOrder);
  }

  async function placeOrder() {
    const btn = $('place-order');
    btn.disabled = true;
    btn.textContent = 'Placing order…';
    const pinInput = $('table-pin');
    if (pinInput) {
      tablePin = pinInput.value.trim();
      try { sessionStorage.setItem(`tableturn.pin.${qrToken}`, tablePin); } catch {}
      if (!/^\d{4}$/.test(tablePin)) {
        TT.toast('Staff wala 4-digit Table PIN daalo', true);
        btn.disabled = false;
        btn.textContent = 'Place order';
        pinInput.focus();
        return;
      }
    }
    if (!checkoutId) {
      checkoutId = 'co-' + Date.now() + '-' + Math.random().toString(36).slice(2, 10);
    }
    try {
      await TT.api(`/guest/${encodeURIComponent(qrToken)}/orders`, {
        method: 'POST',
        headers: deviceHeaders(),
        body: JSON.stringify({
          items: [...cart.entries()].map(([menuItemId, line]) => ({
            menuItemId,
            quantity: line.quantity,
            ...(line.note.trim() ? { note: line.note.trim() } : {}),
          })),
          deviceToken,
          clientOrderId: checkoutId,
          ...(state.needsPin && !state.deviceApproved && tablePin ? { pin: tablePin } : {}),
        }),
      });
      checkoutId = null;
      cart.clear();
      saveCart();
      $('sheet-slot').innerHTML = '';
      TT.toast('Order placed. The kitchen has it.');
      await refresh();
      $('orders-slot').scrollIntoView({ behavior: 'smooth' });
    } catch (err) {
      TT.toast(err.message, true);
      btn.disabled = false;
      btn.textContent = 'Place order';
      refresh().catch(() => {});
    }
  }

  $('cart-bar').addEventListener('click', renderSheet);
  document.querySelectorAll('.bnav').forEach((btn) =>
    btn.addEventListener('click', () => {
      document.querySelectorAll('.bnav').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      if (btn.dataset.nav === 'cart') {
        if (cartCount()) renderSheet();
        else TT.toast('Cart khaali hai — kuchh delicious add karo');
      } else if (btn.dataset.nav === 'orders') {
        ($('orders-slot').firstElementChild || $('menu-slot'))
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        if (!state?.orders?.length) TT.toast('Abhi koi order nahi — menu se shuru karo');
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }),
  );
  $('menu-search').addEventListener('input', (e) => {
    searchQuery = e.target.value;
    if (state) { renderSpecial(); renderMenu(); }
  });
  $('veg-only').addEventListener('change', (e) => {
    vegOnly = e.target.checked;
    if (state) { renderSpecial(); renderMenu(); }
  });

  function connectSocket() {
    const socket = io({ auth: { qrToken, deviceToken } });
    socket.on('connect', () => {
      $('conn').classList.add('live');
      $('conn-text').textContent = 'Live';
    });
    socket.on('disconnect', () => {
      $('conn').classList.remove('live');
      $('conn-text').textContent = 'Reconnecting';
    });
    const onEvent = () => refresh().catch(() => {});
    socket.on('order:created', onEvent);
    socket.on('order:updated', (order) => {
      if (order.status === 'ready') TT.toast('Your order is ready.');
      onEvent();
    });
    socket.on('bill:created', () => {
      TT.toast('Your bill is ready.');
      onEvent();
    });
    socket.on('device:approved', () => {
      TT.toast('Staff ne approve kar diya — ab order kar sakte ho');
      onEvent();
    });
    socket.on('session:closed', () => onEvent());
    socket.on('bill:paid', (bill) => {
      paidBill = bill;
      paying = false;
      refresh().catch(() => render());
    });
  }

  (async () => {
    if (!qrToken) {
      $('loading').classList.add('hidden');
      $('fatal').classList.remove('hidden');
      $('fatal').innerHTML =
        '<div class="empty">This link is missing its table code. Please scan the QR code on your table again.</div>';
      return;
    }
    try {
      await refresh();
      connectSocket();
      setInterval(() => refresh().catch(() => {}), 20000);
    } catch (err) {
      $('loading').classList.add('hidden');
      $('fatal').classList.remove('hidden');
      $('fatal').innerHTML = `<div class="empty">${TT.esc(
        err.status === 404
          ? 'We could not find this table. Please scan the QR code on your table again.'
          : 'Something went wrong loading the menu. Please try again.',
      )}</div>`;
    }
  })();
})();
