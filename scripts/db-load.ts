import './_env';
import { migrate, closeDb, dbMode } from '../lib/db';
import { loadProcessed } from '../lib/loader';

await migrate();
const counts = await loadProcessed();
const entries = Object.entries(counts);
if (!entries.length) console.warn('[db:load] no CSVs in data/processed (run `npm run data:prep`)');
for (const [t, n] of entries) console.log(`[db:load] mode=${dbMode()} ${t}: ${n} rows`);
await closeDb();
