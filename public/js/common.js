/* Shared helpers for the TableTurn pages. Vanilla JS, no build step. */
'use strict';

const TT = (() => {
  const inr = new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });

  /** Paise -> "₹1,234" (paise shown only when non-zero). */
  function money(paise) {
    return inr.format((paise || 0) / 100);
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
    const res = await fetch(path, { ...options, headers });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(body?.error?.message || `Request failed (${res.status})`);
      err.code = body?.error?.code;
      err.status = res.status;
      throw err;
    }
    return body;
  }

  function toast(message, isError = false) {
    let box = document.getElementById('toasts');
    if (!box) {
      box = document.createElement('div');
      box.id = 'toasts';
      document.body.appendChild(box);
    }
    const el = document.createElement('div');
    el.className = 'toast' + (isError ? ' error' : '');
    el.textContent = message;
    box.appendChild(el);
    setTimeout(() => el.remove(), 4200);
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

  return { money, esc, api, toast, elapsed, orderTotalPaise, statusChip, openRazorpayCheckout, STATUS_LABEL };
})();
