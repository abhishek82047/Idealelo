import { loadCatalog, loadOrders } from './_catalog.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const catalog = await loadCatalog();
    const expectedPass = process.env.ADMIN_PASSCODE || catalog.settings?.adminPasscode || 'admin123';
    const providedPass = req.headers['x-admin-passcode'] || '';

    if (!providedPass || providedPass !== expectedPass) {
      return res.status(403).json({ error: 'Unauthorized admin request' });
    }

    const orders = await loadOrders();
    const todayStr = new Date().toISOString().slice(0, 10);

    let totalRevenue = 0;
    let todaySales = 0;
    let todayRevenue = 0;

    orders.forEach(o => {
      const amt = Number(o.amount) || 0;
      totalRevenue += amt;
      if ((o.createdAt || '').slice(0, 10) === todayStr) {
        todaySales += 1;
        todayRevenue += amt;
      }
    });

    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      orders,
      summary: {
        totalSales: orders.length,
        totalRevenue,
        todaySales,
        todayRevenue
      }
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
