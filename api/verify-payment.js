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

    // 3. Send ultra-clean personal email (no marketing buttons/tables/spam triggers)
    let emailSent = false;
    const gmailUser = (process.env.GMAIL_USER || '').trim();
    const gmailPass = (process.env.GMAIL_APP_PASSWORD || '').trim();
    const appsScriptUrl = (process.env.GMAIL_APPS_SCRIPT_URL || '').trim();

    if (buyerEmail && (appsScriptUrl || (gmailUser && gmailPass))) {
      try {
        const safeName = (buyerName || 'Creator').trim();
        const storeName = (data.settings?.storeName || 'Idea Lelo Store').trim();
        const subject = `Your ${product.title} Download Links — ${storeName}`;

        const plainLines = links.map((l, i) => `${i + 1}. ${l.label || `Download File ${i + 1}`}: ${l.url}`).join('\n');
        const textBody = [
          `Hi ${safeName},`,
          ``,
          `Thank you for purchasing "${product.title}" from ${storeName}!`,
          `Payment ID: ${razorpay_payment_id}`,
          ``,
          `Your Download Links:`,
          plainLines,
          ``,
          `Keep this email to access your files anytime. Reply to this email if you need any help.`,
          ``,
          `Best regards,`,
          `${storeName}`
        ].join('\n');

        const linksHtml = links.map((l, i) => `
          <div style="margin:10px 0;">
            <a href="${l.url}" target="_blank" style="display:inline-block;background-color:#7c3aed;color:#ffffff;text-decoration:none;padding:11px 22px;border-radius:8px;font-weight:700;font-size:14px;">
              ${l.label || `Download File ${i + 1}`} ↗
            </a>
          </div>
        `).join('');

        const htmlBody = `
          <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;max-width:560px;margin:0 auto;background:#ffffff;color:#111827;padding:24px;border:1px solid #e5e7eb;border-radius:12px;">
            <h2 style="margin:0 0 8px;font-size:20px;color:#7c3aed;">${storeName}</h2>
            <p style="margin:0 0 14px;font-size:15px;color:#1f2937;">Hi <strong>${safeName}</strong>,</p>
            <p style="margin:0 0 16px;font-size:14px;color:#4b5563;line-height:1.6;">
              Your payment for <strong>${product.title}</strong> is confirmed (Payment ID: <strong>${razorpay_payment_id}</strong>). Click the buttons below to download your files anytime:
            </p>
            <div style="margin:16px 0;padding:14px 16px;background:#f9f7ff;border:1px solid #e9d5ff;border-radius:10px;">
              ${linksHtml}
            </div>
            <p style="margin:16px 0 0;font-size:12px;color:#6b7280;border-top:1px solid #e5e7eb;padding-top:12px;">
              Keep this email for future downloads. Just reply to this email if you need any help!
            </p>
          </div>
        `;

        if (appsScriptUrl) {
          try {
            const gasRes = await fetch(appsScriptUrl, {
              method: 'POST',
              redirect: 'follow',
              headers: { 'Content-Type': 'text/plain;charset=utf-8' },
              body: JSON.stringify({
                to: buyerEmail,
                subject,
                text: textBody,
                html: htmlBody
              })
            });
            const gasText = await gasRes.text();
            if (gasRes.ok && gasText.includes('ok')) {
              emailSent = true;
            } else {
              console.warn('Apps Script non-ok response:', gasRes.status, gasText.slice(0, 200));
            }
          } catch (gasErr) {
            console.warn('Apps Script fetch error:', gasErr.message);
          }
        }

        // Automatic SMTP fallback if Apps Script wasn't set or failed
        if (!emailSent && gmailUser && gmailPass) {
          const transporter = getTransporter(gmailUser, gmailPass);
          await transporter.sendMail({
            from: gmailUser,
            replyTo: gmailUser,
            to: buyerEmail,
            subject,
            text: textBody,
            html: htmlBody
          });
          emailSent = true;
        }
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
