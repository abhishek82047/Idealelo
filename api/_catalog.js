import fs from 'fs';
import path from 'path';

/**
 * Loads the live catalog:
 * - When GITHUB_TOKEN is set, reads directly from GitHub Contents API (no-store)
 *   so Admin add/edit/delete changes are live in <1 second without waiting for Vercel rebuild!
 * - Falls back to local data/products.json on disk.
 */
export async function loadCatalog() {
  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPO || 'abhishek82047/Idealelo';
  const branch = process.env.GITHUB_BRANCH || 'main';

  if (token) {
    try {
      const apiUrl = `https://api.github.com/repos/${repo}/contents/data/products.json?ref=${encodeURIComponent(branch)}&_t=${Date.now()}`;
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
      console.warn('GitHub live fetch failed, falling back to disk:', err.message);
    }
  }

  const filePath = path.join(process.cwd(), 'data', 'products.json');
  const raw = fs.readFileSync(filePath, 'utf-8');
  return JSON.parse(raw);
}
