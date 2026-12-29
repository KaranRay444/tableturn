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
   options = { printSize: '58'|'80'|'a4', audience: 'staff'|'customer' }
   customer: NO print buttons — view + tear + download + sound only.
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

    if (data.receiptHeader) {
      r.appendChild(el('div', 'ttr-r-meta', data.receiptHeader));
    }
    // Reprint label (2nd print se): guard print register karke number bharta hai.
    var reprintLabel = el('div', 'ttr-reprint-label');
    if (Number(data.printNumber) > 1) {
      reprintLabel.textContent = (data.duplicateWatermark === false ? 'REPRINT' : 'DUPLICATE / REPRINT')
        + ' · Print #' + data.printNumber;
    }
    r.appendChild(reprintLabel);
    if (data.logoUrl && data.showLogo !== false) {
      var logo = document.createElement('img');
      logo.src = data.logoUrl; logo.alt = '';
      logo.style.cssText = 'width:54px;height:54px;object-fit:contain;display:block;margin:0 auto 8px;border-radius:12px';
      r.appendChild(logo);
    }
    r.appendChild(el('div', 'ttr-r-name', data.restaurantName || 'Restaurant'));
    if (data.gstin && data.showGstin !== false) r.appendChild(el('div', 'ttr-r-meta', 'GSTIN: ' + data.gstin));
    if (data.fssai) r.appendChild(el('div', 'ttr-r-meta', 'FSSAI: ' + data.fssai));
    if (data.billNumber) r.appendChild(el('div', 'ttr-r-meta', 'Bill No: ' + data.billNumber));
    if (data.void) r.appendChild(el('div', 'ttr-r-meta', '*** VOID BILL ***'));
    if (data.isNc) r.appendChild(el('div', 'ttr-r-meta', '*** NC BILL (NO CHARGE) ***'));

    var metaBits = [];
    if (data.showTableOrder !== false && data.orderLabel) metaBits.push(String(data.orderLabel));
    if (data.showTableOrder !== false && data.tableLabel) metaBits.push(String(data.tableLabel));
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
    if (Number(data.discountPaise) > 0) r.appendChild(line('Discount', '-' + money(data.discountPaise)));
    if (Number(data.packagingPaise) > 0) r.appendChild(line('Packaging charge', money(data.packagingPaise)));
    if (Number(data.serviceChargePaise) > 0) r.appendChild(line('Service charge (voluntary)', money(data.serviceChargePaise)));
    if (Number(data.roundOffPaise) !== 0 && data.roundOffPaise != null) {
      r.appendChild(line('Round off', (data.roundOffPaise > 0 ? '+' : '-') + money(Math.abs(data.roundOffPaise))));
    }
    r.appendChild(line('TOTAL', money(data.totalPaise), 'ttr-r-grand'));

    r.appendChild(el('div', 'ttr-r-thanks', data.receiptFooter || 'HAVE A NICE DAY!'));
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


  /* ---- WebAudio sounds (no files): printer whir, tear rip, success ding.
     Created/resumed only inside a user tap, so autoplay policy is fine. */
  var audioCtx = null;
  function soundOn() {
    try { return localStorage.getItem('tableturn.receiptSound') !== 'off'; } catch (e) { return true; }
  }
  function setSoundOn(on) {
    try { localStorage.setItem('tableturn.receiptSound', on ? 'on' : 'off'); } catch (e) {}
  }
  function ac() {
    if (!soundOn()) return null;
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      return audioCtx;
    } catch (e) { return null; }
  }
  function noiseBuffer(ctx, secs) {
    var buf = ctx.createBuffer(1, Math.max(1, ctx.sampleRate * secs), ctx.sampleRate);
    var d = buf.getChannelData(0);
    for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }
  function playPrinter() { // stepper-motor whir + paper feed hiss, ~1.6s
    var ctx = ac(); if (!ctx) return;
    var t = ctx.currentTime;
    var src = ctx.createBufferSource(); src.buffer = noiseBuffer(ctx, 1.7);
    var bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 0.8;
    bp.frequency.setValueAtTime(900, t);
    bp.frequency.linearRampToValueAtTime(1500, t + 0.5);
    bp.frequency.linearRampToValueAtTime(1100, t + 1.5);
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.16, t + 0.12);
    // feed pulses: chatter like a thermal head stepping
    for (var i = 0; i < 9; i++) {
      g.gain.setValueAtTime(0.16, t + 0.15 + i * 0.16);
      g.gain.linearRampToValueAtTime(0.07, t + 0.23 + i * 0.16);
    }
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.65);
    src.connect(bp); bp.connect(g); g.connect(ctx.destination);
    src.start(t); src.stop(t + 1.7);
    var osc = ctx.createOscillator(); osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140, t);
    osc.frequency.linearRampToValueAtTime(190, t + 1.4);
    var og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, t);
    og.gain.exponentialRampToValueAtTime(0.025, t + 0.15);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 1.55);
    osc.connect(og); og.connect(ctx.destination);
    osc.start(t); osc.stop(t + 1.6);
  }
  function playTear() { // paper rip: bright noise burst sweeping down
    var ctx = ac(); if (!ctx) return;
    var t = ctx.currentTime;
    var src = ctx.createBufferSource(); src.buffer = noiseBuffer(ctx, 0.55);
    var hp = ctx.createBiquadFilter(); hp.type = 'highpass';
    hp.frequency.setValueAtTime(3200, t);
    hp.frequency.exponentialRampToValueAtTime(700, t + 0.45);
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.34, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    src.connect(hp); hp.connect(g); g.connect(ctx.destination);
    src.start(t); src.stop(t + 0.55);
  }
  function playDing() { // payment success: two soft sine notes
    var ctx = ac(); if (!ctx) return;
    var t = ctx.currentTime;
    [880, 1318.5].forEach(function (f, i) {
      var o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f;
      var g = ctx.createGain();
      var at = t + i * 0.14;
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(0.14, at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.55);
      o.connect(g); g.connect(ctx.destination);
      o.start(at); o.stop(at + 0.6);
    });
  }

  /* Customer download: draw the receipt on canvas -> PNG save. */
  function downloadReceipt(data) {
    var items = Array.isArray(data.items) ? data.items : [];
    var W = 640, lineH = 34;
    var H = 430 + items.length * lineH;
    var c = document.createElement('canvas'); c.width = W; c.height = H;
    var x = c.getContext('2d');
    x.fillStyle = '#ffffff'; x.fillRect(0, 0, W, H);
    x.fillStyle = '#1b2430'; x.textBaseline = 'top';
    var y = 36;
    x.font = '700 26px monospace'; x.fillText(String(data.restaurantName || 'Restaurant').toUpperCase(), 40, y); y += 40;
    x.font = '20px monospace'; x.fillStyle = '#6b7684';
    x.fillText([data.orderLabel, data.tableLabel, 'PAID'].filter(Boolean).join('  ·  '), 40, y); y += 34;
    x.fillStyle = '#1b2430'; x.font = '800 56px sans-serif';
    x.fillText(money(data.totalPaise), 40, y); y += 72;
    x.font = '19px monospace'; x.fillStyle = '#6b7684';
    x.fillText(formatWhen(data.paidAt), 40, y); y += 40;
    x.strokeStyle = '#c9d1db'; x.setLineDash([6, 6]);
    x.beginPath(); x.moveTo(40, y); x.lineTo(W - 40, y); x.stroke(); y += 18;
    x.fillStyle = '#1b2430'; x.font = '21px monospace';
    items.forEach(function (it) {
      x.fillText((Number(it.quantity) || 1) + 'x ' + (it.name || 'Item'), 40, y);
      var amt = money(it.amountPaise);
      x.fillText(amt, W - 40 - x.measureText(amt).width, y);
      y += lineH;
    });
    x.beginPath(); x.moveTo(40, y); x.lineTo(W - 40, y); x.stroke(); y += 18;
    x.setLineDash([]);
    function row(label, amt, bold) {
      x.font = (bold ? '700 ' : '') + '21px monospace';
      x.fillText(label, 40, y);
      x.fillText(amt, W - 40 - x.measureText(amt).width, y);
      y += lineH;
    }
    row('Subtotal', money(data.subtotalPaise));
    if (Number(data.cgstPaise) > 0) row('CGST', money(data.cgstPaise));
    if (Number(data.sgstPaise) > 0) row('SGST', money(data.sgstPaise));
    if (Number(data.discountPaise) > 0) row('Discount', '-' + money(data.discountPaise));
    if (Number(data.packagingPaise) > 0) row('Packaging', money(data.packagingPaise));
    if (Number(data.serviceChargePaise) > 0) row('Service charge', money(data.serviceChargePaise));
    if (Number(data.roundOffPaise) !== 0 && data.roundOffPaise != null) {
      row('Round off', (data.roundOffPaise > 0 ? '+' : '-') + money(Math.abs(data.roundOffPaise)));
    }
    row('TOTAL', money(data.totalPaise), true);
    y += 16;
    x.font = '19px monospace'; x.fillStyle = '#6b7684';
    var thanks = 'H A V E  A  N I C E  D A Y !';
    x.fillText(thanks, (W - x.measureText(thanks).width) / 2, y);
    var a = document.createElement('a');
    a.download = 'tableturn-receipt.png';
    a.href = c.toDataURL('image/png');
    document.body.appendChild(a); a.click(); a.remove();
  }

  function show(data, options) {
    data = data || {};
    options = options || {};
    close(); // calling show() again replaces content

    var paid = data.paid !== false;
    var printSize = ['58', '80', 'a4'].indexOf(String(options.printSize)) >= 0
      ? String(options.printSize) : '80';
    var customer = options.audience === 'customer';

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
    var muteBtn = el('button', 'ttr-close ttr-mute');
    muteBtn.type = 'button';
    function paintMute() {
      muteBtn.textContent = soundOn() ? '🔊' : '🔇';
      muteBtn.setAttribute('aria-label', soundOn() ? 'Sound band karo' : 'Sound chalu karo');
    }
    paintMute();
    muteBtn.addEventListener('click', function () { setSoundOn(!soundOn()); paintMute(); if (soundOn()) playDing(); });
    overlay.appendChild(muteBtn);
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
      paid ? "You're all set — now let the receipt roll!"
        : (customer ? 'Your bill is ready.' : 'Your bill is ready — print a copy if you like.'));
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
    if (Number(data.copies) > 1) {
      tools.appendChild(el('div', 'ttr-print-label',
        'Copies: ' + data.copies + ' — print dialog me itni copies chuno'));
    }
    thermalBtn.addEventListener('click', async function () {
      setPrintSize(printSize); // re-measure roll length before printing
      // Print guard (staff): server par print log + reprint reason/limit.
      // false = print roko; object = printNumber label update karo.
      if (typeof options.onBeforePrint === 'function') {
        thermalBtn.disabled = true;
        try {
          var verdict = await options.onBeforePrint();
          if (verdict === false) { thermalBtn.disabled = false; return; }
          if (verdict && Number(verdict.printNumber) > 1) {
            overlay.querySelectorAll('.ttr-reprint-label').forEach(function (n) {
              n.textContent = (data.duplicateWatermark === false ? 'REPRINT' : 'DUPLICATE / REPRINT')
                + ' · Print #' + verdict.printNumber;
            });
          }
        } catch (e) { thermalBtn.disabled = false; return; }
        thermalBtn.disabled = false;
      }
      window.print();
    });
    tools.appendChild(thermalBtn);
    if (!customer) inner.appendChild(tools);

    // Print-only copy (hidden on screen, sole visible node in @media print)
    var printArea = el('div', 'ttr-print-area');
    printArea.appendChild(buildReceipt(data));
    if (!customer) overlay.appendChild(printArea);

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
    if (options.autoPrint && !customer) {
      setTimeout(function () { thermalBtn.click(); }, 900);
    }

    /* ---- states ---- */
    function renderIdle(torn) {
      actions.textContent = '';
      if (torn) subline.textContent = customer
        ? 'Receipt Torn — dekho phir se kabhi bhi'
        : 'Receipt Torn — ready to print a fresh copy';
      var btn = el('button', 'ttr-btn ttr-btn-black');
      btn.type = 'button';
      btn.innerHTML = customer ? ICONS.receipt : ICONS.printer;
      btn.appendChild(document.createTextNode(customer ? 'Receipt dekho' : 'Print receipt'));
      btn.addEventListener('click', function () { startPrint(btn); });
      actions.appendChild(btn);
      if (customer && torn) {
        var dl = el('button', 'ttr-btn ttr-btn-outline');
        dl.type = 'button';
        dl.appendChild(document.createTextNode('Download receipt'));
        dl.addEventListener('click', function () { downloadReceipt(data); });
        actions.appendChild(dl);
      }
    }

    function renderPrinted() {
      if (paid) playDing();
      actions.textContent = '';
      var reprint = el('button', 'ttr-btn ttr-btn-outline');
      reprint.type = 'button';
      if (customer) {
        reprint.appendChild(document.createTextNode('Download receipt'));
        reprint.addEventListener('click', function () { downloadReceipt(data); });
      } else {
        reprint.innerHTML = ICONS.printer;
        reprint.appendChild(document.createTextNode('Re-print receipt'));
        reprint.addEventListener('click', function () { startPrint(reprint); });
      }

      var tear = el('button', 'ttr-btn ttr-btn-orange');
      tear.type = 'button';
      tear.innerHTML = ICONS.receipt;
      tear.appendChild(document.createTextNode('Tear receipt'));
      tear.addEventListener('click', startTear);

      actions.appendChild(reprint);
      actions.appendChild(tear);
    }

    function startPrint(btn) {
      playPrinter();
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
        btn.appendChild(document.createTextNode(customer ? 'Receipt aa rahi hai…' : 'Printing…'));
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
      playTear();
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
