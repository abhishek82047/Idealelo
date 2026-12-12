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
  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPO || 'abhishek82047/Idealelo';
  const branch = process.env.GITHUB_BRANCH || 'main';

  if (token) {
    try {
      const apiUrl = `https://api.github.com/repos/${repo}/contents/${relPath}?ref=${encodeURIComponent(branch)}&_t=${Date.now()}`;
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
 * Sends a properly drafted HTML + plain-text email.
 * Priority: Brevo Transactional API -> Resend API -> Google Apps Script -> Gmail SMTP.
 */
export async function sendCleanAccessEmail({ buyerName, buyerEmail, product, paymentId, siteOrigin }) {
  const gmailUser = (process.env.GMAIL_USER || '').trim();
  const gmailPass = (process.env.GMAIL_APP_PASSWORD || '').trim();
  const appsScriptUrl = (process.env.GMAIL_APPS_SCRIPT_URL || '').trim();
  const brevoApiKey = (process.env.BREVO_API_KEY || '').trim();
  const resendApiKey = (process.env.RESEND_API_KEY || '').trim();
  const senderEmail = (process.env.SENDER_EMAIL || gmailUser || 'noreply@idealelo.in').trim();

  if (!buyerEmail || (!brevoApiKey && !resendApiKey && !appsScriptUrl && (!gmailUser || !gmailPass))) {
    return false;
  }

  const safeName = (buyerName || 'Creator').trim();
  const token = createAccessToken(product.id);
  const origin = siteOrigin || 'https://idealelo.vercel.app';
  const accessUrl = `${origin}/?access=${token}#product=${encodeURIComponent(product.id)}`;

  const links = Array.isArray(product.downloadLinks) && product.downloadLinks.length > 0
    ? product.downloadLinks.filter(l => l && l.url)
    : (product.downloadUrl ? [{ label: 'Download Now', url: product.downloadUrl }] : []);

  const subject = `Your ${product.title} is ready — Idea Lelo Store`;

  const plainLines = links.map((l, i) => `${i + 1}. ${l.label || `Download File ${i + 1}`}: ${l.url}`).join('\n');
  const textBody = [
    `Hi ${safeName},`,
    ``,
    `Thank you for getting "${product.title}" from Idea Lelo Store.`,
    `Payment / Order ID: ${paymentId}`,
    ``,
    `Your Download Links:`,
    plainLines,
    ``,
    `Backup Access Page: ${accessUrl}`,
    ``,
    `Keep this email saved for lifetime access to your files. Reply anytime if you need help.`,
    ``,
    `Best regards,`,
    `Idea Lelo Store (@idea.lelo)`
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
      <h2 style="margin:0 0 8px;font-size:20px;color:#7c3aed;">Idea Lelo Store</h2>
      <p style="margin:0 0 12px;font-size:15px;color:#1f2937;">Hi <strong>${safeName}</strong>,</p>
      <p style="margin:0 0 16px;font-size:14px;color:#4b5563;line-height:1.6;">
        Thank you for getting <strong>${product.title}</strong>! Your access is confirmed (Ref: <strong>${paymentId}</strong>). Use the buttons below to download your files anytime:
      </p>
      <div style="margin:16px 0;padding:14px 16px;background:#f9f7ff;border:1px solid #e9d5ff;border-radius:10px;">
        ${linksHtml}
      </div>
      <p style="margin:14px 0 0;font-size:13px;color:#4b5563;">
        You can also <a href="${accessUrl}" style="color:#7c3aed;font-weight:600;">open your product access page</a> anytime.
      </p>
      <p style="margin:16px 0 0;font-size:12px;color:#6b7280;border-top:1px solid #e5e7eb;padding-top:12px;">
        Sent by Idea Lelo Store (@idea.lelo) • Keep this email for lifetime access.
      </p>
    </div>
  `;

  try {
    // 1. Brevo Transactional API (Best free Inbox deliverability with any verified Gmail)
    if (brevoApiKey) {
      const brevoRes = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': brevoApiKey,
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        },
        body: JSON.stringify({
          sender: { name: 'Idea Lelo Store', email: senderEmail },
          to: [{ email: buyerEmail, name: safeName }],
          replyTo: { email: senderEmail, name: 'Idea Lelo Store' },
          subject,
          textContent: textBody,
          htmlContent: htmlBody
        })
      });
      if (brevoRes.ok) return true;
      console.warn('Brevo API failed:', brevoRes.status, await brevoRes.text());
    }

    // 2. Resend Transactional API
    if (resendApiKey) {
      const resendRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          from: `Idea Lelo Store <${senderEmail}>`,
          to: [buyerEmail],
          reply_to: senderEmail,
          subject,
          text: textBody,
          html: htmlBody
        })
      });
      if (resendRes.ok) return true;
      console.warn('Resend API failed:', resendRes.status, await resendRes.text());
    }

    // 3. Google Apps Script
    if (appsScriptUrl) {
      const gasRes = await fetch(appsScriptUrl, {
        method: 'POST',
        redirect: 'follow',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ to: buyerEmail, subject, text: textBody, html: htmlBody })
      });
      const gasText = await gasRes.text();
      if (gasRes.ok && gasText.includes('ok')) {
        return true;
      }
    }

    // 4. Gmail SMTP Fallback
    if (gmailUser && gmailPass) {
      const transporter = getTransporter(gmailUser, gmailPass);
      await transporter.sendMail({
        from: `"Idea Lelo Store" <${gmailUser}>`,
        replyTo: gmailUser,
        to: buyerEmail,
        subject,
        text: textBody,
        html: htmlBody
      });
      return true;
    }
  } catch (err) {
    console.error('Email delivery failed:', err.message);
  }
  return false;
}
