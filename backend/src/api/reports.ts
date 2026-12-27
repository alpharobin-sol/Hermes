import { Router } from 'express';
import { weeklyReports } from '../services/weekly-reports';

// GET /api/reports: every saved week of the weekly report, newest first (the site's /reports). Site only, not /v1.
export const reportsRouter = Router();

let cache: { at: number; value: unknown } | null = null;

reportsRouter.get('/', async (_req, res): Promise<void> => {
  if (cache && Date.now() - cache.at < 10 * 60 * 1000) { res.json(cache.value); return; }
  const weeks = await weeklyReports();
  if (!weeks) { res.status(503).json({ error: 'The weekly reports are not available right now.' }); return; }
  cache = { at: Date.now(), value: { weeks } };
  res.json(cache.value);
});
