import './_env';
import { migrate, closeDb, dbMode } from '../lib/db';

const applied = await migrate();
console.log(`[db:migrate] mode=${dbMode()} applied=${applied.length ? applied.join(', ') : 'nothing (up to date)'}`);
await closeDb();
