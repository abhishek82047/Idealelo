/**
 * Idea Lelo Store — Data & Persistence Layer
 * Works seamlessly on GitHub Pages (static data/products.json) + LocalStorage overrides
 * + Optional one-click GitHub REST API publish for live updates from Admin Panel.
 */

const UNLOCKED_KEY = 'idealelo_unlocked_products_v1';

const StoreEngine = {
  data: null,

  async init(adminPasscode = '') {
    // Always fetch live data from server (/api/products); fallback to data/products.json offline
    const headers = adminPasscode ? { 'x-admin-passcode': adminPasscode } : {};
    const endpoints = window.location.protocol.startsWith('http')
      ? ['/api/products?v=' + Date.now(), 'data/products.json?v=' + Date.now()]
      : ['data/products.json?v=' + Date.now()];

    for (const url of endpoints) {
      try {
        const res = await fetch(url, { headers, cache: 'no-store' });
        if (res.ok) {
          this.data = await res.json();
          return this.data;
        }
      } catch (err) {
        // try next endpoint
      }
    }

    this.data = {
      settings: {
        storeName: 'IDEA LELO STORE',
        storeTagline: 'SMART BUSINESS & MARKETING IDEAS • @IDEA.LELO',
        razorpayKeyId: '',
        currency: 'INR',
        supportWhatsapp: ''
      },
      categories: ['Business Ideas', 'Marketing Playbooks', 'Reel Templates', 'Digital Toolkits'],
      products: []
    };
    return this.data;
  },

  async resetToRepoJson(adminPasscode = '') {
    return await this.init(adminPasscode);
  },

  saveLocal() {
    // Live-server mode: no localStorage catalog caching
  },

  _syncQueue: Promise.resolve(),

  syncToServer(adminPasscode) {
    if (!window.location.protocol.startsWith('http') || !adminPasscode) {
      return Promise.resolve({ synced: false, error: 'Live server required to save.' });
    }
    this._syncQueue = this._syncQueue.then(async () => {
      try {
        const res = await fetch('/api/save-catalog', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-admin-passcode': adminPasscode
          },
          body: JSON.stringify(this.data)
        });
        const result = await res.json().catch(() => ({}));
        if (!res.ok) {
          return { synced: false, error: result.error || `Server HTTP ${res.status}` };
        }
        return result;
      } catch (err) {
        return { synced: false, error: err.message };
      }
    });
    return this._syncQueue;
  },

  getSettings() {
    return this.data?.settings || {};
  },

  updateSettings(newSettings) {
    this.data.settings = { ...this.data.settings, ...newSettings };
    this.saveLocal();
  },

  getCategories() {
    return this.data?.categories || [];
  },

  addCategory(name) {
    const clean = (name || '').trim();
    if (!clean) return false;
    if (!this.data.categories.some(c => c.toLowerCase() === clean.toLowerCase())) {
      this.data.categories.push(clean);
      this.saveLocal();
      return true;
    }
    return false;
  },

  deleteCategory(name) {
    this.data.categories = this.data.categories.filter(c => c !== name);
    this.saveLocal();
  },

  getProducts() {
    return this.data?.products || [];
  },

  getProductById(id) {
    return this.getProducts().find(p => p.id === id) || null;
  },

  upsertProduct(product) {
    const idx = this.data.products.findIndex(p => p.id === product.id);
    if (idx >= 0) {
      this.data.products[idx] = { ...this.data.products[idx], ...product };
    } else {
      this.data.products.unshift({
        ...product,
        createdAt: new Date().toISOString()
      });
    }
    this.saveLocal();
  },

  deleteProduct(id) {
    this.data.products = this.data.products.filter(p => p.id !== id);
    this.saveLocal();
  },

  getCoupons() {
    if (!Array.isArray(this.data?.coupons)) {
      if (this.data) this.data.coupons = [];
    }
    return this.data?.coupons || [];
  },

  upsertCoupon(coupon) {
    if (!Array.isArray(this.data.coupons)) this.data.coupons = [];
    const code = String(coupon.code || '').trim().toUpperCase();
    const idx = this.data.coupons.findIndex(c => String(c.code || '').toUpperCase() === code);
    if (idx >= 0) {
      this.data.coupons[idx] = { ...this.data.coupons[idx], ...coupon, code };
    } else {
      this.data.coupons.unshift({ ...coupon, code, createdAt: new Date().toISOString() });
    }
    this.saveLocal();
  },

  deleteCoupon(code) {
    if (!Array.isArray(this.data.coupons)) return;
    const upper = String(code || '').toUpperCase();
    this.data.coupons = this.data.coupons.filter(c => String(c.code || '').toUpperCase() !== upper);
    this.saveLocal();
  },

  generateRedeemCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const seg = () => Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
    return `${seg()}-${seg()}-${seg()}`;
  },

  slugify(text) {
    return (text || 'product')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') + '-' + Math.random().toString(36).slice(2, 6);
  },

  calcDiscountPercent(mrp, salePrice) {
    const m = Number(mrp) || 0;
    const s = Number(salePrice) || 0;
    if (m <= 0 || s >= m) return 0;
    return Math.round(((m - s) / m) * 100);
  },

  getContrastColor(hex) {
    if (!hex || !hex.startsWith('#')) return '#ffffff';
    let c = hex.substring(1);
    if (c.length === 3) c = c.split('').map(x => x + x).join('');
    const r = parseInt(c.substr(0, 2), 16);
    const g = parseInt(c.substr(2, 2), 16);
    const b = parseInt(c.substr(4, 2), 16);
    const yiq = ((r * 299) + (g * 587) + (b * 114)) / 1000;
    return yiq >= 155 ? '#04040a' : '#ffffff';
  },

  // Track unlocked/purchased products & verified download links in browser
  getUnlockedMap() {
    try {
      const raw = JSON.parse(localStorage.getItem(UNLOCKED_KEY) || '{}');
      // Migrate legacy array format if present
      if (Array.isArray(raw)) {
        const map = {};
        raw.forEach(id => { map[id] = []; });
        return map;
      }
      return raw && typeof raw === 'object' ? raw : {};
    } catch {
      return {};
    }
  },

  markUnlocked(productId, verifiedLinks = null) {
    const map = this.getUnlockedMap();
    map[productId] = Array.isArray(verifiedLinks) ? verifiedLinks : (map[productId] || []);
    localStorage.setItem(UNLOCKED_KEY, JSON.stringify(map));
  },

  isUnlocked(productId) {
    const map = this.getUnlockedMap();
    return Object.prototype.hasOwnProperty.call(map, productId);
  },

  getUnlockedLinks(productId) {
    const map = this.getUnlockedMap();
    return Array.isArray(map[productId]) ? map[productId] : [];
  },

  // Direct Product Link helper (#product=ID)
  getProductShareUrl(productId) {
    const base = window.location.href
      .split('#')[0]
      .split('?')[0]
      .replace(/admin31(\/index\.html|\.html|\/)?$/, 'index.html');
    return `${base}#product=${encodeURIComponent(productId)}`;
  },

  getRequestedProductIdFromUrl() {
    const hash = window.location.hash || '';
    if (hash.startsWith('#product=')) {
      return decodeURIComponent(hash.replace('#product=', ''));
    }
    const params = new URLSearchParams(window.location.search);
    return params.get('product');
  },

  // Export JSON for manual GitHub commit
  exportJsonDownload() {
    const blob = new Blob([JSON.stringify(this.data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'products.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  // GitHub API Direct Publish (commits data/products.json directly to user's GitHub repo)
  getGithubConfig() {
    try {
      return JSON.parse(localStorage.getItem(GITHUB_CFG_KEY) || '{}');
    } catch {
      return {};
    }
  },

  saveGithubConfig(cfg) {
    localStorage.setItem(GITHUB_CFG_KEY, JSON.stringify(cfg));
  },

  async publishToGithub({ owner, repo, branch = 'main', token }) {
    const path = 'data/products.json';
    const apiUrl = `https://api.github.com/repos/${owner}/${repo}/contents/${path}`;
    const headers = {
      'Authorization': `Bearer ${token}`,
      'Accept': 'application/vnd.github+json',
      'Content-Type': 'application/json'
    };

    // 1. Get existing file SHA if it exists
    let sha = undefined;
    const getRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(branch)}`, { headers });
    if (getRes.ok) {
      const existing = await getRes.json();
      sha = existing.sha;
    }

    // 2. Encode UTF-8 JSON to base64
    const jsonStr = JSON.stringify(this.data, null, 2);
    const contentBase64 = btoa(unescape(encodeURIComponent(jsonStr)));

    const putRes = await fetch(apiUrl, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        message: 'Update store catalog via Idea Lelo Admin Panel',
        content: contentBase64,
        branch,
        ...(sha ? { sha } : {})
      })
    });

    if (!putRes.ok) {
      const errBody = await putRes.json().catch(() => ({}));
      throw new Error(errBody.message || `GitHub API error (${putRes.status})`);
    }
    localStorage.removeItem(DIRTY_KEY);
    return await putRes.json();
  }
};
