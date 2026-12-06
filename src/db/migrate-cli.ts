import { createDb } from './driver';
import { migrate } from './migrate';
(async () => {
  const db = await createDb();
  await migrate(db);
  await db.close();
})().catch((e) => { console.error(e); process.exit(1); });
