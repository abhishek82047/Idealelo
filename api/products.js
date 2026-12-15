import { loadCatalog, isProductLive } from './_catalog.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const data = await loadCatalog();

    const expectedPass = process.env.ADMIN_PASSCODE || data.settings?.adminPasscode || 'admin123';
    const providedPass = req.headers['x-admin-passcode'] || '';
    const isAdmin = providedPass && providedPass === expectedPass;

    const settings = { ...(data.settings || {}) };
    if (process.env.RAZORPAY_KEY_ID) {
      settings.razorpayKeyId = process.env.RAZORPAY_KEY_ID;
    }
    if (process.env.GMAIL_USER) {
      settings.contactEmail = process.env.GMAIL_USER;
    }

    if (isAdmin) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json({
        settings,
        categories: data.categories || [],
        products: data.products || [],
        coupons: data.coupons || []
      });
    }

    const sanitizedProducts = (data.products || [])
      .filter(p => isProductLive(p))
      .map(p => {
      const links = Array.isArray(p.downloadLinks) && p.downloadLinks.length > 0
        ? p.downloadLinks
        : (p.downloadUrl ? [{ label: 'Download Now', url: p.downloadUrl }] : []);

      // Strip actual download URLs from public catalog (unlocked via /api/verify-payment, /api/free-claim, or ?access= token)
      const sanitized = { ...p };
      delete sanitized.downloadUrl;
      sanitized.downloadLinks = links.map((l, i) => ({
        label: l.label || `Download Link ${i + 1}`
      }));
      sanitized.linkCount = links.length;
      return sanitized;
    });

    delete settings.adminPasscode;

    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      settings,
      categories: data.categories || [],
      products: sanitizedProducts
    });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to load catalog: ' + err.message });
  }
}
