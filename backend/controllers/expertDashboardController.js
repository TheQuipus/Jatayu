import { getExpertDashboardSummary } from '../services/expert/expertDashboardService.js';

export async function getDashboardSummary(req, res) {
  try {
    const summary = await getExpertDashboardSummary(req.user.id);
    return res.status(200).json(summary);
  } catch (error) {
    console.error('Expert dashboard summary error:', error);
    return res
      .status(error.message === 'EXPERT_NOT_FOUND' ? 404 : 500)
      .json({ message: 'Unable to load dashboard summary', code: error.message });
  }
}

