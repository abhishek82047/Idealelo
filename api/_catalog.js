import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import nodemailer from 'nodemailer';

let cachedTransporter = null;
function getTransporter(gmailUser, gmailPass) {
  if (!cachedTransporter) {
    cachedTransporter = nodemailer.createTransport({
      service: 'gmail',
      pool: true,
      maxConnections: 3,
      auth: { user: gmailUser, pass: gmailPass }
    });
  }
  return cachedTransporter;
}

async function readJsonFromGithubOrDisk(relPath, fallbackVal) {
  const token = (process.env.GITHUB_TOKEN || '').trim();
  const repo = (process.env.GITHUB_REPO || 'abhishek82047/Idealelo').trim();
  const branch = (process.env.GITHUB_BRANCH || 'main').trim();

  if (token) {
    try {
      // 1. Get latest commit SHA on branch (never stale-cached by GitHub CDN)
      const commitRes = await fetch(
        `https://api.github.com/repos/${repo}/commits/${encodeURIComponent(branch)}?_t=${Date.now()}`,
        {
          headers: {
            'Authorization': `Bearer ${token}`,
            'Accept': 'application/vnd.github+json',
            'Cache-Control': 'no-cache'
          },
          cache: 'no-store'
        }
      );

      let refToFetch = branch;
      if (commitRes.ok) {
        const commitData = await commitRes.json();
        if (commitData?.sha) refToFetch = commitData.sha;
      }

      // 2. Fetch exact file at that immutable commit SHA
      const apiUrl = `https://api.github.com/repos/${repo}/contents/${relPath}?ref=${encodeURIComponent(refToFetch)}`;
      const res = await fetch(apiUrl, {
        headers: {
          'Authorization': `Bearer ${token}`,
          'Accept': 'application/vnd.github.raw+json'
        },
        cache: 'no-store'
      });
      if (res.ok) {
        const text = await res.text();
        return JSON.parse(text);
      }
    } catch (err) {
      console.warn(`GitHub live fetch failed for ${relPath}:`, err.message);
    }
  }

  try {
    const filePath = path.join(process.cwd(), ...relPath.split('/'));
    const raw = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(raw);
  } catch {
    return fallbackVal;
  }
}

export function isProductLive(p, nowMs = Date.now()) {
  if (!p || p.active === false) return false;
  if (p.scheduledAt) {
    const schedMs = Date.parse(p.scheduledAt);
    if (!Number.isNaN(schedMs) && nowMs < schedMs) return false;
  }
  return true;
}

export async function loadCatalog() {
  return await readJsonFromGithubOrDisk('data/products.json', {
    settings: {},
    categories: [],
    products: []
  });
}

export async function loadOrders() {
  const list = await readJsonFromGithubOrDisk('data/orders.json', []);
  return Array.isArray(list) ? list : [];
}

export async function appendOrder(newOrder) {
  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPO || 'abhishek82047/Idealelo';
  const branch = process.env.GITHUB_BRANCH || 'main';

  const orders = await loadOrders();
  if (orders.some(o => o.paymentId === newOrder.paymentId)) {
    return;
  }
  orders.unshift(newOrder);

  if (!token) return;

  try {
    const apiUrl = `https://api.github.com/repos/${repo}/contents/data/orders.json`;
    const headers = {
      'Authorization': `Bearer ${token}`,
      'Accept': 'application/vnd.github+json',
      'Content-Type': 'application/json'
    };

    let sha;
    const getRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(branch)}&_t=${Date.now()}`, { headers, cache: 'no-store' });
    if (getRes.ok) {
      const existing = await getRes.json();
      sha = existing.sha;
    }

    const contentBase64 = Buffer.from(JSON.stringify(orders, null, 2), 'utf-8').toString('base64');
    await fetch(apiUrl, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        message: `Log order ${newOrder.paymentId}`,
        content: contentBase64,
        branch,
        ...(sha ? { sha } : {})
      })
    });
  } catch (err) {
    console.warn('Failed to persist order to GitHub:', err.message);
  }
}

function getTokenSecret() {
  return (process.env.RAZORPAY_KEY_SECRET || process.env.ADMIN_PASSCODE || 'idealelo_secret_key').trim();
}

export function createAccessToken(productId) {
  return crypto.createHmac('sha256', getTokenSecret()).update(String(productId)).digest('hex').slice(0, 24);
}

export function verifyAccessToken(productId, token) {
  if (!productId || !token) return false;
  return createAccessToken(productId) === String(token).trim();
}

/**
 * Validates a coupon code against catalog.coupons (active, startDate, expiryDate)
 * and computes the discounted finalPrice.
 */
export function validateCoupon(catalog, rawCode, salePrice, productId = '') {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) return { valid: false, error: 'Please enter a coupon code.' };

  const coupons = Array.isArray(catalog?.coupons) ? catalog.coupons : [];
  const coupon = coupons.find(c => String(c.code || '').trim().toUpperCase() === code);

  if (!coupon) {
    return { valid: false, error: 'Invalid coupon code.' };
  }
  if (coupon.active === false) {
    return { valid: false, error: 'This coupon is currently inactive.' };
  }
  if (coupon.productId && coupon.productId !== 'all' && productId && coupon.productId !== productId) {
    return { valid: false, error: 'This coupon is only valid for a different product.' };
  }

  const now = new Date();
  // Compare using YYYY-MM-DD in IST (+05:30) or UTC cleanly
  const todayStr = new Date(now.getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);

  if (coupon.startDate && todayStr < coupon.startDate) {
    return { valid: false, error: `Coupon starts on ${coupon.startDate}.` };
  }
  if (coupon.expiryDate && todayStr > coupon.expiryDate) {
    return { valid: false, error: 'This coupon has expired.' };
  }

  const base = Number(salePrice) || 0;
  const val = Number(coupon.value) || 0;
  let discountAmount = 0;

  if (coupon.type === 'flat') {
    discountAmount = Math.min(base, Math.max(0, Math.round(val)));
  } else {
    // percentage
    discountAmount = Math.min(base, Math.round((base * Math.min(100, Math.max(0, val))) / 100));
  }

  const finalPrice = Math.max(0, base - discountAmount);
  return {
    valid: true,
    code,
    type: coupon.type || 'percent',
    value: val,
    discountAmount,
    finalPrice
  };
}

/**
 * Sends a clean HTML + plain-text email directly via Gmail SMTP (nodemailer).
 */
export async function sendCleanAccessEmail({ buyerName, buyerEmail, product, paymentId }) {
  const gmailUser = (process.env.GMAIL_USER || '').trim();
  const gmailPass = (process.env.GMAIL_APP_PASSWORD || '').trim();

  if (!buyerEmail || !gmailUser || !gmailPass) {
    return false;
  }

  const safeName = (buyerName || 'Creator').trim();
  const links = Array.isArray(product.downloadLinks) && product.downloadLinks.length > 0
    ? product.downloadLinks.filter(l => l && l.url)
    : (product.downloadUrl ? [{ label: 'Download Now', url: product.downloadUrl }] : []);

  const shortRef = String(paymentId || '').slice(-6).toUpperCase();
  const subject = `Idea Lelo — Order Confirmed: ${product.title} (Receipt #${shortRef})`;

  const plainLines = links.map((l, i) => `${i + 1}. ${l.label || `Download File ${i + 1}`}: ${l.url}`).join('\n');
  const textBody = [
    `Hi ${safeName},`,
    ``,
    `Thank you for your purchase on Idea Lelo Store (@idea.lelo).`,
    `Product: ${product.title}`,
    `Payment ID: ${paymentId}`,
    ``,
    `Your Lifetime Download Links:`,
    plainLines,
    ``,
    `Keep this email for future downloads.`,
    ``,
    `Best regards,`,
    `Enough Editor — Idea Lelo Store`
  ].join('\n');

  const linksHtml = links.map((l, i) => `
    <a href="${l.url}" target="_blank" style="display:inline-block;margin:6px 8px 6px 0;background-color:#7c3aed;color:#ffffff;text-decoration:none;padding:11px 20px;border-radius:6px;font-weight:600;font-size:14px;">
      ${l.label || `Download File ${i + 1}`}
    </a>
  `).join('');

  const htmlBody = `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;max-width:560px;margin:0 auto;background:#ffffff;color:#111827;padding:24px;border:1px solid #e5e7eb;border-radius:10px;">
      <h2 style="margin:0 0 8px;font-size:20px;color:#111827;">Payment Receipt &amp; Download Access</h2>
      <p style="margin:0 0 16px;font-size:14px;color:#4b5563;line-height:1.6;">
        Hi ${safeName}, thank you for your purchase on <strong>Idea Lelo Store</strong> (@idea.lelo). Your order is confirmed and your files are ready below.
      </p>

      <table style="width:100%;border-collapse:collapse;background:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;margin-bottom:18px;">
        <tr>
          <td style="padding:10px 14px;font-size:13px;color:#6b7280;border-bottom:1px solid #e5e7eb;width:32%;">Product</td>
          <td style="padding:10px 14px;font-size:13px;font-weight:600;color:#111827;border-bottom:1px solid #e5e7eb;">${product.title}</td>
        </tr>
        <tr>
          <td style="padding:10px 14px;font-size:13px;color:#6b7280;">Payment ID</td>
          <td style="padding:10px 14px;font-size:13px;font-weight:600;color:#111827;">${paymentId}</td>
        </tr>
      </table>

      <p style="margin:0 0 8px;font-size:14px;font-weight:600;color:#111827;">Your Lifetime Download Links:</p>
      <div style="margin-bottom:18px;">
        ${linksHtml}
      </div>

      <p style="margin:0;font-size:12px;color:#6b7280;border-top:1px solid #e5e7eb;padding-top:12px;">
        You received this transactional email because you completed a purchase on Idea Lelo Store (Enough Editor). Keep this email for future downloads.
      </p>
    </div>
  `;

  try {
    const transporter = getTransporter(gmailUser, gmailPass);
    await transporter.sendMail({
      from: `"Enough Editor" <${gmailUser}>`,
      replyTo: gmailUser,
      to: buyerEmail,
      subject,
      text: textBody,
      html: htmlBody
    });
    return true;
  } catch (err) {
    console.error('Gmail SMTP delivery failed:', err.message);
  }
  return false;
}
