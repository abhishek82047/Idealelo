/**
 * Idea Lelo Store — Storefront Logic
 * Renders catalog, dual corner badges, category/search filters,
 * direct product link routing (#product=id), and Razorpay / Free download flow.
 */

let activeCategory = 'All';
let activePriceFilter = 'all';
let searchQuery = '';
let currentModalProduct = null;
let activeAppliedCoupon = null;
let savedHomeScrollY = 0;
let savedAllScrollY = 0;
let productOpenedFrom = 'home';

// All-Products Full Page state
let allActiveCategory = 'All';
let allActivePriceFilter = 'all';
let allSearchQuery = '';
let allSortMode = 'newest';

document.addEventListener('DOMContentLoaded', async () => {
  initThemeToggle();
  await StoreEngine.init();
  applyStoreSettings();
  renderCategories();
  renderProducts();
  bindEvents();
  handleDeepLink();
  startLiveCatalogSync();
  recoverPendingMobilePayment();
  initAiBot();
  setTimeout(() => {
    const ht = document.getElementById('hireToast');
    const fab = document.getElementById('hireMiniFab');
    if (sessionStorage.getItem('idealelo_hire_dismissed')) {
      if (fab) fab.classList.add('show');
    } else {
      if (ht) ht.classList.add('show');
    }
  }, 900);
});

function initThemeToggle() {
  const updateUI = () => {
    const current = document.documentElement.getAttribute('data-theme') || 'light';
    const mobBtn = document.getElementById('mobileThemeBtn');
    if (mobBtn) mobBtn.textContent = current === 'light' ? 'Switch to Dark Mode' : 'Switch to Light Mode';
  };

  const applyNextTheme = () => {
    const current = document.documentElement.getAttribute('data-theme') || 'light';
    const next = current === 'light' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('idealelo_theme', next);
    updateUI();
  };

  const toggleWithWave = (e) => {
    const rect = e?.currentTarget?.getBoundingClientRect?.();
    const x = e?.clientX || (rect ? rect.left + rect.width / 2 : window.innerWidth / 2);
    const y = e?.clientY || (rect ? rect.top + rect.height / 2 : 40);

    // Spawn glowing neon wave ring from click point
    const ring = document.createElement('div');
    ring.className = 'theme-wave-ring';
    ring.style.left = `${x}px`;
    ring.style.top = `${y}px`;
    document.body.appendChild(ring);
    setTimeout(() => ring.remove(), 500);

    // Full-page circular clip-path wave via View Transitions API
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
      // Fallback wave overlay
      const wave = document.createElement('div');
      wave.className = 'theme-wave-fallback';
      document.body.appendChild(wave);
      applyNextTheme();
      setTimeout(() => wave.remove(), 680);
    }
  };

  document.getElementById('themeToggleBtn')?.addEventListener('click', toggleWithWave);
  document.getElementById('mobileThemeBtn')?.addEventListener('click', (e) => {
    closeMobileMenu();
    toggleWithWave(e);
  });
  updateUI();
}

window.addEventListener('hashchange', handleDeepLink);

function applyStoreSettings() {
  const s = StoreEngine.getSettings();
  if (s.storeName) {
    const parts = s.storeName.split(' ');
    const last = parts.length > 1 ? parts.pop() : '';
    const first = parts.join(' ');
    const html = last ? `${escapeHtml(first)} <span>${escapeHtml(last)}</span>` : escapeHtml(s.storeName);
    document.getElementById('navStoreName').innerHTML = html;
    document.getElementById('footerLogo').innerHTML = html;
    document.title = `${s.storeName} — Digital Products & Assets`;
  }
  if (s.storeTagline) {
    document.getElementById('heroTagline').textContent = s.storeTagline;
  }
  if (s.contactEmail) {
    const gmailBtn = document.getElementById('gmailSupportLink');
    if (gmailBtn) {
      gmailBtn.href = `mailto:${encodeURIComponent(s.contactEmail)}`;
    }
  }

  const products = StoreEngine.getProducts();
  document.getElementById('statTotalProducts').textContent = products.length;
  document.getElementById('statFreeProducts').textContent = products.filter(p => Number(p.salePrice) <= 0).length;
}

function renderCategories() {
  const container = document.getElementById('categoryPills');
  const cats = ['All', ...StoreEngine.getCategories()];
  container.innerHTML = cats.map(cat => `
    <button type="button" class="cat-pill ${cat === activeCategory ? 'active' : ''}" data-cat="${escapeAttr(cat)}">
      ${escapeHtml(cat)}
    </button>
  `).join('');

  container.querySelectorAll('.cat-pill').forEach(btn => {
    btn.addEventListener('click', () => {
      activeCategory = btn.dataset.cat;
      renderCategories();
      renderProducts();
    });
  });
}

function filterByPrice(mode) {
  activePriceFilter = mode;
  syncCustomDropdown('homePriceDropdown', mode);
  renderProducts();
}

function syncCustomDropdown(dropdownId, value) {
  const el = document.getElementById(dropdownId);
  if (!el) return;
  el.dataset.value = value;
  const opts = el.querySelectorAll('.cs-option');
  let activeLabel = '';
  opts.forEach(opt => {
    const isMatch = opt.dataset.value === value;
    opt.classList.toggle('active', isMatch);
    if (isMatch) activeLabel = opt.textContent;
  });
  const labelEl = el.querySelector('.cs-label');
  if (labelEl && activeLabel) labelEl.textContent = activeLabel;
}

function initCustomDropdown(dropdownId, onChange) {
  const el = document.getElementById(dropdownId);
  if (!el) return;
  const trigger = el.querySelector('.custom-select-trigger');
  trigger?.addEventListener('click', e => {
    e.stopPropagation();
    const wasOpen = el.classList.contains('open');
    document.querySelectorAll('.custom-select.open').forEach(d => d.classList.remove('open'));
    if (!wasOpen) el.classList.add('open');
  });

  el.querySelectorAll('.cs-option').forEach(opt => {
    opt.addEventListener('click', () => {
      const val = opt.dataset.value;
      syncCustomDropdown(dropdownId, val);
      el.classList.remove('open');
      onChange(val);
    });
  });
}

function initSearchSuggestions(inputId, suggestionsId, onPickCategoryOrQuery) {
  const input = document.getElementById(inputId);
  const box = document.getElementById(suggestionsId);
  if (!input || !box) return;

  const renderBox = () => {
    const q = input.value.trim().toLowerCase();
    const products = StoreEngine.getProducts();

    if (!q) {
      const cats = StoreEngine.getCategories().slice(0, 5);
      box.innerHTML = `
        <div class="suggestion-header">Popular Categories &amp; Drops</div>
        <button type="button" class="suggestion-item" data-quick-free="1">
          <div class="suggestion-meta"><div class="suggestion-title">Free Digital Drops (₹0)</div><div class="suggestion-sub">Instant free downloads</div></div>
          <span class="suggestion-price free">FREE</span>
        </button>
        ${cats.map(c => `
          <button type="button" class="suggestion-item" data-quick-cat="${escapeAttr(c)}">
            <div class="suggestion-meta"><div class="suggestion-title">${escapeHtml(c)}</div><div class="suggestion-sub">Browse category</div></div>
            <span class="suggestion-price">→</span>
          </button>
        `).join('')}
      `;
    } else {
      const matches = products.filter(p =>
        (p.title || '').toLowerCase().includes(q) ||
        (p.category || '').toLowerCase().includes(q) ||
        (p.description || '').toLowerCase().includes(q)
      ).slice(0, 6);

      if (matches.length === 0) {
        box.innerHTML = `<div class="suggestion-header">No matching products for "${escapeHtml(input.value)}"</div>`;
      } else {
        box.innerHTML = `<div class="suggestion-header">Matching Assets (${matches.length})</div>` + matches.map(p => {
          const sale = Number(p.salePrice) || 0;
          return `
            <button type="button" class="suggestion-item" data-prod-id="${escapeAttr(p.id)}">
              <img src="${escapeAttr(p.image || 'assets/cover-thumbnails.svg')}" class="suggestion-thumb" alt="">
              <div class="suggestion-meta">
                <div class="suggestion-title">${escapeHtml(p.title)}</div>
                <div class="suggestion-sub">${escapeHtml(p.category || 'Digital Asset')}</div>
              </div>
              <span class="suggestion-price ${sale <= 0 ? 'free' : ''}">${sale <= 0 ? 'FREE' : `₹${sale}`}</span>
            </button>
          `;
        }).join('');
      }
    }

    box.querySelectorAll('.suggestion-item').forEach(btn => {
      btn.addEventListener('click', () => {
        box.classList.remove('open');
        if (btn.dataset.prodId) {
          openProductModal(btn.dataset.prodId);
        } else if (btn.dataset.quickFree) {
          onPickCategoryOrQuery({ price: 'free' });
        } else if (btn.dataset.quickCat) {
          onPickCategoryOrQuery({ category: btn.dataset.quickCat });
        }
      });
    });

    box.classList.add('open');
  };

  input.addEventListener('focus', renderBox);
  input.addEventListener('input', renderBox);
  document.addEventListener('click', e => {
    if (!input.contains(e.target) && !box.contains(e.target)) {
      box.classList.remove('open');
    }
  });
}

function renderProducts() {
  const grid = document.getElementById('productGrid');
  const empty = document.getElementById('emptyState');
  const viewAllWrap = document.getElementById('viewAllWrap');
  const viewAllCount = document.getElementById('viewAllCount');
  const q = searchQuery.trim().toLowerCase();

  const filtered = StoreEngine.getProducts().filter(p => {
    const matchCat = activeCategory === 'All' || (p.category || '').toLowerCase() === activeCategory.toLowerCase();
    const price = Number(p.salePrice) || 0;
    const matchPrice =
      activePriceFilter === 'all' ||
      (activePriceFilter === 'free' && price <= 0) ||
      (activePriceFilter === 'paid' && price > 0);
    const matchSearch =
      !q ||
      (p.title || '').toLowerCase().includes(q) ||
      (p.description || '').toLowerCase().includes(q) ||
      (p.category || '').toLowerCase().includes(q);
    return matchCat && matchPrice && matchSearch;
  });

  if (filtered.length === 0) {
    grid.innerHTML = '';
    empty.style.display = 'block';
    if (viewAllWrap) viewAllWrap.classList.remove('visible');
    return;
  }

  empty.style.display = 'none';

  // Mobile-only: show max 5 products on home page + "View All" button
  const isMobile = window.innerWidth <= 768;
  const displayList = (isMobile && filtered.length > 5) ? filtered.slice(0, 5) : filtered;

  if (viewAllWrap && viewAllCount) {
    if (isMobile && filtered.length > 5) {
      viewAllCount.textContent = filtered.length;
      viewAllWrap.classList.add('visible');
    } else {
      viewAllWrap.classList.remove('visible');
    }
  }

  grid.innerHTML = displayList.map(p => buildProductCardHtml(p)).join('');

  grid.querySelectorAll('.product-card').forEach(card => {
    card.addEventListener('click', () => {
      openProductModal(card.dataset.id);
    });
  });
}

function openAllProductsPage(pushHash = true) {
  if (document.getElementById('catalog')?.style.display !== 'none') {
    savedHomeScrollY = window.scrollY;
  }
  if (pushHash && window.location.hash !== '#all-products') {
    history.pushState(null, '', '#all-products');
  }
  currentModalProduct = null;
  document.getElementById('heroSection').style.display = 'none';
  document.getElementById('marqueeStrip').style.display = 'none';
  document.getElementById('catalog').style.display = 'none';
  document.getElementById('how-it-works').style.display = 'none';
  document.getElementById('productPageView').style.display = 'none';
  const allView = document.getElementById('allProductsPageView');
  allView.style.display = 'block';
  replayPageAnim(allView);
  renderAllCategories();
  renderAllProductsGrid();
  scrollToTopInstant();
}

function renderAllCategories() {
  const container = document.getElementById('allCategoryPills');
  if (!container) return;
  const cats = ['All', ...StoreEngine.getCategories()];
  container.innerHTML = cats.map(cat => `
    <button type="button" class="cat-pill ${cat === allActiveCategory ? 'active' : ''}" data-cat="${escapeAttr(cat)}">
      ${escapeHtml(cat)}
    </button>
  `).join('');

  container.querySelectorAll('.cat-pill').forEach(btn => {
    btn.addEventListener('click', () => {
      allActiveCategory = btn.dataset.cat;
      renderAllCategories();
      renderAllProductsGrid();
    });
  });
}

function renderAllProductsGrid() {
  const grid = document.getElementById('allProductsGrid');
  const empty = document.getElementById('allEmptyState');
  const countEl = document.getElementById('allProductsCount');
  if (!grid) return;

  const q = allSearchQuery.trim().toLowerCase();
  let list = StoreEngine.getProducts().filter(p => {
    const matchCat = allActiveCategory === 'All' || (p.category || '').toLowerCase() === allActiveCategory.toLowerCase();
    const price = Number(p.salePrice) || 0;
    const matchPrice =
      allActivePriceFilter === 'all' ||
      (allActivePriceFilter === 'free' && price <= 0) ||
      (allActivePriceFilter === 'paid' && price > 0);
    const matchSearch =
      !q ||
      (p.title || '').toLowerCase().includes(q) ||
      (p.description || '').toLowerCase().includes(q) ||
      (p.category || '').toLowerCase().includes(q);
    return matchCat && matchPrice && matchSearch;
  });

  // Sorting
  if (allSortMode === 'price-asc') {
    list.sort((a, b) => (Number(a.salePrice) || 0) - (Number(b.salePrice) || 0));
  } else if (allSortMode === 'price-desc') {
    list.sort((a, b) => (Number(b.salePrice) || 0) - (Number(a.salePrice) || 0));
  } else if (allSortMode === 'discount') {
    list.sort((a, b) => StoreEngine.calcDiscountPercent(b.mrp, b.salePrice) - StoreEngine.calcDiscountPercent(a.mrp, a.salePrice));
  } else if (allSortMode === 'name') {
    list.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
  }

  if (countEl) countEl.textContent = list.length;

  if (list.length === 0) {
    grid.innerHTML = '';
    empty.style.display = 'block';
    return;
  }

  empty.style.display = 'none';
  grid.innerHTML = list.map(p => buildProductCardHtml(p)).join('');
  grid.querySelectorAll('.product-card').forEach(card => {
    card.addEventListener('click', () => openProductModal(card.dataset.id));
  });
}

function buildProductCardHtml(p) {
  const mrp = Number(p.mrp) || 0;
  const sale = Number(p.salePrice) || 0;
  const isFree = sale <= 0;
  const discount = StoreEngine.calcDiscountPercent(mrp, sale);

  // Corner 1: Discount % badge
  let discountBadgeHtml = '';
  if (isFree) {
    const label = discount > 0 ? `${discount}% OFF • FREE` : 'FREE';
    discountBadgeHtml = `<span class="badge-discount is-free">${label}</span>`;
  } else if (discount > 0) {
    discountBadgeHtml = `<span class="badge-discount">${discount}% OFF</span>`;
  }

  // Corner 2: Custom Promo Badge — ONLY render if badgeText is non-empty!
  const customText = (p.badgeText || '').trim();
  let customBadgeHtml = '';
  if (customText.length > 0) {
    const bgColor = p.badgeColor || '#f97316';
    const textColor = StoreEngine.getContrastColor(bgColor);
    const shapeClass = `badge-shape-${p.badgeShape || 'pill'}`;
    customBadgeHtml = `
      <span class="badge-custom ${shapeClass}" style="background:${escapeAttr(bgColor)};color:${textColor};">
        ${escapeHtml(customText)}
      </span>
    `;
  }

  const priceHtml = isFree
    ? `<span class="price-sale free">FREE</span>${mrp > 0 ? `<span class="price-mrp">₹${mrp}</span>` : ''}`
    : `<span class="price-sale">₹${sale}</span>${mrp > sale ? `<span class="price-mrp">₹${mrp}</span>` : ''}`;

  const unlocked = StoreEngine.isUnlocked(p.id);
  const btnText = isFree ? 'Free Download' : (unlocked ? 'Download ✓' : `Buy ₹${sale}`);
  const btnClass = (isFree || unlocked) ? 'card-action-btn free-btn' : 'card-action-btn';

  return `
    <article class="product-card" data-id="${escapeAttr(p.id)}">
      <div class="card-media">
        <img src="${escapeAttr(p.image || 'assets/cover-thumbnails.svg')}" alt="${escapeAttr(p.title)}" loading="lazy">
        ${discountBadgeHtml}
        ${customBadgeHtml}
      </div>
      <div class="card-body">
        <div class="card-cat">${escapeHtml(p.category || 'Digital Asset')}</div>
        <h3 class="card-title">${escapeHtml(p.title)}</h3>
        <p class="card-desc">${escapeHtml(p.description || '')}</p>
        <div class="card-footer">
          <div class="price-block">${priceHtml}</div>
          <button type="button" class="${btnClass}">${btnText}</button>
        </div>
      </div>
    </article>
  `;
}

async function replayPageAnim(el) {
  if (!el) return;
  el.classList.add('page-enter-anim');
  el.style.animation = 'none';
  void el.offsetWidth;
  el.style.animation = '';
}

function scrollToPosInstant(y = 0) {
  const html = document.documentElement;
  const prev = html.style.scrollBehavior;
  html.style.scrollBehavior = 'auto';
  window.scrollTo(0, y);
  html.scrollTop = y;
  document.body.scrollTop = y;
  html.style.scrollBehavior = prev;
}

function scrollToTopInstant() {
  scrollToPosInstant(0);
}

async function handleDeepLink() {
  if (window.location.hash === '#all-products') {
    openAllProductsPage(false);
    return;
  }
  const id = StoreEngine.getRequestedProductIdFromUrl();
  if (id) {
    const prod = StoreEngine.getProductById(id);
    if (prod) {
      // Check if user arrived from email lifetime access link (?access=...)
      const accessToken = new URLSearchParams(window.location.search).get('access');
      if (accessToken && !StoreEngine.isUnlocked(id) && window.location.protocol.startsWith('http')) {
        try {
          const res = await fetch('/api/unlock-token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ productId: id, accessToken })
          });
          if (res.ok) {
            const data = await res.json();
            if (data.unlocked && Array.isArray(data.downloadLinks)) {
              StoreEngine.markUnlocked(id, data.downloadLinks);
            }
          }
        } catch (err) {
          console.warn('Access token unlock failed:', err);
        }
      }
      openProductModal(id);
    } else {
      closeProductModal();
      showToast('Product link not found or removed.');
    }
  } else {
    closeProductModal(false);
  }
}

function openProductModal(productId) {
  const p = StoreEngine.getProductById(productId);
  if (!p) return;

  // Remember which view & exact scroll position the user clicked from
  const allView = document.getElementById('allProductsPageView');
  const prodViewCurrent = document.getElementById('productPageView');
  if (allView && allView.style.display !== 'none') {
    productOpenedFrom = 'all';
    savedAllScrollY = window.scrollY;
  } else if (!prodViewCurrent || prodViewCurrent.style.display === 'none') {
    productOpenedFrom = 'home';
    savedHomeScrollY = window.scrollY;
  }

  currentModalProduct = p;
  activeAppliedCoupon = null;
  stopCouponTimer();
  const cInput = document.getElementById('couponCodeInput');
  const cMsg = document.getElementById('couponStatusMsg');
  const cRem = document.getElementById('removeCouponBtn');
  const cApp = document.getElementById('applyCouponBtn');
  const cTimer = document.getElementById('couponTimerBar');
  if (cInput) { cInput.value = ''; cInput.disabled = false; }
  if (cMsg) { cMsg.style.display = 'none'; cMsg.textContent = ''; }
  if (cTimer) { cTimer.style.display = 'none'; cTimer.textContent = ''; cTimer.classList.remove('expired'); }
  if (cRem) cRem.style.display = 'none';
  if (cApp) cApp.style.display = 'inline-flex';
  document.getElementById('couponRedeemBox')?.classList.remove('applied-glow');
  document.getElementById('modalPurchaseBar')?.classList.remove('applied-glow');

  // Update URL hash so browser Back button works naturally
  const targetHash = `#product=${encodeURIComponent(p.id)}`;
  if (window.location.hash !== targetHash) {
    history.pushState(null, '', targetHash);
  }

  const mrp = Number(p.mrp) || 0;
  const sale = Number(p.salePrice) || 0;
  const isFree = sale <= 0;
  const discount = StoreEngine.calcDiscountPercent(mrp, sale);

  document.getElementById('modalImg').src = p.image || 'assets/cover-thumbnails.svg';
  document.getElementById('modalCategory').textContent = p.category || 'Digital Asset';
  document.getElementById('modalTitle').textContent = p.title;
  document.getElementById('modalDesc').textContent = p.description || '';

  // Modal Discount Badge
  const dBadge = document.getElementById('modalDiscountBadge');
  if (isFree) {
    dBadge.textContent = discount > 0 ? `${discount}% OFF • FREE` : 'FREE';
    dBadge.className = 'badge-discount is-free';
    dBadge.style.display = 'inline-block';
  } else if (discount > 0) {
    dBadge.textContent = `${discount}% OFF`;
    dBadge.className = 'badge-discount';
    dBadge.style.display = 'inline-block';
  } else {
    dBadge.style.display = 'none';
  }

  // Modal Custom Badge
  const cBadge = document.getElementById('modalCustomBadge');
  const customText = (p.badgeText || '').trim();
  if (customText.length > 0) {
    const bgColor = p.badgeColor || '#f97316';
    cBadge.textContent = customText;
    cBadge.className = `badge-custom badge-shape-${p.badgeShape || 'pill'}`;
    cBadge.style.background = bgColor;
    cBadge.style.color = StoreEngine.getContrastColor(bgColor);
    cBadge.style.display = 'inline-block';
  } else {
    cBadge.style.display = 'none';
  }

  // Features
  const featWrap = document.getElementById('modalFeatures');
  const feats = Array.isArray(p.features) ? p.features : [];
  featWrap.innerHTML = feats.map(f => `<span class="feature-chip">✦ ${escapeHtml(f)}</span>`).join('');

  // Price & Purchase Actions (supports live coupon discount)
  updateProductPricingUI(p);

  // Switch to Full-Page Product View
  document.getElementById('heroSection').style.display = 'none';
  document.getElementById('marqueeStrip').style.display = 'none';
  document.getElementById('catalog').style.display = 'none';
  document.getElementById('how-it-works').style.display = 'none';
  document.getElementById('allProductsPageView').style.display = 'none';
  const prodView = document.getElementById('productPageView');
  prodView.style.display = 'block';
  replayPageAnim(prodView);
  renderRecommendedProducts(p);
  scrollToTopInstant();
}

function updateProductPricingUI(p) {
  const mrp = Number(p.mrp) || 0;
  const baseSale = Number(p.salePrice) || 0;
  const finalSale = activeAppliedCoupon ? Number(activeAppliedCoupon.finalPrice) : baseSale;
  const isBaseFree = baseSale <= 0;
  const isFinalFree = finalSale <= 0;

  const priceWrap = document.getElementById('modalPriceBlock');
  const strikeRef = activeAppliedCoupon ? baseSale : mrp;
  priceWrap.innerHTML = isFinalFree
    ? `<span class="price-sale free">FREE</span>${strikeRef > 0 ? `<span class="price-mrp">₹${strikeRef}</span>` : ''}`
    : `<span class="price-sale">₹${finalSale}</span>${strikeRef > finalSale ? `<span class="price-mrp">₹${strikeRef}</span>` : ''}`;

  const actionWrap = document.getElementById('modalActionWrap');
  const unlockedBanner = document.getElementById('modalUnlockedBanner');
  const downloadList = document.getElementById('modalDownloadList');
  const paymentRef = document.getElementById('modalPaymentRef');
  const couponBox = document.getElementById('couponRedeemBox');

  const links = getProductDownloadLinks(p);
  const alreadyUnlocked = StoreEngine.isUnlocked(p.id);
  const count = p.linkCount || links.length;
  const linkHint = count > 1 ? ` (${count} Links)` : '';

  if (couponBox) {
    couponBox.style.display = (!alreadyUnlocked && !isBaseFree) ? 'block' : 'none';
  }

  const jumpText = document.getElementById('jumpToDownloadText');
  const mqbPrice = document.getElementById('mqbPriceText');
  if (mqbPrice) {
    mqbPrice.textContent = isFinalFree ? 'FREE' : `₹${finalSale}`;
    mqbPrice.className = isFinalFree ? 'mqb-price free' : 'mqb-price';
  }
  if (jumpText) {
    if (alreadyUnlocked) {
      jumpText.textContent = '✓ Download Files';
    } else if (isFinalFree) {
      jumpText.textContent = 'Get Free Download';
    } else {
      jumpText.textContent = `Buy & Download`;
    }
  }

  if (alreadyUnlocked) {
    unlockedBanner.style.display = 'flex';
    paymentRef.textContent = isBaseFree ? 'Free asset unlocked on this device.' : 'Purchased & unlocked on this device.';
    downloadList.innerHTML = buildDownloadButtonsHtml(links, p.id, isBaseFree);
    actionWrap.innerHTML = `<span style="color:#4ade80;font-family:'Plus Jakarta Sans',sans-serif;font-size:0.78rem;font-weight:700;">✓ UNLOCKED (${links.length} LINK${links.length > 1 ? 'S' : ''})</span>`;
  } else if (isFinalFree) {
    unlockedBanner.style.display = 'none';
    actionWrap.innerHTML = `
      <button type="button" class="btn-primary" id="freeClaimBtn" style="background:linear-gradient(135deg,#16a34a,#22c55e);">
        ${activeAppliedCoupon ? 'Get Free Download (Coupon Applied)' : `Get Free Download${linkHint}`}
      </button>
    `;
    document.getElementById('freeClaimBtn').addEventListener('click', () => startFreeClaim(p));
  } else {
    unlockedBanner.style.display = 'none';
    actionWrap.innerHTML = `
      <button type="button" class="btn-primary" id="razorpayPayBtn">
        Pay ₹${finalSale} via Razorpay${linkHint}
      </button>
    `;
    document.getElementById('razorpayPayBtn').addEventListener('click', () => startRazorpayCheckout(p));
  }
}

function renderRecommendedProducts(currentProd) {
  const section = document.getElementById('recommendedSection');
  const grid = document.getElementById('recommendedGrid');
  if (!section || !grid) return;

  const others = StoreEngine.getProducts().filter(item => item.id !== currentProd.id);
  if (others.length === 0) {
    section.style.display = 'none';
    return;
  }

  // Prioritize same category first, then remaining products (up to 4)
  const sameCat = others.filter(item => (item.category || '').toLowerCase() === (currentProd.category || '').toLowerCase());
  const diffCat = others.filter(item => (item.category || '').toLowerCase() !== (currentProd.category || '').toLowerCase());
  const recommended = [...sameCat, ...diffCat].slice(0, 4);

  section.style.display = 'block';
  grid.innerHTML = recommended.map(item => buildProductCardHtml(item)).join('');
  grid.querySelectorAll('.product-card').forEach(card => {
    card.addEventListener('click', () => openProductModal(card.dataset.id));
  });
}

function getProductDownloadLinks(p) {
  // If user unlocked this paid product via verified payment, use server-returned links
  const verified = StoreEngine.getUnlockedLinks(p.id);
  if (verified && verified.length > 0 && verified.every(i => i.url)) {
    return verified;
  }
  if (Array.isArray(p.downloadLinks) && p.downloadLinks.length > 0) {
    return p.downloadLinks.filter(item => item && (item.url || '').trim());
  }
  if (p.downloadUrl && p.downloadUrl.trim()) {
    return [{ label: 'Download Now', url: p.downloadUrl.trim() }];
  }
  return [];
}

function buildDownloadButtonsHtml(links, productId, isFree) {
  if (!links.length) {
    return `<span style="color:var(--muted);font-size:0.85rem;">No download link attached yet.</span>`;
  }
  return links.map((link, idx) => {
    const label = (link.label || '').trim() || `Download Link ${idx + 1}`;
    const clickAttr = isFree ? `onclick="handleFreeDownload('${escapeAttr(productId)}')"` : '';
    return `
      <a href="${escapeAttr(link.url)}" target="_blank" rel="noopener" class="btn-primary btn-sm" style="background:linear-gradient(135deg,#16a34a,#22c55e);" ${clickAttr}>
        ${escapeHtml(label)} ↗
      </a>
    `;
  }).join('');
}

let pendingCheckoutProduct = null;
let pendingIsFreeClaim = false;

function openBuyerDetailsModal(product, isFree) {
  pendingCheckoutProduct = product;
  pendingIsFreeClaim = isFree;
  const savedBuyer = JSON.parse(localStorage.getItem('idealelo_buyer_info') || '{}');
  if (savedBuyer.name) document.getElementById('buyerNameInput').value = savedBuyer.name;
  if (savedBuyer.email) document.getElementById('buyerEmailInput').value = savedBuyer.email;
  const finalSale = activeAppliedCoupon ? Number(activeAppliedCoupon.finalPrice) : (Number(product.salePrice) || 0);
  document.getElementById('confirmPayBtn').textContent = isFree
    ? 'Unlock Free Download ↗'
    : `Proceed to Pay ₹${finalSale} ↗`;
  document.getElementById('buyerCheckoutModal').classList.add('active');
}

function startFreeClaim(product) {
  openBuyerDetailsModal(product, true);
}

async function executeFreeClaim(product, buyerName, buyerEmail) {
  const btn = document.getElementById('freeClaimBtn');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Unlocking...';
  }

  if (window.location.protocol.startsWith('http')) {
    try {
      const res = await fetch('/api/free-claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productId: product.id,
          buyerName,
          buyerEmail,
          couponCode: activeAppliedCoupon ? activeAppliedCoupon.code : ''
        })
      });
      const data = await res.json();
      if (res.ok && data.unlocked) {
        onPaymentSuccess(product, data.paymentId, data.downloadLinks, data.emailSent ? buyerEmail : null);
        return;
      }
      showToast(data.error || 'Could not unlock free download.');
    } catch (err) {
      showToast('Error: ' + err.message);
    }
  } else {
    onPaymentSuccess(product, 'FREE_LOCAL_' + Date.now(), getProductDownloadLinks(product));
    return;
  }

  if (btn) {
    btn.disabled = false;
    btn.textContent = 'Get Free Download';
  }
}

function startRazorpayCheckout(product) {
  openBuyerDetailsModal(product, false);
}

const PENDING_ORDER_KEY = 'idealelo_pending_order_v1';

async function recoverPendingMobilePayment() {
  if (!window.location.protocol.startsWith('http')) return;
  let pending;
  try {
    pending = JSON.parse(localStorage.getItem(PENDING_ORDER_KEY) || 'null');
  } catch {
    return;
  }
  if (!pending || !pending.orderId || !pending.productId) return;
  // Ignore stale pending orders older than 30 minutes
  if (Date.now() - (pending.ts || 0) > 30 * 60 * 1000) {
    localStorage.removeItem(PENDING_ORDER_KEY);
    return;
  }
  if (StoreEngine.isUnlocked(pending.productId)) {
    localStorage.removeItem(PENDING_ORDER_KEY);
    return;
  }

  try {
    const res = await fetch('/api/check-order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(pending)
    });
    if (!res.ok) return;
    const data = await res.json();
    if (data.paid) {
      localStorage.removeItem(PENDING_ORDER_KEY);
      const prod = StoreEngine.getProductById(pending.productId);
      if (prod) {
        onPaymentSuccess(prod, data.paymentId, data.downloadLinks, data.emailSent ? pending.buyerEmail : null);
      }
    }
  } catch {
    // ignore transient error
  }
}

async function executeRazorpayCheckout(product, buyerName, buyerEmail) {
  const payBtn = document.getElementById('razorpayPayBtn');
  if (payBtn) {
    payBtn.disabled = true;
    payBtn.textContent = 'Starting Secure Checkout...';
  }

  const settings = StoreEngine.getSettings();
  const isHttp = window.location.protocol.startsWith('http');

  // 1. Try Vercel Server-Side Order Creation (Recommended & Secure)
  if (isHttp) {
    try {
      const orderRes = await fetch('/api/create-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productId: product.id,
          couponCode: activeAppliedCoupon ? activeAppliedCoupon.code : ''
        })
      });

      if (orderRes.ok) {
        const orderData = await orderRes.json();
        const expectedLocalPaise = Math.round((activeAppliedCoupon ? Number(activeAppliedCoupon.finalPrice) : (Number(product.salePrice) || 0)) * 100);
        if (orderData.amount !== expectedLocalPaise) {
          showToast(`Note: Live server price is ₹${orderData.amount / 100}.`);
        }
        if (typeof Razorpay === 'undefined') {
          showToast('Razorpay SDK failed to load. Check internet connection.');
          resetPayBtn(product);
          return;
        }

        // Save pending order so returning from GPay/UPI app auto-unlocks even if callback is interrupted
        localStorage.setItem(PENDING_ORDER_KEY, JSON.stringify({
          orderId: orderData.orderId,
          productId: product.id,
          buyerName,
          buyerEmail,
          ts: Date.now()
        }));

        const rzp = new Razorpay({
          key: orderData.keyId,
          amount: orderData.amount,
          currency: orderData.currency || 'INR',
          name: settings.storeName || 'Idea Lelo Store',
          description: product.title,
          image: 'assets/favicon.png',
          order_id: orderData.orderId,
          prefill: {
            name: buyerName,
            email: buyerEmail
          },
          handler: async function (response) {
            localStorage.removeItem(PENDING_ORDER_KEY);
            const actionWrap = document.getElementById('modalActionWrap');
            if (actionWrap) {
              actionWrap.innerHTML = `<span style="color:var(--lemon);font-weight:700;font-size:0.82rem;">⚡ Unlocking your links...</span>`;
            }
            try {
              const verifyRes = await fetch('/api/verify-payment', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  productId: product.id,
                  razorpay_order_id: response.razorpay_order_id,
                  razorpay_payment_id: response.razorpay_payment_id,
                  razorpay_signature: response.razorpay_signature,
                  buyerName,
                  buyerEmail
                })
              });
              const verifyData = await verifyRes.json();
              if (!verifyRes.ok || !verifyData.verified) {
                showToast('Payment verification failed: ' + (verifyData.error || 'Invalid signature'));
                resetPayBtn(product);
                return;
              }
              onPaymentSuccess(product, verifyData.paymentId, verifyData.downloadLinks, verifyData.emailSent ? buyerEmail : null);
            } catch (err) {
              showToast('Verification error: ' + err.message);
              resetPayBtn(product);
            }
          },
          theme: { color: '#a855f7' },
          modal: {
            ondismiss: function () {
              recoverPendingMobilePayment();
              resetPayBtn(product);
            }
          }
        });
        rzp.on('payment.failed', function (resp) {
          showToast('Payment failed: ' + (resp.error?.description || 'Try again'));
          resetPayBtn(product);
        });
        rzp.open();
        return;
      } else if (orderRes.status !== 404) {
        const errData = await orderRes.json().catch(() => ({}));
        showToast(errData.error || 'Could not start Razorpay order.');
        resetPayBtn(product);
        return;
      }
    } catch (e) {
      // Fallback for static/local preview if /api/create-order is unavailable
    }
  }

  // 2. Fallback for local file:// preview when /api is not running
  const keyId = (settings.razorpayKeyId || '').trim();
  const amountPaise = Math.round((Number(product.salePrice) || 0) * 100);

  if (!keyId) {
    const proceedDemo = confirm(
      `Local Preview Mode: Deploy on Vercel with RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET & Gmail keys for live payment + email.\n\nClick OK to simulate a test unlock for ₹${product.salePrice}.`
    );
    if (proceedDemo) {
      onPaymentSuccess(product, 'DEMO_PAY_' + Date.now(), getProductDownloadLinks(product));
    } else {
      resetPayBtn(product);
    }
    return;
  }

  if (typeof Razorpay === 'undefined') {
    showToast('Razorpay SDK failed to load.');
    resetPayBtn(product);
    return;
  }

  const rzp = new Razorpay({
    key: keyId,
    amount: amountPaise,
    currency: settings.currency || 'INR',
    name: settings.storeName || 'Idea Lelo Store',
    description: product.title,
    image: 'assets/favicon.png',
    prefill: { name: buyerName, email: buyerEmail },
    handler: function (response) {
      onPaymentSuccess(product, response.razorpay_payment_id, getProductDownloadLinks(product));
    },
    theme: { color: '#a855f7' },
    modal: {
      ondismiss: function () {
        showToast('Payment cancelled.');
        resetPayBtn(product);
      }
    }
  });
  rzp.open();
}

function resetPayBtn(product) {
  const payBtn = document.getElementById('razorpayPayBtn');
  if (payBtn && product) {
    const count = product.linkCount || 1;
    const linkHint = count > 1 ? ` (${count} Links)` : '';
    const finalSale = activeAppliedCoupon ? Number(activeAppliedCoupon.finalPrice) : (Number(product.salePrice) || 0);
    payBtn.disabled = false;
    payBtn.textContent = `Pay ₹${finalSale} via Razorpay${linkHint}`;
  }
}

function onPaymentSuccess(product, paymentId, verifiedLinks = null, emailedTo = null) {
  if (activeAppliedCoupon && activeAppliedCoupon.code) {
    const lockKey = `idealelo_coupon_lock_${product.id}_${activeAppliedCoupon.code}`;
    localStorage.setItem(lockKey, JSON.stringify({ startedAt: Date.now(), used: true }));
    stopCouponTimer();
    activeAppliedCoupon = null;
  }
  const linksToSave = (verifiedLinks && verifiedLinks.length) ? verifiedLinks : getProductDownloadLinks(product);
  StoreEngine.markUnlocked(product.id, linksToSave);
  showToast(emailedTo ? `Unlocked & emailed to ${emailedTo}!` : 'Payment verified! Download unlocked.');
  renderProducts();

  if (currentModalProduct && currentModalProduct.id === product.id) {
    const unlockedBanner = document.getElementById('modalUnlockedBanner');
    const paymentRef = document.getElementById('modalPaymentRef');
    const downloadList = document.getElementById('modalDownloadList');
    const actionWrap = document.getElementById('modalActionWrap');

    paymentRef.textContent = emailedTo
      ? `Payment ID: ${paymentId} • Lifetime links sent to ${emailedTo}`
      : `Payment ID: ${paymentId}`;
    downloadList.innerHTML = buildDownloadButtonsHtml(linksToSave, product.id, false);
    unlockedBanner.style.display = 'flex';
    actionWrap.innerHTML = `<span style="color:#4ade80;font-family:'Plus Jakarta Sans',sans-serif;font-size:0.78rem;font-weight:700;">✓ UNLOCKED (${linksToSave.length} LINK${linksToSave.length > 1 ? 'S' : ''})</span>`;
  }
}

function handleFreeDownload(productId) {
  StoreEngine.markUnlocked(productId);
  showToast('Free download started! Enjoy your asset.');
}

function closeProductModal(updateHistory = true) {
  const pageView = document.getElementById('productPageView');
  const allView = document.getElementById('allProductsPageView');
  if (pageView) pageView.style.display = 'none';
  if (allView) allView.style.display = 'none';
  const hero = document.getElementById('heroSection');
  const marquee = document.getElementById('marqueeStrip');
  const cat = document.getElementById('catalog');
  const how = document.getElementById('how-it-works');
  hero.style.display = '';
  marquee.style.display = '';
  cat.style.display = '';
  how.style.display = '';
  replayPageAnim(hero);
  replayPageAnim(marquee);
  replayPageAnim(cat);
  replayPageAnim(how);
  currentModalProduct = null;

  if (updateHistory && (window.location.hash.startsWith('#product=') || window.location.hash === '#all-products')) {
    history.pushState(null, '', window.location.pathname + window.location.search);
  }
}

function bindEvents() {
  // Navbar scroll
  window.addEventListener('scroll', () => {
    document.getElementById('navbar').classList.toggle('scrolled', window.scrollY > 30);
  });

  // Mobile menu & close button
  const ham = document.getElementById('hamburgerBtn');
  const mob = document.getElementById('mobileMenu');
  ham.addEventListener('click', () => {
    ham.classList.toggle('open');
    mob.classList.toggle('open');
  });
  document.getElementById('mobileCloseBtn')?.addEventListener('click', closeMobileMenu);

  // Close custom dropdowns on outside click
  document.addEventListener('click', () => {
    document.querySelectorAll('.custom-select.open').forEach(d => d.classList.remove('open'));
  });

  // Home Search, Suggestions & Custom Price Dropdown
  document.getElementById('searchInput')?.addEventListener('input', e => {
    searchQuery = e.target.value;
    renderProducts();
  });
  initCustomDropdown('homePriceDropdown', val => {
    activePriceFilter = val;
    renderProducts();
  });
  initSearchSuggestions('searchInput', 'homeSearchSuggestions', opts => {
    if (opts.price) {
      filterByPrice(opts.price);
    } else if (opts.category) {
      activeCategory = opts.category;
      renderCategories();
      renderProducts();
    }
  });

  // View All Products button (Mobile) & All-Products Page controls
  document.getElementById('viewAllBtn')?.addEventListener('click', () => openAllProductsPage(true));
  // Back from All-Products -> restore Home at exact previous scroll spot
  document.getElementById('backFromAllBtn')?.addEventListener('click', () => {
    closeProductModal(true);
    requestAnimationFrame(() => scrollToPosInstant(savedHomeScrollY));
  });
  document.getElementById('allSearchInput')?.addEventListener('input', e => {
    allSearchQuery = e.target.value;
    renderAllProductsGrid();
  });
  initCustomDropdown('allPriceDropdown', val => {
    allActivePriceFilter = val;
    renderAllProductsGrid();
  });
  initCustomDropdown('allSortDropdown', val => {
    allSortMode = val;
    renderAllProductsGrid();
  });
  initSearchSuggestions('allSearchInput', 'allSearchSuggestions', opts => {
    if (opts.price) {
      allActivePriceFilter = opts.price;
      syncCustomDropdown('allPriceDropdown', opts.price);
      renderAllProductsGrid();
    } else if (opts.category) {
      allActiveCategory = opts.category;
      renderAllCategories();
      renderAllProductsGrid();
    }
  });

  // Re-evaluate mobile 5-card limit on resize
  window.addEventListener('resize', () => {
    if (document.getElementById('catalog').style.display !== 'none') {
      renderProducts();
    }
  });

  // Coupon Apply & Remove
  document.getElementById('applyCouponBtn')?.addEventListener('click', async () => {
    if (!currentModalProduct) return;
    const input = document.getElementById('couponCodeInput');
    const msgEl = document.getElementById('couponStatusMsg');
    const applyBtn = document.getElementById('applyCouponBtn');
    const remBtn = document.getElementById('removeCouponBtn');
    const code = (input?.value || '').trim().toUpperCase();
    if (!code) {
      showToast('Please enter a coupon code.');
      return;
    }

    // Check 5-min / 24-hour lock for this product + coupon
    const lockKey = `idealelo_coupon_lock_${currentModalProduct.id}_${code}`;
    let lock = null;
    try { lock = JSON.parse(localStorage.getItem(lockKey) || 'null'); } catch {}
    if (lock && !lock.used && lock.startedAt) {
      const elapsed = Date.now() - lock.startedAt;
      if (elapsed >= 5 * 60 * 1000 && elapsed < 24 * 60 * 60 * 1000) {
        const waitMs = 24 * 60 * 60 * 1000 - elapsed;
        const hrs = Math.floor(waitMs / 3600000);
        const mins = Math.floor((waitMs % 3600000) / 60000);
        const timerBar = document.getElementById('couponTimerBar');
        if (timerBar) {
          timerBar.classList.add('expired');
          timerBar.style.display = 'flex';
          timerBar.innerHTML = `<span>⚠ Limited Time Over</span><span>Resets in ${hrs}h ${mins}m</span>`;
        }
        showToast(`Limited Time Over! Try again in ${hrs}h ${mins}m.`);
        return;
      }
      if (elapsed >= 24 * 60 * 60 * 1000) {
        localStorage.removeItem(lockKey);
      }
    }

    applyBtn.disabled = true;
    applyBtn.textContent = 'Checking...';
    try {
      const res = await fetch('/api/apply-coupon', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productId: currentModalProduct.id, code })
      });
      const data = await res.json();
      if (!res.ok || !data.valid) {
        msgEl.style.display = 'block';
        msgEl.style.color = '#f87171';
        msgEl.textContent = data.error || 'Invalid or expired coupon.';
        applyBtn.disabled = false;
        applyBtn.textContent = 'Apply';
        return;
      }

      activeAppliedCoupon = data;
      input.disabled = true;
      applyBtn.style.display = 'none';
      remBtn.style.display = 'inline-flex';
      msgEl.style.display = 'block';
      msgEl.style.color = '#4ade80';
      msgEl.textContent = `✓ Coupon ${data.code} applied! You saved ₹${data.discountAmount}.`;
      updateProductPricingUI(currentModalProduct);
      startCouponTimer(currentModalProduct.id, data.code);
      triggerCouponSuccessEffect();
      showToast(`🎉 Coupon applied! Valid for 5 minutes — Saved ₹${data.discountAmount}`);
    } catch {
      msgEl.style.display = 'block';
      msgEl.style.color = '#f87171';
      msgEl.textContent = 'Could not verify coupon. Try again.';
    } finally {
      applyBtn.disabled = false;
      applyBtn.textContent = 'Apply';
    }
  });

  document.getElementById('removeCouponBtn')?.addEventListener('click', () => {
    activeAppliedCoupon = null;
    stopCouponTimer();
    const input = document.getElementById('couponCodeInput');
    const msgEl = document.getElementById('couponStatusMsg');
    const applyBtn = document.getElementById('applyCouponBtn');
    const remBtn = document.getElementById('removeCouponBtn');
    const timerBar = document.getElementById('couponTimerBar');
    document.getElementById('couponRedeemBox')?.classList.remove('applied-glow');
    document.getElementById('modalPurchaseBar')?.classList.remove('applied-glow');
    if (input) { input.value = ''; input.disabled = false; }
    if (msgEl) { msgEl.style.display = 'none'; msgEl.textContent = ''; }
    if (timerBar) { timerBar.style.display = 'none'; timerBar.textContent = ''; timerBar.classList.remove('expired'); }
    if (applyBtn) applyBtn.style.display = 'inline-flex';
    if (remBtn) remBtn.style.display = 'none';
    if (currentModalProduct) updateProductPricingUI(currentModalProduct);
    showToast('Coupon removed.');
  });

  // Jump to Download / Price bar on Product Page
  document.getElementById('jumpToDownloadBtn')?.addEventListener('click', () => {
    const bar = document.getElementById('modalPurchaseBar');
    if (bar) {
      bar.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  });

  // Back from Product Page -> return to exact view & scroll position user came from
  document.getElementById('backToStoreBtn')?.addEventListener('click', () => {
    if (productOpenedFrom === 'all') {
      openAllProductsPage(true);
      requestAnimationFrame(() => scrollToPosInstant(savedAllScrollY));
    } else {
      closeProductModal(true);
      requestAnimationFrame(() => scrollToPosInstant(savedHomeScrollY));
    }
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && currentModalProduct) closeProductModal(true);
  });

  // Buyer Checkout Modal submit
  document.getElementById('buyerModalClose')?.addEventListener('click', () => {
    document.getElementById('buyerCheckoutModal').classList.remove('active');
  });
  document.getElementById('buyerCheckoutForm')?.addEventListener('submit', e => {
    e.preventDefault();
    const name = document.getElementById('buyerNameInput').value.trim();
    const email = document.getElementById('buyerEmailInput').value.trim();
    if (!name || !email || !pendingCheckoutProduct) return;
    localStorage.setItem('idealelo_buyer_info', JSON.stringify({ name, email }));
    document.getElementById('buyerCheckoutModal').classList.remove('active');
    if (pendingIsFreeClaim) {
      executeFreeClaim(pendingCheckoutProduct, name, email);
    } else {
      executeRazorpayCheckout(pendingCheckoutProduct, name, email);
    }
  });

  // Floating 1:1 Call / Hire Bar & Booking Modal (Prefilled Gmail mailto draft)
  document.getElementById('openHireModalBtn')?.addEventListener('click', () => {
    document.getElementById('hireCallModal').classList.add('active');
  });
  document.getElementById('closeHireToastBtn')?.addEventListener('click', () => {
    const ht = document.getElementById('hireToast');
    const fab = document.getElementById('hireMiniFab');
    ht.classList.remove('show');
    ht.classList.add('hide');
    sessionStorage.setItem('idealelo_hire_dismissed', '1');
    if (fab) fab.classList.add('show');
  });
  document.getElementById('hireMiniFab')?.addEventListener('click', () => {
    const ht = document.getElementById('hireToast');
    const fab = document.getElementById('hireMiniFab');
    if (fab) fab.classList.remove('show');
    sessionStorage.removeItem('idealelo_hire_dismissed');
    ht.classList.remove('hide');
    ht.classList.add('show');
  });
  document.getElementById('hireModalClose')?.addEventListener('click', () => {
    document.getElementById('hireCallModal').classList.remove('active');
  });
  document.getElementById('hireCallForm')?.addEventListener('submit', e => {
    e.preventDefault();
    const name = document.getElementById('hireName').value.trim();
    const phone = document.getElementById('hirePhone').value.trim();
    const topic = document.getElementById('hireTopic').value.trim();
    const toEmail = StoreEngine.getSettings().contactEmail || 'idealelo.contact@gmail.com';

    const subject = encodeURIComponent(`1:1 Call / Project Request from ${name}`);
    const body = encodeURIComponent(
      `Hi Idea Lelo Team,\n\nI would like to book a 1:1 Call / discuss a project.\n\nName: ${name}\nMobile / WhatsApp: ${phone}\nTopic / Details:\n${topic}\n\nSent via Idea Lelo Store`
    );

    document.getElementById('hireCallModal').classList.remove('active');
    window.location.href = `mailto:${encodeURIComponent(toEmail)}?subject=${subject}&body=${body}`;
    showToast('Opening your Gmail / Mail app with prefilled draft!');
  });

  // Copy direct product link
  document.getElementById('copyLinkBtn').addEventListener('click', async () => {
    if (!currentModalProduct) return;
    const url = StoreEngine.getProductShareUrl(currentModalProduct.id);
    try {
      await navigator.clipboard.writeText(url);
      showToast('Direct product link copied!');
    } catch {
      prompt('Copy this direct product link:', url);
    }
  });
}

let couponTimerInterval = null;

function stopCouponTimer() {
  if (couponTimerInterval) {
    clearInterval(couponTimerInterval);
    couponTimerInterval = null;
  }
}

function startCouponTimer(productId, code) {
  stopCouponTimer();
  const timerBar = document.getElementById('couponTimerBar');
  if (!timerBar) return;

  const lockKey = `idealelo_coupon_lock_${productId}_${code}`;
  let lock = null;
  try { lock = JSON.parse(localStorage.getItem(lockKey) || 'null'); } catch {}
  const now = Date.now();
  if (!lock || lock.used || (now - (lock.startedAt || 0) >= 24 * 60 * 60 * 1000)) {
    lock = { startedAt: now, used: false };
    localStorage.setItem(lockKey, JSON.stringify(lock));
  }
  const expiresAt = lock.startedAt + 5 * 60 * 1000;

  timerBar.classList.remove('expired');
  timerBar.style.display = 'flex';

  const tick = () => {
    const remainingMs = expiresAt - Date.now();
    if (remainingMs <= 0) {
      stopCouponTimer();
      activeAppliedCoupon = null;

      const input = document.getElementById('couponCodeInput');
      const applyBtn = document.getElementById('applyCouponBtn');
      const remBtn = document.getElementById('removeCouponBtn');
      const msgEl = document.getElementById('couponStatusMsg');
      document.getElementById('couponRedeemBox')?.classList.remove('applied-glow');
      document.getElementById('modalPurchaseBar')?.classList.remove('applied-glow');
      if (input) { input.disabled = false; }
      if (applyBtn) applyBtn.style.display = 'inline-flex';
      if (remBtn) remBtn.style.display = 'none';
      if (msgEl) { msgEl.style.display = 'none'; }

      timerBar.classList.add('expired');
      timerBar.innerHTML = `<span>⚠ Limited Time Over</span><span>Resets in 24h</span>`;
      if (currentModalProduct && currentModalProduct.id === productId) {
        updateProductPricingUI(currentModalProduct);
      }
      showToast('Limited Time Over! You can re-apply after 24 hours.');
      return;
    }

    const totalSec = Math.ceil(remainingMs / 1000);
    const mins = String(Math.floor(totalSec / 60)).padStart(2, '0');
    const secs = String(totalSec % 60).padStart(2, '0');
    timerBar.innerHTML = `<span>⏳ Limited Time Offer</span><span>${mins}:${secs}</span>`;
  };

  tick();
  couponTimerInterval = setInterval(tick, 1000);
}

function triggerCouponSuccessEffect() {
  const cBox = document.getElementById('couponRedeemBox');
  const pBar = document.getElementById('modalPurchaseBar');
  [cBox, pBar].forEach(el => {
    if (!el) return;
    el.classList.remove('applied-glow');
    void el.offsetWidth;
    el.classList.add('applied-glow');
  });

  const rect = (cBox || pBar)?.getBoundingClientRect();
  const originX = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
  const originY = rect ? rect.top + rect.height / 2 : window.innerHeight / 2;
  const colors = ['#e2ff00', '#9333ea', '#b946ff', '#22c55e', '#22d3ee', '#ffffff'];

  for (let i = 0; i < 28; i++) {
    const piece = document.createElement('div');
    piece.className = 'coupon-confetti-piece';
    const angle = (Math.PI * 2 * i) / 28 + (Math.random() - 0.5) * 0.3;
    const dist = 55 + Math.random() * 115;
    piece.style.left = `${originX}px`;
    piece.style.top = `${originY}px`;
    piece.style.background = colors[i % colors.length];
    piece.style.setProperty('--dx', `${Math.cos(angle) * dist}px`);
    piece.style.setProperty('--dy', `${Math.sin(angle) * dist - 20}px`);
    piece.style.setProperty('--rot', `${Math.round(Math.random() * 540 - 270)}deg`);
    document.body.appendChild(piece);
    setTimeout(() => piece.remove(), 950);
  }
}

function closeMobileMenu() {
  document.getElementById('hamburgerBtn').classList.remove('open');
  document.getElementById('mobileMenu').classList.remove('open');
}

function showToast(msg) {
  const el = document.getElementById('toastMsg');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
}

function startLiveCatalogSync() {
  if (!window.location.protocol.startsWith('http')) return;

  let lastSig = JSON.stringify({
    c: StoreEngine.getCategories(),
    p: StoreEngine.getProducts(),
    s: StoreEngine.getSettings()
  });

  const checkForUpdates = async () => {
    if (document.visibilityState === 'hidden') return;
    try {
      const res = await fetch('/api/products?v=' + Date.now(), { cache: 'no-store' });
      if (!res.ok) return;
      const fresh = await res.json();
      const nextSig = JSON.stringify({
        c: fresh.categories || [],
        p: fresh.products || [],
        s: fresh.settings || {}
      });

      if (nextSig !== lastSig) {
        lastSig = nextSig;
        StoreEngine.data = fresh;
        applyStoreSettings();
        renderCategories();
        renderProducts();

        if (document.getElementById('allProductsPageView')?.style.display !== 'none') {
          renderAllCategories();
          renderAllProductsGrid();
        }
        if (currentModalProduct && document.getElementById('productPageView')?.style.display !== 'none') {
          const updated = StoreEngine.getProductById(currentModalProduct.id);
          if (updated) {
            openProductModal(updated.id);
          } else {
            closeProductModal(true);
          }
        }
      }
    } catch {
      // ignore transient network errors
    }
  };

  setInterval(checkForUpdates, 10000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      checkForUpdates();
      recoverPendingMobilePayment();
    }
  });
  window.addEventListener('focus', () => {
    checkForUpdates();
    recoverPendingMobilePayment();
  });
}

function initAiBot() {
  const fab = document.getElementById('aiBotFab');
  const panel = document.getElementById('aiBotPanel');
  const closeBtn = document.getElementById('aiBotCloseBtn');
  const form = document.getElementById('aiBotForm');
  const input = document.getElementById('aiBotInput');
  const msgs = document.getElementById('aiBotMessages');
  if (!fab || !panel || !msgs) return;

  const appendMsg = (html, role) => {
    const div = document.createElement('div');
    div.className = `ai-msg ${role}`;
    div.innerHTML = html;
    msgs.appendChild(div);
    msgs.scrollTop = msgs.scrollHeight;
    div.querySelectorAll('[data-open-prod]').forEach(btn => {
      btn.addEventListener('click', () => {
        panel.classList.remove('open');
        openProductModal(btn.dataset.openProd);
      });
    });
    div.querySelectorAll('[data-open-hire]').forEach(btn => {
      btn.addEventListener('click', () => {
        panel.classList.remove('open');
        document.getElementById('hireCallModal')?.classList.add('active');
      });
    });
  };

  // Welcome greeting
  appendMsg(
    `Namaste! 👋 Main <strong>Idea Lelo AI</strong> hoon.<br>Aap mujhse <strong>Hindi, Hinglish ya English</strong> mein kisi bhi digital pack, pricing, free drops, payment ya 1:1 call ke baare mein pooch sakte hain!`,
    'bot'
  );

  const generateReply = (rawQuery) => {
    const q = rawQuery.trim().toLowerCase();
    const isHindi = /\b(kya|kaise|kitne|kitna|batao|dikhao|chahiye|hai|hain|bhai|karna|milega|kaha|kab|free me|paise|paisa|nahi|nhi|hoga)\b/.test(q) || /[\u0900-\u097F]/.test(rawQuery);
    const products = StoreEngine.getProducts();
    const categories = StoreEngine.getCategories();

    const formatProdCards = (list) => list.slice(0, 4).map(p => {
      const price = Number(p.salePrice) || 0;
      const badge = price <= 0 ? 'FREE' : `₹${price}`;
      return `
        <div class="ai-prod-mini">
          <div style="min-width:0;">
            <strong style="display:block;font-size:0.8rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(p.title)}</strong>
            <span style="font-size:0.7rem;color:var(--muted);">${escapeHtml(p.category || '')} • <strong style="color:var(--lemon);">${badge}</strong></span>
          </div>
          <button type="button" class="btn-primary btn-sm" style="padding:0.32rem 0.65rem;font-size:0.68rem;" data-open-prod="${escapeAttr(p.id)}">Open →</button>
        </div>
      `;
    }).join('');

    // 1. 1:1 Call / Hire / Project inquiry
    if (/(1:1|call|meet|hire|project|contact|talk|baat|consult)/.test(q)) {
      return isHindi
        ? `Aap seedha <strong>1:1 Call ya Project</strong> book kar sakte hain! Neeche button par click karke apna Name, Mobile No. aur topic daalein — seedha Gmail draft khul jaayega:<div style="margin-top:0.5rem;"><button type="button" class="btn-primary btn-sm" data-open-hire="1">Book 1:1 Call Now ↗</button></div>`
        : `You can book a <strong>1:1 Strategy Call or Project</strong> directly! Click below to enter your Name, Mobile & topic:<div style="margin-top:0.5rem;"><button type="button" class="btn-primary btn-sm" data-open-hire="1">Book 1:1 Call Now ↗</button></div>`;
    }

    // 2. Payment / Razorpay / UPI FAQ
    if (/(pay|payment|razorpay|upi|gpay|phonepe|card|buy|kharid)/.test(q)) {
      return isHindi
        ? `Payment karna bahut easy hai:<br>1. Apna pasandida pack open karein aur <strong>Pay via Razorpay</strong> dabayein.<br>2. Apna <strong>Name & Email</strong> daalein.<br>3. <strong>GPay, PhonePe, UPI ya Card</strong> se pay karein — turant download buttons unlock honge aur aapke Email Inbox par bhi lifetime link aa jaayega!`
        : `Paying is super simple:<br>1. Open any pack and click <strong>Pay via Razorpay</strong>.<br>2. Enter your <strong>Name & Email</strong>.<br>3. Complete payment via <strong>UPI, GPay, PhonePe or Card</strong> — download links unlock instantly on screen and are also emailed to you!`;
    }

    // 3. Email / Download / Spam / Lifetime Access FAQ
    if (/(email|mail|gmail|inbox|spam|download|link|lifetime)/.test(q) && !/(free)/.test(q)) {
      return isHindi
        ? `Payment ya Free claim ke baad saare download links turant screen par unlock hote hain aur aapke <strong>Gmail par receipt</strong> bhi jaati hai. Agar kabhi email na dikhe toh Promotions/Spam folder ek baar check kar lein ya footer se <strong>Gmail Support</strong> par message karein.`
        : `Right after payment or free claim, all download links unlock on screen and are emailed to your Gmail for lifetime access. If you don't see it, check Promotions/Spam or reach out via <strong>Gmail Support</strong> in the footer.`;
    }

    // 4. Free Drops inquiry
    if (/(free|muft|0 rs|₹0|zero)/.test(q)) {
      const freeList = products.filter(p => (Number(p.salePrice) || 0) <= 0);
      if (freeList.length === 0) {
        return isHindi
          ? `Abhi koi Free Drop live nahi hai, par naye drops roz add hote hain! Saare packs dekhne ke liye "All Packs" try karein.`
          : `There are no ₹0 Free Drops live right now, check back soon or browse our paid packs!`;
      }
      return (isHindi ? `Yeh rahe humare <strong>Free Drops (₹0)</strong> — bas Name & Email daal kar unlock karein:` : `Here are our <strong>Free Drops (₹0)</strong> — enter Name & Email to unlock:`) + formatProdCards(freeList);
    }

    // 5. All products / catalog / categories
    if (/(all|sab|sabhi|list|catalog|show|dikhao|pack|packs|product|products|category|categories)/.test(q) && q.split(/\s+/).length <= 4) {
      if (products.length === 0) {
        return isHindi
          ? `Abhi store mein naye digital packs upload ho rahe hain! Categories: ${escapeHtml(categories.join(', '))}.`
          : `New digital packs are being added right now! Categories: ${escapeHtml(categories.join(', '))}.`;
      }
      return (isHindi ? `Hamare store mein abhi <strong>${products.length} digital packs</strong> available hain:` : `We currently have <strong>${products.length} digital packs</strong> available:`) + formatProdCards(products);
    }

    // 6. Smart product keyword match
    const words = q.split(/\s+/).filter(w => w.length > 2 && !['pack', 'product', 'kya', 'hai', 'price', 'rate', 'batao', 'about', 'tell', 'show', 'want', 'need'].includes(w));
    const matched = products.filter(p => {
      const hay = `${p.title} ${p.category} ${p.description} ${(p.features || []).join(' ')}`.toLowerCase();
      return words.some(w => hay.includes(w));
    });

    if (matched.length > 0) {
      return (isHindi ? `Mujhe aapke search se related yeh packs mile:` : `Here are the packs matching your query:`) + formatProdCards(matched);
    }

    // 7. Greeting / fallback
    if (/(hi|hello|hey|namaste|hii|helo)/.test(q)) {
      return isHindi
        ? `Hello! 😊 Aap kisi pack ka naam, price, free drops, ya payment ke baare mein pooch sakte hain.`
        : `Hello! 😊 Ask me about any digital pack, pricing, free drops, Razorpay payment, or booking a 1:1 call!`;
    }

    return isHindi
      ? `Main aapki help karne ke liye ready hoon! Aap pooch sakte hain:<br>• Kisi pack ke baare mein (jaise <em>"Thumbnail pack"</em>)<br>• <em>"Free drops dikhao"</em><br>• <em>"Payment kaise kare?"</em><br>• <em>"1:1 call book karna hai"</em>`
      : `I'm here to help! You can ask me about:<br>• Any digital pack (e.g. <em>"Show all products"</em>)<br>• <em>"Free drops"</em><br>• <em>"How to pay?"</em><br>• <em>"Book a 1:1 call"</em>`;
  };

  const handleSend = (text) => {
    const clean = text.trim();
    if (!clean) return;
    appendMsg(escapeHtml(clean), 'user');
    setTimeout(() => {
      appendMsg(generateReply(clean), 'bot');
    }, 220);
  };

  fab.addEventListener('click', () => {
    panel.classList.toggle('open');
    if (panel.classList.contains('open')) {
      setTimeout(() => input.focus(), 150);
    }
  });
  closeBtn?.addEventListener('click', () => panel.classList.remove('open'));

  document.querySelectorAll('#aiBotChips .ai-chip').forEach(chip => {
    chip.addEventListener('click', () => handleSend(chip.dataset.q || chip.textContent));
  });

  input?.addEventListener('focus', () => {
    setTimeout(() => { msgs.scrollTop = msgs.scrollHeight; }, 250);
  });

  form?.addEventListener('submit', e => {
    e.preventDefault();
    const val = input.value;
    input.value = '';
    handleSend(val);
  });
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
