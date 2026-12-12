import crypto from 'crypto';
import nodemailer from 'nodemailer';
import { loadCatalog, appendOrder } from './_catalog.js';

// Reuse pooled SMTP connection across warm invocations for faster delivery
let cachedTransporter = null;
function getTransporter(gmailUser, gmailPass) {
  if (!cachedTransporter) {
    cachedTransporter = nodemailer.createTransport({
      service: 'gmail',
      pool: true,
      maxConnections: 3,
      auth: {
        user: gmailUser,
        pass: gmailPass
      }
    });
  }
  return cachedTransporter;
}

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

    // 1. Instant HMAC-SHA256 check (<1ms) + load catalog in parallel
    const expectedSignature = crypto
      .createHmac('sha256', keySecret)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest('hex');

    let isVerified = (expectedSignature === razorpay_signature);

    const catalogPromise = loadCatalog();

    // 2. Direct Razorpay API fallback only if HMAC didn't match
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

    const data = await catalogPromise;
    const product = (data.products || []).find(p => p.id === productId);

    if (!product) {
      return res.status(404).json({ error: 'Product not found' });
    }

    const links = Array.isArray(product.downloadLinks) && product.downloadLinks.length > 0
      ? product.downloadLinks.filter(l => l && l.url)
      : (product.downloadUrl ? [{ label: 'Download Now', url: product.downloadUrl }] : []);

    // 3. Send clean, inbox-friendly transactional receipt email (with plain-text + clean HTML)
    let emailSent = false;
    const gmailUser = (process.env.GMAIL_USER || '').trim();
    const gmailPass = (process.env.GMAIL_APP_PASSWORD || '').trim();

    if (gmailUser && gmailPass && buyerEmail) {
      try {
        const transporter = getTransporter(gmailUser, gmailPass);
        const safeName = (buyerName || 'there').trim();
        const storeName = (data.settings?.storeName || 'Idea Lelo Store').trim();

        const plainLinks = links.map((l, i) => `${i + 1}. ${l.label || `Download Link ${i + 1}`}: ${l.url}`).join('\n');
        const textBody = [
          `Hi ${safeName},`,
          ``,
          `Thanks for purchasing "${product.title}" from ${storeName}.`,
          `Payment ID: ${razorpay_payment_id}`,
          ``,
          `Here are your download links:`,
          plainLinks,
          ``,
          `You can keep this email to access your files anytime.`,
          `Just reply to this email if you need any help.`,
          ``,
          `Best,`,
          `${storeName}`
        ].join('\n');

        const linksHtml = links.map((l, i) => `
          <div style="margin:10px 0;">
            <a href="${l.url}" target="_blank" style="display:inline-block;background-color:#7c3aed;color:#ffffff;text-decoration:none;padding:11px 20px;border-radius:8px;font-weight:600;font-size:14px;">
              ${l.label || `Download Link ${i + 1}`} ↗
            </a>
          </div>
        `).join('');

        await transporter.sendMail({
          from: `"${storeName}" <${gmailUser}>`,
          replyTo: gmailUser,
          to: buyerEmail,
          subject: `Your ${product.title} download links`,
          text: textBody,
          html: `
            <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;max-width:540px;margin:0 auto;color:#1f2937;font-size:15px;line-height:1.6;">
              <p>Hi ${safeName},</p>
              <p>Thanks for getting <strong>${product.title}</strong> from ${storeName}. Your payment (ID: <strong>${razorpay_payment_id}</strong>) is confirmed.</p>
              <p style="margin-bottom:6px;"><strong>Your Download Links (Lifetime Access):</strong></p>
              <div style="margin:12px 0 18px;">
                ${linksHtml}
              </div>
              <p style="font-size:13px;color:#4b5563;">You can keep this email to download your files anytime. Just reply to this email if you need any help.</p>
              <p style="margin-top:18px;">Best,<br><strong>${storeName}</strong></p>
            </div>
          `
        });
        emailSent = true;
      } catch (mailErr) {
        console.error('Gmail delivery failed:', mailErr.message);
      }
    }

    // 4. Persist order record to data/orders.json
    await appendOrder({
      paymentId: razorpay_payment_id,
      orderId: razorpay_order_id,
      productId: product.id,
      productTitle: product.title,
      amount: Number(product.salePrice) || 0,
      buyerName: (buyerName || 'Customer').trim(),
      buyerEmail: (buyerEmail || '').trim(),
      emailSent,
      createdAt: new Date().toISOString()
    });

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
