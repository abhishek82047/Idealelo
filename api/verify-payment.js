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
        const safeName = (buyerName || 'Hi').trim();
        const subject = `Re: ${product.title} — files attached/linked`;

        const plainLines = links.map((l, i) => `${i + 1}. ${l.label || `File ${i + 1}`} -> ${l.url}`).join('\n');
        const textBody = [
          `Hi ${safeName},`,
          ``,
          `Here are the files for ${product.title} (Ref: ${razorpay_payment_id}):`,
          ``,
          plainLines,
          ``,
          `Let me know if any link doesn't open.`,
          ``,
          `Thanks,`,
          `Idea Lelo`
        ].join('\n');

        const linksHtml = links.map((l, i) => `
          <p style="margin:6px 0;">${i + 1}. <a href="${l.url}">${l.label || `Open File ${i + 1}`}</a></p>
        `).join('');

        const htmlBody = `
          <div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#222222;line-height:1.5;">
            <p>Hi ${safeName},</p>
            <p>Here are the links for <strong>${product.title}</strong> (Payment Ref: ${razorpay_payment_id}):</p>
            ${linksHtml}
            <p>Let me know if you have any trouble opening them.</p>
            <p>Thanks,<br>Idea Lelo</p>
          </div>
        `;

        if (appsScriptUrl) {
          const gasRes = await fetch(appsScriptUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              to: buyerEmail,
              subject,
              text: textBody,
              html: htmlBody
            })
          });
          emailSent = gasRes.ok;
        } else {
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
