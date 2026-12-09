import { getAdminDashboardOverview } from '../services/admin/adminDashboardService.js';

export async function getDashboardOverview(req, res) {
  try {
    const overview = await getAdminDashboardOverview({
      range: req.query.range || '14D',
    });
    return res.status(200).json(overview);
  } catch (error) {
    if (error.statusCode === 400) {
      return res.status(400).json({ message: error.message });
    }
    console.error('Get Admin Dashboard Overview Error:', error);
    return res.status(500).json({ message: 'Unable to load admin dashboard overview.' });
  }
}

