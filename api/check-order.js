import { loadCatalog, appendOrder, createAccessToken, sendCleanAccessEmail } from './_catalog.js';

/**
 * Checks Razorpay directly for captured payments on a pending orderId.
 * Recovers mobile UPI (GPay/PhonePe/Paytm) payments if the browser tab
 * was suspended or redirected during app switching.
 */
export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { orderId, productId, buyerName, buyerEmail } = req.body || {};
    if (!orderId || !productId) {
      return res.status(400).json({ error: 'Missing orderId or productId' });
    }

    const keyId = (process.env.RAZORPAY_KEY_ID || '').trim();
    const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
    if (!keyId || !keySecret) {
      return res.status(500).json({ error: 'Razorpay keys not configured' });
    }

    const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
    const rzpRes = await fetch(`https://api.razorpay.com/v1/orders/${encodeURIComponent(orderId)}/payments`, {
      headers: { 'Authorization': `Basic ${auth}` }
    });

    if (!rzpRes.ok) {
      return res.status(200).json({ paid: false });
    }

    const rzpData = await rzpRes.json();
    const captured = (rzpData.items || []).find(
      item => item.status === 'captured' || item.status === 'authorized'
    );

    if (!captured) {
      return res.status(200).json({ paid: false });
    }

    const data = await loadCatalog();
    const product = (data.products || []).find(p => p.id === productId);
    if (!product) {
      return res.status(404).json({ error: 'Product not found' });
    }

    const links = Array.isArray(product.downloadLinks) && product.downloadLinks.length > 0
      ? product.downloadLinks.filter(l => l && l.url)
      : (product.downloadUrl ? [{ label: 'Download Now', url: product.downloadUrl }] : []);

    const emailSent = await sendCleanAccessEmail({
      buyerName,
      buyerEmail,
      product,
      paymentId: captured.id
    });

    await appendOrder({
      paymentId: captured.id,
      orderId,
      productId: product.id,
      productTitle: product.title,
      amount: Number(product.salePrice) || 0,
      buyerName: (buyerName || 'Customer').trim(),
      buyerEmail: (buyerEmail || '').trim(),
      emailSent,
      createdAt: new Date().toISOString()
    });

    return res.status(200).json({
      paid: true,
      paymentId: captured.id,
      accessToken: createAccessToken(product.id),
      downloadLinks: links,
      emailSent
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
