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
 * Sends a clean, zero-spam-trigger personal email containing ONLY the
 * lifetime access link on the site's own domain (no colored buttons, no external Drive links).
 */
export async function sendCleanAccessEmail({ buyerName, buyerEmail, product, paymentId, siteOrigin }) {
  const gmailUser = (process.env.GMAIL_USER || '').trim();
  const gmailPass = (process.env.GMAIL_APP_PASSWORD || '').trim();
  const appsScriptUrl = (process.env.GMAIL_APPS_SCRIPT_URL || '').trim();

  if (!buyerEmail || (!appsScriptUrl && (!gmailUser || !gmailPass))) {
    return false;
  }

  const safeName = (buyerName || 'there').trim();
  const token = createAccessToken(product.id);
  const origin = siteOrigin || 'https://idealelo.vercel.app';
  const accessUrl = `${origin}/?access=${token}#product=${encodeURIComponent(product.id)}`;
  const subject = `Hi ${safeName}, your link for ${product.title}`;

  const textBody = [
    `Hi ${safeName},`,
    ``,
    `Here is your access link for ${product.title}:`,
    `${accessUrl}`,
    ``,
    `Reference: ${paymentId}`,
    `You can open this link anytime to get your files.`,
    ``,
    `Thanks,`,
    `Abhishek (Idea Lelo)`
  ].join('\n');

  const htmlBody = `
    <div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#222222;line-height:1.6;">
      <p>Hi ${safeName},</p>
      <p>Here is your access link for <strong>${product.title}</strong>:</p>
      <p><a href="${accessUrl}">${accessUrl}</a></p>
      <p style="color:#555555;font-size:13px;">Reference: ${paymentId}<br>You can open this link anytime on any device to access your files.</p>
      <p>Thanks,<br>Abhishek (Idea Lelo)</p>
    </div>
  `;

  try {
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

    if (gmailUser && gmailPass) {
      const transporter = getTransporter(gmailUser, gmailPass);
      await transporter.sendMail({
        from: gmailUser,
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
