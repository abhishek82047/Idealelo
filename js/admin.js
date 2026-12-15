/**
 * Idea Lelo Store — Admin Panel Logic
 * Product CRUD, Live Dual-Badge Preview, Category Manager, Razorpay Settings,
 * and GitHub Pages 1-Click Publish / JSON Export.
 */

const ADMIN_SESSION_KEY = 'idealelo_admin_pass_v1';

document.addEventListener('DOMContentLoaded', async () => {
  initAdminThemeToggle();
  const savedPass = sessionStorage.getItem(ADMIN_SESSION_KEY);
  if (savedPass) {
    const data = await StoreEngine.init(savedPass);
    const isHttp = window.location.protocol.startsWith('http');
    // Verify saved session passcode is actually valid on server
    if (!isHttp || (data?.settings && Object.prototype.hasOwnProperty.call(data.settings, 'adminPasscode'))) {
      showAdminWorkspace();
    } else {
      sessionStorage.removeItem(ADMIN_SESSION_KEY);
      document.getElementById('loginGate').style.display = 'block';
      document.getElementById('adminWorkspace').style.display = 'none';
    }
  } else {
    await StoreEngine.init();
    document.getElementById('loginGate').style.display = 'block';
    document.getElementById('adminWorkspace').style.display = 'none';
  }
  bindAdminEvents();
});

function initAdminThemeToggle() {
  const btn = document.getElementById('themeToggleBtn');
  if (!btn) return;

  const applyNextTheme = () => {
    const cur = document.documentElement.getAttribute('data-theme') || 'light';
    const next = cur === 'light' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('idealelo_theme', next);
  };

  btn.addEventListener('click', (e) => {
    const rect = btn.getBoundingClientRect();
    const x = e.clientX || rect.left + rect.width / 2;
    const y = e.clientY || rect.top + rect.height / 2;

    const ring = document.createElement('div');
    ring.className = 'theme-wave-ring';
    ring.style.left = `${x}px`;
    ring.style.top = `${y}px`;
    document.body.appendChild(ring);
    setTimeout(() => ring.remove(), 500);

    if (document.startViewTransition) {
      const endRadius = Math.hypot(
        Math.max(x, window.innerWidth - x),
        Math.max(y, window.innerHeight - y)
      );
      const transition = document.startViewTransition(() => {
        applyNextTheme();
      });
      transition.ready.then(() => {
        document.documentElement.animate(
          {
            clipPath: [
              `circle(0px at ${x}px ${y}px)`,
              `circle(${endRadius}px at ${x}px ${y}px)`
            ]
          },
          {
            duration: 520,
            easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
            pseudoElement: '::view-transition-new(root)'
          }
        );
      });
    } else {
      const wave = document.createElement('div');
      wave.className = 'theme-wave-fallback';
      document.body.appendChild(wave);
      applyNextTheme();
      setTimeout(() => wave.remove(), 680);
    }
  });
}

function showAdminWorkspace() {
  document.getElementById('loginGate').style.display = 'none';
  document.getElementById('adminWorkspace').style.display = 'block';
  const logoutBtn = document.getElementById('adminLogoutBtn');
  if (logoutBtn) logoutBtn.style.display = 'inline-flex';
  populateCategorySelect();
  renderAdminProducts();
  renderAdminCategories();
  initCouponDefaults();
  renderAdminCoupons();
  populateSettingsForm();
  populateGithubForm();
  renderDownloadLinkRows([{ label: 'Download Now', url: '' }]);
  updateLivePreview();
  loadAdminOrders();
}

function initCouponDefaults() {
  const codeInput = document.getElementById('couponCode');
  const startInput = document.getElementById('couponStartDate');
  const expInput = document.getElementById('couponExpiryDate');
  const prodSelect = document.getElementById('couponProductId');
  if (codeInput && !codeInput.value) {
    codeInput.value = StoreEngine.generateRedeemCode();
  }
  const today = new Date();
  const nextMonth = new Date(today.getTime() + 30 * 24 * 60 * 60 * 1000);
  if (startInput && !startInput.value) startInput.value = today.toISOString().slice(0, 10);
  if (expInput && !expInput.value) expInput.value = nextMonth.toISOString().slice(0, 10);

  if (prodSelect) {
    const prev = prodSelect.value || 'all';
    const prods = StoreEngine.getProducts();
    prodSelect.innerHTML = `<option value="all">All Products (Global Coupon)</option>` +
      prods.map(p => `<option value="${escapeAttr(p.id)}">${escapeHtml(p.title)}</option>`).join('');
    if ([...prodSelect.options].some(o => o.value === prev)) prodSelect.value = prev;
  }
}

function renderAdminCoupons() {
  const tbody = document.getElementById('adminCouponsTbody');
  if (!tbody) return;
  const coupons = StoreEngine.getCoupons();
  if (coupons.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--muted);padding:2rem;">No coupons created yet. Generate your first redeem code!</td></tr>`;
    return;
  }

  const todayStr = new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);

  tbody.innerHTML = coupons.map(c => {
    const isActive = c.active !== false;
    let statusLabel = 'Active';
    let statusColor = '#4ade80';
    if (!isActive) {
      statusLabel = 'Disabled';
      statusColor = 'var(--muted)';
    } else if (c.startDate && todayStr < c.startDate) {
      statusLabel = 'Scheduled';
      statusColor = '#fde047';
    } else if (c.expiryDate && todayStr > c.expiryDate) {
      statusLabel = 'Expired';
      statusColor = '#f87171';
    }

    const discText = c.type === 'flat' ? `₹${c.value} OFF` : `${c.value}% OFF`;
    const prodLabel = (!c.productId || c.productId === 'all')
      ? 'All Products'
      : (StoreEngine.getProductById(c.productId)?.title || c.productTitle || c.productId);
    return `
      <tr>
        <td>
          <strong style="font-family:monospace;font-size:0.88rem;color:var(--lemon);letter-spacing:0.06em;">${escapeHtml(c.code)}</strong>
        </td>
        <td style="font-size:0.8rem;color:var(--text);max-width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(prodLabel)}</td>
        <td><strong>${discText}</strong></td>
        <td style="font-size:0.76rem;color:var(--muted);">${escapeHtml(c.startDate || '-')} → ${escapeHtml(c.expiryDate || '-')}</td>
        <td>
          <label class="status-switch-wrap">
            <span class="status-switch">
              <input type="checkbox" ${isActive ? 'checked' : ''} onchange="toggleCouponActive('${escapeAttr(c.code)}', this.checked)">
              <span class="status-slider"></span>
            </span>
            <span style="font-size:0.74rem;font-weight:700;color:${statusColor};">${statusLabel}</span>
          </label>
        </td>
        <td>
          <div style="display:flex;gap:0.4rem;">
            <button type="button" class="btn-outline btn-sm" onclick="copyCouponCode('${escapeAttr(c.code)}')">Copy</button>
            <button type="button" class="btn-outline btn-sm btn-danger" onclick="removeCoupon('${escapeAttr(c.code)}')">Delete</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

async function toggleCouponActive(code, isActive) {
  const coupon = StoreEngine.getCoupons().find(c => c.code === code);
  if (!coupon) return;
  StoreEngine.upsertCoupon({ ...coupon, active: isActive });
  renderAdminCoupons();
  const res = await StoreEngine.syncToServer(sessionStorage.getItem(ADMIN_SESSION_KEY) || '');
  showToast(res?.synced ? `Coupon ${code} ${isActive ? 'activated' : 'disabled'}!` : 'Updated locally only.');
}

async function removeCoupon(code) {
  if (!confirm(`Delete coupon "${code}"?`)) return;
  StoreEngine.deleteCoupon(code);
  renderAdminCoupons();
  const res = await StoreEngine.syncToServer(sessionStorage.getItem(ADMIN_SESSION_KEY) || '');
  showToast(res?.synced ? 'Coupon deleted & live!' : 'Deleted locally only.');
}

async function copyCouponCode(code) {
  try {
    await navigator.clipboard.writeText(code);
    showToast(`Copied ${code}!`);
  } catch {
    prompt('Copy coupon code:', code);
  }
}

let cachedOrders = [];

async function loadAdminOrders() {
  const tbody = document.getElementById('adminOrdersTbody');
  if (!tbody) return;
  const pass = sessionStorage.getItem(ADMIN_SESSION_KEY) || '';
  if (!window.location.protocol.startsWith('http')) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--muted);padding:2rem;">Payments log is available on live Vercel deployment.</td></tr>`;
    return;
  }

  try {
    const res = await fetch('/api/orders?v=' + Date.now(), {
      headers: { 'x-admin-passcode': pass },
      cache: 'no-store'
    });
    if (!res.ok) throw new Error('Could not fetch payments');
    const data = await res.json();
    cachedOrders = data.orders || [];

    const s = data.summary || {};
    document.getElementById('payTotalSales').textContent = s.totalSales ?? cachedOrders.length;
    document.getElementById('payTotalRevenue').textContent = `₹${s.totalRevenue ?? 0}`;
    document.getElementById('payTodaySales').textContent = s.todaySales ?? 0;
    document.getElementById('payTodayRevenue').textContent = `₹${s.todayRevenue ?? 0}`;

    renderAdminOrdersTable();
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--muted);padding:2rem;">${escapeHtml(err.message)}</td></tr>`;
  }
}

function renderAdminOrdersTable() {
  const tbody = document.getElementById('adminOrdersTbody');
  if (!tbody) return;
  const q = (document.getElementById('ordersSearchInput')?.value || '').trim().toLowerCase();

  const filtered = cachedOrders.filter(o =>
    !q ||
    (o.buyerName || '').toLowerCase().includes(q) ||
    (o.buyerEmail || '').toLowerCase().includes(q) ||
    (o.paymentId || '').toLowerCase().includes(q) ||
    (o.productTitle || '').toLowerCase().includes(q)
  );

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--muted);padding:2rem;">No payments found yet.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map(o => {
    const dt = o.createdAt ? new Date(o.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '-';
    const emailBadge = o.emailSent
      ? `<span style="color:#4ade80;font-weight:700;font-size:0.76rem;">Sent ✓</span>`
      : `<span style="color:var(--muted);font-size:0.76rem;">Not Sent</span>`;
    return `
      <tr>
        <td style="font-size:0.78rem;color:var(--muted);white-space:nowrap;">${escapeHtml(dt)}</td>
        <td>
          <strong style="display:block;color:var(--text);">${escapeHtml(o.buyerName || 'Customer')}</strong>
          <span style="font-size:0.76rem;color:var(--accent2);">${escapeHtml(o.buyerEmail || '-')}</span>
        </td>
        <td style="font-size:0.84rem;">${escapeHtml(o.productTitle || o.productId)}</td>
        <td style="font-family:monospace;font-size:0.78rem;color:var(--lemon);">${escapeHtml(o.paymentId)}</td>
        <td><strong style="color:#4ade80;">₹${Number(o.amount) || 0}</strong></td>
        <td>${emailBadge}</td>
      </tr>
    `;
  }).join('');
}

function exportOrdersCsv() {
  if (!cachedOrders.length) {
    showToast('No payments to export.');
    return;
  }
  const rows = [
    ['Date', 'Buyer Name', 'Buyer Email', 'Product', 'Payment ID', 'Amount (INR)', 'Email Sent']
  ];
  cachedOrders.forEach(o => {
    rows.push([
      o.createdAt || '',
      o.buyerName || '',
      o.buyerEmail || '',
      o.productTitle || '',
      o.paymentId || '',
      String(o.amount ?? 0),
      o.emailSent ? 'Yes' : 'No'
    ]);
  });
  const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'idea-lelo-payments.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function renderDownloadLinkRows(links) {
  const builder = document.getElementById('downloadLinksBuilder');
  if (!builder) return;
  const rows = (links && links.length) ? links : [{ label: 'Download Now', url: '' }];
  builder.innerHTML = rows.map((item, idx) => `
    <div class="download-link-row">
      <input type="text" class="form-control dl-label-input" placeholder="Button Text (e.g. Link ${idx + 1})" value="${escapeAttr(item.label || '')}" required>
      <input type="url" class="form-control dl-url-input" placeholder="https://drive.google.com/..." value="${escapeAttr(item.url || '')}" required>
      <button type="button" class="btn-outline btn-sm btn-danger dl-remove-btn" ${rows.length <= 1 ? 'disabled style="opacity:0.4;cursor:not-allowed;"' : ''}>✕</button>
    </div>
  `).join('');

  builder.querySelectorAll('.dl-remove-btn').forEach((btn, idx) => {
    btn.addEventListener('click', () => {
      const current = collectDownloadLinks();
      if (current.length <= 1) return;
      current.splice(idx, 1);
      renderDownloadLinkRows(current);
    });
  });
}

function collectDownloadLinks() {
  const builder = document.getElementById('downloadLinksBuilder');
  if (!builder) return [];
  return Array.from(builder.querySelectorAll('.download-link-row')).map(row => ({
    label: row.querySelector('.dl-label-input')?.value.trim() || '',
    url: row.querySelector('.dl-url-input')?.value.trim() || ''
  }));
}

function switchTab(tabName) {
  document.querySelectorAll('.admin-tab').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  document.querySelectorAll('.tab-pane').forEach(pane => {
    pane.style.display = pane.id === `tab-${tabName}` ? 'block' : 'none';
  });
}

function populateCategorySelect() {
  const select = document.getElementById('prodCategory');
  const cats = StoreEngine.getCategories();
  select.innerHTML = cats.map(c => `<option value="${escapeAttr(c)}">${escapeHtml(c)}</option>`).join('');
}

function updateLivePreview() {
  const mrp = Number(document.getElementById('prodMrp').value) || 0;
  const sale = Number(document.getElementById('prodSalePrice').value) || 0;
  const discount = StoreEngine.calcDiscountPercent(mrp, sale);

  document.getElementById('calcModeLabel').textContent = sale <= 0 ? 'FREE Download (₹0)' : `Paid via Razorpay (₹${sale})`;
  document.getElementById('calcDiscountLabel').textContent = sale <= 0
    ? (discount > 0 ? `${discount}% OFF • FREE` : 'FREE')
    : (discount > 0 ? `${discount}% OFF` : 'No Discount');

  const previewProd = {
    id: 'preview',
    title: document.getElementById('prodTitle').value || 'Sample Digital Product',
    category: document.getElementById('prodCategory').value || 'Thumbnails',
    description: document.getElementById('prodDesc').value || 'Your product description will appear here...',
    image: document.getElementById('prodImage').value || 'assets/cover-thumbnails.svg',
    mrp,
    salePrice: sale,
    badgeText: document.getElementById('prodBadgeText').value,
    badgeColor: document.getElementById('prodBadgeColor').value,
    badgeShape: document.getElementById('prodBadgeShape').value
  };

  const isFree = sale <= 0;
  let discountBadgeHtml = '';
  if (isFree) {
    discountBadgeHtml = `<span class="badge-discount is-free">${discount > 0 ? `${discount}% OFF • FREE` : 'FREE'}</span>`;
  } else if (discount > 0) {
    discountBadgeHtml = `<span class="badge-discount">${discount}% OFF</span>`;
  }

  const customText = (previewProd.badgeText || '').trim();
  let customBadgeHtml = '';
  if (customText.length > 0) {
    const bgColor = previewProd.badgeColor || '#f97316';
    const textColor = StoreEngine.getContrastColor(bgColor);
    customBadgeHtml = `
      <span class="badge-custom badge-shape-${previewProd.badgeShape}" style="background:${escapeAttr(bgColor)};color:${textColor};">
        ${escapeHtml(customText)}
      </span>
    `;
  }

  const priceHtml = isFree
    ? `<span class="price-sale free">FREE</span>${mrp > 0 ? `<span class="price-mrp">₹${mrp}</span>` : ''}`
    : `<span class="price-sale">₹${sale}</span>${mrp > sale ? `<span class="price-mrp">₹${mrp}</span>` : ''}`;

  document.getElementById('liveCardPreview').innerHTML = `
    <article class="product-card" style="cursor:default;transform:none;">
      <div class="card-media">
        <img src="${escapeAttr(previewProd.image)}" alt="Preview">
        ${discountBadgeHtml}
        ${customBadgeHtml}
      </div>
      <div class="card-body">
        <div class="card-cat">${escapeHtml(previewProd.category)}</div>
        <h3 class="card-title">${escapeHtml(previewProd.title)}</h3>
        <p class="card-desc">${escapeHtml(previewProd.description)}</p>
        <div class="card-footer">
          <div class="price-block">${priceHtml}</div>
          <button type="button" class="card-action-btn ${isFree ? 'free-btn' : ''}">${isFree ? 'Free Download' : `Buy ₹${sale}`}</button>
        </div>
      </div>
    </article>
  `;
}

function renderAdminProducts() {
  const products = StoreEngine.getProducts();
  document.getElementById('adminProdCount').textContent = products.length;
  const tbody = document.getElementById('adminProductsTbody');

  if (products.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--muted);padding:2rem;">No products yet. Add your first digital asset above!</td></tr>`;
    return;
  }

  tbody.innerHTML = products.map(p => {
    const sale = Number(p.salePrice) || 0;
    const mrp = Number(p.mrp) || 0;
    const disc = StoreEngine.calcDiscountPercent(mrp, sale);
    const isActive = p.active !== false;
    const badgeTxt = (p.badgeText || '').trim();
    const badgePreview = badgeTxt
      ? `<span class="badge-custom badge-shape-${p.badgeShape || 'pill'}" style="position:static;display:inline-block;background:${escapeAttr(p.badgeColor || '#f97316')};color:${StoreEngine.getContrastColor(p.badgeColor || '#f97316')};">${escapeHtml(badgeTxt)}</span>`
      : `<span style="color:var(--muted);font-size:0.78rem;">Hidden (blank)</span>`;

    return `
      <tr style="${isActive ? '' : 'opacity:0.6;'}">
        <td><img src="${escapeAttr(p.image || 'assets/cover-thumbnails.svg')}" class="admin-thumb" alt=""></td>
        <td>
          <strong style="display:block;color:var(--text);">${escapeHtml(p.title)}</strong>
          <span style="font-size:0.75rem;color:var(--accent2);">${escapeHtml(p.category)}</span>
        </td>
        <td>
          <strong style="color:${sale <= 0 ? '#4ade80' : 'var(--text)'};">${sale <= 0 ? 'FREE (₹0)' : `₹${sale}`}</strong>
          ${mrp > sale ? `<span style="font-size:0.75rem;color:var(--muted);text-decoration:line-through;margin-left:4px;">₹${mrp}</span>` : ''}
          ${disc > 0 ? `<div style="font-size:0.72rem;color:var(--gold);">${disc}% OFF</div>` : ''}
        </td>
        <td>
          <label class="status-switch-wrap" title="Toggle Active / Inactive on Website">
            <span class="status-switch">
              <input type="checkbox" ${isActive ? 'checked' : ''} onchange="toggleProductActive('${escapeAttr(p.id)}', this.checked)">
              <span class="status-slider"></span>
            </span>
            <span style="font-size:0.75rem;font-weight:700;color:${isActive ? '#4ade80' : 'var(--muted)'};">${isActive ? 'Active' : 'Inactive'}</span>
          </label>
          ${(() => {
            const schedMs = p.scheduledAt ? Date.parse(p.scheduledAt) : NaN;
            if (isActive && !Number.isNaN(schedMs) && schedMs > Date.now()) {
              const dt = new Date(schedMs).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true });
              return `<div style="margin-top:0.35rem;font-size:0.7rem;font-weight:700;color:#facc15;background:rgba(250,204,21,0.12);border:1px solid rgba(250,204,21,0.35);padding:0.18rem 0.45rem;border-radius:6px;display:inline-block;">⏳ Scheduled: ${escapeHtml(dt)}</div>`;
            }
            return '';
          })()}
        </td>
        <td>${badgePreview}</td>
        <td>
          <div style="display:flex;gap:0.45rem;flex-wrap:wrap;">
            <button type="button" class="btn-outline btn-sm" onclick="editProduct('${escapeAttr(p.id)}')">Edit</button>
            <button type="button" class="btn-outline btn-sm" onclick="copyProductLink('${escapeAttr(p.id)}')">Link</button>
            <button type="button" class="btn-outline btn-sm btn-danger" onclick="removeProduct('${escapeAttr(p.id)}')">Delete</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

async function toggleProductActive(id, isActive) {
  const p = StoreEngine.getProductById(id);
  if (!p) return;
  StoreEngine.upsertProduct({ ...p, active: isActive });
  renderAdminProducts();
  showToast(isActive ? 'Activating on website...' : 'Hiding from website...');
  const res = await StoreEngine.syncToServer(sessionStorage.getItem(ADMIN_SESSION_KEY) || '');
  if (res?.synced) {
    showToast(isActive ? 'Product is now Active & Live! ✓' : 'Product is now Inactive (Hidden)! ✓');
  } else {
    alert('Server Sync Failed: ' + (res?.error || 'Could not update status'));
    await StoreEngine.init(sessionStorage.getItem(ADMIN_SESSION_KEY) || '');
    renderAdminProducts();
  }
}

function syncActiveStatusLabel() {
  const toggle = document.getElementById('prodActiveToggle');
  const txt = document.getElementById('prodActiveStatusText');
  if (!toggle || !txt) return;
  const on = toggle.checked;
  txt.textContent = on ? 'Active — Visible on Website' : 'Inactive — Hidden from Website';
  txt.style.color = on ? '#4ade80' : 'var(--muted)';
  syncScheduleStatusLabel();
}

function initScheduleMinuteOptions() {
  const minSel = document.getElementById('prodScheduleMinute');
  if (!minSel || minSel.options.length > 0) return;
  for (let m = 0; m < 60; m++) {
    const opt = document.createElement('option');
    opt.value = String(m);
    opt.textContent = String(m).padStart(2, '0');
    minSel.appendChild(opt);
  }
}

function getScheduleIsoFromInputs() {
  const dateVal = (document.getElementById('prodScheduleDate')?.value || '').trim();
  if (!dateVal) return '';
  const [y, m, d] = dateVal.split('-').map(Number);
  if (!y || !m || !d) return '';
  const hour12 = Number(document.getElementById('prodScheduleHour')?.value || 12);
  const minute = Number(document.getElementById('prodScheduleMinute')?.value || 0);
  const ampm = document.getElementById('prodScheduleAmPm')?.value || 'AM';
  let hour24 = hour12 % 12;
  if (ampm === 'PM') hour24 += 12;
  const localDate = new Date(y, m - 1, d, hour24, minute, 0, 0);
  if (Number.isNaN(localDate.getTime())) return '';
  return localDate.toISOString();
}

function setScheduleInputsFromIso(isoStr) {
  initScheduleMinuteOptions();
  const dateEl = document.getElementById('prodScheduleDate');
  const hourEl = document.getElementById('prodScheduleHour');
  const minEl = document.getElementById('prodScheduleMinute');
  const ampmEl = document.getElementById('prodScheduleAmPm');
  if (!dateEl || !hourEl || !minEl || !ampmEl) return;

  if (!isoStr) {
    dateEl.value = '';
    hourEl.value = '12';
    minEl.value = '0';
    ampmEl.value = 'AM';
    syncScheduleStatusLabel();
    return;
  }

  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) {
    dateEl.value = '';
    syncScheduleStatusLabel();
    return;
  }
  const pad = n => String(n).padStart(2, '0');
  dateEl.value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const h24 = d.getHours();
  ampmEl.value = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 || 12;
  hourEl.value = String(h12);
  minEl.value = String(d.getMinutes());
  syncScheduleStatusLabel();
}

function syncScheduleStatusLabel() {
  const dateEl = document.getElementById('prodScheduleDate');
  const txt = document.getElementById('prodScheduleStatusText');
  const clearBtn = document.getElementById('clearScheduleBtn');
  const activeOn = document.getElementById('prodActiveToggle')?.checked !== false;
  if (!dateEl || !txt) return;

  const dateVal = (dateEl.value || '').trim();
  if (clearBtn) clearBtn.style.display = dateVal ? 'inline-flex' : 'none';
  if (!dateVal) {
    txt.textContent = 'Publish Immediately (No Schedule)';
    txt.style.color = 'var(--muted)';
    return;
  }

  const iso = getScheduleIsoFromInputs();
  const ms = iso ? Date.parse(iso) : NaN;
  if (Number.isNaN(ms)) {
    txt.textContent = 'Invalid date/time';
    txt.style.color = '#f87171';
    return;
  }
  const formatted = new Date(ms).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });
  if (ms > Date.now()) {
    if (activeOn) {
      txt.textContent = `⏳ Scheduled — Auto-goes Live on ${formatted}`;
      txt.style.color = '#facc15';
    } else {
      txt.textContent = `⚠ Paused (Inactive) — Turn Active ON to auto-publish on ${formatted}`;
      txt.style.color = '#f87171';
    }
  } else {
    txt.textContent = `✓ Scheduled time (${formatted}) passed — Live immediately`;
    txt.style.color = '#4ade80';
  }
}

function editProduct(id) {
  const p = StoreEngine.getProductById(id);
  if (!p) return;

  document.getElementById('prodId').value = p.id;
  document.getElementById('prodTitle').value = p.title || '';
  document.getElementById('prodCategory').value = p.category || StoreEngine.getCategories()[0] || '';
  document.getElementById('prodFeatures').value = Array.isArray(p.features) ? p.features.join(', ') : '';
  document.getElementById('prodMrp').value = p.mrp ?? 0;
  document.getElementById('prodSalePrice').value = p.salePrice ?? 0;
  const links = (Array.isArray(p.downloadLinks) && p.downloadLinks.length)
    ? p.downloadLinks
    : [{ label: 'Download Now', url: p.downloadUrl || '' }];
  renderDownloadLinkRows(links);
  document.getElementById('prodImage').value = p.image || 'assets/cover-thumbnails.svg';
  document.getElementById('prodDesc').value = p.description || '';
  document.getElementById('prodBadgeText').value = p.badgeText || '';
  document.getElementById('prodBadgeShape').value = p.badgeShape || 'pill';
  document.getElementById('prodBadgeColor').value = p.badgeColor || '#f97316';
  const activeToggle = document.getElementById('prodActiveToggle');
  if (activeToggle) {
    activeToggle.checked = p.active !== false;
    syncActiveStatusLabel();
  }
  setScheduleInputsFromIso(p.scheduledAt);

  document.getElementById('formHeading').textContent = 'Edit Digital Product';
  document.getElementById('saveProdBtn').textContent = 'Update Product';
  document.getElementById('cancelEditBtn').style.display = 'inline-flex';
  updateLivePreview();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function resetProductForm() {
  document.getElementById('productForm').reset();
  document.getElementById('prodId').value = '';
  document.getElementById('prodImage').value = 'assets/cover-thumbnails.svg';
  document.getElementById('prodBadgeColor').value = '#a855f7';
  const activeToggle = document.getElementById('prodActiveToggle');
  if (activeToggle) {
    activeToggle.checked = true;
    syncActiveStatusLabel();
  }
  setScheduleInputsFromIso('');
  renderDownloadLinkRows([{ label: 'Download Now', url: '' }]);
  document.getElementById('formHeading').textContent = 'Add New Digital Product';
  document.getElementById('saveProdBtn').textContent = 'Save Digital Product';
  document.getElementById('cancelEditBtn').style.display = 'none';
  updateLivePreview();
}

async function removeProduct(id) {
  if (!confirm('Delete this digital product?')) return;
  StoreEngine.deleteProduct(id);
  renderAdminProducts();
  showToast('Deleting & syncing live...');
  const res = await StoreEngine.syncToServer(sessionStorage.getItem(ADMIN_SESSION_KEY) || '');
  if (res?.synced) {
    showToast('Product deleted & live!');
  } else {
    showToast(res?.error ? `Delete sync error: ${res.error}` : 'Deleted locally only.');
  }
}

async function copyProductLink(id) {
  const url = StoreEngine.getProductShareUrl(id);
  try {
    await navigator.clipboard.writeText(url);
    showToast('Direct link copied! Share it anywhere.');
  } catch {
    prompt('Copy direct product link:', url);
  }
}

function renderAdminCategories() {
  const cats = StoreEngine.getCategories();
  const products = StoreEngine.getProducts();
  const list = document.getElementById('adminCategoriesList');

  list.innerHTML = cats.map(cat => {
    const count = products.filter(p => (p.category || '').toLowerCase() === cat.toLowerCase()).length;
    return `
      <div style="display:flex;align-items:center;justify-content:space-between;background:var(--bg);border:1px solid var(--glass-b);padding:0.75rem 1rem;border-radius:10px;">
        <div>
          <strong style="color:var(--text);">${escapeHtml(cat)}</strong>
          <span style="font-size:0.75rem;color:var(--muted);margin-left:0.5rem;">(${count} products)</span>
        </div>
        <button type="button" class="btn-outline btn-sm btn-danger" onclick="removeCategory('${escapeAttr(cat)}')">Delete</button>
      </div>
    `;
  }).join('');
}

function removeCategory(name) {
  if (!confirm(`Delete category "${name}"?`)) return;
  StoreEngine.deleteCategory(name);
  populateCategorySelect();
  renderAdminCategories();
  StoreEngine.syncToServer(sessionStorage.getItem(ADMIN_SESSION_KEY) || '').then(res => {
    showToast(res?.synced ? 'Category removed & synced live!' : 'Category removed locally.');
  });
}

function populateSettingsForm() {
  const s = StoreEngine.getSettings();
  document.getElementById('cfgStoreName').value = s.storeName || 'IDEA LELO STORE';
  document.getElementById('cfgTagline').value = s.storeTagline || '';
  document.getElementById('cfgRazorpayKey').value = s.razorpayKeyId || '';
  document.getElementById('cfgWhatsapp').value = s.supportWhatsapp || '';
  document.getElementById('cfgPasscode').value = s.adminPasscode || 'admin123';
  const emailEl = document.getElementById('cfgContactEmail');
  if (emailEl) emailEl.value = s.contactEmail || '';
}

function populateGithubForm() {
  // Legacy no-op kept for init compatibility
}

function bindAdminEvents() {
  // Password Gate
  document.getElementById('loginForm')?.addEventListener('submit', async e => {
    e.preventDefault();
    const entered = document.getElementById('loginPasscode').value.trim();
    if (!entered) return;

    // On Vercel (/api/products), strictly verify passcode on server — never allow fallback bypass
    if (window.location.protocol.startsWith('http')) {
      try {
        const res = await fetch('/api/products?v=' + Date.now(), {
          headers: { 'x-admin-passcode': entered },
          cache: 'no-store'
        });
        if (res.ok) {
          const data = await res.json();
          if (data.settings && Object.prototype.hasOwnProperty.call(data.settings, 'adminPasscode')) {
            sessionStorage.setItem(ADMIN_SESSION_KEY, entered);
            await StoreEngine.init(entered);
            showAdminWorkspace();
            return;
          }
        }
        showToast('Incorrect password!');
        return;
      } catch (err) {
        showToast('Server error checking password. Try again.');
        return;
      }
    }

    // Offline file:// local check only
    const expected = StoreEngine.getSettings().adminPasscode || 'Abhishek3101@';
    if (entered === expected) {
      sessionStorage.setItem(ADMIN_SESSION_KEY, entered);
      await StoreEngine.init(entered);
      showAdminWorkspace();
    } else {
      showToast('Incorrect password!');
    }
  });

  document.getElementById('adminLogoutBtn')?.addEventListener('click', () => {
    sessionStorage.removeItem(ADMIN_SESSION_KEY);
    window.location.reload();
  });

  // Tabs
  document.querySelectorAll('.admin-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      switchTab(btn.dataset.tab);
      if (btn.dataset.tab === 'payments') loadAdminOrders();
    });
  });

  // Payments tab search, refresh, CSV export
  document.getElementById('ordersSearchInput')?.addEventListener('input', renderAdminOrdersTable);
  document.getElementById('refreshOrdersBtn')?.addEventListener('click', async () => {
    await loadAdminOrders();
    showToast('Payments refreshed!');
  });
  document.getElementById('exportOrdersCsvBtn')?.addEventListener('click', exportOrdersCsv);

  // Live preview triggers
  ['prodTitle', 'prodCategory', 'prodMrp', 'prodSalePrice', 'prodImage', 'prodDesc', 'prodBadgeText', 'prodBadgeShape', 'prodBadgeColor'].forEach(id => {
    document.getElementById(id).addEventListener('input', updateLivePreview);
    document.getElementById(id).addEventListener('change', updateLivePreview);
  });

  // Preset images
  document.querySelectorAll('.preset-img').forEach(btn => {
    btn.addEventListener('click', () => {
      document.getElementById('prodImage').value = btn.dataset.src;
      updateLivePreview();
    });
  });

  // Color swatches
  document.querySelectorAll('.swatch-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.getElementById('prodBadgeColor').value = btn.dataset.color;
      updateLivePreview();
    });
  });

  // Add Download Link row
  document.getElementById('addDownloadLinkBtn')?.addEventListener('click', () => {
    const current = collectDownloadLinks();
    current.push({ label: `Download Link ${current.length + 1}`, url: '' });
    renderDownloadLinkRows(current);
  });

  // Active/Inactive switch label sync & 12-hour Schedule Date/Time
  initScheduleMinuteOptions();
  document.getElementById('prodActiveToggle')?.addEventListener('change', syncActiveStatusLabel);
  ['prodScheduleDate', 'prodScheduleHour', 'prodScheduleMinute', 'prodScheduleAmPm'].forEach(id => {
    document.getElementById(id)?.addEventListener('change', syncScheduleStatusLabel);
    document.getElementById(id)?.addEventListener('input', syncScheduleStatusLabel);
  });
  document.getElementById('clearScheduleBtn')?.addEventListener('click', () => {
    setScheduleInputsFromIso('');
  });

  // Cancel edit
  document.getElementById('cancelEditBtn').addEventListener('click', resetProductForm);

  // Save Product
  document.getElementById('productForm').addEventListener('submit', async e => {
    e.preventDefault();
    const existingId = document.getElementById('prodId').value.trim();
    const title = document.getElementById('prodTitle').value.trim();
    const featuresRaw = document.getElementById('prodFeatures').value;
    const downloadLinks = collectDownloadLinks().filter(l => l.url);

    if (downloadLinks.length === 0) {
      showToast('Please add at least one valid download URL.');
      return;
    }

    const saveBtn = document.getElementById('saveProdBtn');
    const prevBtnText = saveBtn.textContent;
    saveBtn.disabled = true;
    saveBtn.textContent = 'Syncing Live...';

    const rawDate = (document.getElementById('prodScheduleDate')?.value || '').trim();
    const scheduledAt = rawDate ? getScheduleIsoFromInputs() : '';
    if (rawDate && !scheduledAt) {
      showToast('Please select a valid schedule date and time.');
      saveBtn.disabled = false;
      saveBtn.textContent = prevBtnText;
      return;
    }

    const product = {
      id: existingId || StoreEngine.slugify(title),
      title,
      category: document.getElementById('prodCategory').value,
      description: document.getElementById('prodDesc').value.trim(),
      image: document.getElementById('prodImage').value.trim() || 'assets/cover-thumbnails.svg',
      downloadUrl: downloadLinks[0].url,
      downloadLinks,
      mrp: Number(document.getElementById('prodMrp').value) || 0,
      salePrice: Number(document.getElementById('prodSalePrice').value) || 0,
      badgeText: document.getElementById('prodBadgeText').value.trim(),
      badgeColor: document.getElementById('prodBadgeColor').value,
      badgeShape: document.getElementById('prodBadgeShape').value,
      active: document.getElementById('prodActiveToggle')?.checked !== false,
      scheduledAt,
      features: featuresRaw.split(',').map(s => s.trim()).filter(Boolean)
    };

    StoreEngine.upsertProduct(product);
    renderAdminProducts();
    renderAdminCategories();
    initCouponDefaults();
    resetProductForm();

    const pass = sessionStorage.getItem(ADMIN_SESSION_KEY) || '';
    const res = await StoreEngine.syncToServer(pass);
    saveBtn.disabled = false;
    saveBtn.textContent = prevBtnText;

    if (res?.synced) {
      showToast(existingId ? 'Updated & Live on Server! ✓' : 'Added & Live on Server! ✓');
    } else {
      alert('Server Sync Failed: ' + (res?.error || res?.message || 'Check GITHUB_TOKEN in Vercel'));
      await StoreEngine.init(pass);
      renderAdminProducts();
      renderAdminCategories();
    }
  });

  // Add Category
  document.getElementById('categoryForm').addEventListener('submit', e => {
    e.preventDefault();
    const name = document.getElementById('newCategoryName').value;
    if (StoreEngine.addCategory(name)) {
      document.getElementById('newCategoryName').value = '';
      populateCategorySelect();
      renderAdminCategories();
      StoreEngine.syncToServer(sessionStorage.getItem(ADMIN_SESSION_KEY) || '').then(res => {
        showToast(res?.synced ? 'Category added & synced live!' : 'Category added locally.');
      });
    } else {
      showToast('Category already exists or invalid.');
    }
  });

  // Save Settings
  document.getElementById('settingsForm').addEventListener('submit', e => {
    e.preventDefault();
    StoreEngine.updateSettings({
      storeName: document.getElementById('cfgStoreName').value.trim(),
      storeTagline: document.getElementById('cfgTagline').value.trim(),
      razorpayKeyId: document.getElementById('cfgRazorpayKey').value.trim(),
      supportWhatsapp: document.getElementById('cfgWhatsapp').value.trim(),
      adminPasscode: document.getElementById('cfgPasscode').value.trim() || 'admin123'
    });
    StoreEngine.syncToServer(sessionStorage.getItem(ADMIN_SESSION_KEY) || '').then(res => {
      showToast(res?.synced ? 'Settings saved & synced live!' : 'Settings saved locally.');
    });
  });

  // Coupon Generator & Form Submit
  document.getElementById('genCouponCodeBtn')?.addEventListener('click', () => {
    document.getElementById('couponCode').value = StoreEngine.generateRedeemCode();
  });

  document.getElementById('couponForm')?.addEventListener('submit', async e => {
    e.preventDefault();
    const code = document.getElementById('couponCode').value.trim().toUpperCase();
    const productSelect = document.getElementById('couponProductId');
    const productId = productSelect ? productSelect.value : 'all';
    const productTitle = productSelect && productSelect.selectedOptions[0] ? productSelect.selectedOptions[0].textContent : 'All Products';
    const type = document.getElementById('couponType').value;
    const value = Number(document.getElementById('couponValue').value) || 0;
    const startDate = document.getElementById('couponStartDate').value;
    const expiryDate = document.getElementById('couponExpiryDate').value;
    const active = document.getElementById('couponActiveToggle')?.checked !== false;

    if (!code || value <= 0) {
      showToast('Enter a valid code and discount value.');
      return;
    }

    const btn = document.getElementById('saveCouponBtn');
    btn.disabled = true;
    btn.textContent = 'Saving Live...';

    StoreEngine.upsertCoupon({ code, productId, productTitle, type, value, startDate, expiryDate, active });
    renderAdminCoupons();
    document.getElementById('couponCode').value = StoreEngine.generateRedeemCode();

    const res = await StoreEngine.syncToServer(sessionStorage.getItem(ADMIN_SESSION_KEY) || '');
    btn.disabled = false;
    btn.textContent = 'Save & Activate Coupon';
    showToast(res?.synced ? `Coupon ${code} is Live! ✓` : (res?.error || 'Saved locally only.'));
  });

  // Gmail Settings save
  document.getElementById('gmailSettingsForm')?.addEventListener('submit', e => {
    e.preventDefault();
    const email = document.getElementById('cfgContactEmail').value.trim();
    StoreEngine.updateSettings({ contactEmail: email });
    StoreEngine.syncToServer(sessionStorage.getItem(ADMIN_SESSION_KEY) || '').then(res => {
      showToast(res?.synced ? 'Gmail address saved & synced live!' : 'Gmail address saved locally.');
    });
  });

  // Export JSON
  document.getElementById('exportJsonBtn').addEventListener('click', () => {
    StoreEngine.exportJsonDownload();
    showToast('Downloaded products.json!');
  });

  // Reset Local Cache
  document.getElementById('resetCacheBtn').addEventListener('click', async () => {
    if (!confirm('Discard local browser edits and reload from server?')) return;
    await StoreEngine.resetToRepoJson(sessionStorage.getItem(ADMIN_SESSION_KEY) || '');
    showAdminWorkspace();
    showToast('Reset to live server data!');
  });
}

function showToast(msg) {
  const el = document.getElementById('toastMsg');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => el.classList.remove('show'), 3500);
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeAttr(str) {
  return escapeHtml(str).replace(/'/g, '&#39;');
}
