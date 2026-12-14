import { loadCatalog, validateCoupon } from './_catalog.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { productId, code } = req.body || {};
    if (!productId || !code) {
      return res.status(400).json({ error: 'Product ID and coupon code are required.' });
    }

    const catalog = await loadCatalog();
    const product = (catalog.products || []).find(p => p.id === productId);
    if (!product) {
      return res.status(404).json({ error: 'Product not found.' });
    }

    const salePrice = Number(product.salePrice) || 0;
    if (salePrice <= 0) {
      return res.status(400).json({ error: 'This product is already free!' });
    }

    const result = validateCoupon(catalog, code, salePrice, product.id);
    if (!result.valid) {
      return res.status(400).json({ valid: false, error: result.error });
    }

    return res.status(200).json(result);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
