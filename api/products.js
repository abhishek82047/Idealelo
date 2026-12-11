import fs from 'fs';
import path from 'path';

export default function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const filePath = path.join(process.cwd(), 'data', 'products.json');
    const raw = fs.readFileSync(filePath, 'utf-8');
    const data = JSON.parse(raw);

    // Strip actual download URLs from paid products so they are NEVER exposed in browser
    const sanitizedProducts = (data.products || []).map(p => {
      const price = Number(p.salePrice) || 0;
      const links = Array.isArray(p.downloadLinks) && p.downloadLinks.length > 0
        ? p.downloadLinks
        : (p.downloadUrl ? [{ label: 'Download Now', url: p.downloadUrl }] : []);

      if (price <= 0) {
        // Free product: safe to return links
        return {
          ...p,
          downloadLinks: links,
          linkCount: links.length
        };
      }

      // Paid product: hide URLs, only expose count & labels
      const sanitized = { ...p };
      delete sanitized.downloadUrl;
      sanitized.downloadLinks = links.map((l, i) => ({
        label: l.label || `Download Link ${i + 1}`
      }));
      sanitized.linkCount = links.length;
      return sanitized;
    });

    const settings = { ...(data.settings || {}) };
    // Prefer Vercel Environment Variable for Razorpay Key ID
    if (process.env.RAZORPAY_KEY_ID) {
      settings.razorpayKeyId = process.env.RAZORPAY_KEY_ID;
    }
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
