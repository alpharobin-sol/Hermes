import { dbReady } from '../services/db';
import { journeys, segmentTable } from '../admin/journeys';
(async () => {
  await dbReady();
  const j = await journeys({ include: 'users', days: 30 } as any);
  console.log(JSON.stringify({ d: { ...j.dropoff, recent: j.dropoff.recent.slice(0, 2) }, f: j.firstDeposit, c: j.cohorts.slice(0, 2), s: j.segments.filter((x) => x.count) }, null, 1));
  console.log((await segmentTable('declined-never-deposited', { include: 'users' })).rows);
  process.exit(0);
})();
