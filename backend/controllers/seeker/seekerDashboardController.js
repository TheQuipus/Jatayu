import {
  getSeekerDashboardSummary,
  getTrendingCategories,
} from '../../services/seeker/seekerDashboardService.js';

export async function getDashboardSummary(req, res) {
  try {
    const summary = await getSeekerDashboardSummary(req.user.id);
    return res.status(200).json(summary);
  } catch (error) {
    console.error('Seeker dashboard summary error:', error);
    return res
      .status(error.message === 'SEEKER_NOT_FOUND' ? 404 : 500)
      .json({ message: 'Unable to load seeker dashboard summary', code: error.message });
  }
}

export async function getTrendingCategoriesHandler(req, res) {
  try {
    const categories = await getTrendingCategories(req.query?.limit);
    return res.status(200).json({ categories });
  } catch (error) {
    console.error('Trending categories error:', error);
    return res.status(500).json({ message: 'Unable to load trending categories' });
  }
}

