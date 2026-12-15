import { loadCatalog, appendOrder, createAccessToken, sendCleanAccessEmail, validateCoupon, isProductLive } from './_catalog.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { productId, buyerName, buyerEmail, couponCode } = req.body || {};
    if (!productId || !buyerName || !buyerEmail) {
      return res.status(400).json({ error: 'Name and email are required.' });
    }

    const data = await loadCatalog();
    const product = (data.products || []).find(p => p.id === productId);
    if (!product || !isProductLive(product)) {
      return res.status(404).json({ error: 'Product not found or not live yet' });
    }

    let finalPrice = Number(product.salePrice) || 0;
    if (finalPrice > 0) {
      if (!couponCode) {
        return res.status(403).json({ error: 'This is a paid product.' });
      }
      const check = validateCoupon(data, couponCode, finalPrice, product.id);
      if (!check.valid || check.finalPrice > 0) {
        return res.status(403).json({ error: check.error || 'Coupon does not cover full price.' });
      }
      finalPrice = 0;
    }

    const links = Array.isArray(product.downloadLinks) && product.downloadLinks.length > 0
      ? product.downloadLinks.filter(l => l && l.url)
      : (product.downloadUrl ? [{ label: 'Download Now', url: product.downloadUrl }] : []);

    const claimId = 'FREE_' + Date.now();
    const host = req.headers.host ? `https://${req.headers.host}` : 'https://idealelo.vercel.app';

    const emailSent = await sendCleanAccessEmail({
      buyerName,
      buyerEmail,
      product,
      paymentId: claimId,
      siteOrigin: host
    });

    await appendOrder({
      paymentId: claimId,
      orderId: 'FREE_DROP',
      productId: product.id,
      productTitle: product.title,
      amount: 0,
      buyerName: buyerName.trim(),
      buyerEmail: buyerEmail.trim(),
      emailSent,
      createdAt: new Date().toISOString()
    });

    return res.status(200).json({
      unlocked: true,
      paymentId: claimId,
      accessToken: createAccessToken(product.id),
      downloadLinks: links,
      emailSent
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
