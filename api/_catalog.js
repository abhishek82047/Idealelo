import fs from 'fs';
import path from 'path';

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
  // Avoid duplicate entry if same paymentId already logged
  if (orders.some(o => o.paymentId === newOrder.paymentId)) {
    return;
  }
  orders.unshift(newOrder);

  if (!token) {
    return;
  }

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
        message: `Log payment ${newOrder.paymentId}`,
        content: contentBase64,
        branch,
        ...(sha ? { sha } : {})
      })
    });
  } catch (err) {
    console.warn('Failed to persist order to GitHub:', err.message);
  }
}
