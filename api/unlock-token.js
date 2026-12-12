import { loadCatalog, verifyAccessToken } from './_catalog.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { productId, accessToken } = req.body || {};
    if (!verifyAccessToken(productId, accessToken)) {
      return res.status(403).json({ error: 'Invalid or expired access link.' });
    }

    const data = await loadCatalog();
    const product = (data.products || []).find(p => p.id === productId);
    if (!product) {
      return res.status(404).json({ error: 'Product not found' });
    }

    const links = Array.isArray(product.downloadLinks) && product.downloadLinks.length > 0
      ? product.downloadLinks.filter(l => l && l.url)
      : (product.downloadUrl ? [{ label: 'Download Now', url: product.downloadUrl }] : []);

    return res.status(200).json({
      unlocked: true,
      downloadLinks: links
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
