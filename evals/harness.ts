import '../scripts/_env';
import { closeDb } from '../lib/db';
import { runEvals } from './run';

await runEvals();
await closeDb();
