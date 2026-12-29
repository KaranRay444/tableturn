/* Shared helpers for the TableTurn pages. Vanilla JS, no build step. */
'use strict';

const TT = (() => {
  const inrWhole = new Intl.NumberFormat('en-IN', {
    style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 0,
  });
  const inrPaise = new Intl.NumberFormat('en-IN', {
    style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2,
  });

  /** Paise -> "₹1,234" or "₹270.90" (always 2 decimals when paise present). */
  function money(paise) {
    const value = paise || 0;
    return (value % 100 === 0 ? inrWhole : inrPaise).format(value / 100);
  }

  function esc(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /** fetch wrapper: JSON in/out, throws Error with the API's message. */
  async function api(path, options = {}) {
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    let res;
    try {
      res = await fetch(path, { ...options, headers });
    } catch {
      throw new Error('Internet slow/band lag raha hai — connection check karke dobara try karo.');
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(body?.error?.message || `Request failed (${res.status})`);
      err.code = body?.error?.code;
      err.status = res.status;
      throw err;
    }
    return body;
  }

  // Chhoti si beep (staff new-order alert) — pehle user tap ke baad hi chalti hai.
  let audioCtx = null;
  function beep() {
    try {
      if (localStorage.getItem('tableturn.alertSound') === 'off'
        && localStorage.getItem('tableturn.vibration') === 'off') return;
    } catch (e) { /* storage blocked */ }
    try {
      let snd = true;
      try { snd = localStorage.getItem('tableturn.alertSound') !== 'off'; } catch (e) {}
      if (snd) {
        audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
        const o = audioCtx.createOscillator(); const g = audioCtx.createGain();
        o.frequency.value = 880; g.gain.value = 0.08;
        o.connect(g); g.connect(audioCtx.destination);
        o.start(); o.stop(audioCtx.currentTime + 0.18);
      }
      let vib = true;
      try { vib = localStorage.getItem('tableturn.vibration') !== 'off'; } catch (e) {}
      if (vib && navigator.vibrate) navigator.vibrate(120);
    } catch { /* sound blocked — toast hi kaafi hai */ }
  }
  window.addEventListener('offline', () => toast('Internet band ho gaya — wapas aate hi page khud update hoga.', true));
  window.addEventListener('online', () => toast('Internet wapas aa gaya ✓'));

  function toast(message, isError = false) {
    let box = document.getElementById('toasts');
    if (!box) {
      box = document.createElement('div');
      box.id = 'toasts';
      document.body.appendChild(box);
    }
    box.setAttribute('aria-live', 'polite');
    // Same event can arrive via socket + the action that caused it —
    // never show two near-identical toasts stacked.
    const dupe = [...box.children].some((n) =>
      n.textContent.slice(0, 22) === String(message).slice(0, 22));
    if (dupe) return;
    // Cap the stack so a burst of live events never buries the screen;
    // tap a toast to dismiss it early. Errors stay a little longer.
    while (box.children.length >= 3) box.firstChild.remove();
    const el = document.createElement('div');
    el.className = 'toast' + (isError ? ' error' : '');
    el.setAttribute('role', isError ? 'alert' : 'status');
    el.textContent = message;
    el.addEventListener('click', () => el.remove());
    box.appendChild(el);
    setTimeout(() => el.remove(), isError ? 6000 : 3600);
  }

  /** "4 min" / "1 h 05 min" since an ISO timestamp. */
  function elapsed(iso) {
    const mins = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins} min`;
    return `${Math.floor(mins / 60)} h ${String(mins % 60).padStart(2, '0')} min`;
  }

  function orderTotalPaise(order) {
    return order.items.reduce((sum, i) => sum + i.pricePaise * i.quantity, 0);
  }

  const STATUS_LABEL = {
    placed: 'Placed',
    accepted: 'Accepted',
    preparing: 'Preparing',
    ready: 'Ready',
    served: 'Served',
    billed: 'Billed',
    paid: 'Paid',
    cancelled: 'Cancelled',
  };

  function statusChip(status) {
    return `<span class="chip ${esc(status)}">${esc(STATUS_LABEL[status] || status)}</span>`;
  }

  /**
   * Open Razorpay Checkout for a payment-order response. Resolves when the
   * checkout reports success — the bill itself is confirmed by webhook, so
   * callers show a "confirming" state and wait for bill:paid / a refetch.
   */
  function openRazorpayCheckout(razorpay, description) {
    return new Promise((resolve, reject) => {
      const launch = () => {
        const rzp = new window.Razorpay({
          key: razorpay.keyId,
          amount: razorpay.amount,
          currency: razorpay.currency,
          order_id: razorpay.orderId,
          name: 'TableTurn',
          description,
          handler: (response) => resolve(response),
          modal: { ondismiss: () => reject(new Error('Payment window closed')) },
        });
        rzp.on('payment.failed', (response) =>
          reject(new Error(response?.error?.description || 'Payment failed')),
        );
        rzp.open();
      };
      if (window.Razorpay) return launch();
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.onload = launch;
      script.onerror = () => reject(new Error('Could not load the payment window'));
      document.head.appendChild(script);
    });
  }

  /* Local dish illustrations (public/img) — no hotlinked images.
     Matched by dish name first, then category, so admin-added items
     still get an appetising visual. */
  const DISH_IMG = [
    [/paneer/i, 'paneer-butter-masala'],
    [/chicken biryani/i, 'chicken-biryani'],
    [/biryani/i, 'veg-biryani'],
    [/chicken/i, 'chicken-curry'],
    [/dal/i, 'dal-tadka'],
    [/dosa/i, 'masala-dosa'],
    [/idli/i, 'idli-sambar'],
    [/naan|roti|paratha|bread/i, 'butter-naan'],
    [/jeera|rice|pulao/i, 'jeera-rice'],
    [/noodle|hakka|chowmein/i, 'hakka-noodles'],
    [/cold coffee|coffee/i, 'cold-coffee'],
    [/chai|tea/i, 'masala-chai'],
    [/lassi|shake|juice|soda|drink/i, 'sweet-lassi'],
    [/jamun|dessert|ice ?cream|gulab|sweet/i, 'gulab-jamun'],
  ];
  const CAT_IMG = {
    'South Indian': 'masala-dosa', Main: 'paneer-butter-masala',
    Breads: 'butter-naan', Chinese: 'hakka-noodles',
    Beverages: 'cold-coffee', Desserts: 'gulab-jamun',
  };
  function dishImg(item) {
    const name = item?.name || '';
    for (const [re, slug] of DISH_IMG) if (re.test(name)) return `/img/${slug}.svg`;
    return `/img/${CAT_IMG[item?.category] || 'paneer-butter-masala'}.svg`;
  }

  return { money, esc, api, toast, beep, elapsed, orderTotalPaise, statusChip, openRazorpayCheckout, STATUS_LABEL, dishImg };
})();
