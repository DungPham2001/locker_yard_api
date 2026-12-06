import { createDb } from './db/driver';
import { migrate } from './db/migrate';
import { createApp } from './app';
import { config } from './config';
import { startJobs } from './jobs';

(async () => {
  const db = await createDb();
  await migrate(db);
  const server = createApp(db).listen(config.port, () => console.log(`LockerYard API (${db.kind}) :${config.port}`));
  const stopJobs = startJobs(db);
  const stop = () => { stopJobs(); server.close(() => db.close().then(() => process.exit(0))); };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
})().catch((e) => { console.error(e); process.exit(1); });
