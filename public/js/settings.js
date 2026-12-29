/* TableTurn Settings + Themes (Karan, 29 Dec 2026):
   "Or setting themes vgera proper ek application me jo sb hota h o sb bhi dal".

   Self-contained: injects a floating ⚙️ button + settings panel into the
   guest / staff / owner pages without touching guest.js / staff.js /
   owner.js. Loaded in <head> so the saved theme applies before first
   paint (no flash); the panel itself is built on DOMContentLoaded.

   Per-device choices in localStorage:
     tableturn.theme        light | dark        (default light/cream)
     tableturn.accent       black|orange|green|blue (default black)
     tableturn.textSize     normal | large
     tableturn.receiptSound on | off  (receipt.js reads this key)
     tableturn.alertSound   on | off  (staff new-order beep; common.js
                                       wiring is the parent's integration)
     tableturn.vibration    on | off
   Language uses the existing i18n API (window.TableTurnI18n).
   Branding (logo/footer/GSTIN) is restaurant data: admin-only via
   GET/PATCH /staff/settings/branding. */
'use strict';

const TableTurnSettings = (() => {
  // Keep in sync with package.json "version".
  const VERSION = '0.1.0';
  const THEMES = ['light', 'dark'];
  const ACCENTS = ['black', 'orange', 'green', 'blue'];
  const TEXT_SIZES = ['normal', 'large'];
  const KEYS = {
    theme: 'tableturn.theme',
    accent: 'tableturn.accent',
    textSize: 'tableturn.textSize',
    receiptSound: 'tableturn.receiptSound',
    alertSound: 'tableturn.alertSound',
    vibration: 'tableturn.vibration',
  };
  const DEFAULTS = {
    theme: 'light',
    accent: 'black',
    textSize: 'normal',
    receiptSound: true,
    alertSound: true,
    vibration: true,
  };
  const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
  // Logo data-URL cap, mirrors the server schema (~300KB decoded).
  const LOGO_MAX_CHARS = 400_000;

  /* ---------- pure logic (unit-tested in tests/settings-theme.test.ts) ---------- */
  function normalizeSettings(raw) {
    const r = raw || {};
    const onOff = (v, dflt) => (v === 'off' ? false : v === 'on' ? true : dflt);
    return {
      theme: THEMES.includes(r.theme) ? r.theme : DEFAULTS.theme,
      accent: ACCENTS.includes(r.accent) ? r.accent : DEFAULTS.accent,
      textSize: TEXT_SIZES.includes(r.textSize) ? r.textSize : DEFAULTS.textSize,
      receiptSound: onOff(r.receiptSound, DEFAULTS.receiptSound),
      alertSound: onOff(r.alertSound, DEFAULTS.alertSound),
      vibration: onOff(r.vibration, DEFAULTS.vibration),
    };
  }

  function readSettings(storage) {
    const raw = {};
    for (const [field, key] of Object.entries(KEYS)) {
      try { raw[field] = storage.getItem(key); } catch { raw[field] = null; }
    }
    return normalizeSettings(raw);
  }

  /** html[data-*] attributes for a settings object. */
  function settingsAttrs(s) {
    return { theme: s.theme, accent: s.accent, textSize: s.textSize };
  }

  function isValidGstin(value) {
    return GSTIN_RE.test(String(value || '').trim().toUpperCase());
  }

  function logoDataUrlOk(value) {
    return (
      typeof value === 'string' &&
      value.length <= LOGO_MAX_CHARS &&
      /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value)
    );
  }

  const api = {
    VERSION, THEMES, ACCENTS, TEXT_SIZES, KEYS, DEFAULTS,
    normalizeSettings, readSettings, settingsAttrs, isValidGstin, logoDataUrlOk,
  };

  if (typeof document === 'undefined' || typeof window === 'undefined') return api;

  /* ---------- browser layer ---------- */
  const storage = {
    getItem(k) { try { return localStorage.getItem(k); } catch { return null; } },
    setItem(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
  };
  let settings = readSettings(storage);

  function apply() {
    const attrs = settingsAttrs(settings);
    const root = document.documentElement;
    root.dataset.theme = attrs.theme;
    root.dataset.accent = attrs.accent;
    root.dataset.textSize = attrs.textSize;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', settings.theme === 'dark' ? '#171310' : '#FAF5EC');
  }
  // Runs in <head>: theme is on <html> before the body paints.
  apply();

  function save(field, value) {
    settings = { ...settings, [field]: value };
    const stored = typeof value === 'boolean' ? (value ? 'on' : 'off') : value;
    storage.setItem(KEYS[field], stored);
    apply();
  }

  /* PWA install prompt (captured early; the event fires once). */
  let deferredInstall = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstall = e;
    refreshInstallRow();
  });
  window.addEventListener('appinstalled', () => {
    deferredInstall = null;
    refreshInstallRow();
  });
  const isStandalone = () =>
    window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;

  function staffSession() {
    try {
      const raw = sessionStorage.getItem('tableturn.staff');
      const parsed = raw ? JSON.parse(raw) : null;
      return parsed && parsed.token && parsed.staff ? parsed : null;
    } catch { return null; }
  }

  function esc(v) {
    return String(v ?? '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  let backdrop = null;
  let panel = null;

  function segHtml(name, options, current) {
    return `<div class="tt-seg" role="group" data-seg="${name}">` +
      options.map(([value, label]) =>
        `<button type="button" data-value="${value}" class="${value === current ? 'active' : ''}" aria-pressed="${value === current}">${label}</button>`,
      ).join('') + '</div>';
  }

  function switchHtml(field, label, hint) {
    return `<div class="tt-settings-row">
      <div class="tt-settings-label">${label}${hint ? `<small>${hint}</small>` : ''}</div>
      <span class="tt-switch">
        <input type="checkbox" data-toggle="${field}" aria-label="${label}" ${settings[field] ? 'checked' : ''} />
        <span class="tt-track"></span>
      </span>
    </div>`;
  }

  function currentLang() {
    const fromI18n = window.TableTurnI18n?.getLang?.();
    if (fromI18n) return fromI18n;
    const saved = storage.getItem('tableturn.lang');
    return ['en', 'hi', 'hinglish'].includes(saved) ? saved : 'en';
  }

  function panelHtml() {
    const lang = currentLang();
    const swatches = [
      ['black', '#141210', 'Black'],
      ['orange', '#c7431f', 'Orange'],
      ['green', '#146c31', 'Green'],
      ['blue', '#1d4fa1', 'Blue'],
    ].map(([value, color, label]) =>
      `<button type="button" class="tt-swatch ${settings.accent === value ? 'active' : ''}" data-accent="${value}" aria-pressed="${settings.accent === value}">
         <span class="tt-dot" style="background:${color}">${settings.accent === value ? '✓' : ''}</span>${label}
       </button>`).join('');
    return `
    <div class="tt-settings-grab" aria-hidden="true"></div>
    <div class="tt-settings-head">
      <h2>⚙️ Settings</h2>
      <button type="button" class="tt-settings-close" data-close aria-label="Close settings">✕</button>
    </div>
    <p class="tt-settings-note">Settings is phone par save hoti hain — dusre phone par alag rakh sakte ho.</p>

    <section class="tt-settings-sec">
      <h3>Language</h3>
      <div class="tt-settings-row">
        <div class="tt-settings-label">Language</div>
        <div data-i18n-skip>${segHtml('lang', [['en', 'EN'], ['hi', 'हिं'], ['hinglish', 'Hinglish']], lang)}</div>
      </div>
    </section>

    <section class="tt-settings-sec">
      <h3>Theme</h3>
      <div class="tt-settings-row">
        <div class="tt-settings-label">Theme</div>
        ${segHtml('theme', [['light', '☀️ Light'], ['dark', '🌙 Dark']], settings.theme)}
      </div>
      <div class="tt-settings-row">
        <div class="tt-settings-label">Accent colour</div>
      </div>
      <div class="tt-swatches">${swatches}</div>
    </section>

    <section class="tt-settings-sec">
      <h3>Sound &amp; vibration</h3>
      ${switchHtml('receiptSound', 'Receipt sound', 'Bill ready hone par awaaz')}
      ${switchHtml('alertSound', 'Alert sound', 'Naya order aane par awaaz')}
      ${switchHtml('vibration', 'Vibration', 'Alert ke saath phone vibrate kare')}
    </section>

    <section class="tt-settings-sec">
      <h3>Text size</h3>
      <div class="tt-settings-row">
        <div class="tt-settings-label">Text size</div>
        ${segHtml('textSize', [['normal', 'Normal'], ['large', 'Large']], settings.textSize)}
      </div>
    </section>

    <section class="tt-settings-sec">
      <h3>Install app</h3>
      <p class="tt-settings-note">Phone ki home screen par TableTurn add karo — app jaise khulega.</p>
      <div id="tt-install-row"></div>
    </section>

    <div id="tt-branding-slot"></div>

    <section class="tt-settings-sec">
      <details>
        <summary>Help</summary>
        <p class="tt-settings-note">Koi dikkat ho to pehle TableTurn Onboarding Guide dekho. Phir bhi na ho to owner se sampark karo.</p>
        <button type="button" class="tt-settings-btn" data-guide-download>Guide PDF download karo</button>
        <p class="tt-settings-note">Guide sirf owner aur restaurant admin (malik) ko milti hai.</p>
        <p class="tt-settings-status" data-guide-status aria-live="polite"></p>
      </details>
      <details>
        <summary>About</summary>
        <p class="tt-settings-note">TableTurn — chhote restaurant ke liye QR ordering, kitchen display (KOT), GST bill aur UPI payment. Customer table ka QR scan karke order karta hai, kitchen ko order turant dikhta hai.</p>
        <p class="tt-settings-note">Version <strong>${VERSION}</strong></p>
      </details>
      <details>
        <summary>Privacy</summary>
        <p class="tt-settings-note">TableTurn sirf restaurant chalane ke liye zaroori data rakhta hai — menu, table, order aur bill. Customer ka naam ya number order ke liye nahi manga jata. Payment UPI app se seedha restaurant ko jata hai; card detail TableTurn par store nahi hoti.</p>
      </details>
      <details>
        <summary>Terms</summary>
        <p class="tt-settings-note">TableTurn restaurant ke roz ke kaam ke liye hai. Bill, GST aur payment ki sahi jaankari restaurant ki zimmedari hai. Galat UPI ID ya GSTIN dalne se hua nuksan restaurant ka hoga — save karne se pehle check kar lo.</p>
      </details>
      <div id="tt-logout-row"></div>
      <p class="tt-settings-version">TableTurn · Version ${VERSION}</p>
    </section>`;
  }

  function refreshInstallRow() {
    const row = panel?.querySelector('#tt-install-row');
    if (!row) return;
    if (isStandalone()) {
      row.innerHTML = '<p class="tt-settings-note">App pehle se installed hai ✓</p>';
    } else if (deferredInstall) {
      row.innerHTML = '<button type="button" class="tt-settings-btn" data-install>📲 Install app</button>';
    } else {
      row.innerHTML = '<p class="tt-settings-note">Install option nahi mila — browser menu se "Add to Home Screen" choose karo.</p>';
    }
  }

  function refreshLogoutRow() {
    const row = panel?.querySelector('#tt-logout-row');
    if (!row) return;
    const btn = document.querySelector('#logout:not(.hidden), #o-logout:not(.hidden)');
    if (btn) {
      row.innerHTML = '<button type="button" class="tt-settings-btn danger" data-logout>Log out</button>';
    } else if (document.querySelector('#logout, #o-logout')) {
      row.innerHTML = '<p class="tt-settings-note">Login ke baad yahan se logout milega.</p>';
    } else {
      row.innerHTML = '';
    }
  }

  /* ---------- branding (admin only) ---------- */
  let branding = null; // {logoUrl, receiptFooter, gstin} once loaded
  let pendingLogo; // undefined = unchanged, null = remove, string = new

  async function brandingApi(method, body) {
    const session = staffSession();
    const res = await fetch('/staff/settings/branding', {
      method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token}`,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error?.message || `Request failed (${res.status})`);
    return data.branding;
  }

  function brandingHtml() {
    const logo = pendingLogo !== undefined ? pendingLogo : branding?.logoUrl;
    return `
    <section class="tt-settings-sec">
      <h3>Restaurant branding</h3>
      <p class="tt-settings-note">Sirf malik (admin) ke liye</p>
      <div class="tt-settings-field">
        <label>Restaurant logo</label>
        <div class="tt-logo-row">
          <div class="tt-logo-preview">${logo ? `<img src="${esc(logo)}" alt="" />` : '🍽️'}</div>
          <div class="tt-logo-actions">
            <button type="button" class="tt-settings-btn secondary" data-logo-pick>Logo choose karo</button>
            ${logo ? '<button type="button" class="tt-settings-btn secondary" data-logo-remove>Logo hatao</button>' : ''}
          </div>
        </div>
        <input type="file" accept="image/*" data-logo-file hidden />
      </div>
      <div class="tt-settings-field">
        <label for="tt-footer-input">Receipt footer message</label>
        <input type="text" id="tt-footer-input" maxlength="120" placeholder="Dhanyavaad! Phir aaiye 🙏"
          value="${esc(branding?.receiptFooter || '')}" />
        <p class="tt-settings-note">Receipt ke neeche ye line dikhegi</p>
      </div>
      <div class="tt-settings-field">
        <label for="tt-gstin-input">GSTIN (receipt par)</label>
        <input type="text" id="tt-gstin-input" maxlength="15" autocapitalize="characters"
          autocomplete="off" value="${esc(branding?.gstin || '')}" />
      </div>
      <button type="button" class="tt-settings-btn" data-branding-save>Save branding</button>
      <p class="tt-settings-status" data-branding-status aria-live="polite"></p>
    </section>`;
  }

  async function refreshBranding() {
    const slot = panel?.querySelector('#tt-branding-slot');
    if (!slot) return;
    const session = staffSession();
    if (!session || session.staff.role !== 'admin') { slot.innerHTML = ''; return; }
    if (!branding) {
      slot.innerHTML = `<section class="tt-settings-sec"><h3>Restaurant branding</h3>
        <p class="tt-settings-note">Load ho raha hai…</p></section>`;
      try {
        branding = await brandingApi('GET');
      } catch {
        slot.innerHTML = `<section class="tt-settings-sec"><h3>Restaurant branding</h3>
          <p class="tt-settings-note">Branding load nahi hui — dobara try karo.</p></section>`;
        return;
      }
    }
    slot.innerHTML = brandingHtml();
  }

  function setBrandingStatus(message, ok) {
    const el = panel?.querySelector('[data-branding-status]');
    if (!el) return;
    el.textContent = message;
    el.className = `tt-settings-status ${ok ? 'ok' : 'err'}`;
  }

  /* Compress a picked logo in the browser: max 256px, JPEG/WebP quality
     stepped down until it fits the server cap. */
  function compressLogo(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        const scale = Math.min(1, 256 / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        for (const quality of [0.85, 0.7, 0.55, 0.4]) {
          const dataUrl = canvas.toDataURL('image/jpeg', quality);
          if (logoDataUrlOk(dataUrl)) return resolve(dataUrl);
        }
        reject(new Error('too-big'));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('bad-image')); };
      img.src = url;
    });
  }

  async function saveBranding() {
    const footer = panel.querySelector('#tt-footer-input')?.value.trim() || '';
    const gstin = (panel.querySelector('#tt-gstin-input')?.value.trim() || '').toUpperCase();
    if (gstin && !isValidGstin(gstin)) {
      setBrandingStatus('GSTIN format sahi nahi hai — 15 character ka hota hai, jaise 24ABCDE1234F1Z5', false);
      return;
    }
    const btn = panel.querySelector('[data-branding-save]');
    btn.disabled = true;
    btn.textContent = 'Save ho raha hai…';
    try {
      const body = { receiptFooter: footer || null, gstin: gstin || null };
      if (pendingLogo !== undefined) body.logoUrl = pendingLogo;
      branding = await brandingApi('PATCH', body);
      pendingLogo = undefined;
      const slot = panel.querySelector('#tt-branding-slot');
      if (slot) slot.innerHTML = brandingHtml();
      setBrandingStatus('Branding save ho gayi ✓', true);
    } catch (err) {
      btn.disabled = false;
      btn.textContent = 'Save branding';
      setBrandingStatus(err.message || 'Branding load nahi hui — dobara try karo.', false);
    }
  }

  /* ---------- panel open/close ---------- */
  function renderPanel() {
    panel.innerHTML = panelHtml();
    refreshInstallRow();
    refreshLogoutRow();
    refreshBranding();
  }

  function open() {
    if (!backdrop) build();
    settings = readSettings(storage);
    renderPanel();
    backdrop.classList.remove('hidden');
    document.body.classList.add('tt-scroll-lock');
    panel.querySelector('[data-close]')?.focus();
  }

  function close() {
    backdrop?.classList.add('hidden');
    document.body.classList.remove('tt-scroll-lock');
  }

  function build() {
    backdrop = document.createElement('div');
    backdrop.className = 'tt-settings-backdrop hidden';
    panel = document.createElement('div');
    panel.className = 'tt-settings-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-label', 'Settings');
    backdrop.appendChild(panel);
    document.body.appendChild(backdrop);

    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !backdrop.classList.contains('hidden')) close();
    });

    panel.addEventListener('click', async (e) => {
      const segBtn = e.target.closest('[data-seg] button');
      if (segBtn) {
        const name = segBtn.closest('[data-seg]').dataset.seg;
        const value = segBtn.dataset.value;
        if (name === 'lang') {
          window.TableTurnI18n?.setLang(value);
        } else {
          save(name, value);
        }
        renderPanel();
        return;
      }
      const swatch = e.target.closest('.tt-swatch[data-accent]');
      if (swatch) { save('accent', swatch.dataset.accent); renderPanel(); return; }
      if (e.target.closest('[data-close]')) { close(); return; }
      if (e.target.closest('[data-install]') && deferredInstall) {
        deferredInstall.prompt();
        const choice = await deferredInstall.userChoice.catch(() => null);
        if (choice?.outcome === 'accepted') deferredInstall = null;
        refreshInstallRow();
        return;
      }
      if (e.target.closest('[data-guide-download]')) {
        const status = panel.querySelector('[data-guide-status]');
        const ownerToken = (() => { try { return localStorage.getItem('tt_owner_token') || ''; } catch { return ''; } })();
        const session = staffSession();
        const path = ownerToken ? '/owner/api/guide.pdf'
          : session?.staff?.role === 'admin' ? '/staff/guide.pdf' : null;
        if (!path) {
          if (status) status.textContent = 'Guide sirf owner aur restaurant admin (malik) ko milti hai — malik ke login se download karo.';
          return;
        }
        try {
          if (status) status.textContent = 'Guide taiyaar ho rahi hai…';
          const res = await fetch(path, {
            headers: { Authorization: `Bearer ${ownerToken || session.token}` },
          });
          if (!res.ok) throw new Error('Guide download nahi hui — dobara try karo');
          const url = URL.createObjectURL(await res.blob());
          const a = document.createElement('a');
          a.href = url;
          a.download = 'TableTurn-Onboarding-Guide.pdf';
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 4000);
          if (status) status.textContent = 'Guide PDF download ho gayi ✓';
        } catch (err) {
          if (status) status.textContent = err.message || 'Guide download nahi hui — dobara try karo';
        }
        return;
      }
      if (e.target.closest('[data-logout]')) {
        if (window.confirm('Logout kar dein?')) {
          close();
          branding = null;
          pendingLogo = undefined;
          document.querySelector('#logout:not(.hidden), #o-logout:not(.hidden)')?.click();
        }
        return;
      }
      if (e.target.closest('[data-logo-pick]')) {
        panel.querySelector('[data-logo-file]')?.click();
        return;
      }
      if (e.target.closest('[data-logo-remove]')) {
        pendingLogo = null;
        const slot = panel.querySelector('#tt-branding-slot');
        if (slot) slot.innerHTML = brandingHtml();
        return;
      }
      if (e.target.closest('[data-branding-save]')) saveBranding();
    });

    panel.addEventListener('change', async (e) => {
      const toggle = e.target.closest('[data-toggle]');
      if (toggle) {
        save(toggle.dataset.toggle, toggle.checked);
        if (toggle.dataset.toggle === 'vibration' && toggle.checked) {
          try { navigator.vibrate?.(60); } catch { /* unsupported */ }
        }
        return;
      }
      const fileInput = e.target.closest('[data-logo-file]');
      if (fileInput && fileInput.files?.[0]) {
        try {
          pendingLogo = await compressLogo(fileInput.files[0]);
          const slot = panel.querySelector('#tt-branding-slot');
          if (slot) slot.innerHTML = brandingHtml();
        } catch {
          setBrandingStatus('Logo bahut bada hai — chhoti photo choose karo.', false);
        }
      }
    });
  }

  /* Guest page: show the restaurant logo in the header avatar (guest.js
     renders the initial letter; branding comes from guest state). */
  async function applyGuestLogo() {
    const avatar = document.getElementById('restaurant-avatar');
    if (!avatar) return;
    const match = window.location.pathname.match(/^\/t\/([^/]+)/);
    if (!match) return;
    try {
      const res = await fetch(`/guest/${encodeURIComponent(match[1])}`);
      if (!res.ok) return;
      const state = await res.json();
      const logoUrl = state?.restaurant?.logoUrl;
      if (logoUrl) {
        avatar.innerHTML = `<img src="${esc(logoUrl)}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:50%" />`;
      }
    } catch { /* logo is decoration — never break the menu */ }
  }

  function init() {
    if (document.querySelector('.tt-settings-fab')) return;
    const fab = document.createElement('button');
    fab.type = 'button';
    fab.className = 'tt-settings-fab';
    fab.textContent = '⚙️';
    fab.setAttribute('aria-label', 'Open settings');
    fab.addEventListener('click', open);
    const slot = document.getElementById('tt-settings-slot');
    (slot || document.body).appendChild(fab);
    build();
    applyGuestLogo();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  return {
    ...api,
    open,
    close,
    getSettings: () => ({ ...settings }),
    setTheme: (v) => { if (THEMES.includes(v)) save('theme', v); },
    setAccent: (v) => { if (ACCENTS.includes(v)) save('accent', v); },
  };
})();

if (typeof window !== 'undefined') window.TableTurnSettings = TableTurnSettings;
if (typeof module !== 'undefined' && module.exports) module.exports = TableTurnSettings;
