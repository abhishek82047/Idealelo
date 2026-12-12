import fs from 'fs';
import path from 'path';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const filePath = path.join(process.cwd(), 'data', 'products.json');
    const currentData = JSON.parse(fs.readFileSync(filePath, 'utf-8'));

    const expectedPass = process.env.ADMIN_PASSCODE || currentData.settings?.adminPasscode || 'admin123';
    const providedPass = req.headers['x-admin-passcode'] || '';

    if (!providedPass || providedPass !== expectedPass) {
      return res.status(403).json({ error: 'Unauthorized admin request' });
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
        message: 'GITHUB_TOKEN not set in Vercel Environment Variables. Add GITHUB_TOKEN to auto-publish admin edits live.'
      });
    }

    const apiUrl = `https://api.github.com/repos/${repo}/contents/data/products.json`;
    const headers = {
      'Authorization': `Bearer ${token}`,
      'Accept': 'application/vnd.github+json',
      'Content-Type': 'application/json'
    };

    let sha;
    const getRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(branch)}`, { headers });
    if (getRes.ok) {
      const existing = await getRes.json();
      sha = existing.sha;
    }

    const jsonStr = JSON.stringify(newData, null, 2);
    const contentBase64 = Buffer.from(jsonStr, 'utf-8').toString('base64');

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

    if (!putRes.ok) {
      const errBody = await putRes.json().catch(() => ({}));
      return res.status(putRes.status).json({ error: errBody.message || 'GitHub sync failed' });
    }

    return res.status(200).json({
      synced: true,
      message: 'Saved & synced live! Vercel will redeploy in ~20 seconds.'
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
