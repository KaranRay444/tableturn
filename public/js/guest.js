/* Guest page (customer QR site): reel-style menu, bag, live order
   tracking, bill + online payment, receipt.
   Authorised by the table QR token in the URL (/t/:qrToken). */
'use strict';

(() => {
  const qrToken = decodeURIComponent(location.pathname.split('/t/')[1] || '');
  const $ = (id) => document.getElementById(id);
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  let state = null; // last GET /guest/:qrToken payload
  const cart = new Map(); // menuItemId -> { quantity, note }
  const CART_KEY = `tableturn.cart.${qrToken}`;
  const FAV_KEY = 'tableturn.favourites';
  let searchQuery = '';
  let vegOnly = false;
  let activeCategory = 'All';
  let currentView = 'menu';
  let menuAnimated = false;
  let bagError = '';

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

  // Favourites (heart on cards) — this phone only.
  let favourites = new Set();
  try { favourites = new Set(JSON.parse(localStorage.getItem(FAV_KEY) || '[]')); } catch {}
  function saveFavourites() {
    try { localStorage.setItem(FAV_KEY, JSON.stringify([...favourites])); } catch {}
  }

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
      for (const [key, line] of saved) {
        const menuItemId = line.menuItemId || key;
        if (valid.has(menuItemId) && line.quantity > 0) {
          const restored = {
            menuItemId,
            variantId: line.variantId || null,
            addonIds: line.addonIds || [],
            quantity: Math.min(100, line.quantity),
            note: line.note || '',
          };
          cart.set(lineKey(menuItemId, restored.variantId, restored.addonIds), restored);
        }
      }
    } catch { /* ignore corrupt storage */ }
  }
  let paidBill = null; // set on bill:paid so the thank-you state survives refetch
  let paidOrdersSnapshot = []; // order lines captured at bill:paid (session then closes)
  let paying = false;
  let payMethod = null; // selected payment method on the bill screen
  let claimBusy = false;
  let billBusy = false;
  let utrDraft = ''; // survives the 20s poll re-render while typing

  const STEPS = ['placed', 'accepted', 'preparing', 'ready', 'served'];
  const STEP_LABELS = ['Placed', 'Accepted', 'Preparing', 'Ready', 'Served'];

  const HEART_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg>';
  const GRID_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>';

  function itemImg(item) {
    return item?.imageUrl || TT.dishImg(item);
  }
  // Photo fail (offline / dead URL) must never show a broken-image icon:
  // every dish photo falls back to the local illustration.
  function imgFallback(item) {
    return `onerror="this.onerror=null;this.src='${TT.dishImg(item)}'"`;
  }
  function cartCount() {
    return [...cart.values()].reduce((n, line) => n + line.quantity, 0);
  }
  // Cart line key: item + variant + add-ons — Half aur Full alag line.
  const lineKey = (menuItemId, variantId, addonIds) =>
    [menuItemId, variantId || '', [...(addonIds || [])].sort().join('+')].join('|');
  function unitPriceOf(item, line) {
    if (!item) return 0;
    let price = item.pricePaise;
    const variant = (item.variants || []).find((v) => v.id === line?.variantId);
    if (variant) price = variant.pricePaise;
    for (const id of line?.addonIds || []) {
      const addon = (item.addons || []).find((a) => a.id === id);
      if (addon) price += addon.pricePaise;
    }
    return price;
  }
  function lineLabel(item, line) {
    const parts = [item.name];
    const variant = (item.variants || []).find((v) => v.id === line?.variantId);
    if (variant) parts.push(`(${variant.name})`);
    const addons = (line?.addonIds || [])
      .map((id) => (item.addons || []).find((a) => a.id === id)?.name)
      .filter(Boolean);
    if (addons.length) parts.push(`+ ${addons.join(', ')}`);
    return parts.join(' ');
  }
  const NOTE_CHIPS = ['Kam mirchi', 'Zyada mirchi', 'Jain (no onion-garlic)', 'No onion', 'No garlic', 'Kam tel', 'Bina dhania'];
  function cartTotalPaise() {
    if (!state) return 0;
    const byId = new Map(state.menu.map((m) => [m.id, m]));
    return [...cart.values()].reduce(
      (sum, line) => sum + unitPriceOf(byId.get(line.menuItemId), line) * line.quantity,
      0,
    );
  }
  function orderingBlocked() {
    // Bill pending par bhi naya order staff-confirm + hold ho sakta hai
    // (confirm/open mode) — sirf strict mode me rukta hai.
    if (state?.bill && state.bill.status === 'unpaid'
      && (state.sessionConfirmMode || 'confirm') === 'strict') return true;
    if (state && state.canOrder === false) return true;
    return false;
  }
  function blockedReason() {
    if (state && state.restaurantOpen === false) return 'Restaurant abhi band hai — naya order nahi hoga.';
    if (state?.bill && state.bill.status === 'unpaid') return 'Bill pending hai — naya order staff confirm karega, bill clear hote hi chalega.';
    if (state?.tableNotOpen) return 'Table abhi open nahi hai — staff se table open karwao.';
    if (state?.tableOccupied && !state.deviceApproved) return 'Table par pehle se order chal raha hai — order bhejo, staff confirm kar dega.';
    return 'Abhi order nahi ho sakta — staff se confirm karo.';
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

  let initialViewApplied = false;
  function render() {
    $('loading').classList.add('hidden');
    $('content').classList.remove('hidden');
    document.querySelectorAll('.g-nav-btn').forEach((btn) => { btn.disabled = false; });
    if (!initialViewApplied) {
      initialViewApplied = true;
      setView(viewFromHash(), false);
    }
    const name = state.restaurant?.name || 'Restaurant';
    $('restaurant-name').textContent = name;
    $('restaurant-avatar').textContent = (name.trim()[0] || 'R').toUpperCase();
    $('table-sub').textContent = `Table ${state.table.label} · Scan karke order`;
    document.title = `${name} — Table ${state.table.label}`;
    renderBanner();
    renderBill();
    renderOrders();
    renderCategories();
    renderMenu();
    // Don't clobber a note/PIN the guest is typing when the poll lands.
    const active = document.activeElement;
    const typingInBag = active && $('bag-slot').contains(active)
      && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA');
    if (!typingInBag) renderBag();
    renderNav();
    maybeShowReceipt();
    if (state.pendingRequest && !waitingDismissed.has(state.pendingRequest.id)) {
      showWaiting(state.pendingRequest);
    }
  }

  /* ---------------- views / nav ----------------
     Hash routing (#menu/#bag/#orders): refresh keeps the view, browser
     back walks views instead of leaving the table page, and the item
     sheet is a history entry so back closes it first. */
  const VIEWS = ['menu', 'bag', 'orders'];
  function viewFromHash() {
    const h = location.hash.replace('#', '');
    return VIEWS.includes(h) ? h : 'menu';
  }
  function setView(view, push = true) {
    if (!VIEWS.includes(view)) view = 'menu';
    currentView = view;
    for (const v of VIEWS) {
      $(`view-${v}`).classList.toggle('hidden', v !== view);
    }
    document.querySelectorAll('.g-nav-btn').forEach((btn) => {
      const active = btn.dataset.nav === view;
      btn.classList.toggle('active', active);
      if (active) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });
    if (push && location.hash !== `#${view}`) {
      history.pushState({ ttView: view }, '', `#${view}`);
    }
    window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
    if (view === 'bag') renderBag();
    renderNav();
  }
  window.addEventListener('popstate', () => {
    if (sheet) { closeSheet(true); return; }
    setView(viewFromHash(), false);
  });

  function renderNav() {
    const count = cartCount();
    for (const id of ['bag-badge', 'bnav-cart-count']) {
      const badge = $(id);
      if (!badge) continue;
      badge.textContent = count;
      badge.classList.toggle('hidden', !count);
    }
    const dot = $('bnav-orders-dot');
    if (dot) {
      const liveOrders = (state?.orders || []).filter((o) => o.status !== 'cancelled');
      const needsAttention = Boolean(state?.bill && state.bill.status === 'unpaid')
        || (liveOrders.length > 0 && liveOrders.every((o) => o.status === 'served') && !state?.bill)
        || (state?.orders || []).some((o) => o.status === 'ready');
      dot.classList.toggle('hidden', !needsAttention || currentView === 'orders');
    }
  }

  /* ---------------- banner ---------------- */
  function renderBanner() {
    const slot = $('banner');
    const receiptBtn = receiptData()
      ? '<button type="button" class="g-btn light" id="banner-receipt">Receipt dekho / View receipt</button>'
      : '';
    if (paidBill || state.lastPaidBill) {
      const total = (paidBill || state.lastPaidBill).totalPaise;
      slot.innerHTML = `<div class="g-banner ok"><span><strong>Payment received — thank you.</strong>
        Your table is settled (${TT.money(total)}). You can order again any time.</span>${receiptBtn}</div>`;
    } else if (state.restaurantOpen === false && !(state.bill && state.bill.status === 'unpaid')) {
      slot.innerHTML = `<div class="g-banner warn"><span><strong>Restaurant abhi band hai.</strong>
        Naya order abhi nahi hoga — thodi der me dobara try karo ya staff se puchho.</span>
        ${state.openingHoursNote ? `<span>Timing: <strong>${TT.esc(state.openingHoursNote)}</strong></span>` : ''}</div>`;
    } else if (state.tableNotOpen) {
      slot.innerHTML = `<div class="g-banner warn"><span><strong>Table abhi open nahi hai.</strong>
        Staff ko bolo table open karke PIN de dein, phir yahin order ho jayega.</span></div>`;
    } else if (state.pendingRequest) {
      slot.innerHTML = `<div class="g-banner warn"><span><strong>Staff confirmation ka wait ho raha hai.</strong>
        Tumhara order staff ke paas gaya hai — Allow hote hi kitchen me chala jayega.</span>
        <button type="button" class="g-btn light" id="banner-waiting">Status dekho</button></div>`;
    } else if (state.tableOccupied && !state.deviceApproved && !state.needsPin) {
      slot.innerHTML = (state.sessionConfirmMode || 'confirm') === 'strict'
        ? `<div class="g-banner warn"><span><strong>Table occupied hai.</strong>
            Dusre phone se order chal raha hai. Agar ye aapki hi table hai to staff se confirm karo.</span></div>`
        : `<div class="g-banner warn"><span><strong>Table par pehle se order chal raha hai.</strong>
            Tum order bhej sakte ho — staff confirm kar dega ki tum isi table par ho, phir order jud jayega.</span></div>`;
    } else if (state.needsPin && !state.deviceApproved) {
      slot.innerHTML = `<div class="g-banner warn"><span><strong>Table PIN lagega.</strong>
        Staff ne jo 4-digit PIN diya hai, order karte time wahi daalna hai. Ek baar hi lagega.</span></div>`;
    } else if (orderingBlocked()) {
      slot.innerHTML = `<div class="g-banner warn"><span><strong>Bill is ready.</strong>
        New orders are paused until this bill is paid.</span>
        <button type="button" class="g-btn light" id="banner-bill">Bill dekho</button></div>`;
    } else {
      slot.innerHTML = '';
    }
    $('banner-receipt')?.addEventListener('click', () => openReceipt());
    $('banner-bill')?.addEventListener('click', () => setView('orders'));
    $('banner-waiting')?.addEventListener('click', () => {
      if (state.pendingRequest) showWaiting(state.pendingRequest);
    });
  }

  /* ---------------- receipt (window.TableTurnReceipt from receipt.js) ---------------- */
  function aggregateLines(orders) {
    const lines = new Map();
    for (const order of orders || []) {
      if (order.status === 'cancelled') continue;
      for (const item of order.items || []) {
        const label = item.name
          + (item.variantName ? ` (${item.variantName})` : '')
          + ((item.addons || []).length ? ` + ${item.addons.map((a) => a.name).join(', ')}` : '');
        const key = `${label}|${item.pricePaise}`;
        const line = lines.get(key) || { name: label, pricePaise: item.pricePaise, quantity: 0 };
        line.quantity += item.quantity;
        lines.set(key, line);
      }
    }
    return [...lines.values()];
  }

  /** Receipt payload for the most recent paid bill, or null. */
  function receiptData() {
    const bill = state?.lastPaidBill || paidBill
      || (state?.bill?.status === 'paid' ? state.bill : null);
    if (!bill) return null;
    const orders = state.lastPaidOrders?.length ? state.lastPaidOrders
      : (state.orders?.length ? state.orders : paidOrdersSnapshot);
    return {
      restaurantName: state.restaurant?.name || 'Restaurant',
      tableLabel: `Table ${state.table.label}`,
      orderLabel: `#${String(bill.id).slice(-6).toUpperCase()}`,
      billId: bill.id,
      paidAt: bill.paidAt || new Date().toISOString(),
      items: aggregateLines(orders).map((l) => ({
        name: l.name,
        quantity: l.quantity,
        amountPaise: l.pricePaise * l.quantity,
      })),
      subtotalPaise: bill.subtotalPaise,
      cgstPaise: bill.cgstPaise,
      sgstPaise: bill.sgstPaise,
      gstRateBps: bill.gstRateBps ?? state.restaurant?.gstRateBps ?? undefined,
      totalPaise: bill.totalPaise,
      paymentMethod: bill.paymentMethod || undefined,
      logoUrl: state.restaurant?.logoUrl || undefined,
      receiptFooter: state.restaurant?.receiptFooter || undefined,
      gstin: state.restaurant?.gstin || undefined,
      fssai: state.restaurant?.fssai || undefined,
      billNumber: bill.billNumber || undefined,
      discountPaise: bill.discountPaise || 0,
      serviceChargePaise: bill.serviceChargePaise || 0,
      packagingPaise: bill.packagingPaise || 0,
      roundOffPaise: bill.roundOffPaise || 0,
      isNc: Boolean(bill.isNc),
    };
  }

  function openReceipt() {
    const data = receiptData();
    if (!data) return;
    if (window.TableTurnReceipt?.show) window.TableTurnReceipt.show(data, { audience: 'customer' });
    else TT.toast('Receipt abhi load nahi hui — ek second me phir try karo', true);
  }

  /** Auto-show the receipt once per paid bill (refresh must not re-pop it). */
  function maybeShowReceipt() {
    const data = receiptData();
    if (!data || !window.TableTurnReceipt?.show) return;
    const key = `tableturn.receiptShown.${data.billId}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, '1');
    } catch { /* storage blocked — still show once this load */ }
    window.TableTurnReceipt.show(data, { audience: 'customer' });
  }

  /* ---------------- bill ---------------- */
  function renderBill() {
    const slot = $('bill-slot');
    const bill = state.bill;
    if (!bill || bill.status === 'paid') {
      // All served, no bill yet: customer khud bill maang sakta hai —
      // payment methods + UPI QR turant aa jayenge (Karan, 29 Dec 2026).
      const live = (state.orders || []).filter((o) => o.status !== 'cancelled');
      const allServed = live.length > 0 && live.every((o) => o.status === 'served');
      if (!bill && allServed && state.deviceApproved) {
        const total = live.reduce((s, o) => s + TT.orderTotalPaise(o), 0);
        slot.innerHTML = `<section class="g-panel g-pay-cta">
             <h3 class="g-bill-title">Khana ho gaya? 😋</h3>
             <p class="g-muted" style="margin:6px 0 14px">Table ${TT.esc(state.table.label)} · lagbhag ${TT.money(total)} (GST bill me jud jayega)</p>
             <button type="button" class="g-btn orange block" id="bill-request" ${billBusy ? 'disabled' : ''}>
               ${billBusy ? 'Bill bana rahe hain…' : 'Bill maango / Pay karo 💸'}</button>
             <p class="g-muted" style="margin:10px 0 0;text-align:center">Bill bante hi UPI QR / Cash / Card options yahin aa jayenge.</p>
           </section>`;
        $('bill-request')?.addEventListener('click', requestBill);
        return;
      }
      // Paid state lives in the banner + receipt; keep a reopen button here too.
      slot.innerHTML = receiptData()
        ? `<section class="g-panel">
             <h3 class="g-bill-title">Bill paid ✓</h3>
             <p class="g-muted" style="margin:6px 0 14px">Table ${TT.esc(state.table.label)} settled — dhanyavaad!</p>
             <button type="button" class="g-btn light block" id="bill-receipt">Receipt dekho / View receipt</button>
           </section>`
        : '';
      $('bill-receipt')?.addEventListener('click', openReceipt);
      return;
    }
    const gstRate = bill.subtotalPaise
      ? Math.round(((bill.cgstPaise + bill.sgstPaise) / bill.subtotalPaise) * 100)
      : 0;
    const lines = aggregateLines(state.orders)
      .map((l) => `<div class="g-row"><span>${TT.esc(l.name)} × ${l.quantity}</span>
          <span class="num">${TT.money(l.pricePaise * l.quantity)}</span></div>`)
      .join('');
    // Payment methods (Karan, 29 Dec): UPI QR with exact amount when the
    // restaurant configured it, else cash/card at counter. No fake QR.
    const payment = state.payment || { methods: ['cash', 'card'], upi: null };
    const methods = payment.methods && payment.methods.length ? payment.methods : ['cash'];
    if (!payMethod || !methods.includes(payMethod)) payMethod = methods[0];
    const METHOD_UI = {
      upi: { label: 'UPI QR', sub: 'Scan karke pay karo' },
      cash: { label: 'Cash', sub: 'Counter par' },
      card: { label: 'Card', sub: 'Counter par' },
    };
    const methodChips = methods
      .map(
        (m) => `<button type="button" class="g-pay-method ${m === payMethod ? 'selected' : ''}" data-pay-method="${m}">
            <strong>${METHOD_UI[m].label}</strong><small>${METHOD_UI[m].sub}</small>
          </button>`,
      )
      .join('');
    let methodBody = '';
    if (payMethod === 'upi' && payment.upi) {
      const istTime = (iso) =>
        iso
          ? new Date(iso).toLocaleTimeString('en-IN', {
              timeZone: 'Asia/Kolkata',
              hour: 'numeric',
              minute: '2-digit',
            })
          : '';
      if (bill.paymentClaimStatus === 'pending') {
        // Claimed: staff verify in their own UPI app, then receipt arrives.
        methodBody = `<div class="g-upi-box g-claim-waiting">
            <div class="g-claim-spinner" aria-hidden="true"></div>
            <div class="g-upi-amount">${TT.money(bill.totalPaise)}</div>
            <p style="text-align:center;margin:4px 0 6px"><strong>Staff confirm kar raha hai…</strong></p>
            <p class="g-muted" style="text-align:center;margin:0">
              Table ${TT.esc(state.table.label)} · ${istTime(bill.claimedAt)} par bataya tha
              ${bill.paymentUtr ? `<br/>UTR: <strong>${TT.esc(bill.paymentUtr)}</strong>` : ''}
              <br/>Staff apne UPI app me payment dekh ke confirm karega — receipt yahin aa jayegi.
              Screen band mat karo, bas ek minute.</p>
          </div>`;
      } else {
        const rejectedNote =
          bill.paymentClaimStatus === 'rejected'
            ? `<div class="g-banner warn" style="margin:0 0 12px;text-align:left"><span>
                 <strong>Staff ko payment abhi dikha nahi.</strong>
                 ${bill.lastPaymentRejectReason === 'wrong_amount'
                   ? 'Amount match nahi hua — sahi total ' + TT.money(bill.totalPaise) + ' hai.'
                   : 'Kabhi-kabhi UPI app me dikhne me 1-2 minute lagta hai.'}
                 Apne UPI app me payment success hai to UTR daal ke dobara bata do,
                 ya counter par staff ko dikha do.</span></div>`
            : '';
        methodBody = `<div class="g-upi-box">
            ${rejectedNote}
            <div class="g-upi-qr">${payment.upi.qrSvg}</div>
            <div class="g-upi-amount">${TT.money(payment.upi.amountPaise)}</div>
            <p class="g-muted" style="text-align:center;margin:4px 0 12px">
              Kisi bhi UPI app se scan karo — amount pehle se bhara hai.<br />
              Pay ho jaye to neeche wala button dabao, staff confirm kar dega.</p>
            <a class="g-btn block" href="${TT.esc(payment.upi.uri)}">UPI app kholo aur pay karo</a>
            <div class="g-claim-box">
              <label class="g-claim-label" for="utr-input">Payment ho gaya? UTR / reference number daalo (12 digit)</label>
              <input id="utr-input" class="g-utr-input" inputmode="numeric" autocomplete="off"
                maxlength="12" placeholder="Jaise 512345678901" value="${TT.esc(utrDraft)}" />
              <div class="g-muted" style="text-align:left;margin:6px 0 10px">
                UPI app me payment kholo — wahan UTR / Reference number milega.
                Isse staff ko payment turant mil jata hai.</div>
              <button type="button" class="g-btn orange block" id="claim-paid" ${claimBusy ? 'disabled' : ''}>
                ${claimBusy ? 'Bhej rahe hain…' : 'Payment ho gaya ✓'}</button>
              <button type="button" class="g-btn light block" id="claim-skip" ${claimBusy ? 'disabled' : ''}
                style="margin-top:10px">UTR nahi pata — staff ko bata do</button>
            </div>
          </div>`;
      }
    } else if (payMethod === 'cash') {
      methodBody = `<div class="g-banner warn" style="margin:0"><span><strong>Cash counter par do.</strong>
        Cashier ko Table ${TT.esc(state.table.label)} bolo — ${TT.money(bill.totalPaise)} cash de do, receipt yahin aa jayegi.</span></div>`;
    } else if (payMethod === 'card') {
      methodBody = `<div class="g-banner warn" style="margin:0"><span><strong>Card counter par chalega.</strong>
        Cashier ko Table ${TT.esc(state.table.label)} bolo — card machine se ${TT.money(bill.totalPaise)} pay karo, receipt yahin aa jayegi.</span></div>`;
    }
    const onlineBtn = state.paymentsEnabled
      ? `<button class="g-btn light block" id="pay-online" ${paying ? 'disabled' : ''} style="margin-top:12px">
           ${paying ? 'Confirming payment…' : `Pay ${TT.money(bill.totalPaise)} online (Razorpay)`}
         </button>`
      : '';
    const splits = state.splits || [];
    const splitHtml = splits.length
      ? `<div class="g-upi-box" style="margin-top:14px">
           <h4 class="g-pay-title">Bill split — hisse</h4>
           ${splits.map((s) => `<div class="g-row"><span>${TT.esc(s.label)}</span>
             <span class="num"><strong>${TT.money(s.amountPaise)}</strong> · ${s.status === 'paid' ? 'paid ✓' : 'baki hai'}</span></div>`).join('')}
           <p class="g-muted" style="margin:8px 0 0">UPI QR bache hue hisse ke amount ka hai.
             Dono hisse milte hi bill paid ho jayega.</p>
         </div>`
      : '';
    const serviceHtml = state.restaurant?.serviceChargeEnabled
      && !(state.billPayments || []).length && !splits.length
      ? `<div class="g-upi-box" style="margin-top:14px">
           <h4 class="g-pay-title">Service charge — sirf aap chaaho to</h4>
           <p class="g-muted" style="margin:0 0 10px">Ye bilkul voluntary hai. Default ₹0 hai —
             staff ko khush karna ho to khud choose karo, warna "Nahi chahiye" hi rehne do.</p>
           <div class="g-pay-methods">
             ${[0, 5, 10].map((pct) => `<button type="button" class="g-pay-method" data-service-pct="${pct}">
               <strong>${pct === 0 ? 'Nahi chahiye' : pct + '%'}</strong>
               <small>${pct === 0 ? '₹0' : TT.money(Math.round(((bill.subtotalPaise - (bill.discountPaise || 0)) * pct) / 100))}</small>
             </button>`).join('')}
           </div>
         </div>`
      : '';
    const payArea = `${splitHtml}${serviceHtml}<div class="g-pay">
        <h4 class="g-pay-title">Payment method chuno</h4>
        <div class="g-pay-methods">${methodChips}</div>
        ${methodBody}
        ${onlineBtn}
      </div>`;
    slot.innerHTML = `
      <section class="g-panel">
        <h3 class="g-bill-title">Your bill</h3>
        <div class="g-muted">Table ${TT.esc(state.table.label)}${bill.billNumber ? ` · Bill ${TT.esc(bill.billNumber)}` : ''}</div>
        <div style="margin-top:10px">
          ${lines}
          <hr class="g-dashed" />
          <div class="g-row"><span>Subtotal</span><span class="num">${TT.money(bill.subtotalPaise)}</span></div>
          <div class="g-row" style="color:#8a8378"><span>CGST (${gstRate / 2}%)</span><span class="num">${TT.money(bill.cgstPaise)}</span></div>
          <div class="g-row" style="color:#8a8378"><span>SGST (${gstRate / 2}%)</span><span class="num">${TT.money(bill.sgstPaise)}</span></div>
          ${bill.discountPaise ? `<div class="g-row" style="color:#15803d"><span>Discount${bill.discountReason ? ` (${TT.esc(bill.discountReason)})` : ''}</span><span class="num">−${TT.money(bill.discountPaise)}</span></div>` : ''}
          ${bill.packagingPaise ? `<div class="g-row"><span>Packaging charge</span><span class="num">${TT.money(bill.packagingPaise)}</span></div>` : ''}
          ${bill.serviceChargePaise ? `<div class="g-row"><span>Service charge (aapne chuna)</span><span class="num">${TT.money(bill.serviceChargePaise)}</span></div>` : ''}
          ${bill.roundOffPaise ? `<div class="g-row" style="color:#8a8378"><span>Round off</span><span class="num">${bill.roundOffPaise > 0 ? '+' : '−'}${TT.money(Math.abs(bill.roundOffPaise))}</span></div>` : ''}
          ${bill.isNc ? `<div class="g-row" style="color:#15803d"><span>NC bill (no charge)</span><span class="num">₹0</span></div>` : ''}
          <div class="g-row grand"><span>Total</span><span class="num">${TT.money(bill.totalPaise)}</span></div>
          ${state.remainingPaise != null && state.remainingPaise < bill.totalPaise && state.remainingPaise > 0
            ? `<div class="g-row" style="color:#b45309"><span>Partial payment ho gaya — bacha hua</span><span class="num">${TT.money(state.remainingPaise)}</span></div>` : ''}
        </div>
        ${payArea}
      </section>`;
    $('pay-online')?.addEventListener('click', payOnline);
    $('utr-input')?.addEventListener('input', (e) => {
      utrDraft = e.target.value.replace(/\D/g, '').slice(0, 12);
      e.target.value = utrDraft;
    });
    $('claim-paid')?.addEventListener('click', () => claimPayment(utrDraft));
    $('claim-skip')?.addEventListener('click', () => claimPayment(''));
    slot.querySelectorAll('[data-pay-method]').forEach((btn) =>
      btn.addEventListener('click', () => {
        payMethod = btn.dataset.payMethod;
        renderBill();
      }),
    );
    slot.querySelectorAll('[data-service-pct]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          await TT.api(`/guest/${encodeURIComponent(qrToken)}/bill/service-charge`, {
            method: 'POST',
            headers: deviceHeaders(),
            body: JSON.stringify({ percent: Number(btn.dataset.servicePct) }),
          });
          TT.toast(Number(btn.dataset.servicePct) === 0
            ? 'Theek hai — service charge ₹0 raha'
            : 'Dhanyavaad! Service charge bill me jud gaya');
          await refresh();
        } catch (err) {
          TT.toast(err.message, true);
          btn.disabled = false;
        }
      }));
  }

  async function requestBill() {
    if (billBusy) return;
    billBusy = true;
    renderBill();
    try {
      await TT.api(`/guest/${encodeURIComponent(qrToken)}/bill/request`, {
        method: 'POST',
        body: JSON.stringify({ deviceToken }),
        headers: deviceHeaders(),
      });
      TT.toast('Bill ready hai — payment method chuno');
      await refresh();
      setView('orders');
    } catch (err) {
      TT.toast(err.message, true);
    } finally {
      billBusy = false;
      renderBill();
    }
  }

  async function claimPayment(utr) {
    if (claimBusy) return;
    if (utr && !/^\d{12}$/.test(utr)) {
      TT.toast('UTR 12 digit ka hota hai — UPI app me payment khol ke dekho, ya "UTR nahi pata" dabao', true);
      return;
    }
    claimBusy = true;
    renderBill();
    try {
      const out = await TT.api(`/guest/${encodeURIComponent(qrToken)}/bill/payment-claim`, {
        method: 'POST',
        body: JSON.stringify({ method: 'upi', utr: utr || null, deviceToken }),
        headers: deviceHeaders(),
      });
      if (state.bill) state.bill = out.bill;
      utrDraft = '';
      TT.toast('Staff ko bata diya — wo confirm kar raha hai');
      render();
    } catch (err) {
      TT.toast(err.message, true);
    } finally {
      claimBusy = false;
      renderBill();
    }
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
        if (!state.bill || state.bill.status === 'paid' || paidBill) break;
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

  /* ---------------- orders ---------------- */
  function progressHtml(status) {
    if (status === 'cancelled') return '';
    const effective = status === 'billed' || status === 'paid' ? 'served' : status;
    const idx = STEPS.indexOf(effective);
    const bars = STEPS.map((_, i) => `<span class="${i <= idx ? 'done' : ''}"></span>`).join('');
    const labels = STEP_LABELS.map((l) => `<span>${l}</span>`).join('');
    return `<div class="g-progress">${bars}</div><div class="g-progress-labels">${labels}</div>`;
  }

  function renderOrders() {
    const slot = $('orders-slot');
    const orders = [...state.orders].reverse();
    if (!orders.length) {
      slot.innerHTML = receiptData() ? '' : `<div class="g-empty">
        <strong>Abhi koi order nahi</strong>
        Menu se kuchh delicious chuno — order yahin live dikhega.
        <div><button type="button" class="g-btn" id="orders-to-menu">Menu dekho</button></div></div>`;
      $('orders-to-menu')?.addEventListener('click', () => setView('menu'));
      return;
    }
    const liveOrders = orders.filter((o) => o.status !== 'cancelled');
    const canMoreOrder = !state.bill || state.bill.status === 'paid';
    slot.innerHTML = `
      <section class="g-panel">
        <div class="g-order-head">
          <strong>Tumhare orders (${liveOrders.length})</strong>
          <span class="g-muted">Bill bane tak aur order kar sakte ho</span>
        </div>
        ${canMoreOrder
          ? '<button type="button" class="g-btn orange block" id="orders-more" style="margin-top:10px">Aur order karo</button>'
          : '<p class="g-muted" style="margin:10px 0 0">Bill ban gaya hai — payment ke baad naya order hoga.</p>'}
      </section>` + orders
      .map((order, idx) => {
        const waitingVerify = order.isFirstInSession && order.status === 'placed';
        return `
          <article class="g-panel">
            <div class="g-order-head">
              <span class="g-muted">Order #${orders.length - idx} · ${TT.elapsed(order.createdAt)} ago · ${TT.money(TT.orderTotalPaise(order))}</span>
              <span class="g-chip ${TT.esc(order.status)}">${TT.esc(TT.STATUS_LABEL[order.status] || order.status)}</span>
            </div>
            ${order.items
              .map((i) => `<div class="g-row"><span>${TT.esc(i.name)}${i.variantName ? ` (${TT.esc(i.variantName)})` : ''}${(i.addons || []).length ? ` + ${TT.esc(i.addons.map((a) => a.name).join(', '))}` : ''} × ${i.quantity}${
                i.note ? ` <span class="g-muted">(${TT.esc(i.note)})</span>` : ''
              }</span><span class="num">${TT.money(i.pricePaise * i.quantity)}</span></div>`)
              .join('')}
            ${order.status === 'cancelled' ? `<div class="g-verify-note"><strong>Ye order cancel ho gaya.</strong>
              ${order.cancelReason ? `Reason: ${TT.esc(order.cancelReason)}.` : ''}
              Kuchh aur order karna ho to menu se kar lo, ya waiter ko bula lo.</div>` : ''}
            ${waitingVerify ? `<div class="g-verify-note"><strong>Staff verify kar rahe hain.</strong>
              Pehla order hai, isliye kitchen se pehle table par confirm hoga — bas ek minute.</div>` : ''}
            ${progressHtml(order.status)}
          </article>`;
      })
      .join('');
    $('orders-more')?.addEventListener('click', () => setView('menu'));
  }

  /* ---------------- menu ---------------- */
  function visibleMenu() {
    const q = searchQuery.trim().toLowerCase();
    return state.menu.filter(
      (m) =>
        (!vegOnly || (m.dietType ? m.dietType === 'veg' : m.isVeg)) &&
        (activeCategory === 'All' || m.category === activeCategory) &&
        (!q ||
          m.name.toLowerCase().includes(q) ||
          (m.description || '').toLowerCase().includes(q) ||
          m.category.toLowerCase().includes(q)),
    );
  }

  function markHtml(item) {
    const diet = item.dietType || (item.isVeg ? 'veg' : 'nonveg');
    if (diet === 'egg') return '<span class="g-mark egg" title="Egg"><span></span></span>';
    return diet === 'veg'
      ? '<span class="g-mark veg" title="Vegetarian"><span></span></span>'
      : '<span class="g-mark nonveg" title="Non-vegetarian"><span></span></span>';
  }

  function subLine(item) {
    const parts = [item.category];
    if (item.prepMinutes) parts.push(`${item.prepMinutes} min`);
    if (item.spiceLevel >= 2) parts.push('Spicy 🌶');
    else if (item.spiceLevel === 1) parts.push('Mild spice');
    return parts.join(' · ');
  }

  let catSignature = '';
  function renderCategories() {
    const cats = [...new Set(state.menu.map((m) => m.category))];
    // Poll refresh must not rebuild tiles (image flicker / lost focus)
    // when nothing visible changed.
    const sig = cats.join('|') + '#' + activeCategory + '#' +
      cats.map((c) => itemImg(state.menu.find((m) => m.category === c))).join('|');
    if (sig === catSignature && $('cat-bar').children.length) return;
    catSignature = sig;
    if (activeCategory !== 'All' && !cats.includes(activeCategory)) activeCategory = 'All';
    const tile = (cat) => {
      const rep = state.menu.find((m) => m.category === cat);
      const visual = cat === 'All'
        ? GRID_SVG
        : `<img src="${TT.esc(itemImg(rep))}" alt="" loading="lazy" ${imgFallback(rep)} />`;
      return `<button type="button" class="g-cat-tile${activeCategory === cat ? ' active' : ''}"
          data-cat="${TT.esc(cat)}" aria-pressed="${activeCategory === cat}">
          <span class="g-cat-visual">${visual}</span>${TT.esc(cat)}</button>`;
    };
    $('cat-bar').innerHTML = ['All', ...cats].map(tile).join('');
    $('cat-bar').querySelectorAll('.g-cat-tile').forEach((btn) =>
      btn.addEventListener('click', () => {
        activeCategory = btn.dataset.cat;
        menuAnimated = false; // stagger the fresh grid in
        renderCategories();
        renderMenu();
      }));
  }

  let menuSignature = '';
  function renderMenu() {
    const items = visibleMenu();
    const slot = $('menu-slot');
    // Skip the rebuild on poll/socket refresh when the visible grid is
    // identical — keeps scroll, focus and loaded photos stable.
    const sig = [activeCategory, searchQuery, vegOnly,
      items.map((i) => `${i.id}:${i.pricePaise}:${i.isAvailable ? 1 : 0}:${(i.variants || []).length}:${itemImg(i)}:${[...cart.values()].filter((l) => l.menuItemId === i.id).reduce((n, l) => n + l.quantity, 0)}:${favourites.has(i.id) ? 1 : 0}`).join('|'),
    ].join('#');
    if (sig === menuSignature && slot.children.length) return;
    menuSignature = sig;
    if (!items.length) {
      slot.innerHTML = `<div class="g-empty"><strong>Kuchh nahi mila</strong>
        ${vegOnly ? 'Veg filter on hai — ' : ''}Search ya category badal kar dekho.
        <div><button type="button" class="g-btn light" id="clear-search">Search clear karo</button></div></div>`;
      $('clear-search')?.addEventListener('click', () => {
        searchQuery = '';
        $('menu-search').value = '';
        activeCategory = 'All';
        vegOnly = false;
        $('veg-only').checked = false;
        $('filter-dot').classList.add('hidden');
        menuAnimated = false;
        renderCategories();
        renderMenu();
      });
      menuAnimated = true;
      return;
    }
    const animate = !menuAnimated && !reducedMotion;
    const heading = activeCategory === 'All' && !searchQuery.trim()
      ? ''
      : `<h2 class="g-cat-heading">${TT.esc(searchQuery.trim() ? 'Search results' : activeCategory)}
           <small>${items.length} item${items.length > 1 ? 's' : ''}</small></h2>`;
    slot.innerHTML = heading + `<div class="g-grid">${items.map((item, i) => {
      const inBag = [...cart.values()].filter((l) => l.menuItemId === item.id).reduce((n, l) => n + l.quantity, 0);
      const fav = favourites.has(item.id);
      const soldOut = item.isAvailable === false;
      return `
        <article class="g-card${animate ? ' animate' : ''}${soldOut ? ' sold-out' : ''}" style="--i:${Math.min(i, 11)}"
            data-item="${TT.esc(item.id)}" role="button" tabindex="0"
            aria-label="${TT.esc(item.name)}, ${TT.money(item.pricePaise)}${soldOut ? ', sold out' : ''}">
          ${soldOut ? '<span class="g-soldout">Sold out</span>' : inBag ? `<span class="g-inbag">${inBag} in bag</span>` : ''}
          <div class="dish-thumb"><img src="${TT.esc(itemImg(item))}" alt="${TT.esc(item.name)}" loading="lazy" onerror="this.onerror=null;this.src='${TT.dishImg(item)}'" /></div>
          <div class="g-card-name">${TT.esc(item.name)}</div>
          <div class="g-card-sub">${TT.esc(subLine(item))}</div>
          <div class="g-card-foot">
            <span class="g-price num">${(item.variants || []).length
              ? `${TT.money(Math.min(...item.variants.map((v) => v.pricePaise)))} se`
              : TT.money(item.pricePaise)}</span>
            <span class="g-card-marks">${markHtml(item)}
              <button type="button" class="g-heart${fav ? ' on' : ''}" data-fav="${TT.esc(item.id)}"
                aria-label="${fav ? 'Remove from' : 'Add to'} favourites" aria-pressed="${fav}">${HEART_SVG}</button>
            </span>
          </div>
        </article>`;
    }).join('')}</div>`;
    menuAnimated = true;

    slot.querySelectorAll('[data-item]').forEach((card) => {
      card.addEventListener('click', () => openSheet(card.dataset.item));
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openSheet(card.dataset.item); }
      });
    });
    slot.querySelectorAll('[data-fav]').forEach((btn) =>
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = btn.dataset.fav;
        if (favourites.has(id)) favourites.delete(id);
        else favourites.add(id);
        saveFavourites();
        btn.classList.toggle('on', favourites.has(id));
        btn.setAttribute('aria-pressed', String(favourites.has(id)));
      }));
  }

  /* ---------------- item sheet ---------------- */
  let sheet = null; // { itemId, qty, pairs:Set<menuItemId>, note, shownTotal }

  function sheetTotalPaise() {
    if (!sheet) return 0;
    const byId = new Map(state.menu.map((m) => [m.id, m]));
    const item = byId.get(sheet.itemId);
    let total = unitPriceOf(item, sheet) * sheet.qty;
    for (const id of sheet.pairs) total += byId.get(id)?.pricePaise || 0;
    return total;
  }

  function openSheet(itemId) {
    const item = state.menu.find((m) => m.id === itemId);
    if (!item) return;
    sheet = {
      itemId, qty: 1, pairs: new Set(), note: '',
      variantId: (item.variants || [])[0]?.id || null,
      addonIds: new Set((item.addons || []).filter((a) => a.required).map((a) => a.id)),
      shownTotal: item.pricePaise,
    };
    document.body.classList.add('tt-scroll-lock');
    history.pushState({ ttSheet: itemId }, '', location.hash || '#menu');
    renderSheet();
    $('sheet-close')?.focus();
  }

  function closeSheet(fromPop = false) {
    if (!sheet) return;
    sheet = null;
    $('sheet-slot').innerHTML = '';
    document.body.classList.remove('tt-scroll-lock');
    // Back button already consumed the sheet entry; a tap-close must
    // pop it so the next back press is not a no-op.
    if (!fromPop && history.state?.ttSheet) history.back();
  }

  function animateSheetTotal() {
    const el = $('sheet-add-total');
    if (!el || !sheet) return;
    const from = sheet.shownTotal;
    const to = sheetTotalPaise();
    sheet.shownTotal = to;
    if (reducedMotion || from === to) { el.textContent = TT.money(to); return; }
    const start = performance.now();
    const tick = (now) => {
      const t = Math.min(1, (now - start) / 280);
      const eased = 1 - (1 - t) ** 3;
      el.textContent = TT.money(Math.round(from + (to - from) * eased));
      if (t < 1 && sheet) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  const orderLimits = () => state.restaurant?.limits || {
    maxQtyPerItem: 20, maxItemsPerOrder: 20, maxQtyPerOrder: 60,
    maxActiveOrdersPerTable: 10, minOrderAmountPaise: null,
  };

  function renderSheet() {
    if (!sheet) return;
    const item = state.menu.find((m) => m.id === sheet.itemId);
    if (!item) { closeSheet(); return; }
    const soldOut = item.isAvailable === false;
    const blocked = orderingBlocked() || soldOut;
    const inBag = [...cart.values()].filter((l) => l.menuItemId === item.id)
      .reduce((n, l) => n + l.quantity, 0);
    // Real pairings only: available items from other categories.
    const pairs = state.menu
      .filter((m) => m.id !== item.id && m.category !== item.category)
      .slice(0, 8);
    $('sheet-slot').innerHTML = `
      <div class="g-sheet-backdrop" id="sheet-backdrop">
        <div class="g-sheet" role="dialog" aria-modal="true" aria-label="${TT.esc(item.name)}">
          <div class="g-sheet-grab"></div>
          <div class="g-sheet-visual">
            <img src="${TT.esc(itemImg(item))}" alt="${TT.esc(item.name)}" ${imgFallback(item)} />
            <button type="button" class="g-sheet-close" id="sheet-close" aria-label="Close">✕</button>
          </div>
          <h2 class="g-sheet-name">${TT.esc(item.name)}</h2>
          <div class="g-sheet-meta">${markHtml(item)}<span>${TT.esc(subLine(item))}</span>
            ${inBag ? `<span>· ${inBag} already in bag</span>` : ''}</div>
          ${item.description ? `<p class="g-sheet-desc">${TT.esc(item.description)}</p>` : ''}
          ${soldOut ? '<div class="g-form-error">Ye item abhi sold out hai — kuchh aur chuno.</div>' : ''}
          ${(item.variants || []).length ? `
          <h3 class="g-sheet-section">Size chuno</h3>
          <div class="g-choice-chips">
            ${item.variants.map((v) => `<button type="button"
              class="g-choice-chip${sheet.variantId === v.id ? ' on' : ''}"
              data-variant="${TT.esc(v.id)}" aria-pressed="${sheet.variantId === v.id}">
              ${TT.esc(v.name)} · ${TT.money(v.pricePaise)}</button>`).join('')}
          </div>` : ''}
          ${(item.addons || []).length ? `
          <h3 class="g-sheet-section">Extra add karo</h3>
          <div class="g-choice-chips">
            ${item.addons.map((a) => `<button type="button"
              class="g-choice-chip${sheet.addonIds.has(a.id) ? ' on' : ''}"
              data-addon="${TT.esc(a.id)}" aria-pressed="${sheet.addonIds.has(a.id)}">
              ${sheet.addonIds.has(a.id) ? '✓ ' : '+ '}${TT.esc(a.name)} · ${TT.money(a.pricePaise)}</button>`).join('')}
          </div>` : ''}
          <div class="g-sheet-price-row">
            <span class="g-sheet-price num">${TT.money(unitPriceOf(item, sheet))}</span>
            <span class="g-stepper">
              <button type="button" id="sheet-dec" aria-label="Remove one">−</button>
              <span class="g-qty num" id="sheet-qty">${sheet.qty}</span>
              <button type="button" id="sheet-inc" aria-label="Add one">+</button>
            </span>
          </div>
          ${pairs.length ? `
          <h3 class="g-sheet-section">Saath mein ye bhi?</h3>
          <div class="g-pair-chips">
            ${pairs.map((p) => `
              <button type="button" class="g-pair-chip${sheet.pairs.has(p.id) ? ' on' : ''}"
                  data-pair="${TT.esc(p.id)}" aria-pressed="${sheet.pairs.has(p.id)}">
                <img src="${TT.esc(itemImg(p))}" alt="" loading="lazy" ${imgFallback(p)} />
                <span class="g-pair-name">${TT.esc(p.name)}</span>
                <span class="g-pair-price num">${TT.money(p.pricePaise)}</span>
                <span class="g-pair-add">${sheet.pairs.has(p.id) ? '✓ Added' : '+ Add'}</span>
              </button>`).join('')}
          </div>` : ''}
          <div class="g-sheet-note">
            <label for="sheet-note">Kitchen ke liye note <span class="g-muted">(optional)</span></label>
            <div class="g-choice-chips" style="margin:8px 0">
              ${NOTE_CHIPS.map((chip) => `<button type="button" class="g-choice-chip small"
                data-note-chip="${TT.esc(chip)}">${TT.esc(chip)}</button>`).join('')}
            </div>
            <input class="g-note-input" id="sheet-note" maxlength="200"
              placeholder="Kam mirchi, bina pyaaz…" value="${TT.esc(sheet.note)}" />
          </div>
          <div class="g-sheet-sticky">
            ${blocked && !soldOut ? `<div class="g-form-error">${TT.esc(blockedReason())}</div>` : ''}
            <button type="button" class="g-btn g-add-btn" id="sheet-add" ${blocked ? 'disabled' : ''}>
              Add to bag · <span class="g-add-total num" id="sheet-add-total">${TT.money(sheetTotalPaise())}</span>
            </button>
          </div>
        </div>
      </div>`;

    $('sheet-backdrop').addEventListener('click', (e) => {
      if (e.target.id === 'sheet-backdrop') closeSheet();
    });
    $('sheet-close').addEventListener('click', closeSheet);
    $('sheet-inc').addEventListener('click', () => {
      const maxQty = orderLimits().maxQtyPerItem;
      const inBagNow = [...cart.values()].filter((l) => l.menuItemId === item.id).reduce((n, l) => n + l.quantity, 0);
      if (inBagNow + sheet.qty >= maxQty) {
        TT.toast(`Ek order me ye item zyada se zyada ${maxQty} hi ho sakta hai`, true);
        return;
      }
      sheet.qty = Math.min(maxQty, sheet.qty + 1);
      $('sheet-qty').textContent = sheet.qty;
      animateSheetTotal();
    });
    $('sheet-dec').addEventListener('click', () => {
      sheet.qty = Math.max(1, sheet.qty - 1);
      $('sheet-qty').textContent = sheet.qty;
      animateSheetTotal();
    });
    $('sheet-slot').querySelectorAll('[data-pair]').forEach((chip) =>
      chip.addEventListener('click', () => {
        const id = chip.dataset.pair;
        if (sheet.pairs.has(id)) sheet.pairs.delete(id);
        else sheet.pairs.add(id);
        chip.classList.toggle('on', sheet.pairs.has(id));
        chip.setAttribute('aria-pressed', String(sheet.pairs.has(id)));
        chip.querySelector('.g-pair-add').textContent = sheet.pairs.has(id) ? '✓ Added' : '+ Add';
        animateSheetTotal();
      }));
    $('sheet-note').addEventListener('input', (e) => { sheet.note = e.target.value; });
    $('sheet-slot').querySelectorAll('[data-variant]').forEach((chip) =>
      chip.addEventListener('click', () => {
        sheet.variantId = chip.dataset.variant;
        renderSheet();
      }));
    $('sheet-slot').querySelectorAll('[data-addon]').forEach((chip) =>
      chip.addEventListener('click', () => {
        const id = chip.dataset.addon;
        if (sheet.addonIds.has(id)) sheet.addonIds.delete(id);
        else sheet.addonIds.add(id);
        renderSheet();
      }));
    $('sheet-slot').querySelectorAll('[data-note-chip]').forEach((chip) =>
      chip.addEventListener('click', () => {
        const value = chip.dataset.noteChip;
        sheet.note = sheet.note.includes(value)
          ? sheet.note.replace(value, '').replace(/^,\s*|,\s*$/g, '').trim()
          : [sheet.note.trim(), value].filter(Boolean).join(', ');
        $('sheet-note').value = sheet.note;
        chip.classList.toggle('on', sheet.note.includes(value));
      }));
    $('sheet-add')?.addEventListener('click', addSheetToBag);
  }

  function addToCart(menuItemId, qty, note, variantId = null, addonIds = []) {
    const key = lineKey(menuItemId, variantId, addonIds);
    const line = cart.get(key) || {
      menuItemId, variantId, addonIds: [...addonIds], quantity: 0, note: '',
    };
    const maxQty = orderLimits().maxQtyPerItem;
    if (line.quantity + qty > maxQty) {
      TT.toast(`Ek order me ye item zyada se zyada ${maxQty} hi ho sakta hai`, true);
    }
    line.quantity = Math.max(0, Math.min(maxQty, line.quantity + qty));
    if (note && note.trim()) line.note = note.trim();
    if (line.quantity === 0) cart.delete(key);
    else cart.set(key, line);
  }

  function addSheetToBag() {
    if (!sheet || orderingBlocked()) return;
    const item = state.menu.find((m) => m.id === sheet.itemId);
    addToCart(sheet.itemId, sheet.qty, sheet.note, sheet.variantId, [...sheet.addonIds]);
    for (const id of sheet.pairs) addToCart(id, 1, '');
    saveCart();
    paidBill = null;
    renderMenu();
    renderBag();
    renderNav();
    packAnimation(item);
  }

  /* Packing-into-box micro-animation, then "Added to your bag". */
  function packAnimation(item) {
    if (reducedMotion) {
      closeSheet();
      TT.toast('Added to your bag');
      return;
    }
    $('pack-slot').innerHTML = `
      <div class="g-pack-overlay" aria-live="polite">
        <div class="g-pack-stage">
          <img class="g-pack-dish" src="${TT.esc(itemImg(item))}" alt="" ${imgFallback(item)} />
          <svg class="g-pack-box" viewBox="0 0 128 84" aria-hidden="true">
            <g class="g-pack-lid"><rect x="14" y="22" width="100" height="13" rx="6" fill="#141210"/></g>
            <path d="M20 38h88l-7 40a8 8 0 0 1-8 7H35a8 8 0 0 1-8-7Z" fill="#f06428"/>
            <path d="M46 38a18 14 0 0 1 36 0" fill="none" stroke="#141210" stroke-width="6" stroke-linecap="round"/>
          </svg>
          <div class="g-pack-text">Added to your bag</div>
        </div>
      </div>`;
    setTimeout(() => {
      $('pack-slot').innerHTML = '';
      closeSheet();
    }, 880);
  }

  /* ---------------- bag ---------------- */
  function changeQty(key, delta) {
    const line = cart.get(key);
    if (!line) return;
    addToCart(line.menuItemId, delta, '', line.variantId, line.addonIds);
    saveCart();
    paidBill = null;
    bagError = '';
    renderMenu();
    renderBag();
    renderNav();
  }

  function renderBag() {
    if (!state) return;
    const slot = $('bag-slot');
    const byId = new Map(state.menu.map((m) => [m.id, m]));
    const validLines = [...cart.entries()].filter(([, l]) => l.quantity > 0 && byId.has(l.menuItemId));
    if (!validLines.length) {
      slot.innerHTML = `<div class="g-empty"><strong>Bag khaali hai</strong>
        Menu se kuchh delicious add karo, phir yahin se order hoga.
        <div style="margin-top:16px"><button type="button" class="g-btn" id="bag-to-menu">Menu dekho</button></div></div>`;
      $('bag-to-menu')?.addEventListener('click', () => setView('menu'));
      return;
    }
    const blocked = orderingBlocked();
    slot.innerHTML = `
      <section class="g-panel">
        <div class="g-muted">Table ${TT.esc(state.table.label)} · GST bill par lagega</div>
        ${validLines.map(([key, line]) => {
          const item = byId.get(line.menuItemId);
          const unit = unitPriceOf(item, line);
          return `<div class="g-bag-line">
            <img class="g-bag-thumb" src="${TT.esc(itemImg(item))}" alt="" loading="lazy" ${imgFallback(item)} />
            <div class="g-bag-info">
              <div class="g-bag-name">${TT.esc(lineLabel(item, line))}</div>
              <div class="g-bag-unit num">${TT.money(unit)} × ${line.quantity} = <strong>${TT.money(unit * line.quantity)}</strong></div>
            </div>
            <span class="g-stepper light">
              <button type="button" data-dec="${TT.esc(key)}" aria-label="Remove one ${TT.esc(item.name)}">−</button>
              <span class="g-qty num">${line.quantity}</span>
              <button type="button" data-inc="${TT.esc(key)}" aria-label="Add one ${TT.esc(item.name)}">+</button>
            </span>
            <div class="g-bag-note-row">
              <div class="g-choice-chips" style="margin-bottom:6px">
                ${NOTE_CHIPS.slice(0, 4).map((chip) => `<button type="button"
                  class="g-choice-chip small${line.note.includes(chip) ? ' on' : ''}"
                  data-bag-chip="${TT.esc(key)}" data-chip="${TT.esc(chip)}">${TT.esc(chip)}</button>`).join('')}
              </div>
              <input class="g-note-input" data-note="${TT.esc(key)}" maxlength="200"
                placeholder="Note for the kitchen (optional)" value="${TT.esc(line.note)}" />
            </div>
          </div>`;
        }).join('')}
        <div class="g-row" style="margin-top:8px"><span>Subtotal</span><span class="num">${TT.money(cartTotalPaise())}</span></div>
        <div class="g-row" style="color:#8a8378"><span>GST</span><span>Bill par add hoga</span></div>
        <div class="g-row grand"><span>Total</span><span class="num">${TT.money(cartTotalPaise())}</span></div>
      </section>
      ${state.needsPin && !state.deviceApproved ? `
      <section class="g-panel">
        <div class="g-pin-box" style="margin:0">
          <label for="table-pin">Table PIN (staff se mila 4-digit)</label>
          <input id="table-pin" inputmode="numeric" autocomplete="one-time-code"
            maxlength="4" pattern="[0-9]{4}" placeholder="• • • •" value="${TT.esc(tablePin)}" />
        </div>
      </section>` : ''}
      ${blocked ? `<div class="g-form-error">${TT.esc(blockedReason())}</div>` : ''}
      ${bagError ? `<div class="g-form-error" role="alert">${TT.esc(bagError)}</div>` : ''}
      <button type="button" class="g-btn block" id="place-order" ${blocked ? 'disabled' : ''}
        style="min-height:60px;font-size:17px">Place order · ${TT.money(cartTotalPaise())}</button>
      <button type="button" class="g-btn light block" id="bag-back" style="margin-top:12px">Back to menu</button>`;

    slot.querySelectorAll('[data-inc]').forEach((btn) =>
      btn.addEventListener('click', () => changeQty(btn.dataset.inc, 1)));
    slot.querySelectorAll('[data-dec]').forEach((btn) =>
      btn.addEventListener('click', () => changeQty(btn.dataset.dec, -1)));
    slot.querySelectorAll('[data-bag-chip]').forEach((chip) =>
      chip.addEventListener('click', () => {
        const line = cart.get(chip.dataset.bagChip);
        if (!line) return;
        const value = chip.dataset.chip;
        line.note = line.note.includes(value)
          ? line.note.replace(value, '').replace(/^,\s*|,\s*$/g, '').trim()
          : [line.note.trim(), value].filter(Boolean).join(', ');
        saveCart();
        renderBag();
      }));
    slot.querySelectorAll('[data-note]').forEach((input) =>
      input.addEventListener('input', () => {
        const line = cart.get(input.dataset.note);
        if (line) { line.note = input.value; saveCart(); }
      }));
    $('place-order')?.addEventListener('click', placeOrder);
    $('bag-back')?.addEventListener('click', () => setView('menu'));
  }


  /* ---------------- dubara-order waiting screen ----------------
     Dusra device / bill-pending order block nahi hota: staff confirmation
     ka wait hota hai. Allow = order jud gaya, Reject = polite mana,
     2 minute baad reminder, expiry par dobara bhejna. */
  const waitingDismissed = new Set();
  let waitingRequest = null;
  let waitingTimer = null;
  const waitingEl = document.createElement('div');
  waitingEl.className = 'g-waiting hidden';
  waitingEl.setAttribute('role', 'dialog');
  waitingEl.setAttribute('aria-live', 'polite');
  document.body.appendChild(waitingEl);

  function waitingHtml(request) {
    const items = (request.items || [])
      .map((i) => `<div class="g-waiting-line"><span>${i.quantity} × ${TT.esc(i.name)}${i.variantName ? ` (${TT.esc(i.variantName)})` : ''}</span><span>${TT.money(i.pricePaise * i.quantity)}</span></div>`)
      .join('');
    const waitedSec = Math.max(0, Math.floor((Date.now() - new Date(request.createdAt).getTime()) / 1000));
    const lastPing = request.lastRemindedAt || request.createdAt;
    const remindInSec = Math.max(0, 120 - Math.floor((Date.now() - new Date(lastPing).getTime()) / 1000));
    if (request.status === 'rejected') {
      return `<div class="g-waiting-card">
        <div class="g-waiting-icon">🙏</div>
        <h2>Staff ne order confirm nahi kiya</h2>
        <p>Maaf karo — staff ko laga ye order is table ka nahi hai, isliye order nahi bana.
           Agar tum isi table par ho to staff ko bula kar bata do, phir dobara bhej sakte ho.</p>
        <button type="button" class="g-btn block" id="waiting-close">Theek hai, menu par wapas</button>
      </div>`;
    }
    if (request.status === 'expired') {
      return `<div class="g-waiting-card">
        <div class="g-waiting-icon">⏰</div>
        <h2>Staff se jawab nahi aaya</h2>
        <p>Request ka time khatam ho gaya. Tumhara bag safe hai — dobara bhej do ya staff ko bula lo.</p>
        <button type="button" class="g-btn block" id="waiting-retry">Dobara order bhejo</button>
        <button type="button" class="g-btn light block" id="waiting-close">Menu par wapas</button>
      </div>`;
    }
    const hold = request.status === 'approved' && !request.orderId;
    return `<div class="g-waiting-card">
      <div class="g-waiting-icon">${hold ? '🧾' : '⏳'}</div>
      <h2>${hold
        ? 'Staff ne allow kar diya — bill clear hote hi order chalega'
        : 'Table par pehle se order chal raha hai, staff se confirm karwaya ja raha hai…'}</h2>
      <p>${request.reason === 'bill_pending'
        ? 'Table ka purana bill pending hai. Staff confirm karega aur bill clear hote hi tumhara order kitchen me chala jayega.'
        : 'Staff tumhari table par dekh kar Allow karega, phir order isi table ke session me jud jayega. Page band mat karo.'}</p>
      <div class="g-waiting-items">${items}
        <div class="g-waiting-line total"><span>Total</span><span>${TT.money(request.totalPaise)}</span></div>
      </div>
      <p class="g-muted">Wait ho raha hai: ${Math.floor(waitedSec / 60)}:${String(waitedSec % 60).padStart(2, '0')}${request.reminderCount ? ` · ${request.reminderCount} reminder gaya` : ''}</p>
      ${hold ? '' : `<button type="button" class="g-btn block" id="waiting-remind" ${remindInSec > 0 ? 'disabled' : ''}>
        ${remindInSec > 0 ? `Staff ko yaad dilao (${remindInSec}s me)` : 'Staff ko yaad dilao 🔔'}</button>`}
      <button type="button" class="g-btn light block" id="waiting-close">Menu dekho (request chalu rahegi)</button>
    </div>`;
  }

  function showWaiting(request) {
    waitingRequest = request;
    waitingEl.innerHTML = waitingHtml(request);
    waitingEl.classList.remove('hidden');
    $('waiting-close')?.addEventListener('click', () => {
      if (waitingRequest) waitingDismissed.add(waitingRequest.id);
      hideWaiting();
    });
    $('waiting-retry')?.addEventListener('click', () => {
      hideWaiting();
      setView('bag');
      TT.toast('Bag waisa ka waisa hai — Place order dabao, phir se staff ke paas jayega');
    });
    $('waiting-remind')?.addEventListener('click', async (e) => {
      e.currentTarget.disabled = true;
      try {
        const out = await TT.api(
          `/guest/${encodeURIComponent(qrToken)}/order-requests/${request.id}/remind`,
          { method: 'POST', headers: deviceHeaders(), body: '{}' },
        );
        if (out.reminded) TT.toast('Staff ko reminder bhej diya 🔔');
        showWaiting(out.request);
      } catch (err) {
        TT.toast(err.message, true);
        e.currentTarget.disabled = false;
      }
    });
    if (!waitingTimer) {
      waitingTimer = setInterval(pollWaiting, 3000);
    }
  }

  function hideWaiting() {
    waitingEl.classList.add('hidden');
    waitingRequest = null;
    if (waitingTimer) { clearInterval(waitingTimer); waitingTimer = null; }
  }

  async function pollWaiting() {
    if (!waitingRequest) return;
    try {
      const out = await TT.api(
        `/guest/${encodeURIComponent(qrToken)}/order-requests/${waitingRequest.id}`,
        { headers: deviceHeaders() },
      );
      const request = out.request;
      if (request.status === 'approved' && out.order) {
        hideWaiting();
        checkoutId = null;
        cart.clear();
        saveCart();
        TT.toast('Staff ne confirm kar diya — order kitchen me gaya ✓');
        await refresh();
        setView('orders');
        return;
      }
      if (request.status === 'rejected' || request.status === 'expired') {
        checkoutId = null;
        showWaiting(request);
        refresh().catch(() => {});
        return;
      }
      showWaiting(request);
    } catch {
      /* network hiccup — agla poll try karega */
    }
  }

  async function placeOrder() {
    const btn = $('place-order');
    if (!btn || btn.disabled) return;
    bagError = '';
    const pinInput = $('table-pin');
    if (pinInput) {
      tablePin = pinInput.value.trim();
      try { sessionStorage.setItem(`tableturn.pin.${qrToken}`, tablePin); } catch {}
      if (!/^\d{4}$/.test(tablePin)) {
        bagError = 'Staff wala 4-digit Table PIN daalo.';
        TT.toast(bagError, true);
        renderBag();
        $('table-pin')?.focus();
        return;
      }
    }
    btn.disabled = true;
    btn.textContent = 'Placing order…';
    if (!checkoutId) {
      checkoutId = 'co-' + Date.now() + '-' + Math.random().toString(36).slice(2, 10);
    }
    try {
      const placed = await TT.api(`/guest/${encodeURIComponent(qrToken)}/orders`, {
        method: 'POST',
        headers: deviceHeaders(),
        body: JSON.stringify({
          items: [...cart.values()].map((line) => ({
            menuItemId: line.menuItemId,
            quantity: line.quantity,
            ...(line.variantId ? { variantId: line.variantId } : {}),
            ...(line.addonIds?.length ? { addonIds: line.addonIds } : {}),
            ...(line.note.trim() ? { note: line.note.trim() } : {}),
          })),
          deviceToken,
          clientOrderId: checkoutId,
          ...(state.needsPin && !state.deviceApproved && tablePin ? { pin: tablePin } : {}),
        }),
      });
      if (placed.status === 'pending_confirmation' && placed.request) {
        // Table block nahi hui — staff confirmation ka wait.
        waitingDismissed.delete(placed.request.id);
        TT.toast('Order staff confirmation ke liye gaya hai');
        await refresh().catch(() => {});
        showWaiting(placed.request);
        return;
      }
      checkoutId = null;
      cart.clear();
      saveCart();
      TT.toast('Order placed. The kitchen has it.');
      await refresh();
      setView('orders');
    } catch (err) {
      bagError = err.message;
      TT.toast(err.message, true);
      renderBag();
      refresh().catch(() => {});
    }
  }

  /* ---------------- header / search / filter / nav wiring ---------------- */
  $('bag-btn').addEventListener('click', () => setView('bag'));
  // Quick call bar: waiter / paani / bill — ek tap, staff board par call.
  const callBar = document.createElement('div');
  callBar.className = 'g-call-bar';
  callBar.innerHTML = [
    ['waiter', '🛎 Waiter bulao'],
    ['water', '💧 Paani chahiye'],
    ['bill', '🧾 Bill chahiye'],
  ].map(([type, label]) =>
    `<button type="button" class="g-call-btn" data-call="${type}">${label}</button>`).join('');
  document.querySelector('.g-header')?.after(callBar);
  callBar.querySelectorAll('[data-call]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      if (btn.disabled) return;
      btn.disabled = true;
      try {
        await TT.api(`/guest/${encodeURIComponent(qrToken)}/call`, {
          method: 'POST',
          headers: deviceHeaders(),
          body: JSON.stringify({ type: btn.dataset.call }),
        });
        TT.toast(btn.dataset.call === 'water'
          ? 'Paani ki request bhej di — staff aa raha hai'
          : btn.dataset.call === 'bill'
            ? 'Bill ki request bhej di — staff aa raha hai'
            : 'Waiter ko bula liya — wo table par aa raha hai');
      } catch (err) {
        TT.toast(err.message, true);
      } finally {
        setTimeout(() => { btn.disabled = false; }, 3000);
      }
    }));
  $('bell-btn').addEventListener('click', async () => {
    // Bell = call waiter (rate-limited server-side, staff get a live toast).
    const bell = $('bell-btn');
    if (bell.disabled) return;
    bell.disabled = true;
    try {
      await TT.api(`/guest/${encodeURIComponent(qrToken)}/call-waiter`, {
        method: 'POST',
        body: '{}',
        headers: deviceHeaders(),
      });
      TT.toast('Waiter ko bula liya — wo table par aa raha hai');
    } catch (err) {
      TT.toast(err.message, true);
    } finally {
      // Short cooldown so an impatient double-tap is one call, not two.
      setTimeout(() => { bell.disabled = false; }, 3000);
    }
  });
  document.querySelectorAll('.g-nav-btn').forEach((btn) =>
    btn.addEventListener('click', () => setView(btn.dataset.nav)));

  $('menu-search').addEventListener('input', (e) => {
    searchQuery = e.target.value;
    menuAnimated = false;
    if (state) renderMenu();
  });
  $('filter-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    const pop = $('filter-pop');
    const opening = pop.classList.contains('hidden');
    pop.classList.toggle('hidden', !opening);
    $('filter-btn').setAttribute('aria-expanded', String(opening));
  });
  document.addEventListener('click', (e) => {
    const pop = $('filter-pop');
    if (!pop.classList.contains('hidden') && !pop.contains(e.target)) {
      pop.classList.add('hidden');
      $('filter-btn').setAttribute('aria-expanded', 'false');
    }
  });
  $('veg-only').addEventListener('change', (e) => {
    vegOnly = e.target.checked;
    $('filter-dot').classList.toggle('hidden', !vegOnly);
    menuAnimated = false;
    if (state) renderMenu();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (sheet) closeSheet();
    const pop = $('filter-pop');
    if (!pop.classList.contains('hidden')) {
      pop.classList.add('hidden');
      $('filter-btn').setAttribute('aria-expanded', 'false');
    }
  });

  /* ---------------- socket + polling ---------------- */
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
    socket.on('payment:updated', () => onEvent());
    socket.on('bill:updated', () => onEvent());
    socket.on('menu:updated', () => onEvent());
    socket.on('restaurant:status', (info) => {
      TT.toast(info?.isOpen
        ? 'Restaurant open ho gaya — ab order kar sakte ho'
        : 'Restaurant abhi band ho gaya hai');
      onEvent();
    });
    socket.on('payment:claim-rejected', (info) => {
      TT.toast(
        info?.reason === 'wrong_amount'
          ? 'Staff ko amount match nahi hua — bill screen par sahi total dekho'
          : 'Staff ko payment abhi dikha nahi — UTR daal ke dobara batao ya counter par dikhao',
        true,
      );
      setView('orders');
      onEvent();
    });
    socket.on('bill:paid', (bill) => {
      paidOrdersSnapshot = state?.orders ? [...state.orders] : [];
      paidBill = bill;
      paying = false;
      refresh().catch(() => render());
    });
  }

  function showFatal(title, message, retry) {
    $('loading').classList.add('hidden');
    document.querySelector('.g-bottom-nav')?.classList.add('hidden');
    $('fatal').classList.remove('hidden');
    $('fatal').innerHTML = `<div class="g-empty"><strong>${TT.esc(title)}</strong>${TT.esc(message)}
      ${retry ? '<div><button type="button" class="g-btn" id="fatal-retry">Dobara try karo</button></div>' : ''}</div>`;
    $('fatal-retry')?.addEventListener('click', () => location.reload());
  }

  (async () => {
    if (!qrToken) {
      showFatal('Table code missing hai',
        'Please scan the QR code on your table again, ya staff se bolo.', false);
      return;
    }
    try {
      await refresh();
      connectSocket();
      setInterval(() => refresh().catch(() => {}), 20000);
    } catch (err) {
      showFatal('Menu load nahi hua',
        err.status === 404
          ? 'We could not find this table. Please scan the QR code on your table again.'
          : 'Something went wrong loading the menu. Please try again.',
        err.status !== 404);
    }
  })();
})();
