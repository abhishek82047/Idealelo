import { loadCatalog } from './_catalog.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const currentData = await loadCatalog();

    const expectedPass = String(process.env.ADMIN_PASSCODE || currentData.settings?.adminPasscode || 'admin123').trim();
    const providedPass = String(req.headers['x-admin-passcode'] || '').trim();

    if (!providedPass || providedPass !== expectedPass) {
      return res.status(403).json({ error: 'Unauthorized admin request. Please click Lock and log in again.' });
    }

    const newData = req.body;
    if (!newData || !Array.isArray(newData.products) || !Array.isArray(newData.categories)) {
      return res.status(400).json({ error: 'Invalid catalog payload' });
    }

    const token = process.env.GITHUB_TOKEN;
    const repo = process.env.GITHUB_REPO || 'abhishek82047/Idealelo';
    const branch = process.env.GITHUB_BRANCH || 'main';

    if (!token) {
      return res.status(200).json({
        synced: false,
        message: 'GITHUB_TOKEN not set in Vercel Environment Variables.'
      });
    }

    const apiUrl = `https://api.github.com/repos/${repo}/contents/data/products.json`;
    const headers = {
      'Authorization': `Bearer ${token}`,
      'Accept': 'application/vnd.github+json',
      'Content-Type': 'application/json'
    };

    const jsonStr = JSON.stringify(newData, null, 2);
    const contentBase64 = Buffer.from(jsonStr, 'utf-8').toString('base64');

    // Retry up to 4 times on 409 SHA conflict (handles rapid consecutive deletes/edits)
    let lastStatus = 500;
    let lastErr = 'GitHub sync failed';
    for (let attempt = 0; attempt < 4; attempt++) {
      let sha;
      const getRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(branch)}&_t=${Date.now()}`, {
        headers,
        cache: 'no-store'
      });
      if (getRes.ok) {
        const existing = await getRes.json();
        sha = existing.sha;
      }

      const putRes = await fetch(apiUrl, {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          message: 'Auto-update store catalog from /admin31',
          content: contentBase64,
          branch,
          ...(sha ? { sha } : {})
        })
      });

      if (putRes.ok) {
        return res.status(200).json({
          synced: true,
          message: 'Saved & synced live!'
        });
      }

      lastStatus = putRes.status;
      const errBody = await putRes.json().catch(() => ({}));
      lastErr = errBody.message || `GitHub HTTP ${lastStatus}`;

      if (lastStatus !== 409) {
        break;
      }
      await new Promise(r => setTimeout(r, 250 * (attempt + 1)));
    }

    return res.status(lastStatus).json({ error: lastErr });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
