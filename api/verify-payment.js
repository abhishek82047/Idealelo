import crypto from 'crypto';
import nodemailer from 'nodemailer';
import { loadCatalog } from './_catalog.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const {
      productId,
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      buyerName,
      buyerEmail
    } = req.body || {};

    if (!productId || !razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return res.status(400).json({ error: 'Missing Razorpay payment verification fields' });
    }

    const keyId = (process.env.RAZORPAY_KEY_ID || '').trim();
    const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
    if (!keySecret) {
      return res.status(500).json({ error: 'Server RAZORPAY_KEY_SECRET not configured' });
    }

    // 1. Verify HMAC-SHA256 signature from Razorpay
    const expectedSignature = crypto
      .createHmac('sha256', keySecret)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest('hex');

    let isVerified = (expectedSignature === razorpay_signature);

    // 2. Fallback: verify directly with Razorpay Payments API if HMAC didn't match
    if (!isVerified && keyId) {
      try {
        const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
        const payRes = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(razorpay_payment_id)}`, {
          headers: { 'Authorization': `Basic ${auth}` }
        });
        if (payRes.ok) {
          const payData = await payRes.json();
          if (
            (payData.status === 'captured' || payData.status === 'authorized') &&
            payData.order_id === razorpay_order_id
          ) {
            isVerified = true;
          }
        }
      } catch (apiErr) {
        console.warn('Razorpay direct payment check failed:', apiErr.message);
      }
    }

    if (!isVerified) {
      return res.status(403).json({ error: 'Invalid payment signature. Verification failed.' });
    }

    // Signature valid -> fetch real download links from live catalog
    const data = await loadCatalog();
    const product = (data.products || []).find(p => p.id === productId);

    if (!product) {
      return res.status(404).json({ error: 'Product not found' });
    }

    const links = Array.isArray(product.downloadLinks) && product.downloadLinks.length > 0
      ? product.downloadLinks.filter(l => l && l.url)
      : (product.downloadUrl ? [{ label: 'Download Now', url: product.downloadUrl }] : []);

    // Send lifetime download email via Gmail SMTP if configured
    let emailSent = false;
    const gmailUser = process.env.GMAIL_USER;
    const gmailPass = process.env.GMAIL_APP_PASSWORD;

    if (gmailUser && gmailPass && buyerEmail) {
      try {
        const transporter = nodemailer.createTransport({
          service: 'gmail',
          auth: {
            user: gmailUser,
            pass: gmailPass
          }
        });

        const safeName = (buyerName || 'Creator').trim();
        const storeName = data.settings?.storeName || 'Idea Lelo Store';
        const linksHtml = links.map((l, i) => `
          <div style="margin:10px 0;">
            <a href="${l.url}" target="_blank" style="display:inline-block;background:#9333ea;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:700;font-size:14px;">
              ${l.label || `Download Link ${i + 1}`} ↗
            </a>
          </div>
        `).join('');

        await transporter.sendMail({
          from: `"${storeName}" <${gmailUser}>`,
          to: buyerEmail,
          subject: `Your Download is Ready: ${product.title} (${storeName})`,
          html: `
            <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;background:#0d081d;color:#f5f3ff;padding:28px;border-radius:14px;border:1px solid #9333ea;">
              <h2 style="margin:0 0 8px;color:#e2ff00;">Thank You, ${safeName}! 🎉</h2>
              <p style="color:#b8b0d0;font-size:14px;line-height:1.6;">
                Your payment for <strong style="color:#ffffff;">${product.title}</strong> is confirmed. Keep this email for lifetime access — you can download your files anytime using the links below:
              </p>
              <div style="margin:20px 0;padding:16px;background:#150e2b;border-radius:10px;">
                ${linksHtml}
              </div>
              <p style="font-size:12px;color:#b8b0d0;">
                Payment ID: <strong>${razorpay_payment_id}</strong><br>
                Sent by ${storeName} (@idea.lelo)
              </p>
            </div>
          `
        });
        emailSent = true;
      } catch (mailErr) {
        console.error('Gmail delivery failed:', mailErr.message);
      }
    }

    return res.status(200).json({
      verified: true,
      paymentId: razorpay_payment_id,
      downloadLinks: links,
      emailSent
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
