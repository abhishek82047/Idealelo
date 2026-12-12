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
        const safeName = (buyerName || 'Customer').trim();
        const storeName = (data.settings?.storeName || 'Idea Lelo Store').trim();
        const shortRef = razorpay_payment_id.slice(-6).toUpperCase();

        const plainLinks = links.map((l, i) => `${i + 1}. ${l.label || 'Download'}: ${l.url}`).join('\n');
        const textBody = [
          `Hi ${safeName},`,
          ``,
          `Thank you for your purchase from ${storeName}!`,
          `Your payment (ID: ${razorpay_payment_id}) for "${product.title}" has been confirmed.`,
          ``,
          `Your Lifetime Download Links:`,
          plainLinks,
          ``,
          `You can keep this email to access your files anytime.`,
          ``,
          `Regards,`,
          `${storeName}`,
          `${gmailUser}`
        ].join('\n');

        const linksHtml = links.map((l, i) => `
          <tr>
            <td style="padding:8px 0;">
              <a href="${l.url}" target="_blank" style="display:inline-block;background-color:#6d28d9;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:6px;font-weight:600;font-size:14px;">
                ${l.label || `Download File ${i + 1}`}
              </a>
              <div style="font-size:12px;color:#6b7280;margin-top:4px;word-break:break-all;">${l.url}</div>
            </td>
          </tr>
        `).join('');

        await transporter.sendMail({
          from: `"${storeName}" <${gmailUser}>`,
          replyTo: gmailUser,
          to: buyerEmail,
          subject: `Order Confirmed: ${product.title} (Receipt #${shortRef})`,
          text: textBody,
          html: `
            <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;max-width:560px;margin:0 auto;background:#ffffff;color:#111827;padding:24px;border:1px solid #e5e7eb;border-radius:10px;">
              <h2 style="margin:0 0 8px;font-size:20px;color:#111827;">Payment Receipt &amp; Download Access</h2>
              <p style="margin:0 0 16px;font-size:14px;color:#4b5563;line-height:1.6;">
                Hi ${safeName}, thank you for your purchase on <strong>${storeName}</strong>. Your order is confirmed and your files are ready below.
              </p>

              <table style="width:100%;border-collapse:collapse;background:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;margin-bottom:18px;">
                <tr>
                  <td style="padding:10px 14px;font-size:13px;color:#6b7280;border-bottom:1px solid #e5e7eb;">Product</td>
                  <td style="padding:10px 14px;font-size:13px;font-weight:600;color:#111827;border-bottom:1px solid #e5e7eb;">${product.title}</td>
                </tr>
                <tr>
                  <td style="padding:10px 14px;font-size:13px;color:#6b7280;">Payment ID</td>
                  <td style="padding:10px 14px;font-size:13px;font-weight:600;color:#111827;">${razorpay_payment_id}</td>
                </tr>
              </table>

              <p style="margin:0 0 8px;font-size:14px;font-weight:600;color:#111827;">Your Lifetime Download Links:</p>
              <table style="width:100%;border-collapse:collapse;margin-bottom:18px;">
                ${linksHtml}
              </table>

              <p style="margin:0;font-size:12px;color:#6b7280;border-top:1px solid #e5e7eb;padding-top:12px;">
                You received this transactional email because you completed a purchase on ${storeName}. Keep this email for future downloads.
              </p>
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
