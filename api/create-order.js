import { loadCatalog, validateCoupon, isProductLive } from './_catalog.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { productId, couponCode } = req.body || {};
    if (!productId) {
      return res.status(400).json({ error: 'Missing productId' });
    }

    const data = await loadCatalog();
    const product = (data.products || []).find(p => p.id === productId);

    if (!product || !isProductLive(product)) {
      return res.status(404).json({ error: 'Product not found or not live yet' });
    }

    let finalPrice = Number(product.salePrice) || 0;
    if (finalPrice <= 0) {
      return res.status(400).json({ error: 'This product is free, no payment required.' });
    }

    if (couponCode) {
      const check = validateCoupon(data, couponCode, finalPrice, product.id);
      if (!check.valid) {
        return res.status(400).json({ error: check.error });
      }
      finalPrice = check.finalPrice;
      if (finalPrice <= 0) {
        return res.status(400).json({ error: '100% discount coupon applied — use free claim.' });
      }
    }

    const keyId = (process.env.RAZORPAY_KEY_ID || data.settings?.razorpayKeyId || '').trim();
    const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();

    if (!keyId || !keySecret) {
      return res.status(500).json({
        error: 'Server Razorpay keys not configured. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in Vercel Environment Variables.'
      });
    }

    const amountPaise = Math.round(finalPrice * 100);
    const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');

    const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        'Authorization': `Basic ${auth}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        amount: amountPaise,
        currency: data.settings?.currency || 'INR',
        receipt: `rcpt_${productId.slice(0, 20)}_${Date.now()}`,
        notes: {
          productId: product.id,
          productTitle: product.title
        }
      })
    });

    const order = await rzpRes.json();
    if (!rzpRes.ok) {
      return res.status(rzpRes.status).json({ error: order.error?.description || 'Failed to create Razorpay order' });
    }

    return res.status(200).json({
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      keyId
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
