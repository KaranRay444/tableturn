/* TableTurn receipt-print component (Reel 2). Standalone — pair with
   public/css/receipt.css. No dependency on the TT global.

   window.TableTurnReceipt.show(data, options?)
   data = {
     restaurantName, tableLabel, orderLabel, billId,
     paidAt (ISO string), items: [{ name, quantity, amountPaise }],
     subtotalPaise, cgstPaise, sgstPaise, gstRateBps (optional),
     totalPaise, paymentMethod ('cash' | 'online' | null),
     paid (bool, default true)
   }
   options = { printSize: '58' | '80' | 'a4' }  (default '80')
   window.TableTurnReceipt.close()
*/
(function () {
  'use strict';

  var ICONS = {
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    printer: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9V3h12v6"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="7"/></svg>',
    receipt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 3h14v18l-2.3-1.6L14.4 21l-2.4-1.6L9.6 21l-2.3-1.6L5 21z"/><path d="M8.5 8h7M8.5 12h7"/></svg>'
  };

  var state = null; // { overlay, data, printSize, timers:[], prevOverflow }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    return n;
  }

  function money(paise) {
    var p = Math.round(Number(paise) || 0);
    var neg = p < 0;
    p = Math.abs(p);
    var rupees = Math.floor(p / 100);
    var rem = p % 100;
    var s = rupees.toLocaleString('en-IN');
    if (rem) s += '.' + (rem < 10 ? '0' : '') + rem;
    return (neg ? '-₹' : '₹') + s;
  }

  function formatWhen(iso) {
    var d = iso ? new Date(iso) : new Date();
    if (isNaN(d.getTime())) d = new Date();
    try {
      var parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit', month: 'short', year: 'numeric',
        hour: 'numeric', minute: '2-digit', hour12: true
      }).formatToParts(d);
      var get = function (t) {
        for (var i = 0; i < parts.length; i++) if (parts[i].type === t) return parts[i].value;
        return '';
      };
      var hour = get('hour');
      var ampm = (get('dayPeriod') || '').toUpperCase().replace(/\./g, '');
      return get('day') + ' ' + get('month').toUpperCase() + ' ' + get('year') +
        ' | ' + hour + ':' + get('minute') + (ampm ? ' ' + ampm : '');
    } catch (e) {
      return d.toLocaleString('en-IN');
    }
  }

  function pctFromBps(bps) {
    // gstRateBps is the TOTAL rate; CGST/SGST are half each.
    var half = (Number(bps) || 0) / 200;
    var s = (Math.round(half * 100) / 100).toString();
    return s + '%';
  }

  function barcode(billId) {
    var wrap = el('div', 'ttr-barcode');
    wrap.setAttribute('aria-hidden', 'true');
    var seed = 2166136261;
    var str = String(billId == null ? 'tableturn' : billId);
    for (var i = 0; i < str.length; i++) {
      seed ^= str.charCodeAt(i);
      seed = Math.imul(seed, 16777619);
    }
    var next = function () { // xorshift32
      seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
      return (seed >>> 0) / 4294967296;
    };
    for (var b = 0; b < 52; b++) {
      var bar = el('i', b % 2 ? 'ttr-gap' : '');
      bar.style.width = (1 + Math.floor(next() * 4)) + 'px';
      wrap.appendChild(bar);
    }
    return wrap;
  }

  function line(label, amount, cls) {
    var row = el('div', 'ttr-r-line' + (cls ? ' ' + cls : ''));
    row.appendChild(el('span', 'ttr-r-label', label));
    row.appendChild(el('span', 'ttr-r-amt', amount));
    return row;
  }

  function buildReceipt(data) {
    var paid = data.paid !== false;
    var r = el('div', 'ttr-receipt');

    r.appendChild(el('div', 'ttr-r-name', data.restaurantName || 'Restaurant'));

    var metaBits = [];
    if (data.orderLabel) metaBits.push(String(data.orderLabel));
    if (data.tableLabel) metaBits.push(String(data.tableLabel));
    metaBits.push(paid ? 'Paid' : 'Bill');
    if (paid && data.paymentMethod === 'cash') metaBits.push('Cash');
    if (paid && data.paymentMethod === 'online') metaBits.push('Online');
    if (paid && data.paymentMethod === 'upi') metaBits.push('UPI');
    if (paid && data.paymentMethod === 'card') metaBits.push('Card');
    r.appendChild(el('div', 'ttr-r-meta', metaBits.join(' · ')));

    r.appendChild(el('div', 'ttr-r-total-big', money(data.totalPaise)));
    r.appendChild(el('div', 'ttr-r-when', formatWhen(data.paidAt)));
    r.appendChild(el('hr', 'ttr-r-sep'));

    var items = Array.isArray(data.items) ? data.items : [];
    items.forEach(function (it) {
      var qty = Number(it && it.quantity) || 1;
      r.appendChild(line(qty + 'x ' + ((it && it.name) || 'Item'), money(it && it.amountPaise)));
    });

    r.appendChild(el('hr', 'ttr-r-sep'));
    r.appendChild(line('Subtotal', money(data.subtotalPaise)));
    // Tax lines only when actually charged — never invent a rate.
    if (Number(data.cgstPaise) > 0) {
      r.appendChild(line(
        'CGST' + (data.gstRateBps ? ' (' + pctFromBps(data.gstRateBps) + ')' : ''),
        money(data.cgstPaise)));
    }
    if (Number(data.sgstPaise) > 0) {
      r.appendChild(line(
        'SGST' + (data.gstRateBps ? ' (' + pctFromBps(data.gstRateBps) + ')' : ''),
        money(data.sgstPaise)));
    }
    r.appendChild(line('TOTAL', money(data.totalPaise), 'ttr-r-grand'));

    r.appendChild(el('div', 'ttr-r-thanks', 'HAVE A NICE DAY!'));
    r.appendChild(barcode(data.billId));
    if (data.billId != null && data.billId !== '') {
      r.appendChild(el('div', 'ttr-r-id', String(data.billId)));
    }
    return r;
  }

  function reducedMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function setPageSize(size, heightMm) {
    var style = document.getElementById('ttr-page-style');
    if (!style) {
      style = document.createElement('style');
      style.id = 'ttr-page-style';
      document.head.appendChild(style);
    }
    // "size: 80mm auto" is invalid @page grammar (length+keyword) and Chrome
    // drops it, falling back to Letter — so give an explicit roll length,
    // measured from the receipt, like a cut thermal roll.
    var h = Math.min(400, Math.max(80, Math.round(heightMm || 180)));
    style.textContent = size === 'a4'
      ? '@media print { @page { size: A4; margin: 12mm; } }'
      : '@media print { @page { size: ' + size + 'mm ' + h + 'mm; margin: 0; } }';
  }

  function later(fn, ms) {
    var id = setTimeout(fn, ms);
    if (state) state.timers.push(id);
    return id;
  }

  function close() {
    if (!state) return;
    state.timers.forEach(clearTimeout);
    document.removeEventListener('keydown', state.onKey, true);
    if (state.overlay.parentNode) state.overlay.parentNode.removeChild(state.overlay);
    document.body.style.overflow = state.prevOverflow;
    state = null;
  }

  function show(data, options) {
    data = data || {};
    options = options || {};
    close(); // calling show() again replaces content

    var paid = data.paid !== false;
    var printSize = ['58', '80', 'a4'].indexOf(String(options.printSize)) >= 0
      ? String(options.printSize) : '80';

    var overlay = el('div', 'ttr-overlay');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', paid ? 'Payment successful — receipt' : 'Bill ready — receipt');

    var closeBtn = el('button', 'ttr-close');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Close receipt');
    closeBtn.innerHTML = ICONS.close;
    closeBtn.addEventListener('click', close);
    overlay.appendChild(closeBtn);
    // Tap outside the receipt (backdrop) closes, back to where you were.
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay || e.target.classList.contains('ttr-scroll')
        || e.target.classList.contains('ttr-inner')) close();
    });

    var scroll = el('div', 'ttr-scroll');
    var inner = el('div', 'ttr-inner');
    scroll.appendChild(inner);
    overlay.appendChild(scroll);

    // Printer slot
    var printer = el('div', 'ttr-printer');
    printer.setAttribute('aria-hidden', 'true');
    printer.appendChild(el('div', 'ttr-slot'));
    inner.appendChild(printer);

    // Paper (screen, animated)
    var paperWrap = el('div', 'ttr-paper-wrap');
    var paper = el('div', 'ttr-paper');
    paper.appendChild(el('div', 'ttr-serration ttr-serration-top'));
    paper.appendChild(buildReceipt(data));
    paper.appendChild(el('div', 'ttr-serration ttr-serration-bottom'));
    paperWrap.appendChild(paper);
    inner.appendChild(paperWrap);

    var headline = el('h2', 'ttr-headline', paid ? 'Payment Successful' : 'Bill ready');
    var subline = el('p', 'ttr-subline',
      paid ? "You're all set — now let the receipt roll!" : 'Your bill is ready — print a copy if you like.');
    inner.appendChild(headline);
    inner.appendChild(subline);

    var actions = el('div', 'ttr-actions');
    inner.appendChild(actions);

    // Real-print tools: size toggle + actual window.print()
    var tools = el('div', 'ttr-print-tools');
    tools.appendChild(el('div', 'ttr-print-label', 'Paper size'));
    var seg = el('div', 'ttr-seg');
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', 'Receipt paper size');
    var segBtns = {};
    [['58', '58mm'], ['80', '80mm'], ['a4', 'A4']].forEach(function (pair) {
      var b = el('button', '', pair[1]);
      b.type = 'button';
      b.addEventListener('click', function () { setPrintSize(pair[0]); });
      segBtns[pair[0]] = b;
      seg.appendChild(b);
    });
    tools.appendChild(seg);
    var thermalBtn = el('button', 'ttr-thermal-btn');
    thermalBtn.type = 'button';
    thermalBtn.innerHTML = ICONS.printer;
    thermalBtn.appendChild(document.createTextNode('Thermal print'));
    thermalBtn.addEventListener('click', function () {
      setPrintSize(printSize); // re-measure roll length before printing
      window.print();
    });
    tools.appendChild(thermalBtn);
    inner.appendChild(tools);

    // Print-only copy (hidden on screen, sole visible node in @media print)
    var printArea = el('div', 'ttr-print-area');
    printArea.appendChild(buildReceipt(data));
    overlay.appendChild(printArea);

    function rollHeightMm(size) {
      var items = Array.isArray(data.items) ? data.items.length : 0;
      var h;
      if (paperWrap.classList.contains('ttr-show') && paperWrap.offsetHeight) {
        h = paperWrap.offsetHeight * 25.4 / 96; // screen px -> mm
      } else {
        h = 100 + items * 8;
      }
      if (size === '58') h *= 1.3; // narrower paper wraps taller
      return h + 14; // cutter / feed buffer
    }

    function setPrintSize(size) {
      printSize = size;
      printArea.className = 'ttr-print-area ttr-print-' + size;
      Object.keys(segBtns).forEach(function (k) {
        segBtns[k].className = k === size ? 'ttr-seg-on' : '';
        segBtns[k].setAttribute('aria-pressed', k === size ? 'true' : 'false');
      });
      setPageSize(size, rollHeightMm(size));
    }
    setPrintSize(printSize);

    /* ---- states ---- */
    function renderIdle(torn) {
      actions.textContent = '';
      if (torn) subline.textContent = 'Receipt Torn — ready to print a fresh copy';
      var btn = el('button', 'ttr-btn ttr-btn-black');
      btn.type = 'button';
      btn.innerHTML = ICONS.printer;
      btn.appendChild(document.createTextNode('Print receipt'));
      btn.addEventListener('click', function () { startPrint(btn); });
      actions.appendChild(btn);
    }

    function renderPrinted() {
      actions.textContent = '';
      var reprint = el('button', 'ttr-btn ttr-btn-outline');
      reprint.type = 'button';
      reprint.innerHTML = ICONS.printer;
      reprint.appendChild(document.createTextNode('Re-print receipt'));
      reprint.addEventListener('click', function () { startPrint(reprint); });

      var tear = el('button', 'ttr-btn ttr-btn-orange');
      tear.type = 'button';
      tear.innerHTML = ICONS.receipt;
      tear.appendChild(document.createTextNode('Tear receipt'));
      tear.addEventListener('click', startTear);

      actions.appendChild(reprint);
      actions.appendChild(tear);
    }

    function startPrint(btn) {
      if (btn) btn.disabled = true;
      actions.querySelectorAll('button').forEach(function (b) { b.disabled = true; });
      // Reset paper to inside the slot.
      paper.classList.remove('ttr-fed', 'ttr-tearing');
      paper.style.clipPath = '';
      paperWrap.classList.remove('ttr-show');

      if (reducedMotion()) {
        paperWrap.classList.add('ttr-show');
        paper.classList.add('ttr-fed');
        paper.style.clipPath = 'none';
        renderPrinted();
        return;
      }
      if (btn) {
        btn.textContent = '';
        btn.appendChild(el('span', 'ttr-spinner'));
        btn.appendChild(document.createTextNode('Printing…'));
      }
      later(function () {
        paperWrap.classList.add('ttr-show');
        // Force reflow so the clip transition runs from fully-hidden.
        void paper.offsetWidth;
        paper.classList.add('ttr-fed');
        later(function () {
          // Guarantee the final state even if the clip transition was
          // interrupted/throttled — receipt must never stay invisible.
          paper.style.clipPath = 'none';
          renderPrinted();
        }, 1180);
      }, 900);
    }

    function startTear() {
      actions.querySelectorAll('button').forEach(function (b) { b.disabled = true; });
      if (reducedMotion()) {
        paperWrap.classList.remove('ttr-show');
        renderIdle(true);
        return;
      }
      paper.classList.add('ttr-tearing');
      later(function () {
        paperWrap.classList.remove('ttr-show');
        paper.classList.remove('ttr-tearing', 'ttr-fed');
        renderIdle(true);
      }, 780);
    }

    renderIdle(false);

    var onKey = function (e) {
      if (e.key === 'Escape' || e.key === 'Esc') { e.preventDefault(); close(); }
    };
    document.addEventListener('keydown', onKey, true);

    state = {
      overlay: overlay,
      timers: [],
      onKey: onKey,
      prevOverflow: document.body.style.overflow
    };
    document.body.style.overflow = 'hidden';
    document.body.appendChild(overlay);
    closeBtn.focus();
  }

  window.TableTurnReceipt = { show: show, close: close };
})();
